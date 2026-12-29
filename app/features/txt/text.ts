import { lineOffsets } from '../../engine';

export type Encoding = 'auto' | 'utf-8' | 'gb18030' | 'utf-16le' | 'utf-16be' | 'big5';
export type ChapterText = {
  name: string;
  body: string;
  sourceHeading?: { name: string; raw: string } | null;
};
export type ParsedText = { name: string; author: string; chapters: ChapterText[]; encoding: string; hash: string; characters: number; warning?: string };

export function encodingOf(header: Uint8Array, requested: Encoding) {
  if (requested !== 'auto') return requested;
  if (header[0] === 0xff && header[1] === 0xfe) return 'utf-16le';
  if (header[0] === 0xfe && header[1] === 0xff) return 'utf-16be';
  return 'utf-8';
}
export const encodingError = '无法自动识别文本编码，请将文件转为 UTF-8 后重新导入。';

export function decodeText(bytes: Uint8Array, requested: Encoding): { text: string; encoding: string } {
  const encoding = encodingOf(bytes, requested);
  try {
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding };
  } catch {
    if (requested === 'auto' && encoding === 'utf-8') return decodeText(bytes, 'gb18030');
    throw new Error(encodingError);
  }
}

type Heading = { start: number; end: number; name: string; kind: 'chapter' | 'volume' | 'special' };
const STOP_WORDS = new Set('回合 回来 回去 回到 回家 回头 回答 回复 回忆 回应 回事 节课 节目 节日 节奏 节约 节省 节点 章程 篇幅 篇章 卷子 卷入 卷起 部分 部门 部队 部长 部署 集合 集团 集体 集中 集市'.split(' '));
const NUMBERED = /^(?:正文\s*)?[【\[〔(]?\s*第\s*([〇零一二三四五六七八九十百千万两\d]+)\s*([章回节篇卷部集])(.*)$/;
const SPECIAL = /^(?:序章|序言|前言|楔子|尾声|后记|终章|番外)(?:\s.*|[：:、.．·—-].*|[一二三四五六七八九十\d]+.*)?$|^chapter\s+\d+(?:\s.*|[.:：-].*)?$/i;
const NUMERIC = /^(\d{1,4})(?:[.、．]\s*|\s+)?(\S.{0,24})?$/;

function structuralHeading(title: string): Heading['kind'] | null {
  if (!title || title.length > 50) return null;
  const match = title.match(NUMBERED);
  if (match) {
    const unit = match[2];
    const rest = match[3].replace(/^\s*[】\]〕)]/, '');
    if (rest) {
      const separated = /^[\s：:、.．·—-]/.test(rest);
      if (separated) {
        if (rest.replace(/^[\s：:、.．·—-]+/, '').length > 30) return null;
      } else if (rest.length > 12 || /[，,。！？!?；;]/.test(rest) || STOP_WORDS.has(unit + rest[0])) return null;
    }
    return ['卷', '部', '集'].includes(unit) ? 'volume' : 'chapter';
  }
  return SPECIAL.test(title) ? 'special' : null;
}

// Rust 每次只扫描一块，长行只记原文起点，直到找到真正的行尾才切片。
function* scanLines(text: string, from = 0) {
  let pending: number | undefined;
  for (let base = from; base < text.length;) {
    let limit = Math.min(base + 65536, text.length);
    if (text[limit - 1] === '\r' && text[limit] === '\n') limit--;
    const offsets = lineOffsets(text.slice(base, limit));
    for (let i = 0; i < offsets.length; i += 3) {
      const start: number = pending ?? base + offsets[i];
      const lineEnd = base + offsets[i + 1];
      const end = base + offsets[i + 2];
      if (lineEnd === end && limit < text.length) {
        pending = start;
        continue;
      }
      pending = undefined;
      yield { line: text.slice(start, lineEnd), start, end };
    }
    base = limit;
  }
}

