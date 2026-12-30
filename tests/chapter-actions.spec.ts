import { test, expect } from './seed';
import { toShelf } from './seed';
import { selectTxt } from './txt-helper';

test('dragging a scrolled chapter list retains viewport and persists order', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '书架菜单', exact: true }).click();
  const text = Array.from({ length: 35 }, (_, i) => `第${i + 1}章\n正文。\n`).join('');
  await selectTxt(page, '拖动测试.txt', text);
  await expect(page.locator('#txt-confirm')).toBeEnabled();
  await page.locator('#txt-confirm').click();
  await page.locator('.book').filter({ hasText: '拖动测试' }).click();
  await page.locator('[data-action="manage-chapters"]').click();
  const list = page.locator('.chapter-list');
  await list.evaluate(el => { el.scrollTop = 740; });
  const scroll = await list.evaluate(el => el.scrollTop);
  const from = page.locator('[data-chapter-index="12"]');
  const box = (await from.boundingBox())!;
  const oldTitle = await from.locator('strong').innerText();
  const listNode = await list.elementHandle();
  await page.mouse.move(box.x + 140, box.y + 25);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 120, { steps: 15 });
  await page.mouse.up();
  await expect(page.locator('[data-chapter-index="13"] strong')).toHaveText(oldTitle);
  expect(await listNode!.evaluate(el => el === document.querySelector('.chapter-list'))).toBe(true);
  expect(await list.evaluate(el => el.scrollTop)).toBe(scroll);
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('已保存');
  await page.reload();
  await toShelf(page);
  await page.locator('.book').filter({ hasText: '拖动测试' }).click();
  await expect(page.locator('[data-action="chapter:13"] strong')).toHaveText(oldTitle);
});

test('directory centers the current chapter and jumps by chapter number', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '书架菜单', exact: true }).click();
  const text = Array.from({ length: 60 }, (_, i) => `第${i + 1}章\n正文 ${i + 1}。\n`).join('');
  await selectTxt(page, '目录跳章.txt', text);
  await expect(page.locator('#txt-confirm')).toBeEnabled();
  await page.locator('#txt-confirm').click();
  await page.locator('.book').filter({ hasText: '目录跳章' }).click();
  await page.locator('[data-action="chapter:49"]').click();
  await page.locator('[data-action="tool:directory"]').click();
  await expect(page.locator('#directory-jump')).toBeVisible();
  const currentVisible = await page.locator('#sheet .chapter-row.current').evaluate(row => {
    const rowRect = row.getBoundingClientRect();
    const contentRect = row.closest('.sheet-content')!.getBoundingClientRect();
    return rowRect.top >= contentRect.top && rowRect.bottom <= contentRect.bottom;
  });
  expect(currentVisible).toBe(true);
  const fastScroll = page.locator('.directory-sheet .fast-scroll');
  await expect(fastScroll).toHaveCount(1);
  const handle = (await fastScroll.boundingBox())!;
  const content = (await page.locator('.directory-sheet .sheet-content').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, content.y + content.height - 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.locator('.directory-sheet .sheet-content').evaluate(element => Math.round(element.scrollHeight - element.clientHeight - element.scrollTop))).toBeLessThanOrEqual(2);
  await page.getByLabel('跳到第几章').fill('10');
  await page.locator('#directory-jump').evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(page.locator('.editor-heading')).toHaveText('第10章');
});

test('returning from editing restores chapter list position and highlights the chapter', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '书架菜单', exact: true }).click();
  const text = Array.from({ length: 60 }, (_, i) => `第${i + 1}章\n正文 ${i + 1}。\n`).join('');
  await selectTxt(page, '章节位置.txt', text);
  await expect(page.locator('#txt-confirm')).toBeEnabled();
  await page.locator('#txt-confirm').click();
  await page.locator('.book').filter({ hasText: '章节位置' }).click();
  const chapter = page.locator('[data-action="chapter:39"]');
  await chapter.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await chapter.click();
  await page.getByRole('button', { name: '返回目录', exact: true }).click();
  await expect(page.locator('[data-action="chapter:39"]')).toHaveClass(/just-edited/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  expect(Math.abs(await page.evaluate(() => scrollY) - before)).toBeLessThan(10);
});

test('new chapter opens the editor with its full title selected', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.getByRole('button', { name: '新建章节', exact: true }).last().click();
  await expect(page.locator('.editor-heading')).toHaveText('第4章');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('第4章');
});

