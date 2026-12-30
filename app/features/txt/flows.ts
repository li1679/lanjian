import { chaptersForExport } from '../../data/content';
import { isNative } from '../native/native';
import { saveNow } from '../../data/autosave';
import { nextLibraryOrder, type Book, type Chapter } from '../../data/schema';
import { rememberWords } from '../../data/chapter-info';
import { saveTextFile } from './files';
import { streamText, type ExportOptions, type ParsedText, type ChapterText } from './text';
import type { AppState } from '../../core/state';
import type { createTips } from '../../core/tips';

type Context = {
  // 组装层传的是完整的 AppState；page/book 等键由导入流程自己赋值。
  state: AppState;
  openSheet: (title: string, body: string) => void;
  closeSheet: () => void;
  render: () => void;
  tips: ReturnType<typeof createTips>;
};

type ImportReady = Omit<ParsedText, 'chapters'> & { chapters: Chapter[] };

// 短操作直接更新表单；超过 240 ms 才展开任务胶囊，避免切换文件时闪烁。
function startTask(label: string) {
  let visible = false, progress: number | undefined;
  const emit = (done = false, failed = false) =>
    document.dispatchEvent(new CustomEvent('lanjian:task', { detail: { label, progress, done, failed } }));
  const timer = setTimeout(() => { visible = true; emit(); }, 240);
  return {
    update(message: string, fraction?: number) {
      label = message;
      progress = fraction;
      if (visible) emit();
    },
    finish(message = '', failed = false) {
      clearTimeout(timer);
      label = message;
      if (visible) emit(true, failed);
    },
  };
}

