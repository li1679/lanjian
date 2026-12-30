import Sortable from 'sortablejs';
import { $, $$, esc } from '../core/dom';
import { icon, ib, toolMenu, cover, arrangeCovers, shelfTitle } from '../kit/ui';
import { onLongPress } from '../kit/long-press';
import { nextLibraryOrder, type Book, type Group } from '../data/schema';
import { motionEnabled } from '../kit/motion';
import type { ActionHandler, Ctx, PageModule } from '../core/context';

// 表单（ui/forms.ts）与书名搜索（features/search/search-ui.ts）由组装入口注入。
type ShelfHelpers = {
  bookForm(edit?: boolean): void;
  inputForm(title: string, label: string, action: string, value?: string): void;
  confirmSheet(title: string, message: string, action: string): void;
  searchBooks(): void;
};

const tabs = [
  ['edit', 'feather', '写作'],
  ['read', 'book-open', '阅读'],
  ['me', 'settings', '设置'],
] as const;

// 三个主页共享同一块底栏。切换时保留焦点和正在滑动的透镜，替换其上方的内容。
export function mountHome(ctx: Ctx, classes: string, content: string) {
  const { state, app } = ctx;
  const shellClass = 'app-shell home ' + classes;
  if (state.batch || state.folder !== null) {
    app.innerHTML = `<main class="${shellClass}">${content}</main>`;
    return;
  }
  let dock = app.querySelector<HTMLElement>('.shelf-dock:not(.in-group)');
  if (!dock) {
    app.innerHTML = `<main class="${shellClass}"><div class="shelf-dock">
      <nav class="bottom-nav" aria-label="主导航">
        <i class="nav-lens" aria-hidden="true"></i>
        ${tabs.map(([id, i, n]) => `<button data-action="tab:${id}">${icon(i)}<span>${n}</span></button>`).join('')}
      </nav>
    </div></main>`;
    dock = $('.shelf-dock', app);
  }
  const shell = dock.parentElement!;
  shell.className = shellClass;
  while (dock.previousElementSibling) dock.previousElementSibling.remove();
  dock.insertAdjacentHTML('beforebegin', content);
  const nav = $('.bottom-nav', dock);
  nav.style.setProperty('--tab-index', String(tabs.findIndex(([id]) => state.tab === id)));
  for (const button of nav.querySelectorAll('button')) {
    const active = button.dataset.action === 'tab:' + state.tab;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

const grip = (title: string) => `<span class="drag-handle" title="${title}" aria-label="${title}">${icon('grip-vertical')}</span>`;

function welcome(reading: boolean) {
  return `<div class="welcome">
    <img class="folio" src="/brand/folio.png" width="900" height="720" alt="">
    <div class="welcome-actions">
      ${reading ? '' : `<button class="primary" data-action="new-book">${icon('plus')}新建书籍</button>`}
      <button class="${reading ? 'primary' : 'secondary'}" data-action="welcome-import">${icon('file-input')}导入 TXT</button>
    </div>
  </div>`;
}

export function createShelfPage(ctx: Ctx, helpers: ShelfHelpers): PageModule {
  const state = ctx.state;
  let librarySort: Sortable | null = null;

  function folderItem(group: Group, count: number) {
    return `<div class="folder-item" data-library-key="folder:${group.id}">
      ${state.batch ? grip('拖动文件夹排序') : ''}
      <button class="folder-open" data-action="folder:${group.id}">
        <div class="cover folder-cover">
          <div class="paper-stack" aria-hidden="true"><i></i><i></i><i></i></div>
          <span>${icon('folders')}</span>
        </div>
        <div class="book-info"><div class="book-name">${shelfTitle(group.name)}</div><small>${count} 本书</small></div>
      </button>
      ${state.tab === 'edit' ? ib('ellipsis', '分组菜单', 'group-menu:' + group.id) : ''}
    </div>`;
  }

  function readingProgress(book: Book) {
    const saved = state.reading[book.id];
    if (!saved || !book.chapters.length) return null;
    const byId = saved.chapterId && book.chapters[saved.chapter]?.id !== saved.chapterId
      ? book.chapters.findIndex(chapter => chapter.id === saved.chapterId) : saved.chapter;
    const chapter = Math.min(book.chapters.length - 1, Math.max(0, byId >= 0 ? byId : saved.chapter));
    const percent = Math.min(100, Math.max(0, saved.percent ?? 0));
    return Math.round((chapter + percent / 100) / book.chapters.length * 100);
  }

  function bookItem(b: Book) {
    const selected = state.selected.has(b.id);
    const read = state.tab === 'read';
    const percent = read ? readingProgress(b) : null;
    const meter = percent === null ? '' : `<span class="book-progress" aria-label="已读 ${percent}%" style="--read:${percent}%">${percent}%</span>`;
    return `<button class="book ${selected ? 'selected-book' : ''}" data-action="book:${b.id}" data-book-id="${b.id}"
      data-library-key="book:${b.id}" aria-label="${esc(b.name)}" ${percent !== null ? `aria-description="已读 ${percent}%"` : ''} ${state.batch ? `aria-pressed="${selected}"` : ''}>
      ${state.batch ? `<span class="book-selection" aria-hidden="true">${icon(selected ? 'square-check' : 'square')}</span>${grip('拖动排序')}` : ''}
      ${cover(b)}
      <div class="book-info">
        <div class="book-name" title="${esc(b.name)}">${shelfTitle(b.name)}</div>
        ${read ? meter : `<small>${b.chapters.length} 章</small>`}
      </div>
    </button>`;
  }

  function lastOpened(list: Book[]) {
    if (state.batch) return;
    const reading = state.tab === 'read';
    const scope = state.folder === null ? state.books : list;
    if (!scope.length) return;
    const lastRead = (book: Book) => {
      const saved = state.reading[book.id];
      return saved ? saved.at ?? 0 : -1;
    };
    const book = reading
      ? scope.reduce((last, b) => lastRead(b) > lastRead(last) ? b : last)
      : scope.find(b => b.id === state.writing?.bookId);
    if (!book) return;
    const progress = state.reading[book.id];
    const id = reading ? progress?.chapterId : state.writing?.chapterId;
    const index = id && (!reading || !progress || book.chapters[progress.chapter]?.id !== id)
      ? book.chapters.findIndex(c => c.id === id) : progress?.chapter ?? -1;
    const chapter = book.chapters[index];
    if (!chapter || (!reading && !state.editing[chapter.id])) return;
    return { book, chapter, index };
  }

  function resume(active: ReturnType<typeof lastOpened>) {
    if (!active) return '';
    const { book, chapter, index } = active;
    if (state.tab === 'edit') {
      const chapterLabel = chapter.name ? `<small>· ${esc(chapter.name)}</small>` : '';
      return `<button class="resume writing-return" data-action="resume-edit:${book.id}:${index}" aria-label="继续写作：${esc(book.name)}，${esc(chapter.name)}">
        ${icon('pencil-line')}<span class="writing-volume">${shelfTitle(book.name)}${chapterLabel}</span><b>续写 ${icon('arrow-right')}</b>
      </button>`;
    }
    const progress = readingProgress(book) ?? 0;
    return `<button class="resume book book-feature" data-book-id="${book.id}" data-action="book:${book.id}" aria-label="继续阅读：${esc(book.name)}，${esc(chapter.name)}，已读 ${progress}%">
      ${cover(book)}
      <div class="resume-copy">
        <strong>${shelfTitle(book.name)}</strong>
        <small>${esc(chapter.name)}</small>
        <span class="book-progress" style="--read:${progress}%">${progress}%</span>
        <b>继续阅读 ${icon('arrow-right')}</b>
      </div>
    </button>`;
  }

  function libraryItems() {
    const items = [
      ...(state.folder === null ? state.groups.map(item => ({ key: 'folder:' + item.id, item, folder: true as const })) : []),
      ...state.books.filter(b => b.group === state.folder).map(item => ({ key: 'book:' + item.id, item, folder: false as const })),
    ];
    return items.sort((a, b) => {
      if (state.tab === 'read' && state.readSort === 'recent') {
        if (a.folder !== b.folder) return a.folder ? -1 : 1;
        if (!a.folder) return (state.reading[b.item.id]?.at ?? -1) - (state.reading[a.item.id]?.at ?? -1)
          || (a.item.libraryOrder ?? Infinity) - (b.item.libraryOrder ?? Infinity);
      }
      return (a.item.libraryOrder ?? Infinity) - (b.item.libraryOrder ?? Infinity);
    });
  }

  function enableLibrarySort() {
    if (!state.batch) return;
    librarySort = new Sortable($('.books'), {
      draggable: '[data-library-key]',
      handle: '.drag-handle',
      animation: motionEnabled() ? 150 : 0,
      forceFallback: true,
      fallbackTolerance: 5,
      ghostClass: 'drag-ghost',
      onEnd() {
        const items = new Map(libraryItems().map(entry => [entry.key, entry.item]));
        $$<HTMLElement>('.books > [data-library-key]').forEach((el, index) => {
          const item = items.get(el.dataset.libraryKey ?? '');
          if (item) item.libraryOrder = index;
        });
      },
    });
    ctx.onDispose(() => { librarySort?.destroy(); librarySort = null; });
  }

  function render() {
    arrangeCovers(state.books);
    const list = state.books.filter(b => b.group === state.folder);
    const group = state.groups.find(g => g.id === state.folder);
    const totals = new Map<number, number>();
    if (!group) for (const b of state.books) {
      if (b.group !== null) totals.set(b.group, (totals.get(b.group) ?? 0) + 1);
    }
    const allBooks = list.length > 0 && list.every(book => state.selected.has(book.id));
    const read = state.tab === 'read';
    const current = lastOpened(list);
    const items = libraryItems().filter(entry => !read || entry.folder || entry.item !== current?.book);
    const empty = !items.length && !current && !group && !state.batch;
    const title = group?.name || (read ? '书架' : empty ? '澜笺' : '书稿');
    const tools = empty ? '' : ib('search', '搜索', 'title-search');
    const add = read && !group ? ib('file-input', '导入 TXT', 'welcome-import') :
      !read ? ib('plus', '新建书籍', 'new-book') : '';
    const toolbar = state.batch ? '<button class="text-action" data-action="batch">完成</button>'
      : tools + ib('ellipsis', '书架菜单', 'home-menu') + (empty || !items.length && group && !current ? '' : add);
    const controls = state.batch ? `<div class="batch-footer">
      <button data-action="select-all">${icon(allBooks ? 'square-minus' : 'circle-check')}${allBooks ? '取消全选' : '全选'}</button>
      <button data-action="move">${icon('folder-input')}移至分组</button>
      <button data-action="delete-books">${icon('trash-2')}删除 (${state.selected.size})</button>
    </div>` : '';
    mountHome(ctx, `${group ? 'folder-page' : ''} ${state.batch ? 'library-managing' : ''}`, `
      <header class="topbar">
        ${group ? ib('chevron-left', '返回书架', 'folder:root') : ''}
        <div class="title"><h1>${state.batch ? `已选 ${state.selected.size} 本` : esc(title)}</h1></div>
        <div class="actions">${toolbar}</div>
      </header>
      <section class="page-body ${empty ? 'first-use' : ''}">
        ${resume(current)}
        <div data-count="${list.length}" class="books ${state.view === 'list' ? 'list' : ''} ${state.batch ? 'managing' : ''}">
          ${empty ? welcome(read) : group && !items.length && !state.batch && !current
            ? (read ? '<div class="empty">暂无书籍</div>' : `<button class="empty-book" data-action="new-book">${icon('plus')}新建书籍</button>`)
            : items.map(({ item, folder }) =>
            folder ? folderItem(item, totals.get(item.id) ?? 0) : bookItem(item)).join('')}
        </div>
      </section>
      ${controls}`);
    enableLibrarySort();
  }

  // 单选保持列表节点、拖动实例和焦点不变；全选一次性同步当前分组。
  function syncSelection(bookId?: number) {
    const selector = bookId === undefined ? '.book' : `.book[data-book-id="${bookId}"]`;
    for (const node of $$<HTMLButtonElement>(selector, ctx.app)) {
      const selected = state.selected.has(Number(node.dataset.bookId));
      node.classList.toggle('selected-book', selected);
      node.setAttribute('aria-pressed', String(selected));
      $('.book-selection', node).innerHTML = icon(selected ? 'square-check' : 'square');
    }
    const all = state.selected.size > 0 && state.selected.size === Number($('.books').dataset.count);
    $('.library-managing .title h1').textContent = `已选 ${state.selected.size} 本`;
    $('[data-action="select-all"]').innerHTML = icon(all ? 'square-minus' : 'circle-check') + (all ? '取消全选' : '全选');
    $('[data-action="delete-books"]').innerHTML = icon('trash-2') + `删除 (${state.selected.size})`;
  }

  function install() {
    onLongPress(ctx.app, '.home:not(.library-managing) .book[data-book-id]', target => {
      if (state.tab !== 'edit') return;
      const id = Number(target.dataset.bookId);
      state.batch = true;
      state.selected.clear();
      state.selected.add(id);
      ctx.render();
    });
  }

  const actions: Record<string, ActionHandler> = {
    tab(arg) {
      if (state.tab === arg && state.page === 'home' && !state.batch && state.folder === null) {
        window.scrollTo({ top: 0, behavior: motionEnabled() ? 'smooth' : 'auto' });
        return;
      }
      state.tab = arg === 'read' || arg === 'me' ? arg : 'edit';
      state.page = 'home';
      state.folder = null;
      state.batch = false;
      ctx.render();
    },
    home() {
      state.page = 'home';
      state.readerControls = false;
      ctx.closeSheet();
      return ctx.render('book');
    },
    view(arg) {
      state.view = arg === 'list' ? 'list' : 'grid';
      ctx.closeSheet();
      ctx.render();
    },
    folder(arg) {
      if (state.batch) {
        ctx.tips.show('finish-managing', '先点“完成”退出管理');
        return;
      }
      state.selected.clear();
      state.folder = arg === 'root' ? null : Number(arg);
      ctx.render();
    },
    book(arg) {
      const id = Number(arg);
      if (state.batch) {
        state.selected.has(id)
          ? state.selected.delete(id)
          : state.selected.add(id);
        syncSelection(id);
        return;
      }
      state.chapterBatch = false;
      state.selectedChapters.clear();
      state.book = id;
      const progress = state.reading[id];
      const target = state.books.find(b => b.id === id);
      const savedIndex = progress?.chapterId && target ? target.chapters.findIndex(c => c.id === progress.chapterId) : progress?.chapter ?? 0;
      state.chapter = state.tab === 'read' ? Math.max(0, savedIndex) : 0;
      state.page = state.tab === 'read' ? 'reader' : 'chapters';
      state.readerControls = false;
      return ctx.render('book');
    },
    'resume-edit'(id, index) {
      const book = state.books.find(b => b.id === Number(id));
      if (!book?.chapters[Number(index)]) return;
      state.book = book.id;
      state.folder = book.group;
      state.chapter = Number(index);
      state.chapterBatch = false;
      state.selectedChapters.clear();
      state.page = 'editor';
      return ctx.render('chapter');
    },
    'welcome-import'() { ctx.txt.openImport(); },
    'home-menu'() {
      const viewItem =
        state.view === 'grid'
          ? ['list', '列表视图', 'view:list']
          : ['layout-grid', '封面视图', 'view:grid'];
      ctx.openSheet(
        '书架',
        toolMenu(
          state.tab === 'read'
            ? [
                ...(state.folder === null ? [['file-input', '导入 TXT', 'import']] : []),
                ['arrow-up-down', state.readSort === 'recent' ? '按手动顺序排序' : '按最近阅读排序', 'read-sort:' + (state.readSort === 'recent' ? 'manual' : 'recent')],
                viewItem,
              ]
            : [
                ['book-plus', '新建书籍', 'new-book'],
                ...(state.folder === null ? [
                  ['file-input', '导入 TXT', 'import'],
                  ['folder-plus', '新建分组', 'new-group'],
                ] : []),
                ['square-check-big', '管理作品', 'batch'],
                viewItem,
              ],
        ),
      );
    },
    'new-book'() { helpers.bookForm(false); },
    'edit-book'() { helpers.bookForm(true); },
    'choose-cover'() {
      $<HTMLInputElement>('#cover-file').click();
    },
    'read-sort'(arg) {
      state.readSort = arg === 'recent' ? 'recent' : 'manual';
      ctx.closeSheet();
      ctx.render();
    },
    'new-group'() {
      helpers.inputForm('新建分组', '分组名称', 'group');
    },
    'group-menu'(arg) {
      state.activeGroup = Number(arg);
      const g = state.groups.find((item) => item.id === state.activeGroup);
      if (!g) return;
      ctx.openSheet(
        g.name,
        `<button class="row" data-action="rename-group"><span>重命名分组</span>${icon('pencil')}</button><button class="row" data-action="delete-group"><span>删除分组</span>${icon('trash-2')}</button>`,
      );
    },
    'rename-group'() {
      const g = state.groups.find((item) => item.id === state.activeGroup);
      if (!g) return;
      helpers.inputForm('重命名分组', '分组名称', 'rename-group', g.name);
    },
    'delete-group'() {
      helpers.confirmSheet('删除分组', '删除分组后，组内书籍会移回书架。', 'confirm-group');
    },
    'confirm-group'() {
      const affected = state.books.filter(b => b.group === state.activeGroup);
      let nextOrder = nextLibraryOrder(state, null);
      for (const book of affected) {
        book.group = null;
        book.libraryOrder = nextOrder++;
      }
      state.groups = state.groups.filter((g) => g.id !== state.activeGroup);
      state.folder = null;
      ctx.closeSheet();
      ctx.render();
    },
    batch() {
      state.batch = !state.batch;
      state.selected.clear();
      ctx.closeSheet();
      ctx.render();
    },
    'select-all'() {
      const ids = state.books
        .filter((b) => b.group === state.folder)
        .map((b) => b.id);
      const all = ids.every((id) => state.selected.has(id));
      ids.forEach((id) =>
        all ? state.selected.delete(id) : state.selected.add(id),
      );
      syncSelection();
    },
    move() {
      if (!state.selected.size) {
        ctx.tips.show('select-books', '先选择书籍');
        return;
      }
      ctx.openSheet(
        '移至分组',
        `<button class="row" data-action="move-to:root"><span>书架</span>${icon('chevron-right')}</button>` +
          state.groups
            .map(
              (g) =>
                `<button class="row" data-action="move-to:${g.id}"><span>${esc(g.name)}</span>${icon('chevron-right')}</button>`,
            )
            .join(''),
      );
    },
    'move-to'(arg) {
      const target = arg === 'root' ? null : Number(arg);
      let order = nextLibraryOrder(state, target);
      state.books.forEach((b) => {
        if (state.selected.has(b.id)) {
          b.group = target;
          b.libraryOrder = order++;
        }
      });
      state.batch = false;
      state.selected.clear();
      ctx.closeSheet();
      ctx.render();
    },
    'delete-books'() {
      if (!state.selected.size) {
        ctx.tips.show('select-books', '先选择书籍');
        return;
      }
      helpers.confirmSheet(
        '删除书籍',
        `删除选中的 ${state.selected.size} 本书？删除后 5 秒内可以撤销。`,
        'confirm-books',
      );
    },
    'confirm-books'() {
      const removed = state.books.map((b, index) => ({ b, index })).filter(({ b }) => state.selected.has(b.id));
      const positions = new Map(removed.map(({ b }) => [b.id, {
        reading: state.reading[b.id],
        editing: Object.fromEntries(b.chapters.filter(c => state.editing[c.id]).map(c => [c.id, state.editing[c.id]])),
      }]));
      state.books = state.books.filter((b) => !state.selected.has(b.id));
      for (const { b } of removed) {
        delete state.reading[b.id];
        for (const c of b.chapters) delete state.editing[c.id];
      }
      state.selected.clear();
      state.batch = false;
      ctx.closeSheet();
      ctx.render();
      const n = removed.length;
      ctx.toast(n === 1 ? `已删除《${removed[0].b.name}》` : `已删除 ${n} 本书`, { label: '撤销', run: () => {
        const current = new Set(state.books.map(b => b.id));
        for (const { b, index } of removed) {
          if (current.has(b.id)) continue;
          state.books.splice(Math.min(index, state.books.length), 0, b);
          const saved = positions.get(b.id);
          if (saved?.reading) state.reading[b.id] = saved.reading;
          for (const [id, position] of Object.entries(saved?.editing ?? {})) state.editing[id] = position;
        }
        ctx.render();
      } });
    },
    'title-search'() { helpers.searchBooks(); },
    'found-book'(arg) {
      ctx.closeSheet();
      const found = state.books.find((b) => b.id === Number(arg));
      if (!found) return;
      state.folder = found.group;
      return ctx.action('book:' + arg);
    },
    'import'() { ctx.txt.openImport(); },
    backup() { ctx.backup.backup(); },
  };

  return { actions, render, install };
}
