import type { Chapter } from './schema';
import { countUnits } from '../engine';

// A catalog entry has no empty-string stand-in. Accidentally serializing an
// unloaded chapter must fail loudly rather than overwrite the stored text.
type Summary = { name: string; words: number; units: number };
const detached = new WeakMap<Chapter, Summary>();
const raw = new WeakMap<Chapter, Chapter>();
const persisted = new WeakSet<Chapter>();
const resident = new Set<Chapter>();
const measurements = new WeakMap<Chapter, number>();

export function bindChapter(proxy: Chapter, target: Chapter) {
  raw.set(proxy, target);
}
export const targetOf = (chapter: Chapter) => raw.get(chapter) ?? chapter;
export const knownWords = (chapter: Chapter) => measurements.get(targetOf(chapter));
export function rememberWords(chapter: Chapter, words: number) {
  measurements.set(targetOf(chapter), words);
}

export function chapterChanged(chapter: Chapter) {
  persisted.delete(chapter);
  resident.delete(chapter);
  measurements.delete(chapter);
}
export function chapterSaved(chapter: Chapter, words: number) {
  measurements.set(chapter, words);
  persisted.add(chapter);
  resident.add(chapter);
}

export function wordsOf(chapter: Chapter): number {
  const c = targetOf(chapter);
  const cached = detached.get(c)?.words ?? measurements.get(c);
  if (cached !== undefined) return cached;
  const words = countUnits(c.body, false);
  measurements.set(c, words);
  return words;
}
export function chapterSummary(chapter: Chapter): Summary {
  const c = targetOf(chapter);
  return detached.get(c) ?? { name: c.name, words: wordsOf(c), units: c.body.length };
}

function unload(c: Chapter, summary: Summary) {
  Object.defineProperty(c, 'body', {
    enumerable: false, configurable: true,
    get() { throw new Error('请先读取章节：' + c.name); },
  });
  delete c.sourceHeading;
  detached.set(c, summary);
}

export function fromSummary(id: string, summary: Summary): Chapter {
  if (typeof summary?.name !== 'string' || !Number.isSafeInteger(summary.words) || !Number.isSafeInteger(summary.units)) {
    throw new Error('章节索引无效：' + id);
  }
  const chapter = { id, name: summary.name } as Chapter;
  unload(chapter, summary);
  persisted.add(chapter);
  return chapter;
}

export function releaseContent(chapter: Chapter) {
  const c = targetOf(chapter);
  if (persisted.has(c) && !detached.has(c)) unload(c, chapterSummary(c));
  resident.delete(c);
}

export function releaseExcept(keep: Chapter[]) {
  const pinned = new Set(keep.map(targetOf));
  for (const chapter of resident) if (!pinned.has(chapter)) releaseContent(chapter);
}

export function isLoaded(chapter: Chapter) {
  return !detached.has(targetOf(chapter));
}


export function hydrate(c: Chapter, record: Chapter) {
  const summary = detached.get(c);
  if (!summary) return;
  Object.defineProperty(c, 'body', {
    enumerable: true, configurable: true, writable: true, value: record.body,
  });
  if (record.sourceHeading !== undefined) c.sourceHeading = record.sourceHeading;
  measurements.set(c, summary.words);
  detached.delete(c);
  resident.add(c);
}
