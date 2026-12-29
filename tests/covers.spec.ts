import { test, expect } from './seed';

test('选图后压缩成不超过 480×640 的 JPEG', async ({ page }) => {
  await page.goto('/');
  // 在页面里用 canvas 生成一张 2000×3000 的 PNG
  const dataUrl = await page.evaluate(() => new Promise<string>(resolve => {
    const canvas = document.createElement('canvas');
    canvas.width = 2000; canvas.height = 3000;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#4682b4'; context.fillRect(0, 0, 2000, 3000);
    context.fillStyle = '#eeeeee'; context.fillRect(100, 100, 1800, 2800);
    context.fillStyle = '#333333'; for (let i = 0; i < 40; i++) context.fillRect(150, 150 + i * 70, 1700, 40);
    canvas.toBlob(blob => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(blob!);
    }, 'image/png');
  }));
  // 新建书籍时通过 #cover-file 上传
  await page.locator('[data-action="new-book"]').click();
  await page.locator('#cover-file').setInputFiles({ name: '大封面.png', mimeType: 'image/png', buffer: Buffer.from(dataUrl.split(',')[1], 'base64') });
  await expect(page.locator('.cover-picker img')).toBeVisible();
  await page.locator('#book-name').fill('带封面的书');
  await page.locator('#book-form button[type="submit"]').click();
  await expect(page.locator('.save-status')).toHaveText('已保存');
  // 保存后读 IndexedDB 的 cover:<id>：内容是 JPEG，且小于 200 000 字符
  const covers = await page.evaluate(() => new Promise<string[]>(resolve => {
    const result: string[] = [];
    const req = indexedDB.open('local-editing-preview');
    req.onsuccess = () => {
      const db = req.result;
      const cursor = db.transaction('records').objectStore('records').openCursor();
      cursor.onsuccess = () => {
        if (cursor.result) {
          const key = cursor.result.key as string;
          if (key.startsWith('cover:')) result.push((cursor.result.value as { value: string }).value);
          cursor.result.continue();
        } else { db.close(); resolve(result); }
      };
    };
  }));
  expect(covers).toHaveLength(1);
  expect(covers[0].startsWith('"data:image/jpeg')).toBe(true);
  expect(covers[0].length).toBeLessThan(200_000);
});

test('无图封面按书籍 id 稳定分配纸墨题签', async ({ page }) => {
  await page.goto('/');
  const covers = page.locator('.book .cover');
  await expect(covers).toHaveCount(2);
  await expect(covers.nth(0)).toHaveAttribute('style', /--cover-bg:var\(--cover-4\);--cover-ink:var\(--cover-4-ink\)/);
  await expect(covers.nth(1)).toHaveAttribute('style', /--cover-bg:var\(--cover-5\);--cover-ink:var\(--cover-5-ink\)/);
  await expect(covers.nth(0).locator('.cover-label strong')).toHaveText('雨停之后');
  await expect(covers.nth(0)).toHaveCSS('background-image', /print-4\.png/);
  await expect(covers.nth(0).locator('small')).toHaveText('林间');

  await page.locator('[data-action="new-book"]').click();
  await expect(page.locator('.cover-picker .cover-label strong')).toBeEmpty();
  await expect(page.getByRole('button', { name: '选择封面' })).toBeVisible();
});

test('长名保留卷号，列表显示全名，预览不挤压插画', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto('/');
  await page.locator('[data-action="new-book"]').click();
  await page.locator('#book-name').fill('候鸟越过群山的漫长旅程');
  const preview = page.locator('.cover-picker .cover-label strong');
  await expect(preview).toHaveText('候鸟越过群山的漫长旅程');
  await expect(preview.locator('span')).toHaveCount(2);
  const name = '候鸟越过群山的漫长旅程与海上拾遗集·第二卷';
  await page.locator('#book-name').fill(name);
  await expect(preview).toHaveText('候鸟越过群…第二卷');
  await expect(page.locator('.cover-picker .cover small')).toBeHidden();
  const boxes = await page.locator('.cover-picker .cover-label, .cover-picker .cover-label strong').evaluateAll(elements => elements.map(element => {
    const box = element.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  }));
  const [label, title] = boxes;
  expect(title.left).toBeGreaterThanOrEqual(label.left);
  expect(title.right).toBeLessThanOrEqual(label.right);
  expect(title.top).toBeGreaterThanOrEqual(label.top);
  expect(title.bottom).toBeLessThanOrEqual(label.bottom);
  expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator('#book-form button[type="submit"]').click();
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  const book = page.getByRole('button', { name, exact: true });
  await expect(book.locator('.cover-label')).toBeHidden();
  await expect(book.locator('.title-tail')).toBeVisible();
  await expect(book.locator('.title-tail')).toHaveText('第二卷');
  await page.locator('[data-action="home-menu"]').click();
  await page.locator('[data-action="view:list"]').click();
  await expect(book.locator('.book-name')).toHaveText(name);
  expect(await book.locator('.book-name').evaluate(el =>
    el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
});
