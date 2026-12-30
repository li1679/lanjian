import { test, expect } from './seed';

// 记录浏览器真正启动的封面和章节动画，不依赖测试进程能否在几百毫秒内抢到一帧。
const capture = () => {
  document.addEventListener('animationstart', event => {
    const log = document.body.dataset.turns ?? '';
    if (event.animationName === 'chapter-in' || event.animationName === 'chapter-out') {
      document.body.dataset.turns = log + `${event.animationName}${event.pseudoElement};`;
      return;
    }
    if (!event.pseudoElement.endsWith('(book)')) return;
    const cover = document.querySelector('[data-book-id="1"] .cover');
    const target = cover ?? document.documentElement;
    if (getComputedStyle(target).viewTransitionName !== 'book') return;
    document.body.dataset.turns = log + `${event.animationName}:${cover?.closest('.resume') ? 'resume' : cover ? 'grid' : 'page'};`;
  });
};

test('灵动：书页和封面共用一个过渡，阅读回到继续阅读，目录回到书架原位', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(capture);
  await page.goto('/');
  for (const reading of [false, true]) {
    if (reading) await page.locator('[data-action="tab:read"]').click();
    await page.locator('[data-action="book:1"]').click();
    await expect(page.locator(reading ? '.reader' : '.chapter-page')).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-turns', /book-open:page/);
    await expect(page.locator('html')).not.toHaveAttribute('data-book-motion');
    if (reading) await page.locator('.editor-scroll').click({ position: { x: 160, y: 370 } });
    await page.locator('[data-action="home"]').click();
    await expect(page.locator('body')).toHaveAttribute('data-turns', reading ? /book-close:resume/ : /book-close:grid/);
    await expect(page.locator('html')).not.toHaveAttribute('data-book-motion');
    const cover = page.locator('[data-book-id="1"] .cover');
    await expect(cover).toHaveCount(1);
    await expect(cover).toHaveCSS('view-transition-name', 'none');
    await expect(page.locator('.fold-ghost')).toHaveCount(0);
    await page.evaluate(() => { delete document.body.dataset.turns; });
  }
});

test('灵动：打开章节和续写都回到刚编辑的行，合书回到原封面', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(capture);
  await page.goto('/');
  const turn = async (selector: string, animation: RegExp) => {
    await page.evaluate(() => { delete document.body.dataset.turns; });
    await page.locator(selector).click();
    await expect(page.locator('body')).toHaveAttribute('data-turns', animation);
    await expect(page.locator('html')).not.toHaveAttribute('data-book-motion');
  };
  const row = '[data-action="chapter:1"]';
  const manuscript = page.locator('.manuscript');
  const text = '旧书店门外下起了雨';
  await turn('[data-action="book:1"]', /book-open:page/);
  for (const resume of [false, true]) {
    await turn(resume ? '.writing-return' : row, /chapter-in::view-transition-new\(root\);/);
    if (resume) await expect(manuscript).toHaveText(text);
    else await manuscript.fill(text);
    await turn('[data-action="chapters"]', /chapter-out::view-transition-old\(root\);/);
    await expect(page.locator(row)).toBeInViewport();
    await expect(page.locator(`${row} small`)).toHaveText(`${text.length} 字`);
    if (!resume) await turn('[data-action="home"]', /book-close:grid/);
  }
});

test('简约、关闭、系统减少动态效果和缺少共享过渡 API 时均可无动画进出书籍和章节', async ({ page }) => {
  await page.addInitScript(capture);
  await page.goto('/');
  for (const mode of ['auto', 'quiet', 'off', 'auto']) {
    await page.locator('[data-action="tab:me"]').click();
    await page.locator(`[data-action="motion:${mode}"]`).click();
    await page.locator('[data-action="tab:edit"]').click();
    await page.locator('[data-action="book:1"]').click();
    await page.locator('[data-action="chapter:1"]').click();
    await page.locator('[data-action="chapters"]').click();
    await page.locator('[data-action="home"]').click();
    await expect(page.locator('.books')).toBeVisible();
    await expect(page.locator('body')).not.toHaveAttribute('data-turns');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    if (mode === 'off') await page.evaluate(() => Object.defineProperty(document, 'startViewTransition', { value: undefined }));
  }
});

test('翻书尚未结束就返回再换书，不残留上一本的过渡或覆盖当前页面', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('[data-action="home"]').dispatchEvent('click');
  await page.locator('[data-action="book:2"]').dispatchEvent('click');
  await expect(page.locator('.chapter-heading')).toHaveText('山海拾记');
  await expect(page.locator('html')).not.toHaveAttribute('data-book-motion');
  await expect(page.locator('.book-surface')).toHaveCount(0);
  await expect(page.locator('.chapter-heading')).toHaveText('山海拾记');
});
