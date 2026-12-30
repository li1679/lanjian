import { icon } from './icons';

const systemReduce = matchMedia('(prefers-reduced-motion: reduce)');
export const motionEnabled = () => !systemReduce.matches && document.documentElement.dataset.motion !== 'off';
export const fullMotion = () => motionEnabled() && document.documentElement.dataset.motion !== 'quiet';
const easeOut = 'cubic-bezier(.22,1,.36,1)';

function overlay(name: string) {
  const element = document.createElement('div');
  element.className = 'overlay ' + name;
  element.setAttribute('aria-hidden', 'true');
  document.body.append(element);
  // Sheet 是模态 dialog，任务反馈需处在同一顶层，但绝不接管点击和焦点。
  if ('showPopover' in element) {
    element.popover = 'manual';
    element.showPopover();
  }
  return element;
}

function removeWhenDone(element: HTMLElement, animation: Animation) {
  animation.oncancel = animation.onfinish = () => element.remove();
}

// The bridge exists only while two tab positions are exchanging focus.
// A symmetric Bézier neck pinches off between the departing droplet and lens.
function joinLens(lens: HTMLElement, delta: number) {
  const dock = lens.parentElement!;
  const width = lens.offsetWidth, height = lens.offsetHeight;
  const travel = Math.abs(delta), radius = height / 2;
  const bridge = document.createElement('i');
  bridge.className = 'lens-bridge';
  bridge.setAttribute('aria-hidden', 'true');
  Object.assign(bridge.style, {
    width: travel + width + 'px', left: lens.offsetLeft + Math.min(delta, 0) + 'px',
    transform: delta > 0 ? 'scaleX(-1)' : 'none',
  });
  dock.insertBefore(bridge, lens);
  const shape = (start: number, end: number, r: number, neck: number) => {
    const left = width / 2 + start * travel;
    const right = width / 2 + end * travel;
    const mid = (left + right) / 2;
    const path = [
      `M ${left} ${radius - r}`,
      `C ${left + r} ${radius - r} ${mid - neck} ${radius - neck} ${mid} ${radius - neck}`,
      `C ${mid + neck} ${radius - neck} ${right - radius} 0 ${right} 0`,
      `A ${radius} ${radius} 0 1 1 ${right} ${height}`,
      `C ${right - radius} ${height} ${mid + neck} ${radius + neck} ${mid} ${radius + neck}`,
      `C ${mid - neck} ${radius + neck} ${left + r} ${radius + r} ${left} ${radius + r}`,
      `A ${r} ${r} 0 1 1 ${left} ${radius - r} Z`,
    ];
    return 'path("' + path.join(' ') + '")';
  };
  removeWhenDone(bridge, bridge.animate([
    { clipPath: shape(0, .08, radius, radius), opacity: .8 },
    { clipPath: shape(.07, .55, radius * .8, radius * .62), opacity: 1, offset: .4 },
    { clipPath: shape(.22, .94, radius * .55, 2), opacity: .9, offset: .74 },
    { clipPath: shape(.68, 1, 1, .5), opacity: 0 },
  ], { duration: 265, easing: 'ease-out' }));
}

export function slideLens(oldLeft?: number) {
  if (oldLeft === undefined || !motionEnabled()) return;
  const lens = document.querySelector<HTMLElement>('.nav-lens');
  if (!lens) return;
  lens.parentElement?.querySelector('.lens-bridge')?.remove();
  for (const running of lens.getAnimations()) running.cancel();
  const delta = oldLeft - lens.getBoundingClientRect().left;
  if (Math.abs(delta) < 1) return;
  if (fullMotion() && CSS.supports('clip-path', 'path("M 0 0 L 1 0 L 1 1 Z")')) joinLens(lens, delta);
  // 从上一段动画的真实位置接续，移动时拉伸，落位时轻压回弹。
  lens.animate([
    { transform: `translateX(${delta}px)` },
    { transform: `translateX(${delta * .55}px) scale(${fullMotion() ? 1.18 : 1},.91)`, offset: .25 },
    { transform: `translateX(${Math.sign(delta) * -2}px) scale(.96,1.02)`, offset: .76 },
    { transform: 'none' },
  ], { duration: fullMotion() ? 390 : 155, easing: 'cubic-bezier(.24,.65,.3,1)' });
}

