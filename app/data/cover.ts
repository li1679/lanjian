import { deferredCover, rowId, type Book } from './schema';
import { openStorage } from './storage';

// Loading a cover into a view does not edit the book. A batch of observed
// thumbnails shares a single read; hidden folders are never eagerly decoded.
export async function imagesFor(ids: number[]) {
  const rows = await (await openStorage()).read(ids.map(rowId.cover));
  const images = new Map<number, string>();
  for (const id of ids) {
    const raw = rows.get(rowId.cover(id));
    if (!raw) throw new Error('书库缺少封面：' + id);
    const value = JSON.parse(raw);
    if (typeof value !== 'string' || !value.startsWith('data:image/')) throw new Error('书籍封面已损坏：' + id);
    images.set(id, value);
  }
  return images;
}

export async function coverFor(book: Book) {
  if (book.image || !book[deferredCover]) return book.image;
  return (await imagesFor([book.id])).get(book.id)!;
}

export async function loadCover(book: Book) {
  if (book.image || !book[deferredCover]) return;
  const image = await coverFor(book);
  if (book[deferredCover]) {
    // Hydration is not a user mutation and should not schedule another save.
    Object.defineProperty(book, 'image', { value: image, enumerable: true, writable: true, configurable: true });
  }
}