export function createTxtFlows(context: Context) {
  const { state, openSheet, closeSheet, render, tips } = context;
  const sheet = document.querySelector<HTMLDialogElement>('#sheet')!;
  let worker: Worker | undefined;
  let revision = 0;
  let busy = false;
  let parsing: ReturnType<typeof startTask> | undefined;
  function stopParsing(label = '已取消识别', failed = false) {
    revision++;
    worker?.terminate();
    worker = undefined;
    parsing?.finish(label, failed);
    parsing = undefined;
  }
  function setBusy(form: HTMLFormElement, value: boolean) {
    busy = value;
    form.setAttribute('aria-busy', String(value));
    for (const control of Array.from(form.elements)) (control as HTMLInputElement).disabled = value;
  }
  sheet.addEventListener('cancel', event => {
    if (busy) event.preventDefault();
    else stopParsing();
  });
  sheet.addEventListener('close', () => { if (!sheet.open) stopParsing(); });
  sheet.addEventListener('click', event => {
    if (busy && !(event.target as HTMLElement).closest('form')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  function openImport(options: { appendTo?: Book; file?: File } = {}) {
    if (busy) return;
    if (!options.file) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.txt,text/plain';
      input.hidden = true;
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        input.remove();
        if (file) openImport({ ...options, file });
      }, { once: true });
      input.addEventListener('cancel', () => input.remove(), { once: true });
      // 保持在点击事件内唤起文件选择器，兼容 Android WebView。
      document.body.append(input);
      input.click();
      return;
    }
    const file = options.file;
    const appendTo = options.appendTo;
    openSheet(appendTo ? '导入章节到本书' : '导入 TXT', `<form id="txt-import-form">
      <button id="txt-reselect" type="button">重选文件</button>
      <p id="txt-summary" class="hint" role="status">正在读取并识别…</p>
      <p id="txt-warning" class="error"></p>
      <div id="txt-result" hidden>
        ${appendTo ? '' : '<label class="form-field"><span>书名</span><input id="txt-title" maxlength="100" required></label><label id="txt-duplicate-row" class="row" hidden><span>已导入过此文件，仍作为另一本书导入</span><input id="txt-duplicate" type="checkbox"></label>'}
      </div>
      <p id="txt-error" class="error" role="alert"></p>
      <button class="primary" id="txt-confirm" disabled>${appendTo ? '追加到本书末尾' : '导入'}</button>
    </form>`);
    const form = sheet.querySelector<HTMLFormElement>('#txt-import-form')!;
    const find = <T extends HTMLElement>(selector: string) => form.querySelector<T>(selector)!;
    const confirm = find<HTMLButtonElement>('#txt-confirm');
    const error = find('#txt-error');
    let parsed: ImportReady | undefined;
    const parse = () => {
      stopParsing();
      const current = revision;
      const summary = find('#txt-summary');
      const failure = (message: string) => {
        if (current !== revision) return;
        error.textContent = message;
        summary.textContent = '识别未完成，请重选文件。';
        stopParsing('章节识别失败', true);
      };
      try {
        if (!/\.txt$/i.test(file.name)) throw new Error('请选择 .txt 格式的文件。');
        parsing = startTask('正在读取 TXT…');
        worker = new Worker(new URL('./txt.worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = event => failure(event.message || '识别程序无法启动，请重试。');
        worker.onmessageerror = () => failure('无法读取章节，请重试。');
        worker.onmessage = event => {
          if (current !== revision) return;
          if (event.data.error) { failure(event.data.error); return; }
          if (event.data.phase) {
            summary.textContent = event.data.phase;
            parsing?.update(event.data.phase, event.data.progress);
            return;
          }
          const { result, counts } = event.data as { result: ImportReady; counts: Uint32Array };
          result.chapters.forEach((chapter, i) => rememberWords(chapter, counts[i]));
          parsed = result;
          if (!appendTo) {
            find<HTMLInputElement>('#txt-title').value = result.name;
            find('#txt-duplicate-row').hidden = !state.books.some(book => book.sourceHash === result.hash);
          }
          summary.textContent = result.chapters.length + ' 章 · ' + result.characters.toLocaleString() + ' 字符';
          summary.title = file.name + ' · ' + result.encoding.toUpperCase();
          summary.setAttribute('aria-description', summary.title);
          find('#txt-warning').textContent = result.warning ?? '';
          find('#txt-result').hidden = false;
          confirm.disabled = false;
          stopParsing('已识别 ' + result.chapters.length + ' 章');
        };
        worker.postMessage({ file, encoding: 'auto', mode: 'auto' });
      } catch (reason) {
        failure(reason instanceof Error ? reason.message : String(reason));
      }
    };
    find('#txt-reselect').addEventListener('click', () => openImport({ appendTo }));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      event.stopPropagation();
      if (!parsed || busy) return;
      const name = appendTo ? appendTo.name : find<HTMLInputElement>('#txt-title').value.trim();
      if (!name) { error.textContent = '书名不能为空。'; return; }
      if (!appendTo && state.books.some(book => book.sourceHash === parsed!.hash) && !find<HTMLInputElement>('#txt-duplicate').checked) {
        error.textContent = '此文件已经导入。';
        return;
      }
      setBusy(form, true);
      error.textContent = '';
      confirm.textContent = '正在保存…';
      const task = startTask('正在保存 ' + parsed.chapters.length + ' 章');
      const previous = appendTo?.chapters;
      let importedId: number | undefined;
      try {
        const chapters = parsed.chapters;
        if (appendTo && previous) {
          appendTo.chapters = [...previous, ...chapters];
        } else {
          let id = Date.now();
          while (state.books.some(book => book.id === id)) id++;
          importedId = id;
          state.books.push({
            id, name, author: parsed.author, group: null,
            libraryOrder: nextLibraryOrder(state, null), chapters, sourceHash: parsed.hash,
          });
        }
        await saveNow(state);
      } catch (failure) {
        if (appendTo && previous) appendTo.chapters = previous;
        if (importedId !== undefined) state.books = state.books.filter(book => book.id !== importedId);
        error.textContent = '导入未保存，请重试：' + String(failure instanceof Error ? failure.message : failure);
        confirm.textContent = appendTo ? '重新追加' : '重新导入';
        task.finish('导入未保存', true);
        return;
      } finally {
        setBusy(form, false);
      }
      closeSheet();
      if (appendTo) {
        state.book = appendTo.id;
        state.page = 'chapters';
      } else {
        state.book = null;
        state.chapter = 0;
        state.folder = null;
        state.page = 'home';
        state.readerControls = false;
      }
      task.finish();
      if (appendTo) tips.show('txt-append', '已追加 ' + parsed.chapters.length + ' 章');
      else tips.show('txt-import', '已导入并保存');
      render();
    });
    parse();
  }

  function openExport(book: Book, chapter?: ChapterText) {
    if (busy) return;
    openSheet('导出 TXT', `<form id="txt-export-form">
      <label class="form-field"><span>文件名称</span><input id="export-name" required maxlength="104"></label>
      <label class="row"><span>包含章节标题</span><input id="export-titles" type="checkbox" ${chapter ? '' : 'checked'}></label>
      <label class="row"><span>包含书名和作者</span><input id="export-metadata" type="checkbox"></label>
      <label class="form-field"><span>章节间隔</span><select id="export-spacing"><option value="original">保持原文</option><option value="0">换行</option><option value="1">空一行</option><option value="2">空两行</option></select></label>
      <p id="export-status" class="hint" role="status"></p>
      <p id="export-error" class="error" role="alert"></p>
      <button class="primary">导出</button>
    </form>`);
    const form = sheet.querySelector<HTMLFormElement>('#txt-export-form')!;
    const find = <T extends HTMLElement>(selector: string) => form.querySelector<T>(selector)!;
    find<HTMLInputElement>('#export-name').value = chapter?.name || book.name;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const button = form.querySelector<HTMLButtonElement>('.primary')!;
      const status = find('#export-status');
      const error = find('#export-error');
      const filename = find<HTMLInputElement>('#export-name').value;
      const options: ExportOptions = {
        titles: find<HTMLInputElement>('#export-titles').checked,
        metadata: find<HTMLInputElement>('#export-metadata').checked,
        spacing: find<HTMLSelectElement>('#export-spacing').value as ExportOptions['spacing'],
      };
      setBusy(form, true);
      button.textContent = '正在导出…';
      error.textContent = '';
      status.textContent = '正在保存最新内容…';
      const task = startTask('正在准备 TXT');
      let writing = false;
      try {
        await saveNow(state);
        const text = streamText(book, chapter ? [chapter] : chaptersForExport(book.chapters), options);
        status.textContent = isNative ? '请选择保存位置' : '正在生成 TXT…';
        task.update(status.textContent);
        let last = -Infinity;
        const result = await saveTextFile(filename, text, written => {
          writing = true;
          const now = performance.now();
          if (now - last < 200) return;
          last = now;
          status.textContent = '已处理 ' + written.toLocaleString() + ' 字符';
          task.update(status.textContent);
        });
        if (result === 'cancelled') {
          status.textContent = '已取消保存';
          task.finish('已取消保存');
          return;
        }
        closeSheet();
        task.finish();
        if (result === 'saved') tips.show('txt-export', '已导出 TXT');
        else tips.show('txt-download', '已发起 TXT 下载');
      } catch (failure) {
        status.textContent = isNative && writing ? '目标文件可能不完整，请重新导出。' : '';
        error.textContent = '导出未完成：' + String(failure instanceof Error ? failure.message : failure);
        task.finish('导出未完成，请重试', true);
      } finally {
        setBusy(form, false);
        button.textContent = '导出';
      }
    });
  }
  return { openImport, openExport };
}
