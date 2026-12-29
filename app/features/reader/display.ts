import type { Chapter, ReadPrefs } from '../../data/schema';
import { formatText } from '../editor/text-tools';

type Tidy = ReadPrefs['tidy'];
type Entry = { source: string; tidy: Tidy; formatted: string };
const cache = new Map<object, Entry>();
let units = 0;

export function displayBody(chapter: Pick<Chapter, 'body'>, tidy: Tidy): string {
  const source = chapter.body;
  if (tidy === '关') return source;
  const hit = cache.get(chapter);
  if (hit) {
    cache.delete(chapter);
    if (hit.source === source && hit.tidy === tidy) {
      cache.set(chapter, hit);
      return hit.formatted;
    }
    units -= hit.source.length + hit.formatted.length;
  }
  const formatted = formatText(source, { indent: true, spaces: true, paragraph: tidy === '紧凑' ? 0 : 1 });
  const cost = source.length + formatted.length;
  if (cost <= 512 * 1024) {
    cache.set(chapter, { source, tidy, formatted });
    units += cost;
    while (cache.size > 5 || units > 512 * 1024) {
      const [old, entry] = cache.entries().next().value!;
      units -= entry.source.length + entry.formatted.length;
      cache.delete(old);
    }
  }
  return formatted;
}

export function clearDisplay() {
  cache.clear();
  units = 0;
}
