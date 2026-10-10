import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { clickVisible, placeClipped } from '../sidebar-folders';
import { type Box, compose, pickSlots, record, type Strip } from './screencast';

/* Ảnh trước/sau T115: dãy khung hình quanh lúc bấm thư mục ở THANH BÊN khi đang ở Trang chủ (docs/t115-evidence/README.md).
   Chỉ chạy khi đặt T115_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ đúng trên mã
   trước T115 và cả hai lần chạy ghi đè ảnh trong docs/t115-evidence/.
   Cửa sổ 1280x700 (thanh bên phải cuộn), nút thư mục được đặt cho hiện một phần ở mép dưới như trong video. Mỗi ảnh: hai lần
   vào (Trang chủ → Sản phẩm, Trang chủ → Cá nhân), mỗi lần 8 ô là khung đang hiện ở các mốc 0, +33, +67, +100, +133, +167,
   +200, +300ms kể từ khung đầu tiên mà tiêu đề "Ghi chú" đã như khung cuối (màn đã mờ dần vào xong; khung đó chỉ còn khác ở
   danh sách). Ô khác khung cuối (danh sách đã ổn định) khoanh đỏ; bản "sau" đọc vị trí ô đỏ của bản "trước" (before/slots.json)
   và khoanh xanh cùng ô.
   Chạy: npm run test:e2e --t115_shot=before -- tests/e2e/evidence/t115-sidebar-folder.spec.ts (hoặc --t115_shot=after) */

const MODE = process.env.T115_SHOT || process.env.npm_config_t115_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T115_SHOT=before hoặc T115_SHOT=after');
const DIR = path.join(process.cwd(), 'docs', 't115-evidence');
const OUT = path.join(DIR, SHOT || 'none');
const STORE_KEY = 'hat-ghi-chu-proto-v1';
const SLOTS = [0, 33, 67, 100, 133, 167, 200, 300];
const SWITCHES: [string, string][] = [['san-pham', 'Trang chủ → Sản phẩm'], ['ca-nhan', 'Trang chủ → Cá nhân']];
const H = 700;

async function setup(page: Page, theme: 'light' | 'dark') {
  await page.setViewportSize({ width: 1280, height: H });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.onboarded = true; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  // Thẻ Sắp họp (tự phát hiện theo giờ thật) đè lên góc danh sách: bỏ qua cho ảnh sạch
  const dismiss = page.locator('[data-action="detect-dismiss"]');
  if (await dismiss.count()) { await dismiss.click(); await expect(dismiss).toHaveCount(0); }
  mkdirSync(OUT, { recursive: true });
}
async function goHome(page: Page) {
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#sidebar .nav-item[aria-current="page"]')).toHaveText(/Trang chủ/);
  await page.waitForTimeout(600); // chuyển động vào Trang chủ xong hẳn
}
const clip = async (page: Page, sel: string): Promise<Box> => { const b = (await page.locator(sel).boundingBox())!; return { x: Math.floor(b.x), y: Math.floor(b.y), w: Math.ceil(b.width), h: Math.min(Math.ceil(b.height), H - Math.floor(b.y)) }; };

for (const theme of ['light', 'dark'] as const) {
  const suffix = theme === 'dark' ? '-toi' : '-sang';
  test(`T115 giao diện ${theme === 'dark' ? 'tối' : 'sáng'}: khung hình quanh lúc bấm thư mục ở thanh bên từ Trang chủ`, async ({ page }) => {
    test.setTimeout(120_000);
    await setup(page, theme);
    // Vùng cắt đo ở màn Ghi chú: thanh bên + cột Thư mục + danh sách (từ tiêu đề tới đáy cửa sổ); tiêu đề dùng để biết màn đã vào xong
    await page.evaluate(() => { location.hash = '#/notes'; });
    await expect(page.locator('#view .note-row').first()).toBeVisible();
    await page.waitForTimeout(600);
    const sb = await clip(page, '#sidebar'); const layout = await clip(page, '.notes-layout');
    const box: Box = { x: sb.x, y: Math.min(sb.y, layout.y), w: layout.x + layout.w - sb.x, h: H - Math.min(sb.y, layout.y) };
    const list = await clip(page, '.notes-layout > div:last-child'); const head = await clip(page, '#view .screen-head');
    const slotsFile = path.join(DIR, 'before', `slots${suffix}.json`);
    const was: number[][] = SHOT === 'after' && existsSync(slotsFile) ? JSON.parse(readFileSync(slotsFile, 'utf8')) : [[], []];
    const strips: Strip[] = []; const flickers: number[][] = [];
    for (const [i, [id, title]] of SWITCHES.entries()) {
      await goHome(page);
      const { top } = await placeClipped(page, id);
      const frames = await record(page, async () => { await clickVisible(page, id); }, 900);
      expect(frames.length).toBeGreaterThan(2);
      await expect(page.locator('.folder-nav [aria-pressed="true"]')).toHaveAttribute('data-value', id);
      expect(await page.evaluate(() => document.querySelector('#sidebar')!.scrollTop), `${title}: thanh bên không được tự cuộn`).toBe(top);
      const { slots, flicker } = pickSlots(frames, list, SLOTS, was[i] || [], head);
      strips.push({ title, slots }); flickers.push(flicker);
    }
    if (SHOT === 'before') writeFileSync(slotsFile, JSON.stringify(flickers));
    const total = flickers.flat().length;
    await compose(page, strips, box, path.join(OUT, `thanh-ben-thu-muc${suffix}.png`), `${SHOT === 'before' ? 'Trước' : 'Sau'} T115 · giao diện ${theme === 'dark' ? 'tối' : 'sáng'} · ${total ? `${total} ô khác khung cuối (khoanh đỏ)` : 'mọi ô từ lúc màn vào xong đều như khung cuối'}`);
    console.log(`T115 ${SHOT} ${theme}: ô khác khung cuối theo từng lần vào = ${JSON.stringify(flickers)}`);
    if (SHOT === 'after') expect(flickers.flat()).toEqual([]);
  });
}
