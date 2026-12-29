import { deferredCover, type Book, type ToolId } from '../data/schema';
import { icon, type IconName } from './icons';
import { esc } from '../core/dom';

export { icon } from './icons';
export const ib = (name: IconName, label: string, action: string, extra = '') =>
  `<button class="icon" aria-label="${esc(label)}" title="${esc(label)}" data-action="${action}" ${extra}>${icon(name)}</button>`;
export const toolMenu = (items: readonly (readonly (IconName | string | boolean)[])[]) =>
  `<div class="tool-grid">${items.map(([i, n, a, d]) => `<button class="tool-item ${d ? 'danger' : ''}" data-action="${a}"><span class="tool-bubble">${icon(i as IconName)}</span><span>${String(n)}</span></button>`).join('')}</div>`;

// Preserve each design across grid, list, detail, edit and resume. Collect
// each set of eight like a print series; avoid adjacent duplicate artwork.
const editions = new Map<number, number>();
export function arrangeCovers(books: readonly Book[]) {
  const alive = new Set(books.map(b => b.id));
  for (const id of editions.keys()) if (!alive.has(id)) editions.delete(id);
  const usage = Array<number>(8).fill(0);
  for (const tone of editions.values()) usage[tone]++;
  for (const book of books) {
    if (editions.has(book.id)) continue;
    const min = Math.min(...usage);
    let tone = coverTone(book.id);
    while (usage[tone] > min) tone = (tone + 3) % usage.length;
    usage[tone]++;
    editions.set(book.id, tone);
  }
}

function coverTone(id: unknown): number {
  let hash = 0x811c9dc5;
  for (const char of String(id ?? '')) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 8;
}

// 题签、列表和预览使用同一套断行规则。只对可能需要断开的长名做字素切分，
// 不用逐书测量 DOM，也不会把带变音符号的字母、家庭表情或代理对分成两行。
const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
function characters(name: string) {
  if (!segmenter || /^[一-龥A-Za-z0-9 .,:-]+$/.test(name)) return Array.from(name);
  return Array.from(segmenter.segment(name), part => part.segment);
}

// A named volume is a unit, not the last five characters of an arbitrary word.
// Keep punctuation in the source for full-width and accessible titles.
function volume(name: string) {
  return name.match(/([ ·•—:：\-　]*)(第?[零〇一二三四五六七八九十百千两0-9０-９]{1,4}[卷册部集篇]|[上中下][卷册部篇]|[（(][上中下完][）)]|[Vv]ol\.?\s*\d{1,3})$/u);
}

export function shelfTitle(name: string) {
  if (name.length <= 6) return esc(name);
  const ending = volume(name);
  if (ending && ending.index) {
    const head = esc(name.slice(0, ending.index));
    return `<span class="title-head">${head}</span><span class="title-punctuation">${esc(ending[1])}</span><span class="title-tail volume">${esc(ending[2])}</span>`;
  }
  const glyphs = characters(name);
  if (glyphs.length <= 6) return esc(name);
  const split = glyphs.length - Math.min(5, Math.floor(glyphs.length / 2));
  return `<span class="title-head">${esc(glyphs.slice(0, split).join(''))}</span><span class="title-tail">${esc(glyphs.slice(split).join(''))}</span>`;
}

export function coverTitle(name: string) {
  const glyphs = characters(name);
  const count = glyphs.length;
  if (count <= 4 && !/[a-zA-Z]/.test(name)) return { size: '', lines: esc(name) };
  if (count <= 5) return { size: 'long-title', lines: esc(name) };
  const extended = count > 12;
  const cut = extended ? 5 : Math.ceil(count / 2);
  const head = glyphs.slice(0, cut).join('');
  const suffix = extended && volume(name)?.[2];
  const tail = (suffix && suffix.length <= 6) ? suffix : glyphs.slice(extended ? -5 : cut).join('');
  const lines = `<span>${esc(head)}${extended ? '…' : ''}</span><span>${esc(tail)}</span>`;
  return { size: extended ? 'long-title extended' : 'long-title', lines };
}

export const cover = (b: { id?: string | number; image?: string; name: string; author?: string; [deferredCover]?: true }) => {
  if (b.image) return `<div class="cover has-image"><img loading="lazy" decoding="async" src="${esc(b.image)}" alt="${esc(b.name)}封面"></div>`;
  if (b[deferredCover]) return `<div class="cover has-image"><img data-cover="${Number(b.id)}" decoding="async" alt="${esc(b.name)}封面"></div>`;
  const tone = editions.get(Number(b.id)) ?? coverTone(b.id);
  const title = coverTitle(b.name);
  return `<div class="cover print cover-art-${tone} ${title.size}" style="--cover-bg:var(--cover-${tone});--cover-ink:var(--cover-${tone}-ink);--print:url(/brand/print-${tone}.png)">
    <span class="cover-label"><strong>${title.lines}</strong></span>
    <small>${esc(b.author)}</small>
  </div>`;
};

// 确认删除弹层的正文，由 ui/forms.ts 组装。
export const confirmSheetHtml = (message: string, action: string) =>
  `<p class="consequence">${esc(message)}</p><div class="sheet-actions"><button class="text-action" data-action="sheet-back">取消</button><button class="primary danger" data-dissolve data-action="${esc(action)}">确认删除</button></div>`;

// 工具栏按钮的图标与名称（编辑器工具栏、页面布局共用）。
export const tools: Record<ToolId, readonly [IconName, string]> = {
  copy: ["copy", "复制正文"],
  format: ["wand-sparkles", "一键排版"],
  undo: ["undo-2", "撤销"],
  redo: ["redo-2", "重做"],
  directory: ["list-ordered", "目录"],
  settings: ["settings", "显示设置"],
  keyboard: ["keyboard", "收起键盘"],
  find: ["text-search", "查找替换"],
  search: ["search", "本章查找"],
  top: ["arrow-up-to-line", "滚动顶部"],
  bottom: ["arrow-down-to-line", "滚动底部"],
  previous: ["arrow-left-to-line", "上一章"],
  next: ["arrow-right-to-line", "下一章"],
};
