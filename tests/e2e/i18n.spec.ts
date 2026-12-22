import { expect, test, type Page } from '@playwright/test';

/* i18n: cài mới theo ngôn ngữ của máy (#318; mặc định của Playwright là máy tiếng Anh, playwright.config.ts) với tên Tawny; Cài đặt › Language đổi sang Tiếng Việt thì Home, Cài đặt và trình soạn đổi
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

const langs = (page: Page) => page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!).settings; return [s.uiLang, s.language]; }, STORE_KEY);

test.describe('máy tiếng Việt (#318)', () => {
  test.use({ locale: 'vi-VN' });

  test('cài mới: màn chào tiếng Việt từ lần vẽ đầu, ngôn ngữ cuộc họp Tiếng Việt, dữ liệu mẫu tiếng Việt', async ({ page }) => {
    // Ghi lại mọi tiêu đề màn chào và <html lang> từng có, kể cả khung hình đầu: không được nháy tiếng Anh rồi mới đổi
    await page.addInitScript(() => {
      const w = window as any; w.__seen = [];
      const note = (v: string | null | undefined) => { if (v && !w.__seen.includes(v)) w.__seen.push(v); };
      new MutationObserver(() => {
        const h = document.querySelector('#ob-title'); if (h) { note(h.textContent); note(document.documentElement.lang); }
      }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
    });
    await page.goto('/');
    await expect(page.locator('#ob-title')).toHaveText('Chào bạn, mình là Tawny');
    await expect(page.locator('[data-action="ob-finish"]')).toContainText('Bắt đầu dùng Tawny');
    expect(await page.evaluate(() => (window as any).__seen)).toEqual(['Chào bạn, mình là Tawny', 'vi']);
    expect(await langs(page)).toEqual(['vi', 'vi']);
    await page.locator('[data-action="ob-finish"]').click();
    await expect(page.locator('#home-title')).toContainText(/^Chào buổi/);
    await page.goto('/#/settings');
    await expect(page.locator('select#lang-select')).toHaveValue('vi');
    await page.goto('/#/note/n-standup-0210');
    await expect(page.locator('#note-title-input')).not.toHaveValue('Product team standup');
    expect(await langs(page)).toEqual(['vi', 'vi']);
  });

  test('dữ liệu đã có bằng English: mở lại vẫn English, ngôn ngữ cuộc họp giữ nguyên', async ({ page }) => {
    await freshOnboarded(page, '#/settings');
    await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!); s.settings.uiLang = 'en'; s.settings.language = 'en'; delete s.settings.languageFollowsUi; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
    await page.reload();
    await expect(page.locator('#settings-title')).toHaveText('Settings');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await langs(page)).toEqual(['en', 'en']);
  });
});

test('#318 đổi Language: ngôn ngữ cuộc họp đổi theo khi chưa tự chọn, giữ khi đã chọn Tự nhận diện', async ({ page }) => {
  await freshOnboarded(page, '#/settings');
  const ui = page.locator('#ui-lang-select'); const meeting = page.locator('select#lang-select');
  await expect(meeting).toHaveValue('en');
  await ui.selectOption('vi');
  await expect(meeting).toHaveValue('vi');
  expect(await langs(page)).toEqual(['vi', 'vi']);

  await meeting.selectOption('auto');
  await ui.selectOption('en');
  await expect(page.locator('#settings-title')).toHaveText('Settings');
  await expect(meeting).toHaveValue('auto');
  expect(await langs(page)).toEqual(['en', 'auto']);
});
