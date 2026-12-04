import { expect, test, type Page } from '@playwright/test';

/* i18n: cài mới hiện English với tên Tawny; Cài đặt › Language đổi sang Tiếng Việt thì Home, Cài đặt và trình soạn đổi
   ngay, <html lang> đổi theo, mở lại app vẫn giữ lựa chọn. Đổi ngôn ngữ ở màn Cài đặt không làm mất chữ đang gõ. */

const STORE_KEY = 'tawny-v1';

// SpeechRecognition.available (màn Cài đặt) làm renderer Chromium headless crash, như parity.spec.ts: bỏ API này
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
});

/** Cài mới rồi bỏ qua phần làm quen (đặt onboarded như parity.spec.ts), mở màn `hash` */
async function freshOnboarded(page: Page, hash = '#/home') {
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.goto('/' + hash);
  await page.reload();
}
const uiLang = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k)!).settings.uiLang, STORE_KEY);

test('cài mới: giao diện English, tên Tawny, dữ liệu mẫu English', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Tawny — AI meeting notes');
  await expect(page.getByText('Hi, I’m Tawny')).toBeVisible();
  expect(await uiLang(page)).toBe('en');
  await freshOnboarded(page, '#/notes');
  await expect(page.locator('#sidebar .brand-name')).toHaveText('Tawny');
  await expect(page.getByText('Product team standup').first()).toBeVisible();
  // Không còn tên cũ của app (ghép từ mảnh để guard tests/unit/old-name-guard.test.ts không bắt chính dòng này)
  await expect(page.locator('body')).not.toContainText(new RegExp(['C' + 'ú Nốt', 'Cu' + 'Not'].join('|'), 'i'));
});

test('đổi Language sang Tiếng Việt: Home, Cài đặt, trình soạn đổi ngay; mở lại vẫn giữ', async ({ page }) => {
  await freshOnboarded(page, '#/settings');
  await expect(page.locator('#settings-title')).toHaveText('Settings');
  await page.locator('#ui-lang-select').selectOption('vi');
  await expect(page.locator('#settings-title')).toHaveText('Cài đặt');
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  // #68: tiêu đề cửa sổ theo màn đang xem
  await expect(page).toHaveTitle('Cài đặt · Tawny');
  expect(await uiLang(page)).toBe('vi');

  await page.goto('/#/home');
  await expect(page.locator('#home-title')).toContainText(/^Chào buổi/);
  await page.goto('/#/note/n-standup-0210');
  await expect(page.locator('#view')).toContainText('Ghi chú của tôi');

  // Mở lại app: vẫn tiếng Việt; dữ liệu mẫu đã tạo bằng English thì giữ nguyên (không dịch dữ liệu đã lưu)
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  await page.goto('/#/settings');
  await expect(page.locator('#settings-title')).toHaveText('Cài đặt');
  await expect(page.locator('#ui-lang-select')).toHaveValue('vi');
  await page.goto('/#/notes');
  await expect(page.getByText('Product team standup').first()).toBeVisible();

  // Đổi lại English
  await page.goto('/#/settings');
  await page.locator('#ui-lang-select').selectOption('en');
  await expect(page.locator('#settings-title')).toHaveText('Settings');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('đổi Language không làm mất chữ đang gõ ở Tên hiển thị và Câu thông báo', async ({ page }) => {
  await freshOnboarded(page, '#/settings');
  await page.locator('#acc-name').fill('Chưa lưu tên');
  await page.locator('#consent-text').fill('Câu thông báo đang gõ dở');
  await page.locator('#ui-lang-select').selectOption('vi');
  await expect(page.locator('#settings-title')).toHaveText('Cài đặt');
  await expect(page.locator('#acc-name')).toHaveValue('Chưa lưu tên');
  await expect(page.locator('#consent-text')).toHaveValue('Câu thông báo đang gõ dở');
});
