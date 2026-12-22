import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, noteOf, openApp, recordFor, settingsOf } from './helpers';

/* #318: ngôn ngữ cuộc họp đổi theo ngôn ngữ giao diện, trừ bản đang ghi và ghi chú còn chờ chép lời. whisper.cpp giả bằng page.route. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const WHISPER = { ai: { stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } };
const VI = { ...BASE_SETTINGS, uiLang: 'vi', language: 'vi', autoEnhance: false, ...WHISPER };

/** whisper.cpp giả: ghi lại ngôn ngữ của từng request; down: trả lỗi 503 */
async function fakeWhisper(page: Page) {
  const w = { sent: [] as string[], down: false };
  await page.route('http://127.0.0.1:17821/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (w.down) return route.fulfill({ status: 503, headers: CORS, body: 'loading' });
    const lang = (route.request().postDataBuffer() || Buffer.alloc(0)).toString('latin1').match(/name="language"\r\n\r\n([^\r]*)\r\n/);
    if (lang) w.sent.push(lang[1]);
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ language: lang?.[1] === 'en' ? 'english' : 'vietnamese', segments: [{ start: 0, end: 2, text: 'Xin chào mọi người.' }] }) });
  });
  return w;
}
/** Ghi từ Trang chủ bằng giao diện tiếng Việt (helpers.ts kiểm chữ tiếng Anh) */
async function record(page: Page) {
  await page.locator('[data-action="new-rec"]').first().click();
  await page.locator('#pc-consent-field label.check').click();
  await page.locator('[data-action="pc-start"]').click();
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.countdown')).toHaveCount(0);
  return page.evaluate(() => location.hash.replace('#/note/', ''));
}
async function toEnglish(page: Page) {
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('#ui-lang-select').selectOption('en');
  await expect(page.locator('#settings-title')).toHaveText('Settings');
  // Ô ngôn ngữ cuộc họp hiện đúng thiết lập cho các bản ghi sau
  await expect(page.locator('select#lang-select')).toHaveValue('en');
}
const hint = (page: Page) => page.locator('.settings-row', { has: page.locator('#ui-lang-select') });

test('đang ghi cuộc họp tiếng Việt, đổi giao diện sang English: bản này vẫn chép tiếng Việt, câu gợi ý nói rõ điều đó', async ({ page }) => {
  const w = await fakeWhisper(page);
  await openApp(page, { settings: VI });
  const id = await record(page);
  await toEnglish(page);
  await expect(hint(page)).toContainText('The current recording is still transcribed in Vietnamese.');
  await recordFor(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await page.locator('#modal-root [data-action="review-save"][data-then="none"]').click();
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 15_000 }).toBe('whisper-local');
  expect(w.sent.length).toBeGreaterThan(0); expect([...new Set(w.sent)]).toEqual(['vi']);
  await page.evaluate(() => { location.hash = '#/settings'; });
  await expect(hint(page)).toContainText('The meeting language changes too');
});

test('đã dừng ghi, whisper chưa chạy được, đổi giao diện sang English rồi bấm Transcribe: vẫn chép tiếng Việt', async ({ page }) => {
  const w = await fakeWhisper(page); w.down = true;
  await openApp(page, { settings: VI });
  const id = await record(page);
  await recordFor(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await page.locator('#modal-root [data-action="review-save"][data-then="none"]').click();
  await expect(page.locator('#modal-root .modal a[href="#/settings/ai"]')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  expect((await noteOf(page, id)).tsource).toBe('whisper-pending');

  await toEnglish(page); w.down = false;
  await page.reload();
  await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
  await page.locator('[data-action="whisper-run"]').first().click();
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 15_000 }).toBe('whisper-local');
  expect([...new Set(w.sent)]).toEqual(['vi']);
  expect((await settingsOf(page)).language).toBe('en');
});

test('app tiếng Anh ghi cuộc họp tiếng Việt, whisper chưa chạy được, đổi app sang tiếng Việt: ghi chú nói sẽ chép bằng tiếng Anh, đổi được', async ({ page }) => {
  const w = await fakeWhisper(page); w.down = true;
  await openApp(page, { settings: { ...VI, uiLang: 'en', language: 'en' } });
  const id = await record(page);
  await recordFor(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await page.locator('#modal-root label.src-card', { has: page.locator('input[value="drop"]') }).click();
  await page.locator('#modal-root [data-action="review-save"][data-then="none"]').click();
  await expect(page.locator('#modal-root .modal a[href="#/settings/ai"]')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('#ui-lang-select').selectOption('vi');
  await expect(page.locator('select#lang-select')).toHaveValue('vi');

  await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
  for (const width of [360, 1200]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 360) await page.locator('[data-action="editor-pane"][data-value="side"]').click();
    const row = page.locator('[data-lang-wait]');
    await expect(row).toBeVisible();
    await expect(row).toContainText('Sẽ chép lời bằng tiếng Anh');
    expect(await row.evaluate(e => [e, ...e.children].every(x => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().right <= innerWidth))).toBe(true);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${width}.png` });
  }
  await page.locator('[data-action="note-lang"]').click();
  await expect(page.locator('[data-lang-wait]')).toHaveCount(0);
  await expect(page.locator('.audio-strip [data-action="whisper-run"]')).toBeFocused();
  w.down = false;
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 15_000 }).toBe('whisper-local');
  expect([...new Set(w.sent)]).toEqual(['vi']);
});
