import { LanjianNative, type SharedChunk } from './native';

type ShareHandler = (file: File) => void | Promise<void>;

let handler: ShareHandler | null = null;

export function registerShareHandler(next: ShareHandler): void {
  handler = next;
}

export async function receiveShare(payload: SharedChunk): Promise<void> {
  let chunk = payload;
  const parts: Blob[] = [];
  try {
    if (!handler) throw new Error('分享导入尚未准备好');
    while (true) {
      if (chunk.error) throw new Error(chunk.error);
      if (chunk.data) {
        const binary = atob(chunk.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
        parts.push(new Blob([bytes]));
      }
      if (!chunk.next) break;
      chunk = await LanjianNative.readShare({ id: chunk.next });
    }
    if (!parts.length) throw new Error('分享内容为空');
    await handler(new File(parts, payload.name || '分享的文本.txt', { type: 'text/plain' }));
  } finally {
    if (chunk.next) await LanjianNative.closeShare({ id: chunk.next }).catch(reason => console.error('释放分享文件失败', reason));
  }
}

export function installNativeShareListener(): void {
  void LanjianNative.addListener('shareReceived', payload => {
    void receiveShare(payload).catch(error => {
      document.dispatchEvent(new CustomEvent('lanjian:share-error', { detail: error instanceof Error ? error.message : String(error) }));
    });
  });
}
