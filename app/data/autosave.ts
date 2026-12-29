import { openStorage, type Row } from './storage';
import {
  emptyLibrary, DEFAULT_SESSION, SCHEMA_VERSION, libraryRows, toRows, fromRows, migrateRows, normalizeLibrary,
  rowId, bookRowValue, chapterRows, blockCount, coverRowValue, SESSION_KEYS, FIELD_ROWS, deferredCover,
  type Library, type Chapter, type Book,
} from './schema';
import { bindChapter, chapterChanged, chapterSaved, chapterSummary, knownWords, rememberWords } from './chapter-info';
import { loadWindow } from './content';

const fields: readonly string[] = FIELD_ROWS;
type LibraryState = { books: Book[]; [key: string]: unknown };
const replacers = new WeakMap<object, (value: Library | null) => Promise<void>>();
const savers = new WeakMap<object, () => Promise<void>>();
const recoverable = new WeakSet<object>();
export function canRevert(state: object) { return recoverable.has(state); }
export function replaceLibrary(state: object, value: Library | null) { return replacers.get(state)?.(value) ?? Promise.reject(new Error('本地存储尚未初始化')); }
export function saveNow(state: object) { return savers.get(state)?.() ?? Promise.reject(new Error('本地存储尚未初始化')); }

function changes() {
  return { fields: new Set<string>(), books: new Set<number>(), chapters: new Map<string, number>(), order: false };
}

async function loadLibrary() {
  const storage = await openStorage();
  let rows = await storage.catalog();
  if (!rows.size) {
    const fresh = toRows(emptyLibrary(), DEFAULT_SESSION);
    await storage.commit(fresh, []);
    rows = new Map(fresh.map(row => [row.id, row.value]));
  } else {
    const schema = rows.get('schema');
    const version = Number(schema);
    if (Number.isInteger(version) && version >= 1 && version < SCHEMA_VERSION) {
      const { upserts, deletes } = migrateRows(await storage.read());
      await storage.commit(upserts, deletes);
      rows = await storage.catalog();
    } else if (version > SCHEMA_VERSION) {
      throw new Error('数据库版本比当前应用新，请更新澜笺后再打开；本机数据未被修改。');
    } else if (schema !== String(SCHEMA_VERSION)) {
      throw new Error('不支持的数据库版本，未覆盖原数据');
    }
  }
  const { library, session } = fromRows(rows, true);
  const active = library.books.find(book => book.id === session.book);
  if (active && (session.page === 'reader' || session.page === 'editor')) {
    await loadWindow(active.chapters, session.chapter, session.page === 'reader' ? 2 : 0);
  }
  return { storage, library, session };
}