function headingsOf(text: string, from: number): Heading[] {
  const structural: Heading[] = [], numeric: Heading[] = [];
  let numbered = false, previous = -1, sequential = 0;
  for (const { line, start, end } of scanLines(text, from)) {
    const name = line.trim();
    if (!name) continue;
    const title = name.normalize('NFKC');
    if (title.length > 50) continue;
    const kind = structuralHeading(title);
    if (kind) {
      structural.push({ start, end, name, kind });
      if (!numbered && kind !== 'special') {
        numbered = true;
        numeric.length = 0;
      }
      continue;
    }
    if (numbered || /[。！？!?]$/.test(title)) continue;
    const match = title.match(NUMERIC);
    if (match) {
      const current = Number(match[1]);
      if (numeric.length && current === previous + 1) sequential++;
      previous = current;
      numeric.push({ start, end, name, kind: 'chapter' });
    }
  }
  if (numeric.length < 5 || sequential / (numeric.length - 1) < .8) return structural;
  return structural.concat(numeric).sort((a, b) => a.start - b.start);
}

/** 只读连续的文件头，逐行匹配，空作者绝不跨行读取章节或正文。 */
function openingMetadata(text: string, filename: string) {
  const fallback = filename.replace(/\.txt$/i, '').trim();
  let name = fallback, author = '', bodyStart = 0;
  let hasTitle = false;
  for (const { line: raw, end } of scanLines(text)) {
    const line = raw.trim();
    if (line) {
      const title = line.match(/^(?:书名[^\S\r\n]*[：:][^\S\r\n]*(.{1,100})|《([^》]{1,100})》(?:[^\S\r\n]*作者[^\S\r\n]*[：:][^\S\r\n]*(.{0,100}))?)$/);
      const writer = line.match(/^作者[^\S\r\n]*[：:][^\S\r\n]*(.{0,100})$/);
      if (title && !hasTitle) {
        name = (title[1] || title[2]).trim() || fallback;
        author = title[3]?.trim() || author;
        hasTitle = true;
      } else if (writer) author = writer[1].trim();
      else if (!hasTitle && line === fallback && !structuralHeading(line.normalize('NFKC')) && !NUMERIC.test(line.normalize('NFKC'))) hasTitle = true;
      else break;
    }
    bodyStart = end;
  }
  return { name, author, bodyStart };
}

export function parseText(text: string, filename: string, mode: 'auto' | 'single'): Omit<ParsedText, 'encoding' | 'hash'> {
  if (!text.length) throw new Error('这个 TXT 是空文件，请选择有正文的文件。');
  const { name, author, bodyStart: contentStart } = openingMetadata(text, filename);
  const chapters: ChapterText[] = [];
  if (mode === 'single') return { name, author, chapters: [{ name: '正文', body: text, sourceHeading: null }], characters: text.length };
  const headings = headingsOf(text, contentStart);
  const preface = text.slice(contentStart, headings[0]?.start ?? text.length);
  const prefix = text.slice(0, contentStart);
  if (!headings.length || preface.trim()) {
    const title = headings.length ? '前文' : '正文';
    chapters.push({ name: title, body: preface, sourceHeading: prefix ? { name: title, raw: prefix } : null });
  }
  for (let index = 0; index < headings.length; index++) {
    const heading = headings[index], next = headings[index + 1];
    let title = heading.name, end = heading.end;
    if (heading.kind === 'volume' && next?.kind === 'chapter' && /^\s*$/.test(text.slice(end, next.start))) {
      title += ' ' + next.name;
      end = next.end;
      index++;
    }
    // 元数据和空白只保留为原始来源，不放进阅读正文，也不创建空“前文”。
    const raw = text.slice(chapters.length ? heading.start : 0, end);
    chapters.push({ name: title, body: text.slice(end, headings[index + 1]?.start), sourceHeading: { name: title, raw } });
  }
  // 比对每段原始区间，避免把整本书拼回第二个大字符串。
  let cursor = 0, short = 0;
  for (const chapter of chapters) {
    const raw = chapter.sourceHeading?.raw ?? '';
    if (!text.startsWith(raw, cursor) || !text.startsWith(chapter.body, cursor + raw.length)) {
      throw new Error('章节解析完整性检查失败，未导入。');
    }
    cursor += raw.length + chapter.body.length;
    if (chapter.body.trim().length < 50) short++;
  }
  if (cursor !== text.length) throw new Error('章节解析完整性检查失败，未导入。');
  const warning = chapters.length >= 10 && short / chapters.length > .3
    ? `${short} 章不足 50 字，可能存在误分章。`
    : undefined;
  return { name, author, chapters, characters: text.length, ...(warning ? { warning } : {}) };
}

