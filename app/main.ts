import { installPickers } from './features/editor/pickers';
import { installViewport } from './features/editor/viewport';
import { localDate } from './kit/date';
import { installEffects } from './kit/motion';

installPickers();
installViewport();
installEffects();

async function exportRawRows(button: HTMLButtonElement, result: HTMLElement) {
  button.disabled = true;
  result.textContent = '';
  try {
    const { openStorage } = await import('./data/storage');
    const { saveDocument } = await import('./features/txt/files');
    const storage = await openStorage();
    async function* rowsDocument() {
      const rows = await storage.read();
      yield `{"format":"moye-raw-rows","exported":"${new Date().toISOString()}","rows":[`;
      let first = true;
      for (const row of rows) {
        if (!first) yield ',';
        yield JSON.stringify(row);
        first = false;
        rows.delete(row[0]);
      }
      yield ']}';
    }
    result.textContent = '正在准备原始数据…';
    const saved = await saveDocument(`澜笺原始数据-${localDate()}.json`, rowsDocument(), 'application/json');
    result.textContent = saved === 'cancelled' ? '已取消导出' : '原始数据已导出';
  } catch (error) {
    result.textContent = '导出失败：' + String(error);
  } finally {
    button.disabled = false;
  }
}

async function start() {
  // 读库超过 300 毫秒时先给一行提示，避免白屏等待。
  const bootTimer = setTimeout(() => {
    const root = document.getElementById('app');
    if (root && !root.childElementCount) {
      const boot = document.createElement('div');
      boot.className = 'boot';
      boot.setAttribute('role', 'status');
      boot.innerHTML = '<img src="/brand/lanjian.svg" width="68" height="68" alt="正在打开书库">';
      root.append(boot);
    }
  }, 300);
  try {
    await import('./app');
    clearTimeout(bootTimer);
  } catch (error) {
    console.error('启动失败', error);
    clearTimeout(bootTimer);
    const root = document.getElementById('app')!;
    const panel = document.createElement('section');
    panel.className = 'boot boot-error';
    panel.innerHTML = '<img src="/brand/lanjian.svg" width="68" height="68" alt=""><h1>未能打开书库</h1>';
    const message = document.createElement('p');
    message.textContent = '无法读取本地数据，未覆盖已有内容。' + String(error);
    const retry = document.createElement('button');
    retry.textContent = '重新读取';
    retry.className = 'primary';
    retry.onclick = () => location.reload();
    const exportButton = document.createElement('button');
    exportButton.textContent = '导出原始数据';
    exportButton.className = 'text-action';
    const exportResult = document.createElement('p');
    exportResult.setAttribute('role', 'status');
    exportButton.onclick = () => void exportRawRows(exportButton, exportResult);
    panel.append(message, retry, exportButton, exportResult);
    root.replaceChildren(panel);
    document.querySelector('.save-status')?.remove();
  }
}
void start();
