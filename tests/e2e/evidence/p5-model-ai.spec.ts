import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { modal, openApp, toastWith } from '../ai/helpers';
import { launchApp, ROOT, type Launched } from '../electron/launch';

/* Ảnh màn Model AI cho P5 (docs/p5-evidence/README.md), ở 1280px, chế độ sáng.
   Chỉ chạy khi đặt P5_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì nhóm "trước" chỉ xanh trên mã trước P5
   và cả hai nhóm ghi đè ảnh trong docs/p5-evidence/.
   P5_SHOT=before chụp hiện trạng trước khi sửa vào docs/p5-evidence/before/ và kiểm đúng các chỗ sai (chỉ xanh trên mã trước P5);
   P5_SHOT=after chụp các cảnh sau khi sửa vào docs/p5-evidence/after/ và kiểm đúng hành vi mới.
   Bản web: mọi request ra ngoài bản preview bị chặn bằng page.route.
   Cảnh Google ở ảnh sau chạy bản desktop (bản web không kết nối cloud): net.fetch của tiến trình chính được thay bằng
   API Gemini giả, không gọi mạng thật, không dùng key thật, Keychain giả của Chromium.
   Chạy: P5_SHOT=before npx playwright test tests/e2e/evidence/p5-model-ai.spec.ts (hoặc P5_SHOT=after để chụp ảnh sau) */

const SHOT = process.env.P5_SHOT === 'before' || process.env.P5_SHOT === 'after' ? process.env.P5_SHOT : '';
test.skip(!SHOT, 'chỉ chạy khi đặt P5_SHOT=before hoặc P5_SHOT=after');
const OUT = path.join(ROOT, 'docs', 'p5-evidence', SHOT || 'none');
const FAKE_KEY = 'test-key-0000';
const BAD_KEY = 'wrong-key-9999';
/** Danh sách model API Gemini giả trả về (đã lọc theo generateContent) */
const GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemma-3-27b-it'];

// Cao đủ để cả khối và toast nằm trong khung nhìn, toạ độ boundingBox trùng toạ độ trang
const VIEWPORT = { width: 1280, height: 1800 };
test.use({ viewport: VIEWPORT, colorScheme: 'light' });

const slot = (page: Page, s: 'stt' | 'llm') => page.locator(`section.ai-slot[aria-labelledby="ai-${s}-title"]`);
const card = (page: Page, s: 'stt' | 'llm', id: string) => slot(page, s).locator(`[data-action="ai-provider"][data-value="${id}"]`);

async function open(page: Page) {
  const origin = new URL(test.info().project.use.baseURL as string).origin;
  await page.route('**/*', route => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort('connectionrefused')));
  await openApp(page);
  await page.goto('/#/ai');
  await expect(page.locator('#ai-title')).toBeVisible();
}

/** Khung đỏ quanh `marks`, rồi chụp vùng bao `area` và `extra` (ví dụ toast nằm ngoài khối) */
async function shoot(page: Page, area: Locator, marks: Locator[], file: string, extra: Locator[] = []) {
  for (const t of [area, ...marks, ...extra]) await expect(t).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const t of marks) {
    await t.evaluate(el => {
      const r = el.getBoundingClientRect(); const pad = 4;
      const box = document.createElement('div');
      box.className = 'p5-evidence-box';
      Object.assign(box.style, {
        position: 'fixed', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
        border: '4px solid #e00', borderRadius: '8px', boxSizing: 'border-box', pointerEvents: 'none', zIndex: '2147483647',
      });
      document.body.appendChild(box);
    });
  }
  const boxes = await Promise.all([area, ...extra].map(l => l.boundingBox()));
  const pad = 12;
  const x0 = Math.max(0, Math.min(...boxes.map(b => b!.x)) - pad);
  const y0 = Math.max(0, Math.min(...boxes.map(b => b!.y)) - pad);
  const x1 = Math.max(...boxes.map(b => b!.x + b!.width)) + pad;
  const y1 = Math.max(...boxes.map(b => b!.y + b!.height)) + pad;
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, file), clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, animations: 'disabled' });
  await page.evaluate(() => document.querySelectorAll('.p5-evidence-box').forEach(b => b.remove()));
}

/* =====================================================================
   Ảnh trước (mã trước P5, bản web)
   ===================================================================== */