test('灵动：新建章节选中标题，首次出现续写栏时封面仍在底栏上方', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 360, height: 360 });
  await page.goto('/');
  const book = page.locator('[data-action="book:1"]');
  await book.click();
  await page.locator('[data-action="new-chapter"]').click();
  await expect(page.locator('.editor-heading')).toBeFocused();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('第4章');
  await page.keyboard.insertText('第四章  春水');
  await page.locator('[data-action="chapters"]').click();
  await expect(page.locator('[data-action="chapter:3"] strong')).toHaveText('第四章  春水');
  await page.locator('[data-action="home"]').click();
  await expect(page.locator('.writing-return')).toContainText('春水');
  await expect(page.locator('html')).not.toHaveAttribute('data-book-motion');
  const cover = await book.locator('.cover').boundingBox();
  const dock = await page.locator('.shelf-dock').boundingBox();
  expect(cover!.y).toBeGreaterThanOrEqual(0);
  expect(cover!.y + cover!.height).toBeLessThanOrEqual(dock!.y + 1);
});

test('new next chapter is inserted immediately after the current chapter', async ({ page }) => {
  await page.goto('/');
  await toShelf(page, 'read');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('.editor-scroll').click({ position: { x: 165, y: 336 } });
  await page.locator('[data-action="reader-step:1"]').click();
  await expect(page.locator('.reader-footer span').first()).toHaveText('第2章  旧书店');
  await toShelf(page, 'edit');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('[data-action="chapter:0"]').click();
  await page.getByRole('button', { name: '更多工具', exact: true }).click();
  await page.getByRole('button', { name: '新建下一章', exact: true }).click();
  await expect(page.locator('.editor-heading')).toHaveText('第2章');
  await page.getByRole('button', { name: '返回目录', exact: true }).click();
  await expect(page.locator('.chapter-row')).toHaveCount(4);
  await expect(page.locator('[data-action="chapter:1"] strong')).toHaveText('第2章');
  await expect(page.locator('[data-action="chapter:2"] strong')).toHaveText('第2章  旧书店');
  // Removing both chapters before the old bookmark must not drop its identity.
  for (const action of ['manage-chapters', 'select-chapter:0', 'select-chapter:1', 'delete-chapters', 'confirm-chapters']) {
    await page.locator('[data-action="' + action + '"]').click();
  }
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await toShelf(page, 'read');
  await expect(page.locator('.book-feature')).toContainText('旧书店');
});

test('opening and closing the book menu keeps the chapter row and toolbar icon nodes', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  const first = await page.locator('.chapter-list .chapter-row').first().elementHandle();
  const icon = await page.locator('.chapter-toolbar [data-action="manage-chapters"] svg').elementHandle();
  await page.getByRole('button', { name: '书籍菜单', exact: true }).click();
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  expect(await first!.evaluate(row => row === document.querySelector('.chapter-list .chapter-row'))).toBe(true);
  expect(await icon!.evaluate(svg => svg === document.querySelector('.chapter-toolbar [data-action="manage-chapters"] svg'))).toBe(true);
});

test('chapter swipe reveals deletion, cancel preserves and confirm deletes', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  const row = page.locator('[data-action="chapter:0"]');
  const bounds = (await row.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width - 30, bounds.y + 25);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width - 140, bounds.y + 25, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.chapter-swipe.swiped')).toHaveCount(1);
  await page.locator('[data-action="delete-chapter:0"]').click();
  await expect(page.locator('.chapter-swipe.swiped')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.chapter-swipe')).toHaveCount(3);
  await expect(page.locator('.chapter-swipe.swiped')).toHaveCount(0);
  await page.mouse.move(bounds.x + bounds.width - 30, bounds.y + 25);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width - 140, bounds.y + 25, { steps: 8 });
  await page.mouse.up();
  await page.locator('[data-action="delete-chapter:0"]').click();
  await page.locator('[data-action^="confirm-single-chapter:"]').click();
  await expect(page.locator('.chapter-swipe')).toHaveCount(2);
  await expect(page.locator('.save-status')).toHaveText('已保存');
  await page.reload();
  await toShelf(page);
  await page.locator('[data-action="book:1"]').click();
  await expect(page.locator('.chapter-swipe')).toHaveCount(2);
});

