import { isTipId, type Prefs, type TipId } from '../data/schema';
import { esc } from './dom';
import { toast } from './toast';

export function createTips(prefs: Prefs) {
  const hidden = (id: TipId) => prefs.dismissedTips?.includes(id);
  function dismiss(id?: string) {
    if (!isTipId(id) || hidden(id)) return;
    prefs.dismissedTips = [...(prefs.dismissedTips ?? []), id];
    document.querySelector(`[data-tip="${id}"]`)?.remove();
  }
  function inline(id: TipId, text: string) {
    if (hidden(id)) return '';
    return `<span class="hint dismissible-tip" data-tip="${id}"><span>${esc(text)}</span><button type="button" data-action="dismiss-tip:${id}">不再提示</button></span>`;
  }
  function show(id: TipId, message: string) {
    if (!hidden(id)) toast(message, { label: '不再提示', run: () => dismiss(id) });
  }
  return { dismiss, inline, show };
}
