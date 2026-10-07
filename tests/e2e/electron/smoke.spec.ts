import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched } from './launch';

// Vỏ Electron (electron/main.ts): nạp qua app://cu-not, menu riêng không có Reload.

test.describe.configure({ mode: 'serial' });

let run: Launched;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  // Biên dịch electron/ và lần mở đầu (có thể phải tải binary Electron) lâu hơn 30 giây mặc định.
  test.setTimeout(180_000);
  run = await launchApp();
  ({ app, page } = run);
});

test.afterAll(async () => { await run?.close(); });

test('mở app qua app://cu-not và thấy Trang chủ', async () => {
  expect(await page.evaluate(() => window.location.href)).toMatch(/^app:\/\/cu-not\//);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  await expect(page.locator('#sidebar .nav-item[aria-current="page"]', { hasText: 'Trang chủ' })).toBeVisible();
});

test('menu bản build không có Reload, ⌘R không tải lại và không bắt đầu ghi', async () => {
  const roles = await app.evaluate(({ Menu }) => {
    const out: string[] = [];
    const walk = (m: any) => m?.items.forEach(i => { if (i.role) out.push(i.role.toLowerCase()); walk(i.submenu ?? null); });
    walk(Menu.getApplicationMenu());
    return out;
  });
  expect(roles).not.toContain('reload');
  expect(roles).not.toContain('forcereload');
  expect(roles).toContain('copy');
  expect(roles).toContain('paste');

  const noteId = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes[0].id, STORE_KEY);
  await page.evaluate(id => { location.hash = '#/note/' + id; (window as any).__notReloaded = true; }, noteId);
  await page.locator('#view .title-input').first().waitFor();
  await page.locator('#view').focus();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+R' : 'Control+R');
  await page.keyboard.press('F5');
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as any).__notReloaded)).toBe(true);
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(page.locator('.rec-pill')).toHaveCount(0);
});