test('management selects entire rows without replacing footer and leaves last chapter visible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('[data-action="manage-chapters"]').click();
  await expect(page.locator('.chapter-managing .drag-handle')).toHaveCount(0);
  const footer = await page.locator('.chapter-batch-footer').elementHandle();
  const row = page.locator('[data-action="select-chapter:0"]');
  const box = (await row.boundingBox())!;
  await row.click({ position: { x: box.width - 12, y: 25 } });
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  expect(await row.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(await page.locator('.chapter-batch-footer').evaluate(el => getComputedStyle(el).backgroundColor));
  expect(await footer!.evaluate(el => el === document.querySelector('.chapter-batch-footer'))).toBe(true);
  await page.locator('[data-action="select-all-chapters"]').click();
  await expect(page.locator('[aria-pressed="true"][data-chapter-index]')).toHaveCount(3);
  const list = await page.locator('.chapter-list').boundingBox();
  const bottom = await page.locator('.chapter-batch-footer').boundingBox();
  expect(list!.y + list!.height).toBeLessThanOrEqual(bottom!.y + 1);
  await page.screenshot({ path: 'test-results/chapter-management.png', animations: 'disabled' });
});

test('library management blocks folders and toggles select all', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="home-menu"]').click();
  await page.locator('[data-action="batch"]').click();
  await page.locator('[data-action="folder:1"]').click();
  await expect(page.locator('#notice')).toContainText('先点“完成”退出管理');
  await expect(page.locator('.library-managing')).toBeVisible();
  await page.locator('[data-action="select-all"]').click();
  await expect(page.locator('[data-action="select-all"]')).toContainText('取消全选');
  await page.locator('[data-action="select-all"]').click();
  await expect(page.locator('[data-action="select-all"]')).toContainText('全选');
});

test('library management shows the selected book checkbox in grid and list views', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="home-menu"]').click();
  await page.locator('[data-action="batch"]').click();
  const book = page.locator('[data-book-id="1"]');
  await expect(book.locator('.book-selection')).toHaveCount(1);
  await expect(book.locator('.book-selection .lucide-square')).toHaveCount(1);
  await book.click();
  await expect(book).toHaveAttribute('aria-pressed', 'true');
  await expect(book.locator('.book-selection .lucide-square-check')).toHaveCount(1);
  await page.locator('.library-managing > .topbar [data-action="batch"]').click();
  await page.locator('[data-action="home-menu"]').click();
  await page.locator('[data-action="view:list"]').click();
  await page.locator('[data-action="home-menu"]').click();
  await page.locator('[data-action="batch"]').click();
  await expect(page.locator('[data-book-id="1"] .book-selection')).toBeVisible();
});

test('long press enters writing library and chapter management with the target selected', async ({ page }) => {
  await page.goto('/');
  const book = page.locator('[data-book-id="1"]');
  await book.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 30, clientY: 30 });
  await page.waitForTimeout(550);
  await book.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 30, clientY: 30 });
  await expect(page.locator('.library-managing [data-book-id="1"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-action="batch"]').click();
  await page.locator('[data-action="book:1"]').click();
  const chapter = page.locator('[data-action="chapter:1"]');
  await chapter.dispatchEvent('pointerdown', { pointerId: 2, pointerType: 'touch', isPrimary: true, clientX: 30, clientY: 30 });
  await page.waitForTimeout(550);
  await page.locator('main').dispatchEvent('pointerup', { pointerId: 2, pointerType: 'touch', isPrimary: true, clientX: 30, clientY: 30 });
  await expect(page.locator('.chapter-managing [data-action="select-chapter:1"]')).toHaveAttribute('aria-pressed', 'true');
});

test('chapter management moves selected chapters together while preserving their order', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('[data-action="manage-chapters"]').click();
  await page.locator('[data-action="select-chapter:0"]').click();
  await page.locator('[data-action="select-chapter:1"]').click();
  await page.locator('[data-action="move-chapters"]').click();
  await page.locator('[data-action="move-chapters-to:last"]').click();
  await expect(page.locator('.chapter-row strong')).toHaveText(['第3章  一封来信', '第1章  归途', '第2章  旧书店']);
  await expect(page.locator('[data-action="select-chapter:1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-action="select-chapter:2"]')).toHaveAttribute('aria-pressed', 'true');
});

test('undo redo availability follows edits, undo, redo and new input', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('[data-action="chapter:0"]').click();
  const undo = page.locator('[data-action="tool:undo"]'), redo = page.locator('[data-action="tool:redo"]');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await page.getByRole('textbox', { name: '章节正文', exact: true }).fill('改动');
  await expect(undo).toBeEnabled();
  await page.getByRole('button', { name: '收起键盘', exact: true }).click();
  await undo.click();
  expect(await page.evaluate(() => document.activeElement?.hasAttribute('contenteditable'))).toBe(false);
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(redo).toBeDisabled();
  await undo.click();
  await page.getByRole('textbox', { name: '章节正文', exact: true }).fill('新的改动');
  await expect(redo).toBeDisabled();
});

