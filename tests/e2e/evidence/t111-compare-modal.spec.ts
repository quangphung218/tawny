import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { compareFrame, LONG_MODEL, openApp, openCompareModal, seedLongModelVersions } from '../ai/helpers';

/* Ảnh trước/sau T111: hộp So sánh hai bản tóm tắt tràn cột khi tên model dài (docs/t111-evidence/README.md).
   Chỉ chạy khi đặt T111_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ đúng trên mã
   trước T111 và cả hai lần chạy ghi đè ảnh trong docs/t111-evidence/.
   T111_SHOT=before chụp hiện trạng và kiểm đúng chỗ vỡ (chỉ xanh trên mã trước T111); T111_SHOT=after kiểm bố cục đã gọn.
   Cùng dữ liệu, cùng cỡ cửa sổ ở hai lần chụp; khung nét đứt khoanh từng chỗ đã sửa.
   Chạy: npm run test:e2e --t111_shot=before -- tests/e2e/evidence/t111-compare-modal.spec.ts (hoặc --t111_shot=after) */

const MODE = process.env.T111_SHOT || process.env.npm_config_t111_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T111_SHOT=before hoặc T111_SHOT=after');
const OUT = path.join(process.cwd(), 'docs', 't111-evidence', SHOT || 'none');
const AFTER = SHOT === 'after';
const RED = '#d00'; const GREEN = '#0a7d32';

type Mark = { x: number; y: number; w: number; h: number; color: string; text: string; below?: boolean };
/** Khung nét đứt kèm chú thích, vẽ bằng position: fixed trên cùng cửa sổ (trên cả hộp thoại) */
async function mark(page: Page, marks: Mark[]) {
  await page.evaluate(ms => {
    for (const m of ms) {
      const box = document.createElement('div'); box.className = 't111-evidence';
      Object.assign(box.style, {
        position: 'fixed', left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px`, boxSizing: 'border-box',
        border: `3px dashed ${m.color}`, borderRadius: '8px', pointerEvents: 'none', zIndex: '2147483647',
      });
      const cap = document.createElement('div'); cap.textContent = m.text;
      Object.assign(cap.style, {
        position: 'absolute', left: '0', [m.below ? 'top' : 'bottom']: 'calc(100% + 4px)', padding: '3px 7px', borderRadius: '6px', background: m.color, color: '#fff',
        font: '600 13px/1.3 system-ui, sans-serif', whiteSpace: 'nowrap',
      });
      box.appendChild(cap); document.body.appendChild(box);
    }
  }, marks);
}
const round = (n: number) => Math.round(n);

async function shoot(page: Page, file: string) {
  await openCompareModal(page);
  const f = await compareFrame(page);
  const [a, b] = f.cols;
  const colW = round(a.col.width);
  if (AFTER) {
    for (const c of [a, b]) { expect(c.col.right).toBeLessThanOrEqual(f.inner.right + 0.5); expect(c.scrollWidth).toBeLessThanOrEqual(c.clientWidth); expect(c.box.right).toBeLessThanOrEqual(c.col.right + 0.5); }
    expect(a.truncated).toBe(true); expect(a.title).toBe(`Bản 2 · Google · ${LONG_MODEL} (đang dùng)`);
    expect(a.secsCovered).toBe(false);
    await mark(page, [
      { x: a.box.left - 4, y: a.box.top - 4, w: a.box.width + 8, h: 52, color: GREEN, text: `Ô chọn đúng cột ${colW}px, nhãn dài "…" + title` },
      { x: b.box.left - 4, y: b.box.top - 4, w: b.box.width + 8, h: 52, color: GREEN, text: `Ô chọn phải trong lề hộp (${round(b.box.right)} ≤ ${round(f.inner.right)}px)` },
      { x: a.secs!.left - 6, y: a.secs!.top - 4, w: a.secs!.width + 12, h: a.secs!.bottom - a.secs!.top + 8, color: GREEN, text: '"5 giây" nằm trọn trong cột trái', below: true },
      { x: a.p.left - 4, y: a.p.top - 4, w: b.p.right - a.p.left + 8, h: Math.max(a.p.bottom, b.p.bottom) - a.p.top + 8, color: GREEN, text: 'Tổng quan hai cột xuống dòng trong cột, không đè nhau', below: true },
    ]);
  } else {
    // Lỗi: cột ngầm nở theo nhãn dài, mọi hàng rộng hơn cột và tràn sang cột bên / ra ngoài mép hộp
    expect(a.box.width).toBeGreaterThan(a.col.width + 10);
    expect(b.box.right).toBeGreaterThan(f.inner.right + 10);
    expect(a.p.right).toBeGreaterThan(b.col.left);
    expect(a.secsCovered).toBe(true);
    const over = round(b.box.right - f.inner.right);
    await mark(page, [
      { x: a.box.left - 4, y: a.box.top - 4, w: a.box.width + 8, h: 52, color: RED, text: `Ô chọn trái ${round(a.box.width)}px > cột ${colW}px, sát cột phải` },
      { x: b.box.left - 4, y: b.box.top - 4, w: Math.min(b.box.width + 8, page.viewportSize()!.width - b.box.left), h: 52, color: RED, text: `Ô chọn phải tràn mép hộp ${over}px, bị cắt` },
      { x: a.secs!.left - 6, y: a.secs!.top - 4, w: a.secs!.width + 12, h: a.secs!.bottom - a.secs!.top + 8, color: RED, text: 'Chữ "5 giây" bị ô chọn cột phải che, chỉ còn "5" lạc giữa hai cột', below: true },
      { x: b.col.left - 4, y: a.p.top - 4, w: a.p.right - b.col.left + 8, h: a.p.bottom - a.p.top + 8, color: RED, text: 'Tổng quan cột trái chạy sang cột phải, chữ hai cột đè nhau', below: true },
    ]);
  }
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, file), caret: 'initial' });
}

test('T111 giao diện sáng, cửa sổ 1280x800', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await seedLongModelVersions(page);
  await shoot(page, 'so-sanh-1280x800.png');
});

test('T111 giao diện tối, cửa sổ 1000x800', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await seedLongModelVersions(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shoot(page, 'so-sanh-toi-1000x800.png');
});
