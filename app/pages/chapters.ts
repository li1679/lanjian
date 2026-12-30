import Sortable from 'sortablejs';
import { virtualRows, type RowAnchor } from '../kit/virtual';
import { motionEnabled } from '../kit/motion';
import { $, $$, $maybe, esc } from '../core/dom';
import { icon, ib, toolMenu, cover } from '../kit/ui';
import { onLongPress } from '../kit/long-press';
import { attachFastScroll } from '../kit/fast-scroll';
import { enableChapterSwipe } from '../features/editor/chapter-swipe';
import { restoreSelection } from '../features/editor/positions';
import { wordsOf, bookWords } from '../features/editor/text-tools';
import { pendingBookUndo, takeBookUndo } from '../features/editor/book-undo';
import { saveNow } from '../data/autosave';
import { updateChapters } from '../core/library';
import type { Book, Chapter } from '../data/schema';
import type { ActionHandler, Ctx, PageModule } from '../core/context';

// 确认弹层（ui/forms.ts）与一键排版（编辑器模块）由组装入口注入。
type ChaptersHelpers = {
  confirmSheet(title: string, message: string, action: string): void;
  applyFormat(all?: boolean): Promise<void>;
};

// 打开指定下标的章节，章节列表与目录跳章共用。
export function openChapter(ctx: Ctx, arg?: string) {
  const state = ctx.state;
  const fromList = state.page === 'chapters';
  state.chapter = Number(arg);
  if (state.page !== 'reader') state.page = 'editor';
  else if (state.book !== null) state.reading[state.book] = { chapter: state.chapter, scroll: 0 };
  ctx.closeSheet();
  return ctx.render(fromList ? 'chapter' : undefined);
}

