import { $, esc } from './core/dom';
import { registerActions, createDispatcher } from './core/actions';
import { createCtx, type ActionHandler } from './core/context';
import { book as bookOf, chapter as chapterOf } from './core/library';
import { createRouter } from './core/router';
import { createInitialState, type AppState } from './core/state';
import { toast, runNoticeAction } from './core/toast';
import { createTips } from './core/tips';
import { persistState } from './data/autosave';
import { releaseExcept } from './data/chapter-info';
import { createBackupFlows } from './features/backup/flows';
import { observeCovers } from './features/covers';
import { createDirectory } from './features/directory';
import { installNativeHandlers } from './features/native/android';
import { isNative } from './features/native/native';
import { installNativeShareListener, registerShareHandler } from './features/native/share';
import { createSearchUi } from './features/search/search-ui';
import { createTxtFlows } from './features/txt/flows';
import { icon, ib } from './kit/ui';
import { createShelfPage } from './pages/shelf';
import { createMePage } from './pages/me';
import { createChaptersPage } from './pages/chapters';
import { createEditorPage } from './pages/editor';
import { createReaderPage } from './pages/reader';
import { createLayoutPage } from './pages/layout';
import { createForms } from './ui/forms';
import { createSettings } from './ui/settings';
import { createSheets, type SheetOptions } from './ui/sheets';

// 组装入口：恢复状态、装配页面和动作、安装全局监听，最后首次渲染。
const state: AppState = await persistState(createInitialState());
const settingsModule = createSettings({ state, openSheet, icon });
const { syncPreferenceControls } = settingsModule;
const app = $('#app');
const sheet = $<HTMLDialogElement>('#sheet');
const book = () => bookOf(state);
const tips = createTips(state.prefs);
const txtFlows = createTxtFlows({ state, openSheet, closeSheet, render: () => render(), tips });
const backupFlows = createBackupFlows({ state, openSheet, prepare: () => ctx.dispose() });
const chapter = () => chapterOf(state);
const panels = createSheets(sheet, { escape: esc, button: ib, restored() {
  const gridStatus = $('[data-action="grid"] .row-value', sheet);
  if (gridStatus) gridStatus.textContent = state.prefs.grid ? '已开启' : '已关闭';
  syncPreferenceControls();
} });
function openSheet(title: string, body: string, options: SheetOptions = {}) { panels.open(title, body, options); }
function closeSheet() { panels.close(); }
function backSheet() { panels.back(); }
const ctx = createCtx({
  state, app, sheet,
  openSheet, closeSheet, backSheet,
  toast, tips,
  book, chapter,
  editor: { commitBody: () => {}, locateText: () => {} },
  reader: { session: () => null },
  txt: txtFlows,
  backup: backupFlows,
  settings: settingsModule,
});
// Import/restore register their cancellation guards before this listener.
sheet.addEventListener('cancel', event => {
  if (event.defaultPrevented) return;
  event.preventDefault();
  backSheet();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !sheet.open || document.querySelector('.app-picker[open]')) return;
  event.preventDefault();
  sheet.dispatchEvent(new Event('cancel', { cancelable: true }));
}, true);
sheet.addEventListener('click', (e) => {
  if (e.target === sheet) {
    const r = sheet.getBoundingClientRect();
    if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right)
      closeSheet();
  }
});
function prepareRender() {
  const current = book();
  if (current && (state.page === 'editor' || state.page === 'reader')) {
    const radius = state.page === 'reader' ? 2 : 0;
    releaseExcept(current.chapters.slice(Math.max(0, state.chapter - radius), state.chapter + radius + 1));
  } else releaseExcept([]);
}
const searchUi = createSearchUi(ctx);
registerActions(searchUi);
searchUi.install?.();
const forms = createForms(ctx);
forms.install();
const shelfPage = createShelfPage(ctx, { bookForm: forms.bookForm, inputForm: forms.inputForm, confirmSheet: forms.confirmSheet, searchBooks: searchUi.searchBooks });
const mePage = createMePage(ctx);
registerActions(shelfPage);
shelfPage.install?.();
registerActions(mePage);
const editorPage = createEditorPage(ctx, {
  search: searchUi.search,
  searchHit: searchUi.searchHit,
  afterReplace: searchUi.afterReplace,
});
const readerPage = createReaderPage(ctx);
const layoutPage = createLayoutPage(ctx);
const chaptersPage = createChaptersPage(ctx, { confirmSheet: forms.confirmSheet, applyFormat: editorPage.applyFormat });
registerActions(chaptersPage);
chaptersPage.install?.();
registerActions(editorPage);
editorPage.install?.();
registerActions(readerPage);
readerPage.install?.();
registerActions(layoutPage);
ctx.editor = editorPage.editor;
ctx.reader = readerPage.reader;
const directoryModule = createDirectory(ctx);
registerActions(directoryModule);
directoryModule.install?.();
// 全局提示与弹层动作。
const handlers: Record<string, ActionHandler> = {
  'dismiss-tip': tips.dismiss,
  close() {
    closeSheet();
  },
  'notice-action'() {
    runNoticeAction();
  },
  'sheet-back'() {
    sheet.dispatchEvent(new Event('cancel', { cancelable: true }));
  },
};
registerActions({ actions: handlers });
function renderHome() {
  if (state.tab === 'me') mePage.render?.();
  else {
    shelfPage.render?.();
    ctx.onDispose(observeCovers(app, toast));
  }
}
const router = createRouter(ctx, {
  editor: () => editorPage.render?.(),
  reader: () => readerPage.render?.(),
  layout: () => layoutPage.render?.(),
  chapters: () => chaptersPage.render?.(),
  home: renderHome,
  prepare: prepareRender,
});
ctx.render = router.render;
const render = () => ctx.render();
const dispatch = createDispatcher(ctx);
ctx.action = dispatch;
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return;
  if (e.target.closest('.drag-handle')) return;
  const target = e.target.closest<HTMLElement>('[data-action]');
  const action = target?.dataset.action;
  if (action) {
    dispatch(action).catch(error => {
      console.error('操作未完成', error);
      toast(error instanceof Error ? error.message : String(error));
    });
  }
});

await installNativeHandlers(ctx);

render();
registerShareHandler(async file => {
  if (app.inert || sheet.querySelector('form[aria-busy="true"]')) throw new Error('正在保存，请完成后重新分享');
  if (sheet.open) closeSheet();
  state.tab = 'edit';
  state.page = 'home';
  state.folder = null;
  render();
  txtFlows.openImport({ file });
});
document.addEventListener('lanjian:share-error', event => {
  toast((event as CustomEvent<string>).detail);
});
if (isNative) installNativeShareListener();
