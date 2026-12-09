import { finishWelcome } from '../onboard-steps';
import { expect, test, type Page } from '@playwright/test';
import { freshStart, modal, openApp, settingsOf, toastWith } from './helpers';

// 10.10 Onboarding (#190: một màn chào). freshStart: giờ đóng băng 2026-10-02 13:45, xoá dữ liệu rồi mở app như lần đầu.

const card = (page: Page) => page.locator('#onboard-root .onboard-card');

async function expectWelcome(page: Page) {
  await expect(card(page).getByRole('heading', { level: 1, name: 'Hi, I’m Tawny' })).toBeVisible();
  await expect(card(page).locator('.ob-facts3 li')).toHaveCount(3);
  await expect(page.locator('#ob-name')).toBeFocused();
  await expect(page.locator('#app')).toBeHidden();
  // Không còn bước: không có dãy chấm, "Step n of 4", ô tích đồng ý
  await expect(card(page).locator('.dots, .eyebrow, #ob-agree')).toHaveCount(0);
}

test('OB-01 lần đầu mở app: một màn chào, focus ở ô tên', async ({ page }) => {
  await freshStart(page);
  await expectWelcome(page);
});

test('OB-01 sau Cài đặt › Dữ liệu › Đặt lại dữ liệu demo, tải lại trang thì hiện màn chào', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/settings');
  await page.locator('[data-action="reset-data"]').click();
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(toastWith(page, 'Demo data reset.')).toBeVisible();
  await page.reload();
  await expectWelcome(page);
});

for (const theme of ['light', 'dark'] as const) {
  test(`OB-02 màn chào vừa 1280×820 không cuộn (${theme}); nút Bắt đầu và câu đồng ý đều thấy`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1280, height: 820 });
    await freshStart(page);
    await expectWelcome(page);
    const size = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(size.sh, 'trang cuộn dọc').toBeLessThanOrEqual(size.ch);
    expect(size.sw, 'trang cuộn ngang').toBeLessThanOrEqual(size.cw);
    for (const sel of ['[data-action="ob-finish"]', '#ob-consent', '#ob-stt', '#ob-llm']) await expect(page.locator(sel)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#onboard-root .btn-primary')).toHaveCount(1);
  });
}

test('OB-03 Đọc chính sách đầy đủ: hộp có 7 mục; đóng hộp thì focus về link; chưa ghi đồng ý', async ({ page }) => {
  await freshStart(page);
  const link = page.getByRole('button', { name: 'Read the full policy' });
  await link.click();
  await expect(modal(page).getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
  await expect(modal(page).locator('.policy-list > li')).toHaveCount(7);
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
  expect((await settingsOf(page)).policyAccepted).toBeFalsy();
});

test('OB-05 gõ tên rồi bấm Bắt đầu bằng chuột: vào Trang chủ, lời chào, policyAccepted version 1, Quyền riêng tư ghi ngày đồng ý', async ({ page }) => {
  await freshStart(page);
  await expect(page.locator('[data-action="ob-finish"]')).not.toHaveAttribute('aria-disabled', /.*/);
  await finishWelcome(page, 'Alex Morgan');

  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator('#app')).toBeVisible();
  await expect(toastWith(page, 'Welcome, Alex Morgan. You can change calendars, note templates and language in Settings.')).toBeVisible();
  await expect(page.locator('#home-title')).toContainText('Alex Morgan');
  const s = await settingsOf(page);
  expect(s.onboarded).toBe(true);
  expect(s.name).toBe('Alex Morgan');
  expect(s.policyAccepted).toEqual({ at: new Date('2026-10-02T13:45:00').getTime(), version: 1 });

  await page.goto('/#/settings');
  await expect(page.locator('#privacy-policy summary')).toContainText('You agreed on 10/2/2026');
});

test('OB-06 Enter trong ô tên = Bắt đầu; bỏ trống tên thì vào app và gọi "you"', async ({ page }) => {
  await freshStart(page);
  await page.locator('#ob-name').press('Enter');
  await expect(page.locator('#onboard-root')).toBeEmpty();
  expect((await settingsOf(page)).name).toBe('');
  await expect(toastWith(page, 'Welcome, you.')).toBeVisible();
});

test('OB-07 tên đang gõ giữ nguyên khi đổi giao diện sáng/tối (màn vẽ lại)', async ({ page }) => {
  await freshStart(page);
  await page.locator('#ob-name').fill('Lan Anh');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#ob-name')).toHaveValue('Lan Anh');
  await page.locator('[data-action="ob-finish"]').click();
  expect((await settingsOf(page)).name).toBe('Lan Anh');
});

test('OB-08 đã qua onboarding, tải lại trang: vào thẳng Trang chủ, không hiện màn chào', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/home');
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#onboard-root')).toBeEmpty();
  await expect(page.locator('#ob-name')).toHaveCount(0);
});
