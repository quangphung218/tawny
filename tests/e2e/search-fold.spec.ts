import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/* #74: tìm không dấu ở màn Ghi chú và ⌘K, đoạn trích chỗ khớp, mở kết quả thì đến dòng lời thoại khớp. Dữ liệu mẫu tiếng Việt. */
const STORE_KEY = 'tawny-v1';
test.use({ viewport: { width: 1280, height: 820 } });

async function openApp(page: Page, hash: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  // App cài mới dùng dữ liệu mẫu English. Bộ dữ liệu mẫu tiếng Việt: để prototype (cùng origin) ghi kho như người dùng cũ,
  // giao diện tiếng Việt, rồi app nạp và nâng cấp kho đó (như seedVietnamese của parity.spec.ts)
  // Phông Google của prototype: không tải (chạy được khi mất mạng)
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route('**/__spec__/index.html', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: readFileSync('docs/spec/index.html', 'utf8') }));
  await page.goto('/__spec__/index.html#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; s.settings.uiLang = 'vi'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.goto('/' + hash); await page.reload();
  await page.locator('#view .screen').first().waitFor();
}

test('Ghi chú: "phong van" tìm được "Phỏng vấn Frontend – Lan Anh", "phỏng vấn" vẫn khớp', async ({ page }) => {
  await openApp(page, '#/notes');
  const search = page.locator('#notes-search');
  for (const q of ['phong van', 'phỏng vấn']) {
    await search.fill(q);
    await expect(page.locator('#view .note-row')).toHaveCount(1);
    await expect(page.locator('#view .note-row strong')).toHaveText('Phỏng vấn Frontend – Lan Anh');
    await expect(page.locator('#view .note-row strong mark')).toHaveText('Phỏng vấn');
  }
});

test('⌘K: "phong van" ra ghi chú Phỏng vấn, không báo Không tìm thấy', async ({ page }) => {
  await openApp(page, '#/home');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#palette-input').fill('phong van');
  await expect(page.locator('.palette-empty')).toHaveCount(0);
  await expect(page.locator('.palette-item strong', { hasText: 'Phỏng vấn Frontend – Lan Anh' })).toBeVisible();
});

test('khớp chỉ trong lời thoại: đoạn trích có mốc giờ và chữ tô đậm; mở thì focus dòng lời thoại khớp', async ({ page }) => {
  await openApp(page, '#/notes');
  await page.locator('#notes-search').fill('chay thu tren may');
  const row = page.locator('#view .note-row');
  await expect(row).toHaveCount(1);
  await expect(row.locator('strong').first()).toHaveText('Standup nhóm sản phẩm');
  await expect(row.locator('.search-field')).toHaveText('Lời thoại');
  await expect(row.locator('.search-time')).toHaveText(/^\d{2}:\d{2}$/);
  await expect(row.locator('.search-snippet mark')).toHaveText('chạy thử trên máy');
  await row.click();
  await expect(page.locator('#note-title-input')).toHaveValue('Standup nhóm sản phẩm');
  // Địa chỉ bỏ ?q, dòng khớp có focus, nằm trong khung nhìn và tô đậm chữ khớp
  await expect(page).toHaveURL(/#\/note\/n-standup-0210$/);
  const line = page.locator('#transcript-list .t-line:focus');
  await expect(line).toHaveCount(1);
  await expect(line.locator('mark')).toHaveText('chạy thử trên máy');
  await expect(line).toBeInViewport();
  // Rời ghi chú rồi mở lại không qua tìm: không còn tô đậm
  await page.goto('/#/notes');
  await page.goto('/#/note/n-standup-0210');
  await expect(page.locator('#transcript-list mark')).toHaveCount(0);
});

test('⌘K: mở ghi chú khớp trong lời thoại thì focus dòng khớp', async ({ page }) => {
  await openApp(page, '#/home');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#palette-input').fill('chay thu tren may');
  const item = page.locator('.palette-item', { hasText: 'Standup nhóm sản phẩm' });
  await expect(item).toContainText('Lời thoại');
  await item.click();
  await expect(page.locator('#transcript-list .t-line:focus mark')).toHaveText('chạy thử trên máy');
});
