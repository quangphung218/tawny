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
/** Màn đang ghi (#329): vẽ sóng cố định, level 0 là hàng chấm phẳng */
async function drawWave(page: Page, level: number) {
  await page.evaluate(top => {
    const cv = document.querySelector<HTMLCanvasElement>('.rl-wave')!; const g = cv.getContext('2d')!; const css = getComputedStyle(cv); const w = cv.clientWidth; const n = Math.floor((w - 16) / 10); const x0 = (w - (n - 1) * 10) / 2;
    cv.width = w * devicePixelRatio; cv.height = 56 * devicePixelRatio; g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); g.fillStyle = css.getPropertyValue(top ? '--brand' : '--ink-3');
    for (let i = 0; i < n; i++) { const h = 2.5 + (i > n * .55 ? top * 23 * Math.abs(Math.sin(i * .9) * Math.cos(i * .23)) : 0); g.beginPath(); g.roundRect(x0 + i * 10 - 2.5, 28 - h, 5, 2 * h, 2.5); g.fill(); }
  }, level);
}
async function open(page: Page, hash: string) {
  await page.goto('/' + hash);
  await expect(page.locator('#view h1, #note-title-input').first()).toBeVisible();
}

for (const lang of ['en', 'vi'] as const) {
  test(`${lang}: các màn chính, sáng`, async ({ page }) => {
    await prep(page, lang, 'light');
    await open(page, '#/home'); await shot(page, `${lang}-home`);
    await open(page, '#/note/' + SUMMARY_NOTE);
    await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
    await expect(page.locator('.enhanced .enh-section').first()).toBeVisible();
    await shot(page, `${lang}-summary`);
    await page.locator('.mt-tabs [data-value="side"]').click(); await expect(page.locator('#transcript-list')).toBeVisible(); await shot(page, `${lang}-transcript`);
    await open(page, '#/tasks'); await shot(page, `${lang}-tasks`);
    await open(page, '#/settings#ai'); await shot(page, `${lang}-ai-models`);
    await open(page, '#/settings#templates'); await shot(page, `${lang}-templates`);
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
    // Sóng theo âm thanh thật của micro giả: vẽ cố định để ảnh không đổi giữa các lần chạy
    await drawWave(page, .55);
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

/* Tính năng sau #119: Hỏi nhiều cuộc họp ở Trang chủ (#123), ảnh và sơ đồ trong ghi chú (#126), cảnh báo micro im lặng (#124).
   Ollama giả trả câu trả lời cố định có trích nguồn; ảnh dán vào vẽ bằng canvas trong trang; sơ đồ là khối mermaid gõ vào. */
const ASK: Record<'en' | 'vi', { q: string; a: string }> = {
  en: { q: 'What did we decide this week?', a: 'The team chose option two for the next release [1]. Ben will send the detailed plan by Wednesday [2].' },
  vi: { q: 'Tuần này đã chốt những gì?', a: 'Nhóm chốt phương án hai cho bản phát hành tới [1]. Minh gửi kế hoạch chi tiết trước thứ Tư [2].' },
};
const DIAGRAM: Record<'en' | 'vi', string> = {
  en: 'graph LR\nA[Record] --> B[Transcript]\nB --> C[Summary]\nC --> D[Tasks]',
  vi: 'graph LR\nA[Ghi âm] --> B[Lời thoại]\nB --> C[Tóm tắt]\nC --> D[Việc cần làm]',
};

/** Ollama giả trả lời câu hỏi nhiều cuộc họp (POST /api/chat, NDJSON như Ollama thật) */
async function fakeAsk(page: Page, answer: string) {
  await page.route('http://localhost:11434/api/chat', async r => {
    const body = r.request().postDataJSON() || {};
    const line = (content: string, done: boolean) => JSON.stringify({ model: body.model, message: { role: 'assistant', content }, done });
    await r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/x-ndjson', body: [line(answer, false), line('', true)].join('\n') + '\n' });
  });
}

/** Dán một ảnh "bảng trắng" vẽ bằng canvas vào ô ghi chú, như ⌘V một ảnh chụp */
async function pasteWhiteboard(page: Page, labels: string[]) {
  await page.evaluate(async labels => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 300;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, 640, 300);
    const colors = ['#ffe08a', '#b8e3c4', '#bcd7f5'];
    labels.forEach((text, i) => {
      g.save(); g.translate(40 + i * 200, 60); g.rotate((i - 1) * 0.03);
      g.fillStyle = colors[i % 3]; g.fillRect(0, 0, 160, 160);
      g.fillStyle = '#333'; g.font = '600 20px sans-serif'; g.fillText(text, 16, 44);
      g.restore();
    });
    const blob: Blob = await new Promise(r => c.toBlob(b => r(b!), 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'whiteboard.png', { type: 'image/png' }));
    const el = document.querySelector('#notes-area') as HTMLTextAreaElement;
    el.focus(); el.setSelectionRange(el.value.length, el.value.length);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, labels);
}

for (const lang of ['en', 'vi'] as const) {
  test(`${lang}: hỏi nhiều cuộc họp, ảnh và sơ đồ trong ghi chú`, async ({ page }) => {
    await prep(page, lang, 'light');
    await fakeAsk(page, ASK[lang].a);
    // #188: khung hỏi chuyển từ Trang chủ sang màn Hỏi Tawny (#/ask, mở bằng ⌘K)
    await open(page, '#/ask');
    const box = page.locator('#ask-box');
    await box.locator('#ask-input').fill(ASK[lang].q);
    await box.locator('#ask-input').press('Enter');
    await expect(box.locator('.bubble-ai a.ask-cite').first()).toBeVisible({ timeout: 10_000 });
    await box.scrollIntoViewIfNeeded();
    await shot(page, `${lang}-ask`);

    await open(page, '#/note/' + TRANSCRIPT_NOTE);
    await pasteWhiteboard(page, lang === 'vi' ? ['Ý tưởng', 'Rủi ro', 'Việc tới'] : ['Ideas', 'Risks', 'Next']);
    await expect(page.locator('.media-preview img[data-media-id]')).toHaveCount(1);
    await expect.poll(() => page.locator('.media-preview img').evaluate(i => (i as HTMLImageElement).naturalWidth)).toBe(640);
    await page.locator('.mt-tabs [data-value="mine"]').or(page.locator('#notes-area')).first().click(); // ghi chú có biên bản mở ở tab Biên bản (#351)
    const area = page.locator('#notes-area');
    await area.evaluate((el, src) => {
      const a = el as HTMLTextAreaElement;
      a.value += '\n```mermaid\n' + src + '\n```\n';
      a.dispatchEvent(new Event('input', { bubbles: true }));
    }, DIAGRAM[lang]);
    await expect(page.locator('.mermaid-box svg')).toBeVisible({ timeout: 15_000 });
    await page.locator('.media-preview').scrollIntoViewIfNeeded();
    await shot(page, `${lang}-media`);
  });

  test(`${lang}: cảnh báo micro im lặng khi đang ghi`, async ({ page }) => {
    await page.addInitScript(() => {
      const md = navigator.mediaDevices; if (!md) return;
      const w = window as any; w.__streams = [];
      const orig = md.getUserMedia.bind(md);
      md.getUserMedia = async (c?: MediaStreamConstraints) => { const s = await orig(c); w.__streams.push(s); return s; };
    });
    await prep(page, lang, 'light', 'flow');
    await open(page, '#/home');
    await page.locator('[data-action="new-rec"]').first().click();
    await page.locator('#pc-consent-field label.check').click();
    await page.locator('[data-action="pc-start"]').click();
    await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.countdown')).toHaveCount(0);
    // Tắt track: micro gửi toàn số 0 như khi bị chặn quyền hay tắt tiếng; app báo trong vài giây
    await page.evaluate(() => { (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).forEach((t: MediaStreamTrack) => { t.enabled = false; }); });
    await expect(page.locator('#view [data-mic-warn="zero"]')).toBeVisible({ timeout: 10_000 });
    await page.clock.pauseAt(new Date(NOW.getTime() + 60_000));
    await drawWave(page, 0);
    await page.evaluate(() => document.querySelectorAll('[data-rec-timer]').forEach(el => { el.textContent = '00:12'; }));
    await shot(page, `${lang}-mic-warning`);
    await page.locator('[data-action="rec-stop"]').first().click();
  });
}
