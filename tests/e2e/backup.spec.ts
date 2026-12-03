import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openApp, STORE_KEY, toastWith } from './ai/helpers';

/* #91: Cài đặt › Dữ liệu › Sao lưu tải một file JSON; Khôi phục từ chính file đó qua hộp xác nhận đưa dữ liệu về như lúc sao lưu.
   File hỏng thì báo lỗi, không mở hộp xác nhận, dữ liệu giữ nguyên. */
const store = (page: import('@playwright/test').Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);

test('Sao lưu tải file; sửa dữ liệu; Khôi phục từ file đó qua hộp xác nhận đưa dữ liệu về như cũ; file hỏng thì không đổi gì', async ({ page }, info) => {
  await openApp(page);
  // Một key ở bản web (nằm trong localStorage): không được nằm trong file sao lưu
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.ai.profiles.openai = { model: 'gpt-x', key: 'sk-E2E-SECRET-1' }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  const before = await store(page);

  await page.goto('/#/settings');
  const data = page.locator('#s-data');
  await expect(data).toContainText('Không gồm file ghi âm và API key');
  const [dl] = await Promise.all([page.waitForEvent('download'), data.locator('[data-action="backup"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/^cu-not-sao-luu-\d{4}-\d{2}-\d{2}\.json$/);
  const file = info.outputPath('backup.json');
  await dl.saveAs(file);
  const text = readFileSync(file, 'utf8');
  expect(text).not.toContain('sk-E2E-SECRET-1');
  expect(JSON.parse(text).state.notes.length).toBe(before.notes.length);

  // Sau khi sao lưu: xoá bớt ghi chú, đổi tiêu đề
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.notes = s.notes.slice(0, 1); s.notes[0].title = 'Đã sửa sau sao lưu'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  await page.goto('/#/settings');

  // File hỏng: báo lỗi, không hộp xác nhận, dữ liệu giữ nguyên
  const broken = info.outputPath('broken.json');
  writeFileSync(broken, text.slice(0, 200));
  const [bad] = await Promise.all([page.waitForEvent('filechooser'), data.locator('[data-action="restore"]').click()]);
  await bad.setFiles(broken);
  await expect(toastWith(page, 'không phải bản sao lưu của Cú Nốt')).toBeVisible();
  await expect(page.locator('#modal-root')).toBeEmpty();
  expect((await store(page)).notes.map((n: any) => n.title)).toEqual(['Đã sửa sau sao lưu']);

  // Khôi phục: hộp xác nhận nói số ghi chú trong file và file ghi âm không nằm trong bản sao lưu
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), data.locator('[data-action="restore"]').click()]);
  await fc.setFiles(file);
  await expect(page.locator('#modal-title')).toHaveText('Khôi phục bản sao lưu?');
  await expect(page.locator('#modal-root')).toContainText(`Bản sao lưu có ${before.notes.length} ghi chú`);
  await expect(page.locator('#modal-root')).toContainText('File ghi âm không nằm trong bản sao lưu');
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect(toastWith(page, `Đã khôi phục ${before.notes.length} ghi chú.`)).toBeVisible();

  // Như lúc sao lưu (state trong file); key của máy này (bản web) vẫn giữ
  const want = JSON.parse(text).state; want.settings.ai.profiles.openai.key = 'sk-E2E-SECRET-1';
  expect(want.notes).toEqual(before.notes);
  expect(await store(page)).toEqual(want);
  await page.reload();
  expect(await store(page)).toEqual(want);
  await expect(page.locator('#view')).toBeVisible();
});
