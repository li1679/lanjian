import { $ } from './dom';

export type ToastAction = { label: string; run: () => void };

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let toastAction: (() => void) | null = null;
let activeNotice: HTMLElement | undefined;

function hideNotice() {
  clearTimeout(toastTimer);
  toastAction = null;
  if (!activeNotice) return;
  activeNotice.inert = true;
  activeNotice.classList.remove('visible', 'with-action');
  if (activeNotice.classList.contains('sheet-notice')) activeNotice.remove();
  activeNotice = undefined;
}

export function toast(message: string, action?: ToastAction) {
  hideNotice();
  // 模态弹窗外的控件不可交互，查找和替换的反馈要留在当前面板内。
  const sheet = document.querySelector('#sheet[open]');
  const notice = sheet ? document.createElement('div') : $('#notice');
  if (sheet) {
    notice.className = 'sheet-notice';
    notice.setAttribute('role', 'status');
    sheet.append(notice);
  }
  activeNotice = notice;
  notice.inert = false;
  toastAction = action?.run ?? null;
  const label = document.createElement('span');
  label.textContent = message;
  notice.replaceChildren(label);
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'notice-action';
    button.dataset.action = 'notice-action';
    button.textContent = action.label;
    notice.append(button);
  }
  notice.classList.toggle('with-action', !!action);
  notice.classList.add('visible');
  const duration = action ? 5000 : Math.min(8000, Math.max(2600, message.length * 120));
  toastTimer = setTimeout(hideNotice, duration);
}

// 动作 notice-action：执行提示条上挂的操作并隐藏提示条。
export function runNoticeAction() {
  const run = toastAction;
  hideNotice();
  run?.();
}
