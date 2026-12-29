import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Row } from './schema';

export type { Row } from './schema';
export interface Storage {
  /** Full DB only for raw rescue, or fetch a bounded selection of keys. */
  read(ids?: string[]): Promise<Map<string, string>>;
  catalog(): Promise<Map<string, string>>;
  commit(upserts: Iterable<Row>, deletes: string[]): Promise<void>;
  replace(rows: Iterable<Row>): Promise<void>;
  canRevert: boolean;
  revert(): Promise<void>;
}

// Native commits span multiple acknowledged bridge messages but one SQLite
// transaction. Neither a giant chapter nor a book becomes one PluginCall.
type Part = Row & { part: number };
type Page = { rows: Part[]; more: boolean };
type Command =
  | { op: 'open' | 'abort' | 'finish' | 'revert' }
  | { op: 'begin'; replace: boolean }
  | { op: 'write'; rows: Part[]; deletes: string[] }
  | { op: 'read'; catalog: boolean; ids?: string[]; after?: [string, number] };

const library = registerPlugin<{ transact<T = void>(options: Command): Promise<T> }>('LanjianLibrary');
const PIECE = 32 * 1024;
const MESSAGE = 64 * 1024;

export function* writePages(upserts: Iterable<Row>, deletes: string[]) {
  for (let i = 0; i < deletes.length; i += 256) {
    yield { rows: [], deletes: deletes.slice(i, i + 256) };
  }
  let rows: Part[] = [], size = 0;
  for (const { id, value } of upserts) {
    let pos = 0, part = 0;
    do {
      let end = Math.min(value.length, pos + PIECE);
      const last = value.charCodeAt(end - 1);
      if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--;
      const chunk = value.slice(pos, end);
      const cost = id.length + chunk.length + 48;
      if (rows.length && size + cost > MESSAGE) {
        yield { rows, deletes: [] };
        rows = [];
        size = 0;
      }
      rows.push({ id, part: part++, value: chunk });
      size += cost;
      pos = end;
    } while (pos < value.length);
  }
  if (rows.length) yield { rows, deletes: [] };
}

async function nativeStorage(): Promise<Storage> {
  const { canRevert } = await library.transact<{ canRevert: boolean }>({ op: 'open' });
  async function read(catalog: boolean, ids?: string[]) {
    const result = new Map<string, string>();
    if (ids && !ids.length) return result;
    let after: [string, number] | undefined;
    let parts: string[] = [];
    let key: string | undefined;
    for (;;) {
      const page: Page = await library.transact<Page>({ op: 'read', catalog, ids, after });
      for (const row of page.rows) {
        if (key !== row.id) {
          if (key !== undefined) result.set(key, parts.join(''));
          key = row.id;
          parts = [];
        }
        if (row.part !== parts.length) throw new Error('书库数据分片不完整：' + row.id);
        parts.push(row.value);
      }
      if (!page.more) break;
      const end = page.rows.at(-1)!;
      after = [end.id, end.part];
    }
    if (key !== undefined) result.set(key, parts.join(''));
    return result;
  }
  async function write(rows: Iterable<Row>, deletes: string[], replace: boolean) {
    await library.transact({ op: 'begin', replace });
    try {
      for (const page of writePages(rows, deletes)) await library.transact({ op: 'write', ...page });
      await library.transact({ op: 'finish' });
    } catch (error) {
      await library.transact({ op: 'abort' }).catch(reason => console.error('回滚失败', reason));
      throw error;
    }
  }
  return {
    canRevert,
    read: ids => read(false, ids),
    catalog: () => read(true),
    commit: (rows, deletes) => write(rows, deletes, false),
    replace: rows => write(rows, [], true),
    revert: () => library.transact({ op: 'revert' }),
  };
}

// Browser preview has two disjoint key ranges. Swapping the active prefix
// is atomic. No deep clone of the old library is needed for the recovery point.
async function previewStorage(): Promise<Storage> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('local-editing-preview', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('数据库升级被其他页面阻挡，请关闭其他预览页'));
  });
  const run = (mode: IDBTransactionMode, work: (store: IDBObjectStore) => void) =>
    new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', mode);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('本地事务未提交'));
      tx.onerror = () => reject(tx.error);
      try { work(tx.objectStore('records')); }
      catch (error) { tx.abort(); reject(error); }
    });
  let prefix = '', canRevert = false;
  await run('readonly', store => {
    const key = store.get('!active');
    key.onsuccess = () => {
      canRevert = !!key.result;
      if (canRevert) prefix = key.result.value;
    };
  });
  const range = (slot: string) => IDBKeyRange.bound(slot + 'a', slot + '~', false, true);
  // Queue the next small batch while the transaction is active in the
  // preceding request's success handler. Returning to the event loop between
  // groups leaves time for frames without weakening all-or-nothing commits.
  function putRows(store: IDBObjectStore, slot: string, rows: Iterable<Row>) {
    const source = rows[Symbol.iterator]();
    function enqueue() {
      let size = 0;
      for (let count = 1; ; count++) {
        const row = source.next();
        if (row.done) return;
        const { id, value } = row.value;
        const request = store.put({ id: slot + id, value });
        size += value.length;
        if (count >= 128 || size >= 256 * 1024) {
          request.onsuccess = enqueue;
          return;
        }
      }
    }
    enqueue();
  }
  async function read(catalog: boolean, ids?: string[]) {
    const rows = new Map<string, string>();
    const slot = prefix;
    await run('readonly', store => {
      if (ids) {
        for (const id of ids) {
          const request = store.get(slot + id);
          request.onsuccess = () => { if (request.result) rows.set(id, request.result.value); };
        }
        return;
      }
      // Do not deserialize even one body during normal startup.
      const ranges = catalog ? [
        IDBKeyRange.bound(slot + 'a', slot + 'chapter:', false, true),
        IDBKeyRange.bound(slot + 'cover;', slot + '~', false, true),
      ] : [range(slot)];
      for (const keys of ranges) {
        const request = store.getAll(keys);
        request.onsuccess = () => {
          for (const { id, value } of request.result as Row[]) rows.set(id.slice(slot.length), value);
        };
      }
    });
    return rows;
  }
  async function swap(rows?: Iterable<Row>) {
    const next = prefix ? '' : '~';
    await run('readwrite', store => {
      if (rows) {
        store.delete(range(next));
        putRows(store, next, rows);
      }
      store.put({ id: '!active', value: next });
    });
    prefix = next;
  }
  return {
    read: ids => read(false, ids),
    catalog: () => read(true),
    commit: (upserts, deletes) => run('readwrite', store => {
      for (const id of deletes) store.delete(prefix + id);
      putRows(store, prefix, upserts);
    }),
    canRevert,
    replace: swap,
    revert: () => swap(),
  };
}

let opening: Promise<Storage> | undefined;
export function openStorage(): Promise<Storage> {
  opening ??= (Capacitor.isNativePlatform() ? nativeStorage() : previewStorage())
    .catch(error => { opening = undefined; throw error; });
  return opening;
}