export async function persistState<T extends LibraryState>(initial: T): Promise<T> {
  const badge = document.createElement('button');
  badge.className = 'save-status';
  badge.setAttribute('aria-live', 'polite');
  document.body.append(badge);
  const report = (status: 'dirty' | 'saving' | 'saved' | 'failed', message: string) => {
    badge.hidden = status !== 'failed';
    badge.textContent = message;
    badge.dataset.failed = String(!badge.hidden);
    document.dispatchEvent(new CustomEvent('lanjian:save-state', { detail: status }));
  };
  report('saving', '正在读取');
  const { storage, library, session } = await loadLibrary();
  Object.assign(initial, library, session);

  // These maps point at raw chapters. Their membership changes only after commit.
  const index = (book: Book) => new Map(book.chapters.map(c => [c.id, c]));
  const books = new Map(library.books.map(book => [book.id, index(book)]));
  const covers = new Map(library.books.map(book => [book.id, book[deferredCover] || book.image]));
  const chunks = new Map<string, number>();
  for (const book of library.books) for (const chapter of book.chapters) {
    const n = blockCount(chapterSummary(chapter).units);
    if (n) chunks.set(chapter.id, n);
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let dirty = false, replacing = false, scheduled = false;
  let pending = changes();

  function schedule() {
    if (!dirty || !badge.hidden) report('dirty', '待保存');
    dirty = true;
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!dirty || replacing) return;
      clearTimeout(timer);
      timer = setTimeout(backgroundSave, 350);
      deadline ??= setTimeout(backgroundSave, 2000);
    });
  }
  function mark(kind: 'field' | 'book' | 'order', value?: string | number) {
    if (kind === 'field') pending.fields.add(String(value));
    else if (kind === 'book') pending.books.add(Number(value));
    else pending.order = true;
    schedule();
  }
  function markChapter(chapter: Chapter, bookId: number) {
    chapterChanged(chapter);
    pending.chapters.set(chapter.id, bookId);
    schedule();
  }

  async function commit(batch: ReturnType<typeof changes>) {
    const rows: Row[] = [];
    const deletes = new Set<string>();
    const removed = new Set<number>();
    const reindexed = new Map<number, Map<string, Chapter>>();
    const images = new Map<number, string | undefined>();
    const forgotten = new Set<Chapter>();
    const writes = new Map<string, { chapter: Chapter; snapshot: Chapter }>();
    const drop = (chapter: Chapter) => {
      deletes.add(rowId.summary(chapter.id));
      deletes.add(rowId.chapter(chapter.id));
      forgotten.add(chapter);
    };
    const write = (chapter: Chapter) => {
      // Capture strings by reference now. A later keystroke belongs to the next
      // transaction, even when a long export/import is yielding between messages.
      const snapshot = { ...chapter };
      const words = knownWords(chapter);
      if (words !== undefined) rememberWords(snapshot, words);
      writes.set(chapter.id, { chapter, snapshot });
    };
    for (const field of batch.fields) {
      const value = field === 'session' ? Object.fromEntries(SESSION_KEYS.map(k => [k, initial[k]])) : initial[field];
      if (value === undefined) deletes.add(field);
      else rows.push({ id: field, value: JSON.stringify(value) });
    }
    if (batch.order) {
      const ids = new Set(initial.books.map(b => b.id));
      rows.push({ id: 'book-order', value: JSON.stringify([...ids]) });
      for (const [id, old] of books) if (!ids.has(id)) {
        removed.add(id);
        deletes.add(rowId.book(id));
        deletes.add(rowId.cover(id));
        for (const chapter of old.values()) drop(chapter);
      }
    }
    if (batch.order || batch.books.size) for (const book of initial.books) {
      const before = books.get(book.id);
      if (before && !batch.books.has(book.id)) continue;
      for (const chapter of book.chapters) chapter.id ??= crypto.randomUUID();
      const now = index(book);
      reindexed.set(book.id, now);
      rows.push({ id: rowId.book(book.id), value: bookRowValue(book) });
      if (before) for (const [id, item] of before) if (!now.has(id)) drop(item);
      for (const c of book.chapters) if (before?.get(c.id) !== c) write(c);
      if ((!book[deferredCover] || !before) && covers.get(book.id) !== book.image) {
        images.set(book.id, book.image);
        if (book.image) rows.push({ id: rowId.cover(book.id), value: coverRowValue(book.image) });
        else deletes.add(rowId.cover(book.id));
      }
    }
    for (const [id, bookId] of batch.chapters) {
      if (removed.has(bookId)) continue;
      const c = (reindexed.get(bookId) ?? books.get(bookId))?.get(id);
      if (c && !writes.has(id)) write(c);
    }
    function trimBlocks(id: string, keep: number) {
      for (let i = keep; i < (chunks.get(id) ?? 0); i++) deletes.add(rowId.block(id, i));
    }
    for (const chapter of forgotten) trimBlocks(chapter.id, 0);
    for (const { snapshot } of writes.values()) trimBlocks(snapshot.id, blockCount(snapshot.body.length));
    function* serialize() {
      yield* rows;
      for (const { snapshot } of writes.values()) yield* chapterRows(snapshot);
    }
    if (rows.length || deletes.size || writes.size) await storage.commit(serialize(), [...deletes]);
    for (const id of removed) { books.delete(id); covers.delete(id); }
    for (const [id, list] of reindexed) books.set(id, list);
    for (const [id, image] of images) covers.set(id, image);
    for (const chapter of forgotten) { chunks.delete(chapter.id); chapterChanged(chapter); }
    for (const [id, { chapter, snapshot }] of writes) {
      const n = blockCount(snapshot.body.length);
      if (n) chunks.set(id, n); else chunks.delete(id);
      if (!pending.chapters.has(id)) chapterSaved(chapter, chapterSummary(snapshot).words);
    }
  }

  function flush(): Promise<void> {
    clearTimeout(timer); clearTimeout(deadline); deadline = undefined;
    if (running) return running;
    if (!dirty) return Promise.resolve();
    running = (async () => {
      while (dirty) {
        dirty = false;
        const batch = pending;
        pending = changes();
        report('saving', '正在保存');
        try {
          await commit(batch);
        } catch (error) {
          for (const field of batch.fields) pending.fields.add(field);
          for (const id of batch.books) pending.books.add(id);
          for (const [id, book] of batch.chapters) if (!pending.chapters.has(id)) pending.chapters.set(id, book);
          pending.order ||= batch.order;
          dirty = true;
          report('failed', '保存失败 · 点击重试');
          badge.title = String(error);
          throw error;
        }
      }
      report('saved', '已保存');
    })().finally(() => { running = undefined; });
    return running;
  }
  function backgroundSave() { void flush().catch(error => console.error('自动保存未完成，等待重试', error)); }

  const proxyTargets = new WeakMap<object, object>();
  const cache = new WeakMap<object, Map<string, object>>();
  const unwrap = (value: any) => proxyTargets.get(value) ?? value;
  // 护栏（E-02、D-43）：数组里的代理对象拆回原始对象，保证原始数据里不混进代理。
  const unwrapArray = (value: any) => (Array.isArray(value) ? value.map(unwrap) : unwrap(value));
  type Owner = { kind: 'field' | 'book' | 'chapters' | 'chapter' | 'order'; id?: string | number; bookId?: number; chapter?: Chapter };
  const wrap = (input: any, owner: Owner): any => {
    const value = unwrap(input);
    if (!value || typeof value !== 'object' || value instanceof Set) return value;
    let variants = cache.get(value); if (!variants) { variants = new Map(); cache.set(value, variants); }
    const key = owner.kind + ':' + owner.id + ':' + owner.bookId;
    if (variants.has(key)) return variants.get(key);
    const proxy = new Proxy(value, {
      get: (target, property) => {
        const child = Reflect.get(target, property);
        if (owner.kind === 'order' && Array.isArray(target) && child && typeof child === 'object') {
          const chapter = child as Book;
          return wrap(child, { kind: 'book', id: chapter.id });
        }
        if (owner.kind === 'book' && property === 'chapters') return wrap(child, { kind: 'chapters', id: owner.id });
        if (owner.kind === 'chapters' && Array.isArray(target) && child && typeof child === 'object') {
          const chapter = child as Chapter;
          chapter.id ??= crypto.randomUUID();
          return wrap(chapter, { kind: 'chapter', id: chapter.id, chapter, bookId: Number(owner.id) });
        }
        return wrap(child, owner);
      },
      set: (target, property, next) => {
        if (replacing) throw new Error('正在恢复书库，请等待完成');
        const rawNext = unwrapArray(next);
        const wasDeferred = owner.kind === 'book' && property === 'image' && target[deferredCover];
        if (wasDeferred) delete target[deferredCover];
        const previous = Reflect.get(target, property); const result = Reflect.set(target, property, rawNext);
        if (result && (wasDeferred || unwrap(previous) !== rawNext)) {
          if (owner.kind === 'order') mark('order');
          else if (owner.kind === 'chapters') mark('book', owner.id);
          else if (owner.kind === 'chapter') markChapter(owner.chapter!, owner.bookId!);
          else mark(owner.kind, owner.id);
        }
        return result;
      },
      deleteProperty: (target, property) => {
        if (replacing) throw new Error('正在恢复书库，请等待完成');
        const result = Reflect.deleteProperty(target, property);
        if (result) {
          if (owner.kind === 'order') mark('order');
          else if (owner.kind === 'chapters') mark('book', owner.id);
          else if (owner.kind === 'chapter') markChapter(owner.chapter!, owner.bookId!);
          else mark(owner.kind, owner.id);
        }
        return result;
      },
    });
    if (owner.chapter === value) bindChapter(proxy, value);
    proxyTargets.set(proxy, value); variants.set(key, proxy); return proxy;
  };
  const state = new Proxy(initial, {
    get: (target, key) => { const value = Reflect.get(target, key); return key === 'books' ? wrap(value, { kind: 'order' }) : fields.includes(String(key)) ? wrap(value, { kind: 'field', id: String(key) }) : value; },
    set: (target, key, value) => {
      if (replacing) throw new Error('正在恢复书库，请等待完成');
      const rawValue = unwrapArray(value);
      const previous = Reflect.get(target, key);
      const result = Reflect.set(target, key, rawValue);
      if (result && unwrap(previous) !== rawValue) {
        if (key === 'books') mark('order');
        else if (fields.includes(String(key))) mark('field', String(key));
        else if ((SESSION_KEYS as readonly string[]).includes(String(key))) mark('field', 'session');
      }
      return result;
    },
    deleteProperty: (target, key) => {
      if (replacing) throw new Error('正在恢复书库，请等待完成');
      if (key === 'books') throw new Error('书库不能为空，请使用空数组清空书库');
      const existed = Object.prototype.hasOwnProperty.call(target, key);
      const result = Reflect.deleteProperty(target, key);
      if (result && existed && fields.includes(String(key))) mark('field', String(key));
      return result;
    },
  });

  savers.set(state, flush);
  if (storage.canRevert) recoverable.add(state);
  replacers.set(state, async value => {
    if (replacing) throw new Error('正在恢复书库，请等待完成');
    replacing = true;
    try {
      await flush();
      // The caller reloads immediately. Do not build another copy of the old
      // library: both adapters perform the swap within their own transaction.
      if (value) await storage.replace(libraryRows(normalizeLibrary(value)));
      else await storage.revert();
    } catch (error) {
      replacing = false;
      throw error;
    }
  });
  badge.onclick = backgroundSave;
  document.addEventListener('visibilitychange', () => { if (document.hidden) queueMicrotask(backgroundSave); });
  document.addEventListener('click', backgroundSave);
  window.addEventListener('pagehide', backgroundSave);
  window.addEventListener('beforeunload', event => { if (dirty || running) { event.preventDefault(); event.returnValue = ''; } });
  report('saved', '已保存');
  return state;
}
