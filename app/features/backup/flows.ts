import { saveNow, replaceLibrary, canRevert } from '../../data/autosave';
import { saveDocument } from '../txt/files';
import { streamBackup, decodeBackup, type Library } from './model';
import { localDate } from '../../kit/date';

type Context = { state: Library; openSheet: (title: string, html: string) => void; prepare: () => void };

export function createBackupFlows({ state, openSheet, prepare }: Context) {
  const sheet = document.querySelector<HTMLDialogElement>('#sheet')!;
  let busy = false;
  sheet.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  sheet.addEventListener('click', event => {
    if (busy) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  const error = (failure: unknown) => {
    const element = sheet.querySelector('#backup-error');
    if (element) element.textContent = failure instanceof Error ? failure.message : String(failure);
    console.error('恢复操作未完成', failure);
  };
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    document.querySelector<HTMLElement>('#app')!.inert = true;
    const task = (label: string, done = false, failed = false) =>
      document.dispatchEvent(new CustomEvent('lanjian:task', { detail: { label, done, failed } }));
    task('正在处理书库…');
    try {
      await work();
      task(sheet.querySelector('#backup-status')?.textContent || '书库已恢复', true);
    } catch (failure) {
      error(failure);
      task('未完成，请重试', true, true);
    }
    finally { busy = false; document.querySelector<HTMLElement>('#app')!.inert = false; }
  };
  async function apply(next: Library | null) {
    prepare();
    await replaceLibrary(state, next);
    location.reload();
  }
  function backup() {
    openSheet('备份与恢复', `<div class="file-warning">备份含完整正文，文件未加密。</div><label class="form-field"><span>备份文件名</span><input id="backup-name" value="澜笺备份-${localDate()}.json"></label><button class="primary" id="export-backup">导出完整备份</button><label class="recover-file"><span>从文件恢复</span><input id="backup-file" aria-label="选择备份以恢复" type="file" accept=".json,application/json"></label><div id="backup-preview"></div>${canRevert(state) ? '<button class="row" id="restore-previous">撤回上次恢复</button>' : ''}<p id="backup-error" class="error" role="alert"></p><p id="backup-status" class="hint" role="status"></p>`);
    sheet.querySelector('#export-backup')!.addEventListener('click', () => void run(async () => {
      prepare();
      await saveNow(state);
      const stem = sheet.querySelector<HTMLInputElement>('#backup-name')!.value.trim().replace(/(?:\.json)+$/i, '');
      if (!stem || stem.length > 100) throw new Error('备份文件名须为 1–100 个字符');
      const name = stem + '.json';
      const status = sheet.querySelector('#backup-status')!;
      status.textContent = '正在生成备份…';
      const result = await saveDocument(name, streamBackup(state), 'application/json');
      status.textContent = result === 'saved' ? '完整备份已保存' : result === 'download' ? '已发起备份下载' : '已取消保存';
    }));
    let generation = 0;
    sheet.querySelector('#backup-file')!.addEventListener('change', async event => {
      const current = ++generation;
      const preview = sheet.querySelector('#backup-preview')!;
      preview.replaceChildren();
      sheet.querySelector('#backup-error')!.textContent = '';
      const file = (event.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        if (file.size > 256 * 1024 * 1024) throw new Error('备份超过当前 256MiB 恢复上限，未修改本地数据。');
        const result = await decodeBackup(await file.text());
        if (current !== generation || !preview.isConnected) return;
        const text = document.createElement('p');
        text.className = 'hint';
        text.textContent = `${new Date(result.created).toLocaleDateString()} · ${result.data.books.length} 本 · ${result.data.groups.length} 个分组。恢复将覆盖全部书籍和设置，当前书库会取代旧恢复点。`;
        const check = document.createElement('label');
        check.className = 'row';
        check.innerHTML = '<span>我已确认覆盖当前书库</span><input id="backup-confirm-check" type="checkbox">';
        const confirm = document.createElement('button');
        confirm.className = 'primary';
        confirm.id = 'confirm-backup-restore';
        confirm.textContent = '确认恢复完整备份';
        confirm.disabled = true;
        check.querySelector('input')!.onchange = event => { confirm.disabled = !(event.target as HTMLInputElement).checked; };
        confirm.onclick = () => void run(async () => {
          await apply(result.data);
        });
        preview.append(text, check, confirm);
      } catch (failure) { if (current === generation) error(failure); }
    });
    sheet.querySelector('#restore-previous')?.addEventListener('click', () => {
      openSheet('撤回备份恢复', '<p class="hint">将覆盖上次恢复以来的修改。当前书库会成为新的恢复点。</p><button class="primary" id="confirm-previous">恢复之前的书库</button><p id="backup-error" class="error" role="alert"></p>');
      sheet.querySelector('#confirm-previous')!.addEventListener('click', () => void run(async () => {
        await apply(null);
      }));
    });
  }
  return { backup };
}

