import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { type Box, compose, pickSlots, record, type Strip } from './screencast';

/* Ảnh trước/sau T114: dãy khung hình liên tiếp quanh lúc bấm chuyển thư mục ở màn Ghi chú (docs/t114-evidence/README.md).
   Chỉ chạy khi đặt T114_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ đúng trên mã
   trước T114 và cả hai lần chạy ghi đè ảnh trong docs/t114-evidence/.
   Khung hình lấy từ screencast của Chromium (screencast.ts). Mỗi ảnh: hai lần chuyển (Tất cả → Khách hàng, Khách hàng → Tất cả),
   mỗi lần 8 ô là khung hình đang hiện ở các mốc 0, +33, +67, +100, +133, +167, +200, +300ms kể từ khung đầu tiên có thay đổi
   trong vùng danh sách. Ô khác khung cuối cùng (danh sách đã ổn định) được khoanh đỏ; bản "sau" đọc vị trí ô đỏ của bản "trước"
   (before/slots.json) và khoanh xanh cùng ô.
   Chạy: npm run test:e2e --t114_shot=before -- tests/e2e/evidence/t114-folder-switch.spec.ts (hoặc --t114_shot=after) */

const MODE = process.env.T114_SHOT || process.env.npm_config_t114_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T114_SHOT=before hoặc T114_SHOT=after');
const DIR = path.join(process.cwd(), 'docs', 't114-evidence');
const OUT = path.join(DIR, SHOT || 'none');
const STORE_KEY = 'hat-ghi-chu-proto-v1';
const SLOTS = [0, 33, 67, 100, 133, 167, 200, 300];
const SWITCHES: [string, string][] = [['khach-hang', 'Tất cả → Khách hàng'], ['all', 'Khách hàng → Tất cả']];

async function setup(page: Page, theme: 'light' | 'dark') {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.onboarded = true; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.goto('/#/notes');
  await page.reload();
  await expect(page.locator('#view .note-row').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  // Thẻ Sắp họp (tự phát hiện theo giờ thật) đè lên góc danh sách: bỏ qua cho ảnh sạch
  const dismiss = page.locator('[data-action="detect-dismiss"]');
  if (await dismiss.count()) { await dismiss.click(); await expect(dismiss).toHaveCount(0); }
  await page.waitForTimeout(600);
  mkdirSync(OUT, { recursive: true });
}

for (const theme of ['light', 'dark'] as const) {
  const suffix = theme === 'dark' ? '-toi' : '-sang';
  test(`T114 giao diện ${theme === 'dark' ? 'tối' : 'sáng'}: khung hình quanh lúc chuyển thư mục`, async ({ page }) => {
    test.setTimeout(120_000);
    await setup(page, theme);
    // Vùng cắt: cột Thư mục + danh sách của màn Ghi chú, từ ô tìm tới đáy cửa sổ; so khác chỉ trong cột danh sách
    const clip = async (sel: string): Promise<Box> => { const b = (await page.locator(sel).boundingBox())!; return { x: Math.floor(b.x), y: Math.floor(b.y), w: Math.ceil(b.width), h: Math.min(Math.ceil(b.height), 900 - Math.floor(b.y)) }; };
    const box = await clip('.notes-layout'); const list = await clip('.notes-layout > div:last-child');
    const slotsFile = path.join(DIR, 'before', `slots${suffix}.json`);
    const was: number[][] = SHOT === 'after' && existsSync(slotsFile) ? JSON.parse(readFileSync(slotsFile, 'utf8')) : [[], []];
    const strips: Strip[] = []; const flickers: number[][] = [];
    for (const [i, [id, title]] of SWITCHES.entries()) {
      const frames = await record(page, async () => { await page.locator(`.folder-nav [data-action="notes-folder"][data-value="${id}"]`).click(); });
      expect(frames.length).toBeGreaterThan(2);
      const { slots, flicker } = pickSlots(frames, list, SLOTS, was[i] || []);
      strips.push({ title, slots }); flickers.push(flicker);
    }
    if (SHOT === 'before') writeFileSync(slotsFile, JSON.stringify(flickers));
    const total = flickers.flat().length;
    await compose(page, strips, box, path.join(OUT, `chuyen-thu-muc${suffix}.png`), `${SHOT === 'before' ? 'Trước' : 'Sau'} T114 · giao diện ${theme === 'dark' ? 'tối' : 'sáng'} · ${total ? `${total} ô khác khung cuối (khoanh đỏ)` : 'mọi ô sau khung đổi đầu tiên đều như khung cuối'}`);
    console.log(`T114 ${SHOT} ${theme}: ô khác khung cuối theo từng lần chuyển = ${JSON.stringify(flickers)}`);
    if (SHOT === 'after') expect(flickers.flat()).toEqual([]);
  });
}
