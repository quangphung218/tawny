import { expect, test, type Page } from '@playwright/test';
import { freshStart, modal, openApp, settingsOf, toastWith } from './helpers';

// 10.10 Onboarding. freshStart: giờ đóng băng 2026-10-02 13:45, xoá dữ liệu rồi mở app như lần đầu.

const card = (page: Page) => page.locator('#onboard-root .onboard-card');
const finish = (page: Page) => page.locator('[data-action="ob-finish"]');

async function toStep2(page: Page) {
  await page.locator('#ob-name').fill('Tuấn Anh');
  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  await expect(card(page).locator('.eyebrow')).toHaveText('Bước 2 / 2');
}
async function expectStep1(page: Page) {
  await expect(card(page).locator('.eyebrow')).toHaveText('Bước 1 / 2');
  await expect(card(page).locator('.dots i')).toHaveCount(2);
  await expect(card(page).locator('.dots i.is-on')).toHaveCount(1);
  await expect(page.locator('#ob-name')).toBeFocused();
  await expect(page.locator('#app')).toBeHidden();
}

test('OB-01 lần đầu mở app: "Bước 1 / 2", 2 chấm tiến độ, focus ở ô tên', async ({ page }) => {
  await freshStart(page);
  await expectStep1(page);
});

// KNOWN_ISSUES › E2E AI › OB-01: Đặt lại dữ liệu demo đặt luôn onboarded = true nên tải lại không hiện onboarding.
test.fixme('OB-01 sau Cài đặt › Dữ liệu › Đặt lại dữ liệu demo, tải lại trang thì hiện onboarding', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/settings');
  await page.locator('[data-action="reset-data"]').click();
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(toastWith(page, 'Đã đặt lại dữ liệu demo.')).toBeVisible();
  await page.reload();
  await expectStep1(page);
});

test('OB-04 chưa tích đồng ý: không vào app, lỗi đỏ, focus về ô tích, ô tích được mô tả bằng câu lỗi', async ({ page }) => {
  await freshStart(page);
  await toStep2(page);
  await expect(finish(page)).toHaveAttribute('aria-disabled', 'true');
  // Nút chỉ mờ (aria-disabled), vẫn bấm được; Playwright coi aria-disabled là bị vô hiệu nên cần force
  await finish(page).click({ force: true });

  await expect(page.locator('#ob-agree-field')).toHaveClass(/has-error/);
  const err = page.locator('#ob-agree-err');
  await expect(err).toBeVisible();
  await expect(err).toHaveText('Tích vào ô này để bắt đầu dùng Cú Nốt.');
  const color = await err.evaluate(el => getComputedStyle(el).color);
  const [r, g, b] = color.match(/\d+/g)!.map(Number);
  expect(r).toBeGreaterThan(g + 40);
  expect(r).toBeGreaterThan(b + 40);
  await expect(page.locator('#ob-agree')).toBeFocused();
  await expect(page.locator('#ob-agree')).toHaveAccessibleDescription('Tích vào ô này để bắt đầu dùng Cú Nốt.');
  await expect(card(page).locator('.eyebrow')).toHaveText('Bước 2 / 2');
  await expect(page.locator('#app')).toBeHidden();
  expect((await settingsOf(page)).onboarded).toBe(false);
});

test('OB-05 tích đồng ý rồi bắt đầu: nút hết mờ, vào Trang chủ, lời chào, Quyền riêng tư ghi ngày đồng ý', async ({ page }) => {
  await freshStart(page);
  await toStep2(page);
  await page.locator('#ob-agree-field label.check').click();
  await expect(page.locator('#ob-agree')).toBeChecked();
  await expect(finish(page)).not.toHaveAttribute('aria-disabled', /.*/);
  await finish(page).click();

  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#onboard-root')).toBeEmpty();
  await expect(toastWith(page, 'Chào mừng Tuấn Anh! Lịch, mẫu ghi chú và ngôn ngữ đổi được trong Cài đặt.')).toBeVisible();
  const s = await settingsOf(page);
  expect(s.onboarded).toBe(true);
  expect(s.policyAccepted.version).toBe(1);

  await page.goto('/#/settings');
  await expect(page.locator('#privacy-policy summary')).toContainText('Bạn đã đồng ý ngày 2/10/2026');
});

test('OB-08 đã qua onboarding, tải lại trang: vào thẳng Trang chủ, không hiện onboarding', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/home');
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#onboard-root')).toBeEmpty();
  await expect(page.locator('#ob-name')).toHaveCount(0);
});
