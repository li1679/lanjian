import { expect, test } from '@playwright/test';
import { parseText, exportText } from '../app/features/txt/text';

test('跨扫描块的 CRLF、超长行与全角标题仍能原样往返', () => {
  const source = '第１章\r\n' + '澜'.repeat(65535 - 5) + '\r\n第二章\r\n' + '𠮷'.repeat(65536) + '\r\n第三章';
  const parsed = parseText(source, '澜笺.txt', 'auto');
  expect(parsed.chapters.map(c => c.name)).toEqual(['第１章', '第二章', '第三章']);
  expect(exportText(parsed, { titles: true, metadata: false, spacing: 'original' })).toBe(source);
});

// 仅替换系统文档选择器的桥接边界。正文格式化、切块、等待写入及异常收尾均走真实导出路径。
test('大 TXT 在选择位置后逐块写，取消、写入失败与重试都能正确收尾', async ({ page }) => {
  await page.route('**/export-probe', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await page.goto('/export-probe');
  const result = await page.evaluate(async () => {
    const win = window as any;
    const encoder = new TextEncoder();
    let cancel = true, fail = false, active = false, concurrent = false, readAhead = false, maxSize = 0, started = 0;
    const pickers: string[][] = [], closed: string[] = [];
    const written: Uint8Array[] = [];
    win.androidBridge = {};
    win.Capacitor = {
      PluginHeaders: [{ name: 'LanjianNative', methods: ['beginDocument', 'writeDocument', 'closeDocument'].map(name => ({ name, rtype: 'promise' })) }],
      async nativePromise(_plugin: string, method: string, options: any) {
        if (method === 'beginDocument') {
          pickers.push(Object.keys(options).sort());
          return cancel ? { cancelled: true } : { cancelled: false, id: 'output' };
        }
        if (method === 'closeDocument') {
          closed.push(options.abort ? 'abort' : 'finish');
          return;
        }
        if (active) concurrent = true;
        active = true;
        await Promise.resolve();
        active = false;
        maxSize = Math.max(maxSize, options.text.length);
        if (fail && written.length === 1) throw new Error('写入失败');
        written.push(encoder.encode(options.text));
      },
    };
    const { streamText } = await import('/features/txt/text.ts');
    const { saveTextFile } = await import('/features/txt/files.ts');
    const body = ('文'.repeat(32767) + '🚀' + '字'.repeat(32766) + '\r\n').repeat(40);
    async function* content(text: string) {
      for (let i = 0; i < text.length; i += 16384) {
        if (i >= 32768 && !written.length) readAhead = true;
        yield text.slice(i, i + 16384);
      }
    }
    async function* chapters() {
      started++;
      yield { name: '正文', body: content(body), units: body.length, sourceHeading: null };
      yield { name: '尾声', body: '终' };
      yield { name: '附记', body: content(''), units: 0, sourceHeading: { name: '附记', raw: '附记' } };
    }
    const submit = () => saveTextFile('大书', streamText({ name: '大书' }, chapters(), { titles: true, metadata: false, spacing: 'original' }));
    const cancelled = await submit();
    cancel = false;
    fail = true;
    const failure = await submit().then(() => '', (error: Error) => error.message);
    fail = false;
    written.length = 0;
    const saved = await submit();
    const actual = await new Blob(written).text();
    return { cancelled, failure, saved, maxSize, started, closed, pickers, concurrent, readAhead, intact: actual === body + '尾声\n终\n\n附记' };
  });
  expect(result).toMatchObject({
    cancelled: 'cancelled', failure: '写入失败', saved: 'saved', started: 2, concurrent: false, readAhead: false,
    intact: true, closed: ['abort', 'finish'], pickers: Array(3).fill(['mime', 'name']),
  });
  expect(result.maxSize).toBeLessThanOrEqual(32 * 1024);
});
