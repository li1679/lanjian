import { $, $maybe } from './dom';
import { slideLens, foldCover, motionEnabled, fullMotion } from '../kit/motion';
import { revealRow } from '../kit/virtual';
import type { Ctx } from './context';
import { currentBookUndo, clearBookUndo } from '../features/editor/book-undo';
import { syncReader } from '../features/native/native';
import { applyTheme } from '../features/appearance';

type RouterPages = {
  editor(): void;    // 编辑页
  reader(): void;    // 阅读页
  layout(): void;    // 页面布局编辑
  chapters(): void;  // 章节列表页
  home(): void;      // 书架和"我的"
  prepare(): void;    // 释放不在当前编辑或阅读窗口内的已保存正文
};

type Snapshot = { key: string; list: string; depth: number; page: string; tab: string; book: number | null; chapter: number };

// 渲染总入口：按当前页面分派，前后各取一次快照，做页面切换动画。
// 动画只做视觉过渡，不读写任何业务状态。
export function createRouter(ctx: Ctx, pages: RouterPages) {
  const shelfScroll = new Map<string, number>();
  let last: Snapshot | null = null;

  function pageKey(): string {
    const state = ctx.state;
    return state.page === 'home'
      ? `home:${state.tab}:${state.folder}`
      : state.page === 'chapters'
        ? `chapters:${state.book}`
        : `${state.page}:${state.book}:${state.chapter}:${state.layout ? 1 : 0}`;
  }
  function depth(): number {
    const state = ctx.state;
    return state.page === 'home'
      ? state.folder === null ? 0 : 1
      : state.page === 'chapters'
        ? 2
        : state.layout ? 4 : 3;
  }
  function snapshot(): Snapshot {
    const state = ctx.state;
    return {
      key: pageKey(),
      list: `${state.view}:${state.batch}:${state.chapterBatch}`,
      page: state.page,
      depth: depth(),
      tab: state.tab,
      book: state.book,
      chapter: state.chapter,
    };
  }
  function animate(a: Snapshot, b: Snapshot, lens?: number) {
    if (!motionEnabled()) return;
    const shell = ctx.app.firstElementChild;
    if (!shell) return;
    if (a.key === b.key) {
      if (a.list !== b.list) shell.querySelector('.books')?.classList.add('items-in');
      return;
    }
    if (a.tab !== b.tab) slideLens(lens);
    let direction = 'fade';
    if (fullMotion()) {
      if (b.depth !== a.depth) direction = b.depth > a.depth ? 'forward' : 'back';
      else if (a.book === b.book && a.tab === b.tab && a.chapter !== b.chapter)
        direction = b.chapter > a.chapter ? 'forward' : 'back';
    }
    shell.classList.add('page-in', 'page-' + direction);
    setTimeout(() => shell.classList.remove('page-in', 'page-' + direction), 400);
  }

  function doRender(previous: Snapshot | null) {
    const state = ctx.state;
    const pending = currentBookUndo();
    if (pending && (state.page === 'home' || pending.bookId !== state.book)) clearBookUndo();
    ctx.dispose();
    pages.prepare();
    if (state.page === 'editor' || state.page === 'reader') {
      if (state.layout) pages.layout();
      else if (state.page === 'reader') pages.reader();
      else pages.editor();
      return;
    }
    document.documentElement.style.removeProperty('--paper');
    if (state.page === 'chapters') {
      pages.chapters();
      if (previous?.page === 'editor' && previous.book === state.book && !state.chapterBatch) {
        revealRow($('.chapter-list'), state.chapter);
        const row = $maybe(`[data-action="chapter:${state.chapter}"]`);
        if (row) {
          row.classList.add('just-edited');
          setTimeout(() => row.classList.remove('just-edited'), 1200);
        }
      }
      return;
    }
    pages.home();
  }

  function render() {
    const state = ctx.state;
    const before = last;
    if (before?.page === 'home') shelfScroll.set(before.key, scrollY);
    const lens = before && before.tab !== state.tab ? $maybe('.nav-lens')?.getBoundingClientRect().left : undefined;
    const fromCover = before?.page === 'home' && ['chapters', 'reader', 'editor'].includes(state.page);
    if (fromCover && fullMotion()) {
      const cover = $maybe(`[data-book-id="${state.book}"] .cover`);
      if (cover) foldCover(cover, true);
    }
    applyTheme(state.prefs);
    doRender(before);
    last = snapshot();
    syncReader(state.page === 'reader' ? state.readPrefs : null);
    if (last.page === 'home' && last.key !== before?.key) {
      window.scrollTo(0, shelfScroll.get(last.key) ?? 0);
      if (before?.book != null && before.page !== 'home' && fullMotion()) {
        const cover = $maybe(`[data-book-id="${before.book}"] .cover`);
        if (cover) foldCover(cover, false);
      }
    }
    if (before) animate(before, last, lens);
  }

  return { render };
}
