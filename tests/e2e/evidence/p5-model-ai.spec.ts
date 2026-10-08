import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { modal, openApp, toastWith } from '../ai/helpers';
import { ROOT } from '../electron/launch';

/* Ảnh màn Model AI cho P5 (docs/p5-evidence/README.md), bản web ở 1280px, chế độ sáng.
   P5_SHOT=before (mặc định) chụp hiện trạng trước khi sửa vào docs/p5-evidence/before/ và kiểm đúng các chỗ sai;
   P5_SHOT=after chụp cùng các cảnh vào docs/p5-evidence/after/.
   Mọi request ra ngoài bản preview bị chặn bằng page.route: không gọi mạng thật, không dùng key thật.
   Chạy: npx playwright test tests/e2e/evidence/p5-model-ai.spec.ts (thêm P5_SHOT=after để chụp ảnh sau) */

const SHOT = process.env.P5_SHOT === 'after' ? 'after' : 'before';
const BEFORE = SHOT === 'before';
const OUT = path.join(ROOT, 'docs', 'p5-evidence', SHOT);
const FAKE_KEY = 'test-key';

// Cao đủ để cả khối và toast nằm trong khung nhìn, toạ độ boundingBox trùng toạ độ trang
test.use({ viewport: { width: 1280, height: 1800 }, colorScheme: 'light' });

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

test(`P5 ${SHOT} (1): Tóm tắt chọn Google, dán key giả, Thử kết nối`, async ({ page }) => {
  await open(page);
  // Chỉ trên máy đang bật: chọn Google mở hộp xác nhận, "Tắt và chọn" tắt Chỉ trên máy
  await card(page, 'llm', 'gemini').click();
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(page.locator('[data-key="privacy.localOnly"]')).not.toBeChecked();
  await expect(card(page, 'llm', 'gemini')).toHaveAttribute('aria-checked', 'true');

  await slot(page, 'llm').locator('#ai-llm-key').fill(FAKE_KEY);
  await slot(page, 'llm').locator('[data-action="ai-test"]').click();
  const badge = slot(page, 'llm').locator('.ai-slot-head .badge');
  const toast = page.locator('#toast-root .toast').last();
  await expect(toast).toBeVisible();
  if (BEFORE) {
    await expect(badge).toHaveText('Mô phỏng');
    await expect(toastWith(page, 'Google: đã lưu key, kết nối là mô phỏng.')).toBeVisible();
    await expect(slot(page, 'llm').locator('.ai-sim-note')).toContainText('Bản này chưa gọi thật Google');
  }
  await shoot(page, slot(page, 'llm'), [badge, toast], '1-google-mo-phong.png', [toast]);
});

test(`P5 ${SHOT} (2): Tóm tắt với Ollama chưa kết nối`, async ({ page }) => {
  await open(page);
  await expect(card(page, 'llm', 'ollama')).toHaveAttribute('aria-checked', 'true');
  const model = slot(page, 'llm').locator('#ai-llm-model');
  if (BEFORE) {
    await expect(slot(page, 'llm').locator('.ai-slot-head .badge')).toHaveText('Chưa thử');
    await expect(model).toHaveValue('qwen2.5:7b');
  }
  await shoot(page, slot(page, 'llm'), [model], '2-ollama-model-mac-dinh.png');
});

test(`P5 ${SHOT} (3): Chuyển giọng nói chọn whisper.cpp`, async ({ page }) => {
  await open(page);
  await card(page, 'stt', 'local-stt').click();
  await expect(card(page, 'stt', 'local-stt')).toHaveAttribute('aria-checked', 'true');
  const endpoint = slot(page, 'stt').locator('#ai-stt-endpoint');
  if (BEFORE) await expect(endpoint).toHaveValue('http://localhost:8080');
  await shoot(page, slot(page, 'stt'), [endpoint], '3-whisper-cong-8080.png');
});
