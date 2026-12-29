import { rowId, blockCount, type Chapter } from './schema';
import { targetOf, chapterSummary, isLoaded, hydrate } from './chapter-info';
import { openStorage } from './storage';

export function* chapterBatches(chapters: Chapter[]) {
  let batch: Chapter[] = [], units = 0;
  for (const chapter of chapters) {
    const c = targetOf(chapter);
    const size = chapterSummary(c).units;
    if (batch.length && (units + size > 180_000 || batch.length >= 96)) {
      yield batch;
      batch = [];
      units = 0;
    }
    batch.push(c);
    units += size;
  }
  if (batch.length) yield batch;
}

async function* readBlocks(id: string, units: number) {
  const storage = await openStorage();
  const blocks = blockCount(units);
  let read = 0;
  for (let i = 0; i < blocks; i++) {
    const key = rowId.block(id, i);
    const encoded = (await storage.read([key])).get(key);
    if (encoded === undefined) throw new Error('章节正文分块缺失：' + id);
    const value = JSON.parse(encoded);
    if (typeof value !== 'string') throw new Error('章节正文分块损坏：' + id);
    read += value.length;
    yield value;
  }
  if (read !== units) throw new Error('章节正文长度不符：' + id);
}

type StreamedChapter = Omit<Chapter, 'body'> & { body: AsyncIterable<string>; units: number };

/** A cold export reads a bounded group of ordinary chapters at once. A long
 * single chapter is never rebuilt in memory just to stream it to a file. */
export async function* chaptersForExport(chapters: Chapter[]): AsyncGenerator<Chapter | StreamedChapter> {
  for (const batch of chapterBatches(chapters)) {
    const ids = batch.filter(c => !isLoaded(c)).map(c => rowId.chapter(c.id));
    const rows = ids.length ? await (await openStorage()).read(ids) : null;
    for (const c of batch) {
      if (isLoaded(c)) { yield c; continue; }
      const entry = rows?.get(rowId.chapter(c.id));
      if (entry === undefined) throw new Error('数据库缺少章节：' + c.id);
      const record = JSON.parse(entry);
      const { units } = chapterSummary(c);
      if (record.id !== c.id || record.name !== c.name) throw new Error('章节索引与正文不一致：' + c.id);
      if (record.blocks && record.blocks === blockCount(units)) {
        const { blocks, ...header } = record;
        yield { ...header, body: readBlocks(c.id, units), units };
      } else if (typeof record.body === 'string' && record.body.length === units) {
        yield record;
      } else throw new Error('章节数据不完整：' + c.id);
    }
  }
}

export async function* readChapters(chapters: Chapter[]): AsyncGenerator<Chapter> {
  for await (const c of chaptersForExport(chapters)) {
    if ('units' in c) {
      const { units, body, ...header } = c;
      const parts: string[] = [];
      for await (const part of body) parts.push(part);
      yield { ...header, body: parts.join('') };
    } else yield c;
  }
}

/** Hydrate original objects without issuing a mutation through the autosave proxy. */
export async function loadContent(chapters: Chapter[]) {
  const missing = chapters.filter(c => !isLoaded(c));
  let i = 0;
  for await (const record of readChapters(missing)) hydrate(targetOf(missing[i++]), record);
}

export function loadWindow(chapters: Chapter[], index: number, radius = 2) {
  return loadContent(chapters.slice(Math.max(0, index - radius), index + radius + 1));
}
