import { expect, test, type Page } from '@playwright/test';

// Lớp phủ sau khi tách module: bảng lệnh Ctrl/⌘+K, hộp thoại, Tab chạy vòng trong hộp, Esc đóng và trả focus.
const STORE_KEY = 'tawny-v1';

async function openApp(page: Page) {
  await page.clock.setFixedTime(new Date('2026-10-02T13:45:00'));
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await page.locator('#view .screen-head, #view h1').first().waitFor();
}

test('Ctrl/⌘+K mở bảng lệnh, khoá nền, Esc đóng', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await openApp(page);

  await page.keyboard.press('ControlOrMeta+KeyK');
  await expect(page.locator('#palette-root .palette')).toBeVisible();
  await expect(page.locator('#palette-input')).toBeFocused();
  await expect(page.locator('#app')).toHaveAttribute('inert', '');

  await page.keyboard.type('standup');
  const titles = page.locator('#palette-list .palette-item strong');
  await expect(titles.filter({ hasText: /^Product team standup$/ })).toHaveCount(1);
  await expect(titles.filter({ hasText: /^Morning Star project kickoff$/ })).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(page.locator('#palette-root')).toBeEmpty();
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
  expect(errors).toEqual([]);
});

test('hộp thoại giữ Tab vòng bên trong, Esc đóng và trả focus về nút đã mở', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await openApp(page);

  // #189: nút phím tắt ở chân thanh bên bỏ; ? mở bảng phím tắt từ control đang focus
  const opener = page.locator('#sidebar :is(.nav-item, .rail-btn)[href="#/tasks"]');
  await opener.focus();
  await page.keyboard.press('?');
  const dialog = page.locator('#modal-root [role="dialog"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-labelledby', 'modal-title');
  await expect(page.locator('#app')).toHaveAttribute('inert', '');

  const inModal = () => page.evaluate(() => document.getElementById('modal-root')!.contains(document.activeElement));
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); expect(await inModal()).toBe(true); }
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Shift+Tab'); expect(await inModal()).toBe(true); }

  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
  await expect(opener).toBeFocused();
  expect(errors).toEqual([]);
});
