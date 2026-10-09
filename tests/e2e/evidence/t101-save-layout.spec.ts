import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { appFrame, connectPickSave, expectFrameIntact, fakeCloudDesktop, fakeModelEndpoints, GEMINI } from '../ai/frame';
import { openApp } from '../ai/helpers';

/* Ảnh trước/sau T101: Lưu cấu hình Gemini ở màn Model AI làm khung app bị cuộn lên, thanh bên cắt ngang, phía dưới trống
   (docs/t101-evidence/README.md). Chỉ chạy khi đặt T101_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file,
   vì ảnh "trước" chỉ đúng trên mã trước T101 và cả hai lần chạy ghi đè ảnh trong docs/t101-evidence/.
   T101_SHOT=before chụp hiện trạng và kiểm đúng chỗ vỡ (chỉ xanh trên mã trước T101); T101_SHOT=after kiểm khung đã nguyên vẹn.
   Chụp cả cửa sổ 1280x800 đúng lúc vừa bấm Lưu (thông báo "Đang dùng Google." đang hiện), khung nét đứt khoanh chỗ cần nhìn.
   Chạy: npm run test:e2e --t101_shot=before -- tests/e2e/evidence/t101-save-layout.spec.ts (hoặc --t101_shot=after) */

const MODE = process.env.T101_SHOT || process.env.npm_config_t101_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T101_SHOT=before hoặc T101_SHOT=after');
const OUT = path.join(process.cwd(), 'docs', 't101-evidence', SHOT || 'none');
const AFTER = SHOT === 'after';

test.use({ viewport: { width: 1280, height: 800 } });

type Mark = { x: number; y: number; w: number; h: number; color: string; text: string };
/** Khung nét đứt kèm chú thích, vẽ bằng position: fixed để nằm đúng chỗ trên cửa sổ dù trang đang bị cuộn */
async function mark(page: Page, marks: Mark[]) {
  await page.evaluate(ms => {
    for (const m of ms) {
      const box = document.createElement('div'); box.className = 't101-evidence';
      Object.assign(box.style, {
        position: 'fixed', left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px`, boxSizing: 'border-box',
        border: `3px dashed ${m.color}`, borderRadius: '10px', pointerEvents: 'none', zIndex: '2147483647',
      });
      const cap = document.createElement('div'); cap.textContent = m.text;
      Object.assign(cap.style, {
        position: 'absolute', left: '8px', top: '8px', padding: '4px 8px', borderRadius: '6px', background: m.color, color: '#fff',
        font: '600 14px/1.3 system-ui, sans-serif', maxWidth: `${Math.max(160, m.w - 16)}px`,
      });
      box.appendChild(cap); document.body.appendChild(box);
    }
  }, marks);
}

test('T101 Gemini: ảnh đúng lúc vừa bấm Lưu', async ({ page }) => {
  await fakeCloudDesktop(page);
  await openApp(page, { settings: { theme: 'light', privacy: { localOnly: false } } });
  await fakeModelEndpoints(page, GEMINI);
  await connectPickSave(page, GEMINI);

  const f = await appFrame(page);
  const vw = 1280, vh = 800;
  const side = await page.locator('.sidebar').evaluate(el => Math.round(el.getBoundingClientRect().width));
  if (AFTER) {
    await expectFrameIntact(page);
    await mark(page, [
      { x: 2, y: vh - 150, w: side - 4, h: 148, color: '#0a7d32', text: 'Thanh bên kéo tới đáy cửa sổ' },
      { x: side + 4, y: vh - 150, w: vw - side - 8, h: 148, color: '#0a7d32', text: 'Vùng nội dung kéo tới đáy cửa sổ, trang không bị cuộn' },
    ]);
  } else {
    // Lỗi: cả khung app bị cuộn lên, phần thừa của trang hiện ra thành mảng trống
    expect(f.scrollTop).toBeGreaterThan(0);
    expect(f.sidebar.bottom).toBeLessThan(vh);
    await mark(page, [
      { x: 2, y: f.sidebar.bottom - 40, w: side - 4, h: 80, color: '#d00', text: `Thanh bên cắt ngang ở ${f.sidebar.bottom}px` },
      { x: 2, y: f.sidebar.bottom + 44, w: vw - 4, h: vh - f.sidebar.bottom - 46, color: '#d00', text: `Mảng trống: khung app bị cuộn lên ${f.scrollTop}px, không cuộn về được` },
    ]);
  }
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, 'gemini-luu-1280x800.png'), caret: 'initial' });
});