// 书架和书页共享真实封面。书内进出编辑器时只移动可见纸面，不复制正文和目录。
export type PageTurn = 'book' | 'chapter';
let cancelTurn: (() => void) | undefined;
export function stopPageTurn() { cancelTurn?.(); }

function visibleCover(bookId: number) {
  const cover = document.querySelector<HTMLElement>(`[data-book-id="${bookId}"] .cover`);
  if (!cover) return;
  const box = cover.getBoundingClientRect();
  if (box.width && box.top < innerHeight && box.bottom > 0) return cover;
}

export function turnPage(effect: PageTurn, bookId: number, opening: boolean, render: () => void) {
  if (!fullMotion() || !document.startViewTransition) return;
  const root = document.documentElement;
  const book = effect === 'book';
  let surface = book && opening ? visibleCover(bookId) : root;
  if (!surface) return;
  root.dataset.bookMotion = book ? (opening ? 'open' : 'close') : (opening ? 'chapter-in' : 'chapter-out');
  if (book) surface.classList.add('book-surface');
  const transition = document.startViewTransition(() => {
    // skipTransition 仍会调用更新回调；更新的导航已经接管时不能再渲染旧页面。
    if (cancelTurn !== cancel) return;
    surface?.classList.remove('book-surface');
    render();
    if (!book) return;
    surface = opening ? root : visibleCover(bookId);
    if (!surface) transition.skipTransition();
    else surface.classList.add('book-surface');
  });
  function finish() {
    if (cancelTurn !== cancel) return;
    surface?.classList.remove('book-surface');
    delete root.dataset.bookMotion;
    cancelTurn = undefined;
  }
  function cancel() {
    transition.skipTransition();
    finish();
  }
  cancelTurn = cancel;
  // 封面移出视口或快速换页时 ready 会被拒绝；渲染错误仍由 updateCallbackDone 上报。
  transition.ready.catch(() => {});
  transition.finished.then(finish, finish);
  return transition.updateCallbackDone;
}

// 两道带旧纸色反射的窄光面会合再退开。不复制 DOM、选区或整页快照。
export function mirrorPaper(previous: string, next: string) {
  if (!previous || previous === next || !fullMotion()) return;
  document.querySelectorAll('.paper-mirror').forEach(node => node.remove());
  for (const side of [-1, 1]) {
    const mirror = overlay('paper-mirror');
    mirror.style.setProperty('--reflection', previous);
    const frame = (x: number, opacity: number) => ({
      transform: `translateX(${side * x}vw) skewX(-13deg) scaleX(${side})`,
      opacity,
    });
    removeWhenDone(mirror, mirror.animate([frame(-8, 0), { ...frame(5, .84), offset: .22 }, frame(90, 0)], {
      duration: 440, easing: 'cubic-bezier(.17,.56,.36,.92)',
    }));
  }
}

function dissolve(rect: DOMRect) {
  const bits = overlay('ink-dust');
  const x = Math.min(innerWidth - 40, Math.max(40, rect.left + rect.width / 2));
  const y = Math.min(innerHeight - 45, Math.max(88, rect.top + rect.height / 2));
  bits.style.left = x + 'px';
  bits.style.top = y + 'px';
  for (let i = 0; i < 16; i++) {
    const dot = document.createElement('i');
    const shift = (Math.random() - .5) * Math.min(168, rect.width);
    bits.append(dot);
    dot.animate([
      { opacity: .9, transform: `translate(${shift * .45}px, 0)` },
      { opacity: 0, transform: `translate(${shift}px, ${-32 - Math.random() * 64}px) rotate(60deg) scale(.1)` },
    ], { duration: 330 + i * 9, easing: 'ease-out', fill: 'both' });
  }
  setTimeout(() => bits.remove(), 500);
}

