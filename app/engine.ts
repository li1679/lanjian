import binary from './engine.generated';

// Keep DOM/IME offsets in code units. Converting through UTF-8 here would also
// lose isolated surrogates which can transiently exist during composition.
interface Core {
  memory: WebAssembly.Memory;
  prepare(units: number): number;
  count(includeSpaces: boolean): number;
  lines(): void;
  format(spaces: boolean, indent: boolean, gap: number): void;
  scan(querySize: number, skip: number, limit: number, full: boolean): void;
  replace(querySize: number, valueSize: number): number;
  numbers(): number;
  numbers_len(): number;
  output(): number;
  output_len(): number;
  file_buffer(length: number): number;
  file_update(): void;
  file_finish(): number;
}
let compiled: WebAssembly.Module | undefined;
let reusable: Core | undefined;

function instance(): Core {
  compiled ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c => c.charCodeAt(0)));
  return new WebAssembly.Instance(compiled).exports as unknown as Core;
}

export function fileDigest() {
  const core = instance();
  return {
    update(bytes: Uint8Array) {
      const ptr = core.file_buffer(bytes.length);
      new Uint8Array(core.memory.buffer, ptr, bytes.length).set(bytes);
      core.file_update();
    },
    finish() {
      const ptr = core.file_finish();
      return Array.from(new Uint8Array(core.memory.buffer, ptr, 32), n => n.toString(16).padStart(2, '0')).join('');
    },
  };
}

function load(...inputs: string[]): Core {
  const core = reusable ?? instance();
  const length = inputs.reduce((sum, value) => sum + value.length, 0);
  const ptr = core.prepare(length);
  const buffer = new Uint16Array(core.memory.buffer, ptr, length);
  let pos = 0;
  for (const value of inputs) {
    for (let i = 0; i < value.length; i++) buffer[pos++] = value.charCodeAt(i);
  }
  // A Wasm heap never shrinks. Do not pin a giant document's allocation.
  reusable = length > 512 * 1024 ? undefined : core;
  return core;
}

function result(core: Core): string {
  const data = new Uint16Array(core.memory.buffer, core.output(), core.output_len());
  const parts: string[] = [];
  for (let i = 0; i < data.length; i += 8192) parts.push(String.fromCharCode(...data.subarray(i, i + 8192)));
  if (core.memory.buffer.byteLength > 5 * 1024 * 1024) reusable = undefined;
  return parts.join('');
}

function numbers(core: Core) {
  return new Uint32Array(core.memory.buffer, core.numbers(), core.numbers_len()).slice();
}

export function lineOffsets(text: string) {
  const core = load(text);
  core.lines();
  return numbers(core);
}

export function countUnits(text: string, includeSpaces: boolean) {
  let count = 0;
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + 65536);
    const c = text.charCodeAt(end - 1);
    if (end < text.length && c >= 0xd800 && c <= 0xdbff) end--;
    count += load(text.slice(start, end)).count(includeSpaces);
    start = end;
  }
  return count;
}

export function formatText(body: string, options: { spaces: boolean; indent: boolean; paragraph: string | number }) {
  const gap = options.paragraph === '不限' ? -1 : Number(options.paragraph);
  if (options.paragraph !== '不限' && (!Number.isInteger(gap) || gap < 0 || gap > 3)) throw new Error('段落间隔必须为 0–3 行');
  const core = load(body);
  core.format(options.spaces, options.indent, gap);
  return result(core);
}

export function literalMatches(body: string, query: string, skip = 0, limit = 50, full = true) {
  const core = load(query, body);
  core.scan(query.length, skip, limit, full);
  const values = numbers(core);
  return { total: values[0], offsets: values.subarray(3, 3 + values[1]), stride: values[2], checkpoints: values.subarray(3 + values[1]) };
}

export function replaceAll(body: string, query: string, value: string) {
  if (!query) throw new Error('请输入查找文本');
  const core = load(query, value, body);
  const count = core.replace(query.length, value.length);
  return { text: count ? result(core) : body, count };
}
