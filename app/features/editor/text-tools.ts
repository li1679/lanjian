import { countUnits, replaceAll } from '../../engine';
import { wordsOf } from '../../data/chapter-info';
import type { Book } from '../../data/schema';
import { SearchIndex } from './search-index';

export { formatText } from '../../engine';
export { wordsOf };
export const countCharacters = (text: string) => countUnits(text, true);
export const countWords = (text: string) => countUnits(text, false);
export const bookWords = (book: Pick<Book, 'chapters'>) => book.chapters.reduce((sum, chapter) => sum + wordsOf(chapter), 0);

export type SearchDocument = { bookId: number; chapterId: string; title: string; bookName: string; body: string };
export type SearchHit = { bookId: number; chapterId: string; title: string; bookName: string; offset: number; before: string; match: string; after: string };
export function searchText(documents: SearchDocument[], query: string, page = 0) {
  const index = new SearchIndex();
  index.patch({ upserts: documents, deletes: [], order: documents.map(d => d.chapterId) });
  return index.search(query, page);
}

export function replaceText(body: string, query: string, replacement: string, offset?: number): string {
  if (!query) throw new Error('请输入查找文本');
  if (offset !== undefined) {
    if (body.slice(offset, offset + query.length) !== query) throw new Error('匹配内容已变化，请重新查找');
    return body.slice(0, offset) + replacement + body.slice(offset + query.length);
  }
  return replaceAll(body, query, replacement).text;
}