type TaskUpdate = { label: string; progress?: number; done?: boolean; failed?: boolean };

function installIsland() {
  let island: HTMLElement | undefined;
  let status: HTMLElement;
  let label: HTMLElement;
  let percent: HTMLElement;
  let hideTimer: number | undefined;
  let saveTimer: number | undefined;
  let showingSave = false;
  function display(task: TaskUpdate, save = false) {
    clearTimeout(hideTimer);
    // 导入、导出的成功反馈由可关闭的提示条接管，只收起进度。
    if (task.done && !task.label) {
      island?.remove();
      island = undefined;
      showingSave = false;
      return;
    }
    const previousWidth = island?.offsetWidth;
    showingSave = save;
    if (!island) {
      island = overlay('task-island');
      island.removeAttribute('aria-hidden');
      island.setAttribute('role', 'status');
      status = document.createElement('i');
      label = document.createElement('span');
      percent = document.createElement('b');
      island.append(status, label, percent);
    }
    const state = task.failed ? 'failed' : task.done ? 'done' : 'busy';
    if (state !== island.dataset.state) {
      island.dataset.state = state;
      status.innerHTML = icon(task.failed ? 'info' : task.done ? 'check' : 'book-open-text');
      if (state !== 'busy' && fullMotion()) {
        island.animate([{ scale: '.94' }, { scale: '1.02' }, { scale: '1' }], { duration: 260, easing: easeOut });
      }
    }
    if (label.textContent !== task.label) label.textContent = task.label;
    const value = state === 'busy' && typeof task.progress === 'number'
      ? Math.round(Math.min(1, Math.max(0, task.progress)) * 100) + '%' : '';
    if (percent.textContent !== value) percent.textContent = value;
    if (previousWidth && fullMotion() && Math.abs(island.offsetWidth - previousWidth) > 6) {
      island.animate([
        { width: previousWidth + 'px' }, { width: island.offsetWidth + 'px' },
      ], { duration: 210, easing: easeOut });
    }
    if (state !== 'busy') {
      hideTimer = window.setTimeout(() => {
        const old = island;
        island = undefined;
        showingSave = false;
        if (!old) return;
        if (!motionEnabled()) { old.remove(); return; }
        removeWhenDone(old, old.animate([
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'translateY(-10px) scale(.75,.9)' },
        ], { duration: 170, easing: 'ease-in' }));
      }, task.failed ? 2900 : 1200);
    }
  }
  document.addEventListener('lanjian:task', event => display((event as CustomEvent<TaskUpdate>).detail));
  document.addEventListener('lanjian:save-state', event => {
    const state = (event as CustomEvent<string>).detail;
    if (state === 'saving') {
      if (document.querySelector('.save-status')?.textContent === '正在读取') return;
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        if (!document.hidden && !island) display({ label: '正在保存' }, true);
      }, 700);
    } else if (state === 'saved' || state === 'failed') {
      clearTimeout(saveTimer);
      if (showingSave) display({ label: state === 'failed' ? '保存失败，请重试' : '已保存', done: true, failed: state === 'failed' }, true);
    }
  });
}

export function installEffects() {
  installIsland();
  document.addEventListener('click', event => {
    if (!fullMotion() || !(event.target instanceof Element)) return;
    const button = event.target.closest('button');
    if (!button || button.disabled || button.closest('.chapter-swipe')) return;
    if (button.matches('button[data-dissolve]')) {
      const source = document.querySelector('.selected-book .cover, .chapter-selected, .chapter-swipe.swiped') || button;
      const rect = source.getBoundingClientRect();
      const dialog = button.closest('dialog');
      if (dialog) dialog.addEventListener('close', () => dissolve(rect), { once: true });
    } else if (button.matches('.icon, .primary, .tool-item, .text-action, .bottom-nav button, .steps button, .cover-picker')) {
      button.animate([{ scale: '.955' }, { scale: '1.039' }, { scale: '.994' }, { scale: '1' }],
        { duration: 265, easing: 'cubic-bezier(.22,.66,.26,1)' });
    }
  }, true);
}
