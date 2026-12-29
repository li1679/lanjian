import { editorText } from './dom-text';
import type { Anchor, SelectionPosition } from '../../data/schema';

function offsetRange(element: HTMLElement, start: number, end = start): Range {
  if (element.firstChild === element.lastChild && element.firstChild?.nodeType === Node.TEXT_NODE) {
    const node = element.firstChild as Text;
    const range = document.createRange();
    range.setStart(node, Math.max(0, Math.min(node.length, start)));
    range.setEnd(node, Math.max(0, Math.min(node.length, end)));
    return range;
  }
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let position = 0;
  let node = walker.nextNode() as Text | null;
  const point = (offset: number): [Node, number] => {
    while (node && offset > position + node.length) {
      const next = walker.nextNode() as Text | null;
      if (!next) return [node, node.length];
      position += node.length;
      node = next;
    }
    return node ? [node, Math.max(0, offset - position)] : [element, 0];
  };
  const range = document.createRange();
  range.setStart(...point(start));
  range.setEnd(...point(end));
  return range;
}

export function captureAnchor(element: HTMLElement, scroll: HTMLElement): Anchor {
  const scrollY = scroll.getBoundingClientRect().top;
  const target = scrollY + 12;
  // Limit binary search to the first visible typesetting run. The saved
  // offset and context remain relative to the complete chapter.
  let scope = element, base = 0;
  if (element.firstChild instanceof HTMLElement && element.firstChild.classList.contains('text-run') &&
      element.children.length === element.childNodes.length) {
    const runs = element.children;
    let left = 0, right = runs.length - 1;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (runs[mid].getBoundingClientRect().bottom < target) left = mid + 1;
      else right = mid;
    }
    scope = runs[left] as HTMLElement;
    const range = document.createRange();
    range.setStart(element, 0);
    range.setEndBefore(scope);
    base = range.toString().length;
  }
  const text = scope.textContent || '';
  // Reader bodies are plain text; binary search locates the first visible line.
  let low = 0, high = text.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const rect = offsetRange(scope, mid, Math.min(mid + 1, text.length)).getBoundingClientRect();
    if (rect.bottom < target) low = mid + 1; else high = mid;
  }
  const rect = offsetRange(scope, low, Math.min(low + 1, text.length)).getBoundingClientRect();
  return { offset: base + low, context: text.slice(low, low + 40), y: rect.top - scrollY };
}

export function restoreAnchor(element: HTMLElement, scroll: HTMLElement, anchor: Anchor): boolean {
  const text = element.textContent || '';
  let offset = Math.min(anchor.offset, text.length);
  let exact = text.slice(offset, offset + anchor.context.length) === anchor.context;
  if (!exact && anchor.context) {
    const nearby = text.slice(Math.max(0, offset - 10000), offset + 10000).indexOf(anchor.context);
    if (nearby >= 0) { offset = Math.max(0, offset - 10000) + nearby; exact = true; }
  }
  const rect = offsetRange(element, offset, Math.min(offset + 1, text.length)).getBoundingClientRect();
  if (rect.height) scroll.scrollTop += rect.top - scroll.getBoundingClientRect().top - anchor.y;
  return exact;
}

export function captureSelection(element: HTMLElement, field: SelectionPosition['field']): SelectionPosition | null {
  const selection = getSelection();
  if (!selection?.rangeCount || !element.contains(selection.anchorNode) || !element.contains(selection.focusNode)) return null;
  const range = selection.getRangeAt(0);
  const lengthTo = (node: Node, offset: number) => {
    if (node.nodeType === Node.TEXT_NODE && element.childNodes.length === 1 && node.parentNode === element) return offset;
    const prefix = document.createRange();
    prefix.selectNodeContents(element);
    prefix.setEnd(node, offset);
    if (!element.querySelector('div,p,br')) return prefix.toString().length;
    const holder = document.createElement('div');
    holder.append(prefix.cloneContents());
    return editorText(holder).length;
  };
  const start = lengthTo(range.startContainer, range.startOffset);
  return {
    start,
    end: range.collapsed ? start : lengthTo(range.endContainer, range.endOffset),
    backward: selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset,
    field,
  };
}

export function restoreSelection(element: HTMLElement, position: SelectionPosition, focus = false) {
  if (focus) element.focus({ preventScroll: true });
  const range = offsetRange(element, position.start, position.end);
  const selection = getSelection();
  selection?.setBaseAndExtent(
    position.backward ? range.endContainer : range.startContainer,
    position.backward ? range.endOffset : range.startOffset,
    position.backward ? range.startContainer : range.endContainer,
    position.backward ? range.startOffset : range.endOffset,
  );
}