test.describe('ảnh trước', () => {
  test.skip(SHOT !== 'before', 'chỉ chạy với P5_SHOT=before');

  test('P5 before (1): Tóm tắt chọn Google, dán key giả, Thử kết nối', async ({ page }) => {
    await open(page);
    // Chỉ trên máy đang bật: chọn Google mở hộp xác nhận, "Turn off and choose" tắt Chỉ trên máy
    await card(page, 'llm', 'gemini').click();
    await modal(page).locator('[data-action="confirm-ok"]').click();
    await expect(page.locator('#modal-root')).toBeEmpty();
    await expect(page.locator('[data-key="privacy.localOnly"]')).not.toBeChecked();
    await expect(card(page, 'llm', 'gemini')).toHaveAttribute('aria-checked', 'true');

    await slot(page, 'llm').locator('#ai-llm-key').fill('test-key');
    await slot(page, 'llm').locator('[data-action="ai-test"]').click();
    const badge = slot(page, 'llm').locator('.ai-slot-head .badge');
    const toast = page.locator('#toast-root .toast').last();
    await expect(toast).toBeVisible();
    await expect(badge).toHaveText('Simulated');
    await expect(toastWith(page, 'Google: đã lưu key, kết nối là mô phỏng.')).toBeVisible();
    await expect(slot(page, 'llm').locator('.ai-sim-note')).toContainText('Bản này chưa gọi thật Google');
    await shoot(page, slot(page, 'llm'), [badge, toast], '1-google-mo-phong.png', [toast]);
  });

  test('P5 before (2): Tóm tắt với Ollama chưa kết nối', async ({ page }) => {
    await open(page);
    await expect(card(page, 'llm', 'ollama')).toHaveAttribute('aria-checked', 'true');
    const model = slot(page, 'llm').locator('#ai-llm-model');
    await expect(slot(page, 'llm').locator('.ai-slot-head .badge')).toHaveText('Chưa thử');
    await expect(model).toHaveValue('qwen2.5:7b');
    await shoot(page, slot(page, 'llm'), [model], '2-ollama-model-mac-dinh.png');
  });

  test('P5 before (3): Chuyển giọng nói chọn whisper.cpp', async ({ page }) => {
    await open(page);
    await card(page, 'stt', 'local-stt').click();
    await expect(card(page, 'stt', 'local-stt')).toHaveAttribute('aria-checked', 'true');
    const endpoint = slot(page, 'stt').locator('#ai-stt-endpoint');
    await expect(endpoint).toHaveValue('http://localhost:8080');
    await shoot(page, slot(page, 'stt'), [endpoint], '3-whisper-cong-8080.png');
  });
});

/* =====================================================================
   Ảnh sau: Google trên bản desktop, API Gemini giả ở tiến trình chính
   ===================================================================== */