type ExportChapter = ChapterText | (Omit<ChapterText, 'body'> & { body: AsyncIterable<string>; units: number });
type BookHeader = { name: string; author?: string };
export type ExportOptions = { titles: boolean; metadata: boolean; spacing: 'original' | '0' | '1' | '2' };

function endsLine(text: string) {
  return text.endsWith('\n') || text.endsWith('\r');
}

function* chapterHeading(chapter: ExportChapter, titles: boolean) {
  const source = chapter.sourceHeading;
  if (titles && (source !== null || !['前文', '正文'].includes(chapter.name))) {
    if (source?.name === chapter.name) {
      const length = 'units' in chapter ? chapter.units : chapter.body.length;
      yield source.raw;
      if (length && !endsLine(source.raw)) yield '\n';
    } else {
      // 重命名只替换章标题，原始文件头和前置空白仍随来源保留。
      const raw = source?.raw ?? '';
      let boundary = raw.length;
      for (const { line, start } of scanLines(raw)) {
        const name = line.trim(), normalized = name.normalize('NFKC');
        if (name === source?.name || structuralHeading(normalized) || NUMERIC.test(normalized)) {
          boundary = start;
          break;
        }
      }
      yield raw.slice(0, boundary);
      yield chapter.name;
      yield '\n';
    }
  }
}

function exportPlan(book: BookHeader, options: ExportOptions) {
  const header = options.metadata ? '书名：' + book.name + '\n' + (book.author ? '作者：' + book.author + '\n' : '') + '\n' : '';
  let first = true, needsBreak = false;
  function fragment(value: string) {
    if (value) needsBreak = !endsLine(value);
    return value;
  }
  function* heading(chapter: ExportChapter) {
    if (!first) {
      if (options.spacing !== 'original') yield '\n'.repeat(Number(options.spacing) + 1);
      else if (needsBreak) yield '\n\n';
    }
    first = false;
    needsBreak = false;
    for (const part of chapterHeading(chapter, options.titles)) yield fragment(part);
  }
  return { header, heading, fragment };
}

// 正式导出按需拉取章节和大章正文块；写入端完成当前块后才继续读取。
export async function* streamText(book: BookHeader, chapters: AsyncIterable<ExportChapter> | ChapterText[], options: ExportOptions) {
  const plan = exportPlan(book, options);
  if (plan.header) yield plan.header;
  for await (const chapter of chapters) {
    const body = chapter.body;
    yield* plan.heading(chapter);
    if (typeof body === 'string') {
      yield plan.fragment(body);
    } else {
      for await (const part of body) yield plan.fragment(part);
    }
  }
}

// 供确实需要字符串的调用方使用，与流式导出共享全部边界规则。
export function exportText(book: BookHeader & { chapters: ChapterText[] }, options: ExportOptions): string {
  const plan = exportPlan(book, options);
  let text = plan.header;
  for (const chapter of book.chapters) {
    for (const part of plan.heading(chapter)) text += part;
    text += plan.fragment(chapter.body);
  }
  return text;
}

export function txtFilename(input: string): string {
  const stem = input.trim().replace(/(?:\.txt)+$/i, '').trim();
  if (!stem || /[<>:"/\\|?*\x00-\x1f]/.test(stem) || /[. ]$/.test(stem)) throw new Error('请输入有效文件名，不要包含路径或特殊符号。');
  if (stem.length > 100) throw new Error('文件名称请控制在 100 个字符以内。');
  return stem + '.txt';
}
