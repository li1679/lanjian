type Viewport = Window | HTMLElement;
export type RowAnchor = { index: number; top: number; atStart: boolean };
const mounted = new WeakMap<HTMLElement, ReturnType<typeof virtualRows>>();

export function revealRow(list: HTMLElement, index: number) {
  mounted.get(list)?.reveal(index);
}

// DOM order is a view of the chapter array, never the source of truth. Each
// window keeps an overscan margin and only replaces rows beyond its edges.
export function virtualRows(list: HTMLElement, viewport: Viewport, total: number, row: (index: number) => string) {
  const windowed = total > 80;
  const height = 72;
  const buffer = 8;
  let start = 0, end = 0, frame = 0, frozen = false;
  list.dataset.total = String(total);
  const before = document.createElement('div'), after = document.createElement('div');
  for (const spacer of [before, after]) {
    spacer.className = 'virtual-spacer';
    spacer.setAttribute('aria-hidden', 'true');
  }
  list.classList.add('virtual-rows');
  list.style.setProperty('--row-height', height + 'px');
  list.replaceChildren(before, after);
  function view() {
    const listTop = list.getBoundingClientRect().top + list.clientTop;
    if (viewport instanceof Window) return { y: -listTop, origin: 0, size: innerHeight };
    const origin = viewport === list ? listTop : viewport.getBoundingClientRect().top + viewport.clientTop;
    return { y: viewport === list ? viewport.scrollTop : origin - listTop, origin, size: viewport.clientHeight };
  }

  // 在窗口与列表内部滚动之间切换时，记住行在屏幕上的位置，而非旧容器的 scrollTop。
  function anchor(preferred?: number): RowAnchor | undefined {
    if (!total) return;
    const { y, size, origin } = view();
    const visible = preferred !== undefined && preferred >= 0 && preferred < total &&
      preferred * height < y + size && (preferred + 1) * height > y;
    const index = visible ? preferred : Math.max(0, Math.min(total - 1, Math.floor((y + size / 2) / height)));
    const offset = viewport instanceof Window ? viewport.scrollY : viewport.scrollTop;
    return { index, top: origin + index * height - y, atStart: offset === 0 };
  }
  function restore(index: number, saved: RowAnchor) {
    const { y, size, origin } = view();
    const desired = Math.max(0, Math.min(saved.top - origin, size - height));
    if (saved.atStart && index === saved.index && saved.top + height <= origin + size) viewport.scrollTo(0, 0);
    else viewport.scrollBy(0, index * height - y - desired);
    paint();
  }
  function paint(reset = false) {
    if (frozen) return;
    const { y, size } = view();
    const first = Math.max(0, Math.floor(y / height));
    const last = Math.min(total, Math.ceil((y + size) / height));
    if (!reset && start <= Math.max(0, first - 3) && end >= Math.min(total, last + 3)) return;
    const from = windowed ? Math.min(total - 1, Math.max(0, first - buffer)) : 0;
    const to = windowed ? Math.min(total, Math.max(from + 1, last + buffer)) : total;
    if (reset || from >= end || to <= start) {
      list.replaceChildren(before, after);
      start = end = from;
    }
    while (start < from) { before.nextElementSibling!.remove(); start++; }
    while (end > to) { after.previousElementSibling!.remove(); end--; }
    let prefix = '', suffix = '';
    for (let i = from; i < start; i++) prefix += row(i);
    for (let i = end; i < to; i++) suffix += row(i);
    if (prefix) before.insertAdjacentHTML('afterend', prefix);
    if (suffix) after.insertAdjacentHTML('beforebegin', suffix);
    start = from;
    end = to;
    before.style.height = start * height + 'px';
    after.style.height = (total - end) * height + 'px';
  }
  function reveal(index: number, center: boolean | 'nearest' = false) {
    if (index < 0 || index >= total) return;
    const { y, size } = view();
    const top = index * height - y;
    if (center === 'nearest') {
      if (top < 0) viewport.scrollBy(0, top);
      else if (top + height > size) viewport.scrollBy(0, top + height - size);
    } else if (center || top < 0 || top + height > size) {
      viewport.scrollBy(0, top - Math.max(0, (size - height) / 2));
    }
    paint();
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); });
  }
  function dispose() {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('scroll', request);
    window.removeEventListener('resize', request);
    mounted.delete(list);
  }
  if (windowed) {
    viewport.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request);
  }
  paint(true);
  const api = {
    anchor, restore, reveal, dispose,
    get start() { return start; },
    freeze() { frozen = true; },
    refresh() { frozen = false; paint(true); },
  };
  mounted.set(list, api);
  return api;
}
