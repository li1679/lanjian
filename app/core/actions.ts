import { loadContent, loadWindow } from '../data/content';
import { loadCover } from '../data/cover';
import { chapterChanged, targetOf } from '../data/chapter-info';
import type { Book, Chapter } from '../data/schema';
import type { ActionHandler, Ctx, PageModule } from './context';

const actions: Record<string, ActionHandler> = {};

export function registerActions(module: PageModule): void {
  Object.assign(actions, module.actions);
}

// The undo toast owns the removed objects after their rows are deleted.
// Materialize only these objects; they must not be evicted by a route change.
async function keepForUndo(chapters: Chapter[]) {
  await loadContent(chapters);
  for (const c of chapters) chapterChanged(targetOf(c));
}

async function keepBooks(books: Book[]) {
  for (const book of books) {
    await loadCover(book);
    await keepForUndo(book.chapters);
  }
}

function prepare(ctx: Ctx, kind: string, arg?: string, arg2?: string) {
  const { state } = ctx;
  if (kind === 'book' && !state.batch && state.tab === 'read') {
    const book = state.books.find(b => b.id === Number(arg));
    if (!book) return;
    const progress = state.reading[book.id];
    const index = progress?.chapterId ? book.chapters.findIndex(c => c.id === progress.chapterId) : progress?.chapter ?? 0;
    return loadWindow(book.chapters, Math.max(0, index));
  }
  if (kind === 'resume-edit') {
    const book = state.books.find(b => b.id === Number(arg));
    if (book) return loadWindow(book.chapters, Number(arg2), 0);
  }
  if (kind === 'confirm-books') {
    return keepBooks(state.books.filter(b => state.selected.has(b.id)));
  }
  if (state.page === 'home') return;
  const chapters = ctx.book()?.chapters;
  if (!chapters) return;
  switch (kind) {
    case 'chapter':
    case 'jump-chapter':
      return loadWindow(chapters, Number(arg), state.page === 'reader' ? 2 : 0);
    case 'reader-step':
      return loadWindow(chapters, state.chapter + Number(arg));
    case 'tool':
      if (arg === 'next' || arg === 'previous') return loadWindow(chapters, state.chapter + (arg === 'next' ? 1 : -1), 0);
      break;
    case 'edit-book':
    case 'details': return loadCover(ctx.book()!);
    case 'confirm-book': return keepBooks([ctx.book()!]);
    case 'confirm-chapters': return keepForUndo([...state.selectedChapters]);
    case 'confirm-single-chapter': return keepForUndo(chapters.filter(c => c.id === arg));
    case 'format-book':
    case 'undo-book-change': return loadContent(chapters);
  }
}

export function createDispatcher(ctx: Ctx) {
  let sequence = 0;
  return async function dispatch(a: string): Promise<void> {
    const [kind, arg, arg2, arg3] = a.split(':');
    const handler = Object.prototype.hasOwnProperty.call(actions, kind) ? actions[kind] : null;
    if (!handler) return;
    const revision = ++sequence;
    const pending = prepare(ctx, kind, arg, arg2);
    if (pending) {
      await pending;
      if (revision !== sequence) return;
    }
    const keepReader = ctx.state.page === 'reader' && kind === 'jump-chapter';
    if (!keepReader && !(kind === 'book' && ctx.state.batch)
        && ['tab', 'home', 'book', 'chapters', 'chapter', 'jump-chapter', 'resume-edit'].includes(kind)) ctx.dispose();
    await handler(arg, arg2, arg3, a);
  };
}
