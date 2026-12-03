import { expect, test, type Page } from '@playwright/test';
import { LLM_READY, enhancedTab, fakeServers, noteOf, openApp, openNote, seedNotes, STORE_KEY, toastWith } from './helpers';

// P9 dải gợi ý thư mục ở .meta-row: model trả thu_muc cùng bản tóm tắt, Nhận/Bỏ ngay tại chỗ, không hộp thoại.

const ID = 'n-fs-loose';
const looseNote = () => ({ id: ID, title: 'Họp với đối tác', date: '2026-10-02', start: '14:00', end: '14:30', calendar: false, attendees: ['me', 'minh'], folder: '', tags: [], template: 'general', duration: 30, raw: '- Chốt lịch giao hàng', transcript: [['me', 'Mình chốt lịch giao hàng tuần sau nhé.', 0], ['minh', 'Ok, gửi kế hoạch thứ Tư.', 4]], enhanced: null });
const strip = (page: Page) => page.locator('.meta-row .folder-suggest');

async function summarize(page: Page, folder: string) {
  await fakeServers(page, { folder });
  await openApp(page, { settings: LLM_READY });
  await seedNotes(page, [looseNote()]);
  await openNote(page, ID);
  await expect(strip(page)).toHaveCount(0);
  await page.locator('[data-action="enhance"]').click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  await expect(page.locator('#modal-root')).toBeEmpty();
}

test('gợi ý thư mục đã có: dải hiện, Nhận chuyển vào, Hoàn tác trả lại, rồi Bỏ thì dải mất', async ({ page }) => {
  await summarize(page, 'Customers');
  await expect(strip(page)).toContainText('AI suggests:');
  await expect(strip(page)).toContainText('Customers');
  await expect(strip(page)).toHaveAttribute('title', 'Suggested by Ollama · qwen2.5:7b');
  await expect(page.locator('#sr-live')).toHaveText(/AI suggests folder Customers/);
  await expect(strip(page).locator('[data-action="folder-suggest-dismiss"]')).toHaveAttribute('aria-label', 'Dismiss folder suggestion Customers');

  await strip(page).locator('[data-action="folder-suggest-accept"]').click();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.locator('#folder-select')).toHaveValue('khach-hang');
  await expect(page.locator('#folder-select-cb')).toBeFocused();
  const t = toastWith(page, 'Moved to folder “Customers”.');
  await expect(t).toBeVisible();
  expect((await noteOf(page, ID)).folder).toBe('khach-hang');
  await expect(page.locator('#modal-root')).toBeEmpty();

  await t.locator('[data-toast-undo]').click();
  await expect(page.locator('#folder-select')).toHaveValue('');
  await expect(strip(page)).toBeVisible();
  await expect(strip(page).locator('[data-action="folder-suggest-accept"]')).toBeFocused();
  expect((await noteOf(page, ID)).folderSuggest).toMatchObject({ folderId: 'khach-hang' });

  await strip(page).locator('[data-action="folder-suggest-dismiss"]').click();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.locator('#folder-select-cb')).toBeFocused();
  await expect(page.locator('#toast-root .toast', { hasText: /folder/i })).toHaveCount(0);
  expect((await noteOf(page, ID)).folderSuggest).toBeNull();
  await expect(page.locator('#modal-root')).toBeEmpty();
});

test('gợi ý thư mục mới: Nhận tạo thư mục, Hoàn tác xoá thư mục vừa tạo', async ({ page }) => {
  await summarize(page, 'Đối tác');
  await expect(strip(page)).toContainText('New folder “Đối tác”');
  await strip(page).locator('[data-action="folder-suggest-accept"]').click();
  const t = toastWith(page, 'Created folder “Đối tác” and moved the note into it.');
  await expect(t).toBeVisible();
  await expect(page.locator('#folder-select option:checked')).toHaveText('Đối tác');
  await t.locator('[data-toast-undo]').click();
  await expect(strip(page)).toContainText('New folder “Đối tác”');
  const names = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).folders.map((f: any) => f.name), STORE_KEY);
  expect(names).not.toContain('Đối tác');
});

test('tự chọn thư mục ở ô Thư mục cũng bỏ gợi ý', async ({ page }) => {
  await summarize(page, 'Customers');
  await expect(strip(page)).toBeVisible();
  await page.locator('#folder-select').selectOption('san-pham');
  await expect(strip(page)).toHaveCount(0);
  await page.locator('#folder-select').selectOption('');
  await expect(strip(page)).toHaveCount(0);
  expect((await noteOf(page, ID)).folderSuggest).toBeNull();
});

test('khổ 390px: dải xuống dòng, không tràn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await summarize(page, 'Kế hoạch phát hành quý bốn');
  await expect(strip(page)).toBeVisible();
  const over = await page.evaluate(() => {
    const s = document.querySelector('.folder-suggest')!.getBoundingClientRect();
    return { right: s.right, vw: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth };
  });
  expect(over.right).toBeLessThanOrEqual(over.vw);
  expect(over.scroll).toBeLessThanOrEqual(over.vw);
});
