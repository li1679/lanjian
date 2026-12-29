import { motionEnabled, fullMotion } from '../kit/motion';
import type { IconName } from '../kit/icons';
export type SheetOptions = { key?: string; className?: string; header?: string; label?: string };
type SavedPanel = { key: string | null; className: string; nodes: ChildNode[]; scroll: number; focus: Element | null; label: string };
export function createSheets(sheet: HTMLDialogElement, helpers: { escape: (text: string) => string; button: (icon: IconName, label: string, action: string) => string; restored: () => void }) {
  const stack: SavedPanel[] = [];
  let key: string | null = null;
  let returnFocus: HTMLElement | null = null;
  const content = () => sheet.querySelector<HTMLElement>('.sheet-content');
  const focus = (element: Element | null) => { if (element instanceof HTMLElement && element.isConnected) element.focus({ preventScroll: true }); };
  let transition: Animation | undefined;
  const stopTransition = () => { transition?.cancel(); transition = undefined; };
  function animate(back = false) {
    stopTransition();
    if (!motionEnabled()) return;
    const x = back ? -14 : 14;
    transition = content()?.animate([
      { opacity: .65, translate: (fullMotion() ? x : 0) + 'px 0' },
      { opacity: 1, translate: '0 0' },
    ], { duration: 200, easing: 'cubic-bezier(.22,1,.36,1)' });
  }
  function open(title: string, body: string, options: SheetOptions = {}) {
    const wasOpen = sheet.open;
    stopTransition();
    const nextKey = options.key || `${options.className || ''}:${title}`;
    const samePage = wasOpen && key === nextKey;
    const scroll = content()?.scrollTop || 0;
    if (!wasOpen) { stack.length = 0; returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null; }
    else if (!samePage) stack.push({ key, className: sheet.className, nodes: [...sheet.childNodes], scroll, focus: document.activeElement, label: sheet.getAttribute('aria-label') || '' });
    key = nextKey;
    sheet.className = options.className || '';
    sheet.toggleAttribute('data-stacked', stack.length > 0);
    sheet.setAttribute('aria-label', options.label || title || '显示设置');
    sheet.innerHTML = `<div class="sheet-head ${options.header ? 'sheet-custom-head' : 'sheet-title-head'}">${stack.length ? helpers.button('chevron-left', '返回上一级', 'sheet-back') : ''}${options.header || `<h2>${helpers.escape(title)}</h2>`}${helpers.button('x', '关闭', 'close')}</div><div class="sheet-content">${body}</div>`;
    if (!wasOpen) sheet.showModal();
    if (samePage && content()) content()!.scrollTop = scroll;
    if (wasOpen && !samePage) animate();
  }
  function close() {
    if (!sheet.open) return;
    stopTransition();
    stack.length = 0; key = null; sheet.close();
    // 及时释放表单监听器闭包持有的大文件与书库预览；返回上一级仍从栈恢复。
    sheet.replaceChildren();
    focus(returnFocus); returnFocus = null;
  }
  function back() {
    const previous = stack.pop();
    if (!previous) { close(); return; }
    stopTransition();
    key = previous.key; sheet.className = previous.className;
    sheet.setAttribute('aria-label', previous.label);
    sheet.toggleAttribute('data-stacked', stack.length > 0);
    sheet.replaceChildren(...previous.nodes); helpers.restored();
    if (content()) content()!.scrollTop = previous.scroll;
    focus(previous.focus); animate(true);
  }
  return { open, close, back };
}
