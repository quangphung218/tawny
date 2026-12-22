import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, noteOf, openApp, recordFor, recordFromHome, settingsOf, STORE_KEY } from './helpers';

/* #318: ngôn ngữ cuộc họp đổi theo ngôn ngữ giao diện, trừ bản đang ghi. whisper.cpp giả bằng page.route. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const WHISPER = { ai: { stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } };

test('đang ghi cuộc họp tiếng Việt, đổi giao diện sang English: bản này vẫn chép tiếng Việt, xong thì ngôn ngữ cuộc họp là English', async ({ page }) => {
  const sent: string[] = [];
  await page.route('http://127.0.0.1:17821/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const lang = (route.request().postDataBuffer() || Buffer.alloc(0)).toString('latin1').match(/name="language"\r\n\r\n([^\r]*)\r\n/);
    if (lang) sent.push(lang[1]);
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ language: 'vietnamese', segments: [{ start: 0, end: 2, text: 'Xin chào mọi người.' }] }) });
  });
  await openApp(page, { settings: { ...BASE_SETTINGS, uiLang: 'vi', language: 'vi', autoEnhance: false, ...WHISPER } });
  // Hộp kiểm tra bằng tiếng Việt: bấm theo selector
  await page.locator('[data-action="new-rec"]').first().click();
  await page.locator('#pc-consent-field label.check').click();
  await page.locator('[data-action="pc-start"]').click();
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.countdown')).toHaveCount(0);
  const id = await page.evaluate(() => location.hash.replace('#/note/', ''));

  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('#ui-lang-select').selectOption('en');
  await expect(page.locator('#settings-title')).toHaveText('Settings');
  await expect(page.locator('select#lang-select')).toHaveValue('vi');
  await recordFor(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  const saveBtn = page.locator('#modal-root [data-action="review-save"][data-then="none"]');
  await saveBtn.click();
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 15_000 }).toBe('whisper-local');
  expect(sent.length).toBeGreaterThan(0); expect([...new Set(sent)]).toEqual(['vi']);
  await expect.poll(async () => (await settingsOf(page)).language).toBe('en');
  expect((await settingsOf(page)).languageHeld).toBeUndefined();
});

test('bản ghi trước còn chờ chép lời: bản ghi mới dùng ngôn ngữ mới', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...WHISPER, uiLang: 'en', language: 'vi' } });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.notes[0].tsource = 'whisper-pending'; s.settings.languageHeld = s.notes[0].id;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  expect((await settingsOf(page)).language).toBe('vi');
  await recordFromHome(page);
  expect(await settingsOf(page)).toMatchObject({ uiLang: 'en', language: 'en' });
});
