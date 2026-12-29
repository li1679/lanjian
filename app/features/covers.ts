import { imagesFor } from '../data/cover';

// 把封面缩到 480×640 以内，转成 JPEG（D-13）。透明区域铺白底。
export async function compressCover(file: Blob, maxWidth = 480, maxHeight = 640, quality = 0.85): Promise<string> {
  const bitmap = await createImageBitmap(file);   // 会按 EXIF 方向转正
  try {
    const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    bitmap.close();
  }
}

export function observeCovers(root: HTMLElement, notify: (message: string) => void) {
  const thumbnails = root.querySelectorAll<HTMLImageElement>('img[data-cover]');
  if (!thumbnails.length) return () => {};
  const pending = new Set<HTMLImageElement>();
  let disposed = false, busy = false;
  async function fill() {
    if (busy) return;
    busy = true;
    try {
      while (pending.size && !disposed) {
        const batch = Array.from(pending).slice(0, 8);
        for (const img of batch) pending.delete(img);
        const ids = [...new Set(batch.map(img => Number(img.dataset.cover)))];
        const values = await imagesFor(ids);
        for (const img of batch) {
          if (img.isConnected && !disposed) img.src = values.get(Number(img.dataset.cover))!;
        }
      }
    } catch (error) {
      if (!disposed) notify(String(error));
    } finally { busy = false; }
  }
  const watcher = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const img = entry.target as HTMLImageElement;
      if (entry.isIntersecting) {
        if (!img.hasAttribute('src')) pending.add(img);
      } else {
        pending.delete(img);
        img.removeAttribute('src');
      }
    }
    void fill();
  }, { rootMargin: '320px 0px' });
  for (const image of thumbnails) watcher.observe(image);
  return () => { disposed = true; watcher.disconnect(); pending.clear(); };
}
