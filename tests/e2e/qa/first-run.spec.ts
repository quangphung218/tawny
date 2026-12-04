import { expect, test } from '@playwright/test';
import { QaApp, knownBug } from './harness';

/* Lần đầu mở app (test-plan mục 1, FR-01 đến FR-05): người dùng văn phòng, dữ liệu trống. */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

test('FR-01 lần đầu mở: gõ tên, đồng ý chính sách, vào Trang chủ được chào đúng tên; mở lại không hỏi lại', async () => {
  q = await QaApp.open({ onboard: 'none' });
  const p = q.page;
  await expect(p.locator('#onboard-root')).toContainText('Bước 1 / 2');
  await q.onboardUi('Nguyễn Thị Hương');
  await expect(p.locator('#view h1').first()).toContainText('Nguyễn Thị Hương');
  await q.quitAndReopen();
  await expect(q.page.locator('#onboard-root')).toBeEmpty();
  await expect(q.page.locator('#view h1').first()).toContainText('Nguyễn Thị Hương');
});

test('FR-02 bấm Đồng ý và tiếp tục khi chưa tích ô: không qua, báo lỗi và đưa focus về ô tích', async () => {
  q = await QaApp.open({ onboard: 'none' });
  const p = q.page;
  await p.locator('#ob-name').fill('Lan');
  await p.locator('[data-form="ob-name"] button[type="submit"]').click();
  await p.locator('[data-action="ob-agree-next"]').click({ force: true });
  await expect(p.locator('#ob-agree-field')).toHaveClass(/has-error/);
  await expect(p.locator('#ob-agree-err')).toHaveText('Tích vào ô này để bắt đầu dùng Tawny.');
  await expect(p.locator('#ob-agree')).toBeFocused();
  await expect(p.locator('#onboard-root')).toContainText('Bước 2 / 4');
});

test('FR-03 tên có dấu, emoji và khoảng trắng thừa: lưu gọn, hiện nguyên văn', async () => {
  q = await QaApp.open({ onboard: 'none' });
  await q.onboardUi('  Nguyễn Thị Hương 🌸  ');
  await expect(q.page.locator('#view h1').first()).toContainText('Nguyễn Thị Hương 🌸!');
  expect((await q.store()).settings.name).toBe('Nguyễn Thị Hương 🌸');
});

test('FR-04 bỏ trống tên: Cài đặt › Tài khoản không tự điền chữ "bạn" như một cái tên', async () => {
  knownBug('P28-D5');
  q = await QaApp.open({ onboard: 'none' });
  await q.onboardUi('');
  await q.go('#/settings');
  await expect(q.page.locator('#acc-name')).toHaveValue('');
});

test('FR-05 vừa qua onboarding, chưa có model: Trang chủ nhắc bước Kết nối model và dẫn tới Model AI', async () => {
  knownBug('NAVI-2');
  q = await QaApp.open({ onboard: 'none' });
  await q.onboardUi('Hương');
  // Quyết định 23/10: lần đầu mở có bước "Kết nối model" ngay sau onboarding, trước khi người dùng ghi âm
  const nudge = q.page.locator('#view a[href="#/ai"], #view [data-action*="ai"], #view button', { hasText: /model/i });
  await expect(nudge.first()).toBeVisible({ timeout: 5_000 });
});
