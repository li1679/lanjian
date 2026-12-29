type LongPressHandler = (target: HTMLElement, event: PointerEvent) => void;

export function onLongPress(
  root: Element,
  selector: string,
  handler: LongPressHandler,
  ms = 500,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gesture: AbortController | undefined;

  const cancel = () => {
    clearTimeout(timer);
    gesture?.abort();
    gesture = undefined;
  };
  const pointerDown = (event: Event) => {
    if (!(event instanceof PointerEvent) || !event.isPrimary || event.button !== 0) return;
    const target = event.target instanceof Element && event.target.closest<HTMLElement>(selector);
    if (!target || !root.contains(target)) return;

    // 管理模式会替换触摸起点的 DOM。跟踪手势本身，不能要求抬手时还命中原节点。
    const doc = root.ownerDocument;
    gesture = new AbortController();
    const watch = { capture: true, signal: gesture.signal };
    let handled = false;
    doc.addEventListener('pointerdown', cancel, watch);
    doc.addEventListener('pointermove', move => {
      if (!handled && move.pointerId === event.pointerId &&
          Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) > 8) cancel();
    }, watch);
    doc.addEventListener('pointercancel', cancel, watch);
    doc.addEventListener('pointerup', up => {
      if (up.pointerId !== event.pointerId) return;
      if (!handled) cancel();
      else timer = setTimeout(cancel, 500);
    }, watch);
    doc.addEventListener('click', click => {
      // 新的按下已解除拦截；键盘与辅助技术的独立激活也不应被吞掉。
      if (!handled || click.detail === 0) return;
      click.preventDefault();
      click.stopImmediatePropagation();
      cancel();
    }, watch);
    timer = setTimeout(() => {
      if (!root.contains(target)) return cancel();
      handled = true;
      handler(target, event);
    }, ms);
  };

  root.addEventListener('pointerdown', pointerDown, true);
  return () => {
    cancel();
    root.removeEventListener('pointerdown', pointerDown, true);
  };
}
