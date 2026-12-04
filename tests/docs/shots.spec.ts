import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

/* Ảnh chụp cho README và hướng dẫn sử dụng (#59): npm run docs:shots. Chỉ dùng dữ liệu mẫu của app (src/i18n/<locale>/sample-data.ts),
   không có cuộc họp thật hay key API. Giờ cố định, animation tắt khi chụp, thanh mức âm và đồng hồ ghi bị che, nên chạy lại
   ra ảnh giống hệt. Mỗi ảnh PNG phải dưới MAX_BYTES. Tên file: <locale>-<màn>[-dark].png trong docs/media/. */

const OUT = path.resolve('docs/media');
const STORE_KEY = 'tawny-v1';
const NOW = new Date('2026-10-02T13:45:00+07:00');
const MAX_BYTES = 300 * 1024;
const SUMMARY_NOTE = 'n-standup-0210';
const TRANSCRIPT_NOTE = 'n-1on1-minh';
const FAKE_MEDIA = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
/** Model đã kết nối sẵn (giả), để màn Model AI hiện như khi đã cài Ollama */
const LLM = { provider: 'ollama', model: 'qwen2.5:7b', endpoint: 'http://localhost:11434' };
const LLM_OK = { ok: true, models: ['qwen2.5:7b', 'llama3.1:8b'], at: NOW.getTime() };

test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA } });
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

async function prep(page: Page, lang: 'en' | 'vi', theme: 'light' | 'dark', clock: 'fixed' | 'flow' = 'fixed') {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  if (clock === 'flow') await page.clock.install({ time: NOW }); else await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => {
    // SpeechRecognition.available làm renderer Chromium headless crash (parity.spec.ts)
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  // Ollama giả: màn Model AI kết nối được, không gọi ra ngoài
  await page.route('http://localhost:11434/**', r => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: { models: LLM_OK.models.map(name => ({ name, model: name })) } }));
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  if (lang === 'vi') {
    // Bộ dữ liệu mẫu tiếng Việt: đổi giao diện sang tiếng Việt rồi tạo lại dữ liệu mẫu (như Cài đặt › Đặt lại dữ liệu mẫu)
    await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!); localStorage.setItem(k, JSON.stringify({ notes: [], folders: [], templates: [], settings: { ...s.settings, uiLang: 'vi', onboarded: true } })); }, STORE_KEY);
    await page.reload();
    await page.goto('/#/settings');
    await page.locator('[data-action="reset-data"]').click();
    await page.mouse.move(1, 1);
    await page.locator('#modal-root [data-action="confirm-ok"]').click();
    await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)!).notes.length > 0, STORE_KEY);
  }
  await page.evaluate(({ k, llm, ok }) => {
    const s = JSON.parse(localStorage.getItem(k)!);
    s.settings.onboarded = true; s.settings.theme = 'system'; s.settings.name = s.settings.name || 'Alex';
    s.settings.firstRun = { dismissed: true, done: {} };
    // Không hỏi gửi giọng nói lên mạng khi ghi (lời thoại trực tiếp của trình duyệt); như recording/helpers.ts BASE_SETTINGS
    s.settings.privacy = { ...(s.settings.privacy || {}), cloudSpeech: 'never' };
    s.settings.ai = { ...(s.settings.ai || {}), llm: { ...(s.settings.ai?.llm || {}), ...llm }, pstatus: { ollama: ok }, status: { ...(s.settings.ai?.status || {}), llm: ok } };
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, llm: LLM, ok: LLM_OK });
  await page.goto('/#/home');
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}

async function shot(page: Page, name: string, mask: string[] = []) {
  await page.mouse.move(1, 1);
  // Transition (viền, bóng của nút khi hover/focus) đang chạy dở lúc chụp làm lệch vài điểm ảnh giữa các lần: tắt hẳn
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  // Thông báo tạm (toast) không thuộc màn
  await page.evaluate(() => document.querySelectorAll('#toast-root .toast').forEach(t => t.remove()));
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide', mask: mask.map(s => page.locator(s)) });
  expect(statSync(file).size, `${name}.png ≤ 300 KB`).toBeLessThanOrEqual(MAX_BYTES);
}
async function open(page: Page, hash: string) {
  await page.goto('/' + hash);
  await expect(page.locator('#view h1, #note-title-input').first()).toBeVisible();
}

for (const lang of ['en', 'vi'] as const) {
  test(`${lang}: các màn chính, sáng`, async ({ page }) => {
    await prep(page, lang, 'light');
    await open(page, '#/home'); await shot(page, `${lang}-home`);
    await open(page, '#/note/' + TRANSCRIPT_NOTE); await shot(page, `${lang}-transcript`);
    await open(page, '#/note/' + SUMMARY_NOTE);
    await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
    await expect(page.locator('.enhanced .enh-section').first()).toBeVisible();
    await shot(page, `${lang}-summary`);
    await open(page, '#/tasks'); await shot(page, `${lang}-tasks`);
    await open(page, '#/ai'); await shot(page, `${lang}-ai-models`);
    await open(page, '#/templates'); await shot(page, `${lang}-templates`);
  });
  test(`${lang}: đang ghi âm`, async ({ page }) => {
    // Ghi âm cần giờ chạy tiếp (đếm giây, đo mức âm): bắt đầu ở NOW rồi chạy như recording/helpers.ts clock 'flow'.
    // Micro giả của Chromium; đồng hồ ghi, thanh mức âm và chữ đang nghe che đi vì phụ thuộc thời gian thật.
    await prep(page, lang, 'light', 'flow');
    await open(page, '#/home');
    await page.locator('[data-action="new-rec"]').first().click();
    // Bước kiểm tra trước khi ghi (lần đầu): tích ô đã báo người dự rồi bắt đầu, như recording/helpers.ts passPrecheck
    await page.locator('#pc-consent-field label.check').click();
    await page.locator('[data-action="pc-start"]').click();
    await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.countdown')).toHaveCount(0);
    // Dừng giờ ở một mốc cố định sau khi bắt đầu: lời thoại mẫu hiện tới đúng chỗ đó ở mọi lần chạy
    await page.clock.pauseAt(new Date(NOW.getTime() + 30_000));
    // Thanh mức âm theo âm thanh thật của micro giả: vẽ cố định một mức để ảnh không đổi giữa các lần chạy
    await page.addStyleTag({ content: '.lvl i { transform: scaleY(.55) !important; animation: none !important; transition: none !important; }' });
    // Đồng hồ ghi đếm theo giờ thật của bản ghi (MediaRecorder), lệch một giây giữa các lần chạy: ghi một mốc cố định
    await page.evaluate(() => document.querySelectorAll('[data-rec-timer]').forEach(el => { el.textContent = '00:30'; }));
    await shot(page, `${lang}-recording`);
    await page.locator('[data-action="rec-stop"]').first().click();
  });
  test(`${lang}: trang chủ và bản tóm tắt, tối`, async ({ page }) => {
    await prep(page, lang, 'dark');
    await open(page, '#/home'); await shot(page, `${lang}-home-dark`);
    await open(page, '#/note/' + SUMMARY_NOTE);
    await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
    await shot(page, `${lang}-summary-dark`);
  });
}