test('whole book formatting confirms the affected chapters and can be undone from the book menu', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="book:1"]').click();
  await page.locator('[data-action="chapter:0"]').click();
  const body = page.getByRole('textbox', { name: '章节正文', exact: true });
  const original = await body.innerText();
  await page.getByRole('button', { name: '返回目录', exact: true }).click();
  await page.getByRole('button', { name: '书籍菜单', exact: true }).click();
  await page.locator('[data-action="format-book"]').click();
  await expect(page.locator('#sheet .consequence')).toContainText('不可撤销');
  await page.locator('[data-action="apply-format:book"]').click();
  await expect(page.locator('#sheet')).not.toBeVisible();
  await page.getByRole('button', { name: '书籍菜单', exact: true }).click();
  await expect(page.locator('[data-action="undo-book-change"]')).toHaveText('撤销全书排版');
  await page.locator('[data-action="undo-book-change"]').click();
  await page.locator('[data-action="chapter:0"]').click();
  await expect(body).toHaveText(original);
  await page.getByRole('button', { name: '返回目录', exact: true }).click();
  await page.getByRole('button', { name: '书籍菜单', exact: true }).click();
  await page.locator('[data-action="format-book"]').click();
  await expect(page.locator('#sheet .consequence')).toContainText('不可撤销');
  await page.locator('[data-action="apply-format:book"]').click();
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await page.locator('[data-action="book:1"]').click();
  await page.getByRole('button', { name: '书籍菜单', exact: true }).click();
  await expect(page.locator('[data-action="undo-book-change"]')).toHaveCount(0);
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.locator('.chapter-page')).toBeVisible();
});

test.describe('章节管理触屏', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 782 } });

  test('深处长按只选一章，独立点击、删除与退出保持原处', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-action="home-menu"]').click();
    await selectTxt(page, '长卷.txt', Array.from({ length: 1500 }, (_, i) => '第' + (i + 1) + '章\n正文。\n').join(''));
    await page.locator('#txt-confirm').click();
    await page.locator('.book').filter({ hasText: '长卷' }).click();
    await page.locator('.chapter-list').evaluate(list => {
      const height = parseFloat(getComputedStyle(list).getPropertyValue('--row-height'));
      scrollBy(0, list.getBoundingClientRect().top + 1000 * height - 315);
    });
    const row = page.locator('[data-action="chapter:1000"]');
    await expect(row).toBeInViewport();
    const rect = (await row.boundingBox())!;
    const client = await page.context().newCDPSession(page);
    const point = { x: 126, y: rect.y + rect.height / 2 };
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await expect(page.locator('.chapter-managing')).toBeVisible();
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const selected = page.locator('[data-action="select-chapter:1000"]');
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.chapter-toolbar')).toContainText('已选 1 / 1500 章');
    expect(Math.abs((await selected.boundingBox())!.y - rect.y)).toBeLessThan(2);
    await selected.tap();
    await expect(selected).toHaveAttribute('aria-pressed', 'false');
    await selected.tap();
    await page.locator('[data-action="delete-chapters"]').tap();
    await page.locator('[data-action="confirm-chapters"]').tap();
    await expect(selected).toContainText('第1002章');
    expect(Math.abs((await selected.boundingBox())!.y - rect.y)).toBeLessThan(2);
    await page.getByRole('button', { name: '完成', exact: true }).tap();
    await expect(row).toContainText('第1002章');
    expect(Math.abs((await row.boundingBox())!.y - rect.y)).toBeLessThan(2);
  });
});

test('按移动前的章号定位，拒绝已选目标，保持多选原序', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="home-menu"]').click();
  await selectTxt(page, '调序.txt', '第1章\n一\n第2章\n二\n第3章\n三\n第4章\n四\n第5章\n五');
  await page.locator('#txt-confirm').click();
  await page.locator('.book').filter({ hasText: '调序' }).click();
  await page.locator('[data-action="manage-chapters"]').click();
  const choose = (index: number) => page.locator('[data-action="select-chapter:' + index + '"]').click();
  const move = () => page.locator('[data-action="move-chapters"]').click();
  const after = async (n: number) => {
    await page.locator('#move-chapters-form input').fill(String(n));
    await page.locator('#move-chapters-form button').click();
  };
  const rows = page.locator('.chapter-row strong');
  await choose(0);
  await move();
  await after(3);
  await expect(rows).toHaveText(['第2章', '第3章', '第1章', '第4章', '第5章']);
  await choose(0);
  await move();
  await after(3);
  await expect(page.locator('#move-chapters-form')).toBeVisible();
  await after(4);
  await expect(rows).toHaveText(['第3章', '第4章', '第2章', '第1章', '第5章']);
});
