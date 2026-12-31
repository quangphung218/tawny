import { expect, test, type Page } from '@playwright/test';
import { BOOKING, openNote, quickBooking, soundReady, stored } from './meeting';

/* #394, mảnh 4: ghi chú chỉ có tóm tắt nhanh, chưa có AI viết biên bản. Các câu có thể là quyết định, chép nguyên, mỗi câu một nút phát */
test.use({ viewport: { width: 1280, height: 820 } });
const au = (page: Page) => page.evaluate(() => { const a = document.querySelector('#note-audio') as HTMLAudioElement; return { at: a.currentTime, paused: a.paused }; });
const rows = (page: Page) => page.locator('.is-maybe > li');
const fits = (page: Page) => page.evaluate(() => { const m = document.querySelector('.main')!; return Math.max(m.scrollWidth - m.clientWidth, document.documentElement.scrollWidth - innerWidth); });

test('nói rõ chưa có AI; các câu đúng nguyên văn, có tên, giờ, màu; Chọn AI để viết là nút chính', async ({ page }) => {
  await openNote(page, quickBooking());
  await expect(page.locator('.enh-noai h3')).toHaveText('Chưa có AI viết biên bản');
  await expect(page.locator('.enh-noai p')).toHaveText('Đây là các câu có thể là quyết định, lấy nguyên từ lời thoại.');
  await expect(rows(page).locator('.dec-text')).toHaveText([6, 12, 17].map(i => BOOKING[i]![1]));
  await expect(rows(page).locator('.quote-who')).toHaveText(['Bạn 01:07', 'Bạn 02:54', 'Bạn 05:31']); await expect(rows(page).first()).toHaveAttribute('data-v', 'me');
  await expect(page.locator('.enh-noai .btn-primary')).toHaveText('Chọn AI để viết'); await expect(page.locator('.toolbar [data-action="open-share"]')).not.toHaveClass(/btn-primary/);
  // Không gọi các câu này là quyết định: không cờ, không số
  await expect(page.locator('.strip-flag, .dec-num, .enh-decided')).toHaveCount(0);
  await page.locator('.enh-noai .btn-primary').click(); await expect(page.locator('#modal-root [role="dialog"]')).toContainText('AI');
});

test('nút phát: chạy từ đầu câu, dừng ở cuối câu, bấm lại thì dừng, trang không cuộn', async ({ page }) => {
  await openNote(page, quickBooking()); await soundReady(page); const play = page.getByRole('button', { name: 'Nghe câu 2, Bạn, 02:54' });
  const top = await page.locator('.main').evaluate(m => m.scrollTop); await play.click(); await expect.poll(async () => (await au(page)).paused).toBe(false);
  const { at } = await au(page); expect(at).toBeGreaterThanOrEqual(174.7); expect(at).toBeLessThan(177); await expect(play).toHaveAttribute('aria-pressed', 'true'); expect(await page.locator('.main').evaluate(m => m.scrollTop)).toBe(top);
  await play.press('Space'); await expect.poll(async () => (await au(page)).paused).toBe(true); await expect(play).toHaveAttribute('aria-pressed', 'false');
  // Phát nhanh để tới cuối câu (182,4 giây): dừng ở đó, không sang câu sau
  await page.evaluate(() => { (document.querySelector('#note-audio') as HTMLAudioElement).playbackRate = 4; }); await play.press('Space'); await expect.poll(async () => (await au(page)).paused).toBe(false);
  await expect.poll(async () => (await au(page)).paused, { timeout: 8000 }).toBe(true); const end = (await au(page)).at; expect(end).toBeGreaterThan(181.8); expect(end).toBeLessThan(183.2);
});

test('đang phát một câu mà bấm dải: điểm dừng của câu không còn tác dụng', async ({ page }) => {
  await openNote(page, quickBooking()); await soundReady(page); await rows(page).nth(1).locator('.quote-play').click(); await expect.poll(async () => (await au(page)).paused).toBe(false);
  await page.evaluate(() => { (document.querySelector('#note-audio') as HTMLAudioElement).playbackRate = 8; });
  await page.locator('#strip-hit').press('ArrowLeft'); await expect.poll(async () => (await au(page)).at, { timeout: 8000 }).toBeGreaterThan(186); expect((await au(page)).paused).toBe(false);
});

test('không có file ghi âm: không có nút phát; câu lấy từ ghi chú tay: không có người nói và giờ', async ({ page }) => {
  const n = quickBooking({ raw: 'Chốt thuê thêm một người' }); delete n.audio; n.enhanced.decisions.unshift('Chốt thuê thêm một người'); n.enhanced.times.decisions.unshift(null);
  await openNote(page, n); await expect(rows(page)).toHaveCount(4); await expect(page.locator('.quote-play')).toHaveCount(0); await expect(rows(page).first().locator('.quote-who')).toHaveCount(0); await expect(rows(page).first()).toHaveAttribute('data-v', 'none');
  await expect(page.locator('.enh-noai p')).toHaveText('Đây là các câu có thể là quyết định, lấy nguyên từ ghi chú và lời thoại.');
});

test('không có câu nào: chỉ có tiêu đề và nút, không có khung rỗng', async ({ page }) => {
  const n = quickBooking(); n.enhanced.decisions = []; n.enhanced.times.decisions = []; await openNote(page, n);
  await expect(page.locator('.enh-noai h3')).toBeVisible(); await expect(page.locator('.enh-noai p, .enh-maybe')).toHaveCount(0);
});

test('sửa hay xoá hết chữ của một câu vẫn lưu, số trong nhãn của nút phát dồn lại', async ({ page }) => {
  await openNote(page, quickBooking()); await rows(page).first().locator('.dec-text').fill(''); await page.locator('#note-title-input').focus();
  await expect(rows(page)).toHaveCount(2); await expect(page.getByRole('button', { name: 'Nghe câu 1, Bạn, 02:54' })).toBeVisible(); expect((await stored(page)).enhanced.decisions.filter(Boolean)).toHaveLength(2);
});

for (const theme of ['light', 'dark'] as const) for (const width of [1280, 360]) test(`không tràn ngang, nút phát 44 px (${theme}, ${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 820 }); await openNote(page, quickBooking(), { theme }); expect(await fits(page)).toBeLessThanOrEqual(0);
  const b = (await page.locator('.quote-play').first().boundingBox())!; expect([b.width, b.height]).toEqual([44, 44]);
});
