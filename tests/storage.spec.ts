import { test, expect } from '@playwright/test';
import { writePages } from '../app/data/storage';
import { chapterRows, rowId } from '../app/data/schema';

test('巨长单章独立分块，桥消息有界，缩短后不会复用废块', () => {
  const body = ('澜'.repeat(65535) + '🌊' + '\r\n').repeat(17);
  const chapter = { id: 'c', name: '序', body };
  const rows = Array.from(chapterRows(chapter));
  const metadata = JSON.parse(rows[1].value);
  expect(metadata.body).toBeUndefined();
  expect(metadata.blocks).toBeGreaterThan(1);
  expect(rows.slice(2).map(r => JSON.parse(r.value)).join('')).toBe(body);
  const values = new Map<string, string>();
  for (const batch of writePages(rows, [])) {
    expect(batch.rows.reduce((n, row) => n + row.value.length, 0)).toBeLessThanOrEqual(65536);
    for (const row of batch.rows) {
      expect(row.value.length).toBeLessThanOrEqual(32768);
      expect(Buffer.from(row.value).toString('utf8') === row.value).toBe(true);
      values.set(row.id, (values.get(row.id) ?? '') + row.value);
    }
  }
  expect(rows.every(row => values.get(row.id) === row.value)).toBe(true);
  const [header, small] = Array.from(chapterRows({ ...chapter, body: '字' }));
  expect(header.id).toBe(rowId.summary(chapter.id));
  expect(JSON.parse(small.value)).toEqual({ ...chapter, body: '字' });
});
