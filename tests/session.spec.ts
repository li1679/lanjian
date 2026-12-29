import { test, expect } from './seed';

test('编辑第 2 章后刷新，直接回到第 2 章的编辑器', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('[data-action="chapter:1"]').click();
  await expect(page.getByRole('textbox', { name: '章节标题', exact: true })).toHaveText('第2章  旧书店');
  await expect(page.locator('.save-status')).toHaveText('已保存');
  await page.reload();
  await expect(page.locator('.editor')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '章节标题', exact: true })).toHaveText('第2章  旧书店');
});

test('阅读到第 2 章后刷新，直接回到阅读器第 2 章', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="tab:read"]').click();
  await page.locator('[data-action="book:1"]').click();
  const box = await page.locator('.editor-scroll').boundingBox();
  await page.locator('.editor-scroll').click({ position: { x: box!.width / 2, y: box!.height / 2 } });   // 呼出控制栏
  await expect(page.locator('.reader.controls')).toBeVisible();
  await page.locator('[data-action="reader-step:1"]').click();
  await expect(page.locator('.reader-footer span').first()).toHaveText('第2章  旧书店');
  await expect(page.locator('.save-status')).toHaveText('已保存');
  await page.reload();
  await expect(page.locator('.reader')).toBeVisible();
  await expect(page.locator('.reader-footer span').first()).toHaveText('第2章  旧书店');
});

test('在"阅读"书架刷新，仍然在"阅读"书架', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="tab:read"]').click();
  await expect(page.locator('.save-status')).toHaveText('已保存');
  await page.reload();
  await expect(page.locator('.bottom-nav .active')).toContainText('阅读');
});

test('删除当前的书后刷新，回到书架', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.getByRole('button', { name: '书籍菜单', exact: true }).click();
  await page.locator('[data-action="delete-book"]').click();
  await page.locator('[data-action="confirm-book"]').click();
  await expect(page.locator('.books')).toBeVisible();
  await expect(page.locator('[data-action="book:1"]')).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('已保存');
  await page.reload();
  await expect(page.locator('.books')).toBeVisible();
  await expect(page.locator('[data-action="book:1"]')).toHaveCount(0);
});

test('续写按章节 ID 恢复：换书阅读、重排和重新启动都不覆盖书稿', async ({ page }) => {
  const act = (action: string) => page.locator('[data-action="' + action + '"]').click();
  await page.goto('/');
  await act('book:1');
  await act('chapter:1');
  await page.locator('.manuscript').fill('新写的一句。');
  await act('chapters');
  await act('manage-chapters');
  await act('select-chapter:1');
  await act('move-chapters');
  await act('move-chapters-to:first');
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await act('home');
  await act('tab:read');
  await act('book:2');
  await page.locator('.editor-scroll').click({ position: { x: 165, y: 336 } });
  await act('home');
  await expect(page.locator('.book-feature')).toContainText('山海拾记');
  await act('tab:edit');
  await expect(page.locator('.writing-return')).toContainText('旧书店');
  await expect(page.locator('.save-status')).toHaveText('已保存');
  await page.reload();
  await page.locator('.writing-return').click();
  await expect(page.locator('.editor-heading')).toHaveText('第2章  旧书店');
  await expect(page.locator('.manuscript')).toHaveText('新写的一句。');
});
