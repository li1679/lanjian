import { fileDigest } from '../../engine';
import { chaptersForExport } from '../../data/content';
import { coverFor } from '../../data/cover';
import { validateLibrary, BACKUP_FIELDS, clone, type Library } from '../../data/schema';
// 数据结构（类型、校验、快照、备份字段表）唯一定义在 app/data/schema.ts，这里只保留备份文件格式的编解码。
export { clone, validateLibrary, snapshotLibrary, type Library } from '../../data/schema';

function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function requireValue(condition: unknown, message: string): asserts condition { if (!condition) throw new Error('备份无效：' + message); }
const BACKUP_LIMIT = 256 * 1024 * 1024;
const encoder = new TextEncoder();

function* spans(text: string) {
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + 32768);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
    yield text.slice(start, end);
    start = end;
  }
}

function digest(text: string) {
  const hash = fileDigest();
  for (const part of spans(text)) hash.update(encoder.encode(part));
  return hash.finish();
}

const escaped = (text: string) => JSON.stringify(text).slice(1, -1);

// Serialize chapter bodies as JSON string fragments. Even a single oversized
// chapter stays paged and the old recovery slot is never opened.
async function* payloadOf(data: Library) {
  yield '{"books":[';
  let firstBook = true;
  for (const book of data.books) {
    if (!firstBook) yield ',';
    firstBook = false;
    const { chapters, ...bookHeader } = book;
    yield JSON.stringify({ ...bookHeader, image: await coverFor(book) }).slice(0, -1) + ',"chapters":[';
    let firstChapter = true;
    for await (const chapter of chaptersForExport(chapters)) {
      if (!firstChapter) yield ',';
      firstChapter = false;
      const { id, name, sourceHeading, body } = chapter;
      yield JSON.stringify({ id, name, sourceHeading }).slice(0, -1) + ',"body":"';
      if (typeof body === 'string') {
        for (const chunk of spans(body)) yield escaped(chunk);
      } else {
        for await (const chunk of body) yield escaped(chunk);
      }
      yield '"}';
    }
    yield ']}';
  }
  yield ']';
  for (const key of BACKUP_FIELDS) {
    if (key !== 'books') yield ',"' + key + '":' + JSON.stringify(data[key]);
  }
  yield '}';
}

/** Caller holds the modal operation lock, preventing edits while it streams. */
export async function* streamBackup(state: Library) {
  const data = Object.fromEntries(BACKUP_FIELDS.map(key => [key, state[key]]));
  validateLibrary(data);
  const hash = fileDigest();
  let written = 0;
  function emit(part: string) {
    written += encoder.encode(part).length;
    if (written > BACKUP_LIMIT) throw new Error('备份超过 256MiB 上限。');
    return part;
  }
  yield emit(JSON.stringify({ format: 'local-editing-backup', version: 2, created: new Date().toISOString() }).slice(0, -1) + ',"payload":"');
  let pending = '';
  for await (const part of payloadOf(data)) {
    for (const fragment of spans(part)) {
      pending += fragment;
      if (pending.length >= 32768) {
        hash.update(encoder.encode(pending));
        yield emit(escaped(pending));
        pending = '';
      }
    }
  }
  hash.update(encoder.encode(pending));
  yield emit(escaped(pending) + '","sha256":"' + hash.finish() + '"}');
}

export async function encodeBackup(state: Library) {
  const snapshot = Object.fromEntries(BACKUP_FIELDS.map(key => [key, clone(state[key])]));
  validateLibrary(snapshot);
  const parts = [];
  for await (const part of streamBackup(snapshot)) parts.push(part);
  return parts.join('');
}

export async function decodeBackup(text: string): Promise<{ data: Library; created: string }> {
  let size = 0;
  for (const part of spans(text)) {
    size += encoder.encode(part).length;
    requireValue(size <= BACKUP_LIMIT, '备份超过当前 256MiB 上限');
  }
  const backup = JSON.parse(text);
  requireValue(object(backup) && backup.format === 'local-editing-backup' && (backup.version === 1 || backup.version === 2) && typeof backup.payload === 'string', '不是支持的完整备份文件');
  requireValue(digest(backup.payload) === backup.sha256, '内容校验失败，文件可能已损坏');
  const data = JSON.parse(backup.payload);
  // 版本 1 的备份里可能有恢复记录和恢复点；导入时去掉这两项。
  if (backup.version === 1) { delete data.recovery; delete data.restorePoint; }
  validateLibrary(data);
  return { data, created: String(backup.created) };
}
