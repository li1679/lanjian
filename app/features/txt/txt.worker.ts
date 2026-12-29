import { encodingOf, encodingError, parseText, type Encoding } from './text';
import { countUnits, fileDigest } from '../../engine';

// File is structured-cloned by reference. A multi-byte character may straddle
// adjacent slices, so use one strict decoder for each decoding attempt.
async function readFile(file: File, requested: Encoding): Promise<{ text: string; encoding: string; hash: string }> {
  const header = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const encoding = encodingOf(header, requested);
  const hash = fileDigest();
  const decoder = new TextDecoder(encoding, { fatal: true });
  const size = 256 * 1024;
  let text = '', last = -Infinity;
  for (let start = 0; start < file.size; start += size) {
    const bytes = new Uint8Array(await file.slice(start, start + size).arrayBuffer());
    hash.update(bytes);
    try {
      text += decoder.decode(bytes, { stream: start + size < file.size });
    } catch {
      // A failed UTF-8 attempt must restart from byte zero, not from the
      // invalid chunk. Never retry an I/O failure as an encoding change.
      if (encoding !== 'utf-8' || requested !== 'auto') throw new Error(encodingError);
      text = '';
      return readFile(file, 'gb18030');
    }
    if (performance.now() - last >= 160) {
      last = performance.now();
      self.postMessage({ phase: '正在读取 TXT…', progress: (start + bytes.length) / file.size });
    }
  }
  return { text, encoding, hash: hash.finish() };
}

self.onmessage = async (event: MessageEvent<{ file: File; encoding: Encoding; mode: 'auto' | 'single' }>) => {
  try {
    const { file, encoding, mode } = event.data;
    const decoded = await readFile(file, encoding);
    self.postMessage({ phase: '正在识别章节…' });
    const parsed = parseText(decoded.text, file.name, mode);
    const counts = new Uint32Array(parsed.chapters.length);
    // Use the same Rust counter as the editor. Prepare IDs and summaries
    // while still in the worker; confirming an import never rescans the book.
    for (const [index, chapter] of parsed.chapters.entries()) {
      Object.assign(chapter, { id: crypto.randomUUID() });
      counts[index] = countUnits(chapter.body, false);
    }
    self.postMessage({ result: { ...parsed, encoding: decoded.encoding, hash: decoded.hash }, counts }, { transfer: [counts.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
