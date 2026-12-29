const RUN_SIZE = 2048;
const LONG_BODY = 32 * 1024;

// A bulk paste can leave a single enormous text node even inside an existing
// run. Reflow just that kind of edit; never remount the DOM for a keystroke.
export function needsBulkLayout(length: number, inserted: number) {
  return length >= LONG_BODY && inserted >= 2 * RUN_SIZE;
}

// Prefer a paragraph break near the end of a run. A very long paragraph can
// wrap at a grapheme boundary but never gains a separator in the stored text.
function runEnd(text: string, start: number, width: number, boundary: (cut: number) => number) {
  if (text.length - start <= width + 256) return text.length;
  const end = start + width;
  const newline = text.slice(end - 512, end).lastIndexOf('\n');
  if (newline >= 0) return end - 512 + newline + 1;
  const next = text.slice(end, end + 256).indexOf('\n');
  if (next !== -1) return end + next + 1;
  const local = text.slice(end - 64, end);
  const stop = Math.max(local.lastIndexOf('。'), local.lastIndexOf(' '), local.lastIndexOf('！'), local.lastIndexOf('？'));
  const cut = stop < 0 ? end : end - local.length + stop + 1;
  if (/^[\u3400-\u9fffA-Za-z0-9 。！？]{2}$/.test(text.slice(cut - 1, cut + 1))) return cut;
  return boundary(cut);
}

// One editable host. All text remains selectable, searchable and available
// to the IME. Never hide offscreen ranges or remount them during input.
export function writeManuscript(root: HTMLElement, text: string) {
  if (text.length < LONG_BODY) {
    root.textContent = text;
    return;
  }
  const font = parseFloat(getComputedStyle(root).fontSize);
  const columns = Math.max(1, Math.floor(root.clientWidth / font));
  const spanSize = Math.max(1, Math.floor(RUN_SIZE / columns)) * columns;
  let segments: Intl.Segments | undefined;
  const boundary = (cut: number) => {
    if (typeof Intl.Segmenter === 'function') {
      segments ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text);
      const group = segments.containing(cut);
      if (group && group.index < cut) return group.index + group.segment.length;
    }
    return /[\udc00-\udfff]/.test(text[cut]) ? cut - 1 : cut;
  };
  const fragment = document.createDocumentFragment();
  for (let start = 0; start < text.length;) {
    const end = runEnd(text, start, spanSize, boundary);
    const run = document.createElement('span');
    run.className = 'text-run';
    run.textContent = text.slice(start, end);
    fragment.append(run);
    start = end;
  }
  root.replaceChildren(fragment);
}

// contenteditable uses DIV/P blocks and BR placeholders. innerText can count
// both the block boundary and placeholder BR, introducing an extra empty line.
export function editorText(root: HTMLElement): string {
  if (root.firstChild === root.lastChild && root.firstChild?.nodeType === Node.TEXT_NODE) return (root.firstChild as Text).data;
  if (!root.querySelector('div,p,br')) return root.textContent ?? '';
  function read(parent: Node): string {
    let text = '';
    const children = parent.childNodes;
    for (let index = 0; index < children.length; index++) {
      const node = children[index];
      if (node.nodeType === Node.TEXT_NODE) { text += node.textContent || ''; continue; }
      if (!(node instanceof HTMLElement)) continue;
      if (node.tagName === 'BR') {
        if (children.length !== 1) text += '\n';
        continue;
      }
      const block = node.tagName === 'DIV' || node.tagName === 'P';
      if (block && index > 0) text += '\n';
      text += read(node);
      if (block && index + 1 < children.length && children[index + 1].nodeType === Node.TEXT_NODE) text += '\n';
    }
    return text;
  }
  return read(root);
}

/** Map an editorText UTF-16 offset back to a DOM text position. */
export function editorTextPoint(root: HTMLElement, target: number): { node: Text; offset: number } | null {
  let position = 0;
  let last: Text | null = null;
  function visit(parent: Node): { node: Text; offset: number } | null {
    const children = parent.childNodes;
    for (let index = 0; index < children.length; index++) {
      const node = children[index];
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node as Text;
        last = text;
        const length = text.data.length;
        if (target <= position + length) return { node: text, offset: Math.max(0, target - position) };
        position += length;
        continue;
      }
      if (!(node instanceof HTMLElement)) continue;
      if (node.tagName === 'BR') {
        if (children.length !== 1) position++;
        continue;
      }
      const block = node.tagName === 'DIV' || node.tagName === 'P';
      if (block && index > 0) position++;
      const found = visit(node);
      if (found) return found;
      if (block && index + 1 < children.length && children[index + 1].nodeType === Node.TEXT_NODE) position++;
    }
    return null;
  }
  const found = visit(root);
  const tail = last as Text | null;
  return found ?? (tail ? { node: tail, offset: tail.data.length } : null);
}
