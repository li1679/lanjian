/** Delegate gestures so a recycled chapter row needs no individual listeners. */
export function enableChapterSwipe(list: HTMLElement) {
  let gesture: { row: HTMLElement; item: Element; id: number; x: number; y: number; open: boolean; horizontal: boolean } | null = null;
  let suppressClick = false;
  list.addEventListener('pointerdown', event => {
    const row = event.target instanceof Element && event.target.closest<HTMLElement>('.chapter-row');
    if (!row || !event.isPrimary || event.button !== 0) return;
    const item = row.closest('.chapter-swipe')!;
    suppressClick = false;
    gesture = { row, item, id: event.pointerId, x: event.clientX, y: event.clientY, open: item.classList.contains('swiped'), horizontal: false };
  });
  list.addEventListener('pointermove', event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const { row, item } = gesture;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!gesture.horizontal) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { gesture = null; return; }
      if (Math.abs(dx) < 12 || Math.abs(dx) <= Math.abs(dy)) return;
      gesture.horizontal = true;
      suppressClick = true;
      row.setPointerCapture(event.pointerId);
    }
    item.classList.toggle('swiped', dx < -35 || (gesture.open && dx < 35));
    if (item.classList.contains('swiped')) {
      list.querySelectorAll('.swiped').forEach(other => { if (other !== item) other.classList.remove('swiped'); });
    }
  });
  const finish = () => { gesture = null; };
  list.addEventListener('pointerup', finish);
  list.addEventListener('pointercancel', finish);
  list.addEventListener('click', event => {
    const row = event.target instanceof Element && event.target.closest('.chapter-row');
    if (!row) return;
    const item = row.closest('.chapter-swipe')!;
    if (!suppressClick && !item.classList.contains('swiped')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!suppressClick) item.classList.remove('swiped');
    suppressClick = false;
  });
}
