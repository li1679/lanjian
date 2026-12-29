import { literalMatches } from '../../engine';
import type { SearchDocument, SearchHit } from './text-tools';

type SearchPatch = { upserts: SearchDocument[]; deletes: string[]; order: string[] };
export type SearchResult = { hits: SearchHit[]; total: number };
type Segment = { doc: SearchDocument; first: number; count: number; stride: number; points: Uint32Array };

function appendHits(hits: SearchHit[], doc: SearchDocument, query: string, offsets: Uint32Array, base = 0) {
  const { bookId, chapterId, title, bookName, body } = doc;
  for (const relative of offsets) {
    const offset = base + relative;
    hits.push({ bookId, chapterId, title, bookName, offset, match: query,
      before: body.slice(Math.max(0, offset - 24), offset), after: body.slice(offset + query.length, offset + query.length + 45) });
  }
}

// Keep only one bounded batch of documents per worker. Numeric offsets are
// UTF-16 and non-overlapping, identical to those used by the editor selection.
export class SearchIndex {
  private documents = new Map<string, SearchDocument>();
  private order: string[] = [];
  private query?: string;
  private segments: Segment[] = [];
  private total = 0;
  private scans = 0;
  private checkpoints = 0;

  patch(patch: SearchPatch) {
    const changed = patch.upserts.length || patch.deletes.length || patch.order.length !== this.order.length || patch.order.some((id, i) => id !== this.order[i]);
    for (const id of patch.deletes) this.documents.delete(id);
    for (const document of patch.upserts) this.documents.set(document.chapterId, document);
    this.order = patch.order;
    if (changed) { this.query = undefined; this.segments = []; this.checkpoints = 0; }
  }

  search(query: string, page = 0): SearchResult {
    if (!query) return { hits: [], total: 0 };
    const first = Math.max(0, Math.trunc(page)) * 50;
    const hits: SearchHit[] = [];
    if (this.query !== query) {
      this.query = query;
      this.total = this.checkpoints = 0;
      this.segments = [];
      this.scans++;
      for (const id of this.order) {
        const doc = this.documents.get(id);
        if (!doc) continue;
        const match = literalMatches(doc.body, query, Math.max(0, first - this.total), 50 - hits.length);
        if (!match.total) continue;
        appendHits(hits, doc, query, match.offsets);
        const points = match.checkpoints.slice(0, 4096 - this.checkpoints);
        this.checkpoints += points.length;
        this.segments.push({ doc, first: this.total, count: match.total, stride: match.stride, points });
        this.total += match.total;
      }
    } else {
      for (const segment of this.segments) {
        if (segment.first + segment.count <= first) continue;
        const skip = Math.max(0, first - segment.first);
        const point = Math.max(0, Math.min(segment.points.length - 1, Math.floor(skip / segment.stride)));
        const start = segment.points[point] ?? 0;
        const { offsets } = literalMatches(segment.doc.body.slice(start), query, skip - point * segment.stride, 50 - hits.length, false);
        appendHits(hits, segment.doc, query, offsets, start);
        if (hits.length === 50) break;
      }
    }
    return { hits, total: this.total };
  }

  get diagnostics() { return { scans: this.scans, checkpoints: this.checkpoints, documents: this.documents.size }; }
}