test.describe('ảnh sau · Google (desktop)', () => {
  test.skip(SHOT !== 'after', 'chỉ chạy với P5_SHOT=after');
  test.describe.configure({ mode: 'serial' });

  let run: Launched;
  let page: Page;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    run = await launchApp();
    page = run.page;
    await page.setViewportSize(VIEWPORT);
    // Thay net.fetch của tiến trình chính: chỉ trả lời API liệt kê model của Gemini, mọi request khác coi như mất mạng.
    // Key sai trả 400 API_KEY_INVALID như Gemini thật. Không ghi lại key.
    await run.app.evaluate(({ net }, { good, models }) => {
      net.fetch = (async (url: string, init?: RequestInit) => {
        if (!String(url).startsWith('https://generativelanguage.googleapis.com/v1beta/models')) throw new TypeError('net::ERR_INTERNET_DISCONNECTED');
        const key = new Headers(init?.headers).get('x-goog-api-key');
        if (key !== good) return new Response(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        const list = [...models.map(m => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent', 'countTokens'] })), { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }];
        return new Response(JSON.stringify({ models: list }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }) as typeof net.fetch;
    }, { good: FAKE_KEY, models: GEMINI_MODELS });
    await page.evaluate(() => { location.hash = '#/ai'; });
    await expect(page.locator('#ai-title')).toBeVisible();
    // Chỉ trên máy đang bật: chọn Google mở hộp xác nhận, "Turn off and choose" tắt Chỉ trên máy
    await card(page, 'llm', 'gemini').click();
    await modal(page).locator('[data-action="confirm-ok"]').click();
    await expect(page.locator('#modal-root')).toBeEmpty();
    await expect(card(page, 'llm', 'gemini')).toHaveAttribute('aria-checked', 'true');
  });

  test.afterAll(async () => { await run?.close(); });

  test('P5 after (2): Google chưa kết nối, ô model khoá kèm lý do', async () => {
    const s = slot(page, 'llm');
    await expect(s.locator('.ai-slot-head .badge')).toHaveText('Not connected');
    await expect(s.locator('#ai-llm-key')).toHaveValue('');
    const model = s.locator('[data-field="model"]');
    await expect(s.locator('#ai-llm-model')).toBeDisabled();
    await expect(s.locator('#ai-llm-model-hint')).toHaveText('Click Connect to load the model list');
    await expect(s.locator('[data-action="ai-test"]')).toBeEnabled();
    await shoot(page, s, [model], '2-google-chua-ket-noi.png');
  });

  test('P5 after (5): Google với key sai', async () => {
    const s = slot(page, 'llm');
    await s.locator('#ai-llm-key').fill(BAD_KEY);
    await s.locator('[data-action="ai-test"]').click();
    const badge = s.locator('.ai-slot-head .badge');
    await expect(badge).toHaveText('Error');
    const err = s.locator('.ai-err[role="alert"]');
    await expect(err).toHaveText('The key is invalid or has been revoked.');
    const toast = toastWith(page, 'The key is invalid or has been revoked.');
    await expect(toast).toBeVisible();
    // Kết nối thất bại thì không lưu key, ô model vẫn khoá
    await expect(s.locator('#ai-llm-key')).toHaveAttribute('placeholder', 'Dán API key của Google');
    await expect(s.locator('#ai-llm-model')).toBeDisabled();
    await shoot(page, s, [badge, err], '5-google-key-sai.png', [toast]);
    await page.locator('#toast-root .toast').evaluateAll(ts => ts.forEach(t => t.remove()));
  });

  test('P5 after (1): Google kết nối thành công, ô model chưa chọn', async () => {
    const s = slot(page, 'llm');
    await s.locator('#ai-llm-key').fill(FAKE_KEY);
    await s.locator('[data-action="ai-test"]').click();
    const badge = s.locator('.ai-slot-head .badge');
    await expect(badge).toHaveText(`Đã kết nối · ${GEMINI_MODELS.length} model`);
    const toast = toastWith(page, `Đã kết nối Google, tìm thấy ${GEMINI_MODELS.length} model. Choose a model to use.`);
    await expect(toast).toBeVisible();
    // Key chỉ nằm trong Keychain: ô key trống, chỉ hiện 4 ký tự cuối
    await expect(s.locator('#ai-llm-key')).toHaveValue('');
    await expect(s.locator('#ai-llm-key')).toHaveAttribute('placeholder', `Đã lưu key ••••${FAKE_KEY.slice(-4)}`);
    const sel = s.locator('#ai-llm-model');
    await expect(sel).toBeEnabled();
    await expect(sel).toHaveValue('');
    await expect(sel.locator('option')).toHaveText(['Choose a model…', ...GEMINI_MODELS]);
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(FAKE_KEY);
    await shoot(page, s, [badge, s.locator('[data-field="model"]')], '1-google-da-ket-noi.png', [toast]);
  });
});

/* =====================================================================
   Ảnh sau: Ollama và whisper.cpp trên bản web (cùng cảnh với ảnh trước)
   ===================================================================== */
test.describe('ảnh sau · bản web', () => {
  test.skip(SHOT !== 'after', 'chỉ chạy với P5_SHOT=after');

  test('P5 after (3): Tóm tắt với Ollama chưa kết nối, không có model mặc định', async ({ page }) => {
    await open(page);
    await expect(card(page, 'llm', 'ollama')).toHaveAttribute('aria-checked', 'true');
    const s = slot(page, 'llm');
    await expect(s.locator('.ai-slot-head .badge')).toHaveText('Not connected');
    await expect(s.locator('#ai-llm-model')).toBeDisabled();
    await expect(s.locator('#ai-llm-model')).toHaveValue('');
    await expect(s.locator('#ai-llm-model-hint')).toHaveText('Click Connect to load the model list');
    await shoot(page, s, [s.locator('[data-field="model"]')], '3-ollama-chua-ket-noi.png');
  });

  test('P5 after (4): Chuyển giọng nói chọn whisper.cpp, cổng 17821', async ({ page }) => {
    await open(page);
    await card(page, 'stt', 'local-stt').click();
    await expect(card(page, 'stt', 'local-stt')).toHaveAttribute('aria-checked', 'true');
    const s = slot(page, 'stt');
    const endpoint = s.locator('#ai-stt-endpoint');
    await expect(endpoint).toHaveValue('http://127.0.0.1:17821');
    const help = s.locator('#ai-stt-endpoint ~ .hint');
    await expect(help).toContainText('--host 127.0.0.1 --port 17821');
    await shoot(page, s, [endpoint, help], '4-whisper-cong-17821.png');
  });
});
