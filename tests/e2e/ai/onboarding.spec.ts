import { skipSetupSteps } from '../onboard-steps';
import { expect, test, type Page } from '@playwright/test';
import { freshStart, modal, openApp, settingsOf, toastWith } from './helpers';

// 10.10 Onboarding. freshStart: giờ đóng băng 2026-10-02 13:45, xoá dữ liệu rồi mở app như lần đầu.

const card = (page: Page) => page.locator('#onboard-root .onboard-card');
const finish = (page: Page) => page.locator('[data-action="ob-agree-next"]');

async function toStep2(page: Page) {
  await page.locator('#ob-name').fill('Alex Morgan');
  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  await expect(card(page).locator('.eyebrow')).toHaveText('Step 2 of 4');
}
async function expectStep1(page: Page) {
  await expect(card(page).locator('.eyebrow')).toHaveText('Step 1 of 4');
  await expect(card(page).locator('.dots i')).toHaveCount(4);
  await expect(card(page).locator('.dots i.is-on')).toHaveCount(1);
  await expect(page.locator('#ob-name')).toBeFocused();
  await expect(page.locator('#app')).toBeHidden();
}

test('OB-01 lần đầu mở app: "Bước 1 / 4", 4 chấm tiến độ, focus ở ô tên', async ({ page }) => {
  await freshStart(page);
  await expectStep1(page);
});

test('OB-01 sau Cài đặt › Dữ liệu › Đặt lại dữ liệu demo, tải lại trang thì hiện onboarding', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/settings');
  await page.locator('[data-action="reset-data"]').click();
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(toastWith(page, 'Demo data reset.')).toBeVisible();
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
  await expect(err).toHaveText('Check this box to start using Tawny.');
  const color = await err.evaluate(el => getComputedStyle(el).color);
  const [r, g, b] = color.match(/\d+/g)!.map(Number);
  expect(r).toBeGreaterThan(g + 40);
  expect(r).toBeGreaterThan(b + 40);
  await expect(page.locator('#ob-agree')).toBeFocused();
  await expect(page.locator('#ob-agree')).toHaveAccessibleDescription('Check this box to start using Tawny.');
  await expect(card(page).locator('.eyebrow')).toHaveText('Step 2 of 4');
  await expect(page.locator('#app')).toBeHidden();
  expect((await settingsOf(page)).onboarded).toBe(false);
});

test('OB-05 tích đồng ý, Để sau ở Micro và AI: nút hết mờ, vào Trang chủ, lời chào, Quyền riêng tư ghi ngày đồng ý', async ({ page }) => {
  await freshStart(page);
  await toStep2(page);
  await page.locator('#ob-agree-field label.check').click();
  await expect(page.locator('#ob-agree')).toBeChecked();
  await expect(finish(page)).not.toHaveAttribute('aria-disabled', /.*/);
  await skipSetupSteps(page);

  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#onboard-root')).toBeEmpty();
  await expect(toastWith(page, 'Welcome, Alex Morgan. You can change calendars, note templates and language in Settings.')).toBeVisible();
  const s = await settingsOf(page);
  expect(s.onboarded).toBe(true);
  expect(s.policyAccepted.version).toBe(1);

  await page.goto('/#/settings');
  await expect(page.locator('#privacy-policy summary')).toContainText('You agreed on 10/2/2026');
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
