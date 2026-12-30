import type { Anchor, Chapter, ReadingPosition } from '../../data/schema';
import { captureAnchor, restoreAnchor } from '../editor/positions';
import { loadContent } from '../../data/content';
import { isLoaded, releaseContent, releaseExcept } from '../../data/chapter-info';

type ReaderNode = { section: HTMLElement; body: HTMLElement };

const RADIUS = 1;
const MAX = 5;
const EDGE = 1.5;
const KEEP = 2;

export function mountReader(
  scroll: HTMLElement,
  chapters: Chapter[],
  initial: number,
  saved: ReadingPosition | undefined,
  update: (position: ReadingPosition, progress: number) => void,
  notice: (message: string) => void,
  endHint: string,
  text: (chapter: Chapter) => string = chapter => chapter.body,
) {
  const nodes = new Map<number, ReaderNode>();
  const end = document.createElement('p');
  end.className = 'reading-end';
  end.innerHTML = endHint;
  let first = 0;
  let last = -1;
  let active = Math.max(0, Math.min(chapters.length - 1, initial));
  let seekTop: number | undefined;
  let seekProgress = 0;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const fetching = new Set<number>();
  let lastPosition: { index: number; scroll: number; width: number; height: number; anchor: Anchor } | undefined;

  const make = (index: number): ReaderNode => {
    const chapter = chapters[index];
    const section = document.createElement('article');
    section.className = 'reading-chapter';
    section.dataset.index = String(index);
    section.dataset.chapterId = chapter.id;
    const title = document.createElement('h1');
    title.className = 'editor-heading';
    title.textContent = chapter.name;
    const body = document.createElement('div');
    body.className = 'manuscript';
    body.textContent = text(chapter);
    body.dataset.placeholder = '—';
    section.append(title, body);
    return { section, body };
  };
  const renderRange = (from: number, to: number) => {
    releaseExcept(chapters.slice(Math.max(0, from - 1), to + 2));
    nodes.clear();
    first = from;
    last = to;
    const fragment = document.createDocumentFragment();
    for (let index = from; index <= to; index++) {
      const node = make(index);
      nodes.set(index, node);
      fragment.append(node.section);
    }
    if (to === chapters.length - 1) fragment.append(end);
    scroll.replaceChildren(fragment);
  };
  const shift = (delta: number) => {
    scroll.scrollTop += delta;
    if (seekTop !== undefined) seekTop += delta;
  };
  const top = (element: HTMLElement) => element.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
  const limits = (index: number) => {
    const section = nodes.get(index)!.section;
    return {
      start: top(section),
      length: Math.max(0, section.getBoundingClientRect().height - scroll.clientHeight),
    };
  };
  const percentage = (start: number, length: number) => length
    ? Math.max(0, Math.min(100, Math.round((scroll.scrollTop - start) / length * 100)))
    : seekTop !== undefined ? seekProgress : 0;
  const ready = (index: number) => {
    const chapter = chapters[index];
    if (isLoaded(chapter)) return true;
    if (!stopped && !fetching.has(index)) {
      fetching.add(index);
      void loadContent([chapter]).then(() => {
        fetching.delete(index);
        if (!stopped && scroll.isConnected && (index === last + 1 || index === first - 1)) onScroll();
      }, error => {
        fetching.delete(index);
        if (!stopped) notice('章节加载失败：' + String(error));
      });
    }
    return false;
  };
  const append = () => {
    if (last >= chapters.length - 1) return false;
    const index = last + 1;
    if (!ready(index)) return false;
    const node = make(index);
    nodes.set(index, node);
    if (end.isConnected) scroll.insertBefore(node.section, end);
    else scroll.append(node.section);
    last = index;
    if (last === chapters.length - 1) scroll.append(end);
    return true;
  };
  const prepend = () => {
    if (first <= 0) return false;
    const before = scroll.scrollHeight;
    const index = first - 1;
    if (!ready(index)) return false;
    const node = make(index);
    nodes.set(index, node);
    scroll.prepend(node.section);
    first = index;
    shift(scroll.scrollHeight - before);
    return true;
  };
  const trim = () => {
    while (last - first + 1 > MAX) {
      let removed = false;
      const next = nodes.get(first + 1);
      if (first < active && next && top(next.section) <= scroll.scrollTop - KEEP * scroll.clientHeight) {
        const before = scroll.scrollHeight;
        nodes.get(first)!.section.remove();
        nodes.delete(first);
        releaseContent(chapters[first]);
        first++;
        shift(scroll.scrollHeight - before);
        removed = true;
      }
      const tail = nodes.get(last);
      if (last - first + 1 > MAX && last > active && tail && top(tail.section) >= scroll.scrollTop + (KEEP + 1) * scroll.clientHeight) {
        tail.section.remove();
        nodes.delete(last);
        releaseContent(chapters[last]);
        last--;
        end.remove();
        removed = true;
      }
      if (!removed) break;
    }
  };
  const fill = () => {
    while (last < chapters.length - 1 && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < scroll.clientHeight * EDGE) {
      if (!append()) break;
    }
    while (first > 0 && scroll.scrollTop < scroll.clientHeight * EDGE) {
      if (!prepend()) break;
    }
    trim();
  };
  const syncActive = (): boolean => {
    fill();
    if (seekTop !== undefined && Math.abs(scroll.scrollTop - seekTop) < 1) return true;
    seekTop = undefined;
    let low = first;
    let high = last;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (top(nodes.get(mid)!.section) <= scroll.scrollTop + 18) low = mid;
      else high = mid - 1;
    }
    active = low;
    return false;
  };
  const save = () => {
    if (!scroll.isConnected) return;
    const current = nodes.get(active);
    if (!current) return;
    const { start, length } = limits(active);
    const progress = percentage(start, length);
    const anchor = captureAnchor(current.body, scroll);
    lastPosition = { index: active, scroll: scroll.scrollTop, width: scroll.clientWidth, height: scroll.clientHeight, anchor };
    update({
      chapter: active,
      chapterId: chapters[active].id,
      scroll: Math.max(0, scroll.scrollTop - start),
      anchor,
    }, progress);
  };
  const onScroll = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (syncActive()) return;
      clearTimeout(timer);
      const { start, length } = limits(active);
      update({ chapter: active, chapterId: chapters[active].id, scroll: Math.max(0, scroll.scrollTop - start) }, percentage(start, length));
      timer = setTimeout(save, 120);
    });
  };
  const jump = (index: number, pct = 0) => {
    const target = Math.max(0, Math.min(chapters.length - 1, index));
    if (target < first || target > last) {
      renderRange(Math.max(0, target - RADIUS), Math.min(chapters.length - 1, target + RADIUS));
    }
    active = target;
    let range = limits(active);
    scroll.scrollTop = range.start + range.length * pct / 100;
    fill();
    range = limits(active);
    scroll.scrollTop = range.start + range.length * pct / 100;
    seekTop = scroll.scrollTop;
    seekProgress = pct;
    save();
  };

  renderRange(Math.max(0, active - RADIUS), Math.min(chapters.length - 1, active + RADIUS));
  const match = saved?.chapterId ? chapters.findIndex(chapter => chapter.id === saved.chapterId) : saved?.chapter;
  const restored = saved && match === active;
  jump(active, restored ? saved.percent ?? 0 : 0);
  if (restored && limits(active).length > 0 && saved.percent !== 100) {
    const current = nodes.get(active)!;
    if (saved.anchor) {
      if (!restoreAnchor(current.body, scroll, saved.anchor)) notice('原阅读位置的文字已变化，已定位到附近');
    } else {
      scroll.scrollTop = limits(active).start + saved.scroll;
    }
    seekTop = scroll.scrollTop;
    save();
  }
  scroll.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', save);

  return {
    jump,
    body: () => nodes.get(active)!.body,
    capture() {
      const same = lastPosition && lastPosition.index === active && lastPosition.scroll === scroll.scrollTop &&
        lastPosition.width === scroll.clientWidth && lastPosition.height === scroll.clientHeight;
      return {
        chapter: active,
        anchor: same ? lastPosition!.anchor : captureAnchor(nodes.get(active)!.body, scroll),
        endpoint: seekTop !== undefined && Math.abs(scroll.scrollTop - seekTop) < 1 &&
          (seekProgress === 0 || seekProgress === 100) ? seekProgress : undefined,
      };
    },
    restore(position: { chapter: number; anchor: Anchor; endpoint?: number }) {
      const target = Math.max(0, Math.min(chapters.length - 1, position.chapter));
      if (position.endpoint !== undefined) { jump(target, position.endpoint); return; }
      if (target < first || target > last) jump(target);
      active = target;
      restoreAnchor(nodes.get(active)!.body, scroll, position.anchor);
      if (seekTop !== undefined) seekTop = scroll.scrollTop;
      save();
    },
    save,
    destroy() {
      stopped = true;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      frame = 0;
      if (scroll.isConnected) {
        syncActive();
        save();
      }
      scroll.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', save);
    },
  };
}