export function createChaptersPage(ctx: Ctx, helpers: ChaptersHelpers): PageModule {
  const state = ctx.state;
  let view: ReturnType<typeof virtualRows>;
  let displayed: Chapter[] = [];
  let focusIndex: number | undefined;
  const positions = new Map<number, RowAnchor & { chapterId: string }>();

  function rememberPosition(book: Book) {
    const anchor = view.anchor(focusIndex);
    const rows = displayed;
    displayed = [];
    focusIndex = undefined;
    const next = book.chapters;
    if (!anchor || !next.length) {
      positions.delete(book.id);
      return;
    }
    const chapter = rows[anchor.index];
    let chapterId = chapter.id;
    if (next.length < rows.length && next[anchor.index] !== chapter && !next.includes(chapter)) {
      // 锚点本身被删时，优先把后面第一条未删章节补到原位；删到末尾则取最后一章。
      const retained = new Set(next);
      chapterId = (rows.find((c, i) => i > anchor.index && retained.has(c)) ?? next[next.length - 1]).id;
    }
    positions.set(book.id, { ...anchor, chapterId });
  }

  function refreshOrder(book: Book, index: number) {
    displayed = book.chapters;
    focusIndex = index;
    view.refresh();
  }

  function currentBook(): Book {
    const b = ctx.book();
    if (!b) throw new Error('没有选中的书籍');
    return b;
  }

  function render() {
    const b = currentBook();
    const managing = state.chapterBatch;
    const selected = state.selectedChapters;
    const all = b.chapters.length > 0 && b.chapters.length === selected.size;
    const total = b.chapters.length;
    const create = `<button class="new-chapter" data-action="new-chapter">${icon("plus")}新建章节</button>`;
    ctx.app.innerHTML = `<main class="app-shell chapter-page ${managing ? "chapter-managing" : ""}">
      <header class="topbar">
        ${ib("chevron-left", managing ? "退出章节管理" : "返回书架", managing ? "finish-chapters" : "home")}
        ${managing ? '<button class="text-action" data-action="finish-chapters">完成</button>' : ib("ellipsis", "书籍菜单", "book-menu")}
      </header>
      <div class="chapter-heading"><h2>${esc(b.name)}</h2></div>
      ${total || managing ? `<div class="chapter-toolbar">
        <small ${managing ? 'role="status" aria-live="polite"' : ""}>
          ${managing ? `已选 ${selected.size} / ${total} 章` : `${total} 章 · ${bookWords(b).toLocaleString()} 字`}
        </small>
        ${managing ? "" : ib("square-check-big", "管理章节", "manage-chapters") + create}
      </div>` : ""}
      <section class="chapter-list"></section>
      ${!total && !managing ? `<div class="chapter-start">${create}</div>` : ""}
      ${managing ? `<footer class="batch-footer chapter-batch-footer">
        <button data-action="select-all-chapters" ${total ? "" : "disabled"}>${icon(all ? "square-minus" : "square-check-big")}${all ? "取消全选" : "全选"}</button>
        <button data-action="invert-chapters" ${total ? "" : "disabled"}>${icon("repeat-2")}反选</button>
        <button data-action="move-chapters" ${selected.size && !all ? "" : "disabled"}>${icon("arrow-up-down")}移动</button>
        <button data-action="delete-chapters" ${selected.size ? "" : "disabled"}>${icon("trash-2")}删除 (${selected.size})</button>
      </footer>` : ""}
    </main>`;
    const list = $('.chapter-list');
    displayed = b.chapters;
    view = virtualRows(list, managing ? list : window, b.chapters.length, i => {
      const c = b.chapters[i];
      const selected = state.selectedChapters;
      return managing ? `<button class="chapter-row chapter-select-row ${selected.has(c) ? "chapter-selected" : ""}" data-chapter-index="${i}" data-chapter-handle="${i}" data-action="select-chapter:${i}" aria-pressed="${selected.has(c)}" aria-keyshortcuts="ArrowUp ArrowDown">${icon(selected.has(c) ? "square-check" : "square")}<div class="chapter-info"><strong>${esc(c.name)}</strong><small>${wordsOf(c).toLocaleString()} 字</small></div></button>` : `<div class="chapter-swipe"><button class="chapter-delete" data-action="delete-chapter:${i}" aria-label="删除章节：${esc(c.name)}">删除</button><button class="chapter-row" data-action="chapter:${i}"><div class="chapter-info"><strong>${esc(c.name)}</strong><small>${wordsOf(c).toLocaleString()} 字</small></div></button></div>`;
    });
    const saved = positions.get(b.id);
    if (saved && total) {
      const index = displayed[saved.index]?.id === saved.chapterId ? saved.index :
        displayed.findIndex(c => c.id === saved.chapterId);
      focusIndex = index < 0 ? Math.min(saved.index, total - 1) : index;
      view.restore(focusIndex, saved);
    } else if (!managing) {
      window.scrollTo(0, 0);
    }
    ctx.onDispose(() => {
      rememberPosition(b);
      view.dispose();
    });
    if (!managing) enableChapterSwipe(list);
    if (managing && b.chapters.length) {
      const sort = new Sortable(list, {
        draggable: '[data-chapter-index]',
        delay: 300,
        delayOnTouchOnly: true,
        touchStartThreshold: 6,
        animation: motionEnabled() ? 150 : 0,
        forceFallback: true,
        fallbackTolerance: 5,
        ghostClass: 'drag-ghost',
        onStart: view.freeze,
        onEnd(event) {
          const from = Number(event.item.dataset.chapterIndex);
          const to = event.newDraggableIndex == null ? from : view.start + event.newDraggableIndex;
          if (from !== to && from >= 0 && to >= 0 && to < b.chapters.length) {
            const next = [...b.chapters];
            next.splice(to, 0, ...next.splice(from, 1));
            updateChapters(state, next, b);
          }
          refreshOrder(b, to);
        },
      });
      ctx.onDispose(() => sort.destroy());
    }
    ctx.onDispose(attachFastScroll(managing ? list : window));
    // 滑块不参与拖拽排序，也不能被虚拟列表重绘移除。
    if (managing) list.after($('.fast-scroll', list));
  }

  function updateChapterSelection(index?: number) {
    const b = currentBook();
    const chapters = b.chapters, selected = state.selectedChapters;
    const rows = index === undefined
      ? $$<HTMLElement>('[data-chapter-index]')
      : [$<HTMLElement>(`[data-chapter-index="${index}"]`)];
    for (const row of rows) {
      const active = selected.has(chapters[Number(row.dataset.chapterIndex)]);
      row.classList.toggle('chapter-selected', active);
      row.setAttribute('aria-pressed', String(active));
      row.querySelector('svg')?.remove();
      row.insertAdjacentHTML('afterbegin', icon(active ? 'square-check' : 'square'));
    }
    $('.chapter-toolbar small').textContent = `已选 ${selected.size} / ${chapters.length} 章`;
    const all = chapters.length > 0 && chapters.length === selected.size;
    $<HTMLButtonElement>('[data-action="select-all-chapters"]').innerHTML = icon(all ? 'square-minus' : 'square-check-big') + (all ? '取消全选' : '全选');
    const remove = $<HTMLButtonElement>('[data-action="delete-chapters"]');
    remove.disabled = !selected.size;
    remove.innerHTML = icon('trash-2') + `删除 (${selected.size})`;
    const move = $<HTMLButtonElement>('[data-action="move-chapters"]');
    move.disabled = !selected.size || all;
  }

  function chapterSelection(_arg?: string, _arg2?: string, _arg3?: string, raw?: string) {
    const kind = (raw ?? '').split(':')[0];
    const b = currentBook();
    const chapters = b.chapters;
    const all = chapters.every(c => state.selectedChapters.has(c));
    if (kind === "invert-chapters") {
      state.selectedChapters = new Set(chapters.filter(c => !state.selectedChapters.has(c)));
    } else {
      state.selectedChapters = new Set(all ? [] : chapters);
    }
    updateChapterSelection();
  }

  // 管理模式下，方向键在聚焦的章节行之间移动章节。
  function install() {
    document.addEventListener('keydown', (e) => {
      if (!(e.target instanceof Element)) return;
      const handle = e.target.closest<HTMLElement>('[data-chapter-handle]');
      if (!handle || !state.chapterBatch || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const b = currentBook();
      const from = Number(handle.dataset.chapterHandle);
      const to = from + (e.key === "ArrowUp" ? -1 : 1);
      const next = [...b.chapters];
      if (to < 0 || to >= next.length) return;
      [next[from], next[to]] = [next[to], next[from]];
      updateChapters(state, next, b);
      refreshOrder(b, to);
      view.reveal(to, 'nearest');
      $<HTMLElement>(`[data-chapter-handle="${to}"]`).focus({ preventScroll: true });
    });
    onLongPress(ctx.app, '.chapter-page:not(.chapter-managing) [data-action^="chapter:"]', target => {
      const index = Number(target.dataset.action?.split(':')[1]);
      const chapter = currentBook().chapters[index];
      if (!chapter) return;
      focusIndex = index;
      state.chapterBatch = true;
      state.selectedChapters = new Set([chapter]);
      ctx.render();
    });
    document.addEventListener('submit', event => {
      if (!(event.target instanceof HTMLFormElement) || event.target.id !== 'move-chapters-form') return;
      event.preventDefault();
      const input = event.target.elements.namedItem('chapter') as HTMLInputElement;
      const n = input.valueAsNumber;
      if (!Number.isInteger(n) || n < 1 || n > currentBook().chapters.length) return;
      const target = currentBook().chapters[n - 1];
      if (state.selectedChapters.has(target)) {
        input.setCustomValidity('目标章节已选');
        input.reportValidity();
        input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
        return;
      }
      moveSelectedChapters(target);
    });
  }

  function moveSelectedChapters(target: 'first' | 'last' | Chapter) {
    const b = currentBook();
    const selected = b.chapters.filter(chapter => state.selectedChapters.has(chapter));
    if (!selected.length) return;
    const remaining = b.chapters.filter(chapter => !state.selectedChapters.has(chapter));
    // 目标是移动前那一章，不能用移动前的序号切分已经剔除了选中章的数组。
    const index = target === 'first' ? 0 : target === 'last' ? remaining.length : remaining.indexOf(target) + 1;
    updateChapters(state, [...remaining.slice(0, index), ...selected, ...remaining.slice(index)], b);
    ctx.closeSheet();
    ctx.render();
  }

  const actions: Record<string, ActionHandler> = {
    chapters() {
      state.page = "chapters";
      ctx.closeSheet();
      return ctx.render('chapter');
    },
    chapter(arg) {
      return openChapter(ctx, arg);
    },
    async 'new-chapter'() {
      const b = currentBook();
      const name = "第" + (b.chapters.length + 1) + "章";
      const id = crypto.randomUUID();
      b.chapters.push({ id, name, body: '' });
      state.chapter = b.chapters.length - 1;
      state.page = 'editor';
      const update = ctx.render('chapter');
      if (update) await update;
      if (state.page !== 'editor' || ctx.chapter()?.id !== id) return;
      restoreSelection($('.editor-heading'), { start: 0, end: name.length, backward: false, field: 'name' }, true);
    },
    'book-menu'() {
      const b = currentBook();
      const pending = pendingBookUndo(b.id);
      ctx.openSheet(
        "书籍操作",
        toolMenu([
          ...(pending ? [["undo-2", "撤销" + pending.label, "undo-book-change"]] : []),
          ["book-open-text", "书籍详情", "details"],
          ["pencil-line", "修改信息", "edit-book"],
          ["square-check-big", "管理章节", "manage-chapters"],
          ["wand-sparkles", "全书排版", "format-book"],
          ["search", "本书搜索", "book-search"],
          ["file-input", "导入章节", "import-chapters"],
          ["file-output", "导出书籍", "export-book"],
          ["trash-2", "删除书籍", "delete-book", true],
        ]),
      );
    },
    'import-chapters'() {
      ctx.closeSheet();
      ctx.txt.openImport({ appendTo: currentBook() });
    },
    details() {
      const b = currentBook();
      ctx.openSheet(
        "书籍详情",
        `<div class="cover-picker">${cover(b)}</div><h2>${esc(b.name)}</h2><p class="hint">${b.author ? esc(b.author) + ' · ' : ''}${b.chapters.length} 章 · ${bookWords(b)} 字</p>${b.description ? `<p class="hint">${esc(b.description)}</p>` : ''}`,
      );
    },
    'delete-book'() {
      const b = currentBook();
      helpers.confirmSheet(
        "删除书籍",
        `删除《${b.name}》及其章节？删除后 5 秒内可以撤销。`,
        "confirm-book",
      );
    },
    'confirm-book'() {
      const b = currentBook();
      const index = state.books.indexOf(b);
      const reading = state.reading[b.id];
      const editing = Object.fromEntries(b.chapters.filter(c => state.editing[c.id]).map(c => [c.id, state.editing[c.id]]));
      state.books = state.books.filter((item) => item !== b);
      delete state.reading[b.id];
      for (const c of b.chapters) delete state.editing[c.id];
      state.page = "home";
      ctx.closeSheet();
      ctx.render();
      ctx.toast(`已删除《${b.name}》`, { label: '撤销', run: () => {
        if (state.books.includes(b)) return;
        state.books.splice(Math.min(index, state.books.length), 0, b);
        if (reading) state.reading[b.id] = reading;
        for (const [id, position] of Object.entries(editing)) state.editing[id] = position;
        ctx.render();
      } });
    },
    'manage-chapters'() {
      state.chapterBatch = true;
      state.selectedChapters.clear();
      ctx.closeSheet();
      ctx.render();
    },
    'finish-chapters'() {
      state.chapterBatch = false;
      state.selectedChapters.clear();
      ctx.render();
    },
    'select-chapter'(arg) {
      const b = currentBook();
      const index = Number(arg);
      const c = b.chapters[index];
      if (state.selectedChapters.has(c)) state.selectedChapters.delete(c);
      else {
        state.selectedChapters.add(c);
        focusIndex = index;
      }
      updateChapterSelection(index);
    },
    'select-all-chapters': chapterSelection,
    'invert-chapters': chapterSelection,
    'move-chapters'() {
      if (!state.selectedChapters.size) return;
      const chapters = currentBook().chapters;
      const firstAvailable = chapters.findIndex(c => !state.selectedChapters.has(c));
      ctx.openSheet('移动章节', `<button class="row" data-action="move-chapters-to:first"><span>移到最前</span>${icon('chevron-right')}</button><button class="row" data-action="move-chapters-to:last"><span>移到最后</span>${icon('chevron-right')}</button><form id="move-chapters-form"><label class="form-field"><span>移到第 N 章之后</span><input name="chapter" type="number" min="1" required max="${chapters.length}" value="${firstAvailable + 1}" inputmode="numeric"></label><button class="primary" type="submit">移动</button></form>`);
    },
    'move-chapters-to'(arg) {
      if (arg === 'first' || arg === 'last') moveSelectedChapters(arg);
    },
    'delete-chapter'(arg) {
      const b = currentBook();
      const c = b.chapters[Number(arg)];
      helpers.confirmSheet('删除章节', '确定删除《' + c.name + '》？删除后 5 秒内可以撤销。', 'confirm-single-chapter:' + c.id);
      const swiped = $maybe(`[data-action="chapter:${arg}"]`)?.closest('.chapter-swipe');
      ctx.sheet.addEventListener('close', () => swiped?.classList.remove('swiped'), { once: true });
    },
    async 'confirm-single-chapter'(arg) {
      const b = currentBook();
      const c = b.chapters.find(item => item.id === arg);
      if (!c) throw new Error('章节已不存在');
      const index = b.chapters.indexOf(c);
      const position = state.editing[c.id];
      updateChapters(state, b.chapters.filter(item => item !== c), b);
      delete state.editing[c.id];
      ctx.closeSheet();
      ctx.render();
      await saveNow(state);
      ctx.toast('已删除 1 章', { label: '撤销', run: () => {
        if (b.chapters.includes(c) || !state.books.includes(b)) return;
        const restored = [...b.chapters];
        restored.splice(Math.min(index, restored.length), 0, c);
        updateChapters(state, restored, b);
        if (position) state.editing[c.id] = position;
        ctx.render();
      } });
    },
    'delete-chapters'() {
      if (!state.selectedChapters.size) return;
      helpers.confirmSheet("删除章节", "删除选中的 " + state.selectedChapters.size + " 个章节？删除后 5 秒内可以撤销。", "confirm-chapters");
    },
    'confirm-chapters'() {
      const b = currentBook();
      const removed = b.chapters.map((c, index) => ({ c, index, position: state.editing[c.id] })).filter(({ c }) => state.selectedChapters.has(c));
      updateChapters(state, b.chapters.filter(c => !state.selectedChapters.has(c)), b);
      for (const { c } of removed) delete state.editing[c.id];
      state.selectedChapters.clear();
      ctx.closeSheet();
      ctx.render();
      ctx.toast(`已删除 ${removed.length} 章`, { label: '撤销', run: () => {
        if (!state.books.includes(b)) return;
        const restored = [...b.chapters];
        const entries = new Set(restored);
        for (const { c, index, position } of removed) {
          if (entries.has(c)) continue;
          restored.splice(Math.min(index, restored.length), 0, c);
          if (position) state.editing[c.id] = position;
        }
        updateChapters(state, restored, b);
        ctx.render();
      } });
    },
    async 'format-book'() {
      await helpers.applyFormat(true);
    },
    async 'undo-book-change'() {
      const entry = state.book !== null ? takeBookUndo(state.book) : null;
      if (!entry) return;
      const b = currentBook();
      const indexed = new Map(b.chapters.map(c => [c.id, c]));
      let skipped = 0;
      for (const change of entry.changes) {
        const c = indexed.get(change.chapterId);
        if (c && c.body === change.after) ctx.editor.commitBody(change.before, c);
        else skipped++;
      }
      ctx.closeSheet();
      ctx.render();
      await saveNow(state);
      ctx.toast(skipped ? `已撤销${entry.label}，${skipped} 章之后改过，没有撤销` : `已撤销${entry.label}`);
    },
    'export-book'() {
      ctx.txt.openExport(currentBook(), undefined);
    },
  };

  return { actions, render, install };
}
