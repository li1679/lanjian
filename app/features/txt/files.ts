import { LanjianNative, isNative } from '../native/native';
import { txtFilename } from './text';

type TextSource = string | Iterable<string> | AsyncIterable<string>;
type Progress = (written: number) => void;
type SaveResult = 'saved' | 'download' | 'cancelled';

// 限制的是单次桥接的 UTF-16 码元数量，不限制总字数。许多短章也能合并在同一次写入中。
const CHUNK_SIZE = 32 * 1024;

async function* documentChunks(source: TextSource) {
  let size = 0;
  const parts: string[] = [];
  for await (const text of typeof source === 'string' ? [source] : source) {
    for (let start = 0; start < text.length;) {
      const count = Math.min(text.length - start, CHUNK_SIZE - size);
      parts.push(text.slice(start, start + count));
      start += count;
      size += count;
      if (size !== CHUNK_SIZE) continue;
      const chunk = parts.join('');
      parts.length = 0;
      size = 0;
      // 每块独立编码，避免切开代理对或 CRLF，包含刚好跨两段来源的情况。
      const last = chunk.charCodeAt(chunk.length - 1);
      if ((last >= 0xd800 && last <= 0xdbff) || last === 13) {
        parts.push(chunk.slice(-1));
        size = 1;
        yield chunk.slice(0, -1);
      } else {
        yield chunk;
      }
    }
  }
  if (size) yield parts.join('');
}

export async function saveTextFile(name: string, text: TextSource, progress?: Progress): Promise<SaveResult> {
  return saveDocument(txtFilename(name), text, 'text/plain', progress);
}

export async function saveDocument(filename: string, text: TextSource, mime: string, progress?: Progress): Promise<SaveResult> {
  if (!filename.trim() || /[<>:"/\\|?*\x00-\x1f]/.test(filename)) throw new Error('文件名无效');
  let written = 0;
  if (isNative) {
    // Capacitor 会把发起系统选择器的调用参数写入 Activity 的 Bundle。此处绝不能携带正文。
    const selected = await LanjianNative.beginDocument({ name: filename, mime });
    if (selected.cancelled) return 'cancelled';
    const id = selected.id;
    try {
      for await (const chunk of documentChunks(text)) {
        await LanjianNative.writeDocument({ id, text: chunk });
        written += chunk.length;
        progress?.(written);
      }
      await LanjianNative.closeDocument({ id, abort: false });
      return 'saved';
    } catch (error) {
      await LanjianNative.closeDocument({ id, abort: true }).catch(reason => console.error('释放导出文件失败', reason));
      throw error;
    }
  }
  const parts: Blob[] = [];
  let lastYield = performance.now();
  for await (const chunk of documentChunks(text)) {
    parts.push(new Blob([chunk]));
    // 已驻留的超大单章可能连续产生很多微任务，定期让浏览器绘制导出反馈。
    if (performance.now() - lastYield > 16) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
    written += chunk.length;
    progress?.(written);
  }
  const url = URL.createObjectURL(new Blob(parts, { type: mime + ';charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'download';
}
