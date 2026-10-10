import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import pngjs from 'pngjs';

/* Ảnh trước/sau T114: dãy khung hình liên tiếp quanh lúc bấm chuyển thư mục ở màn Ghi chú (docs/t114-evidence/README.md).
   Chỉ chạy khi đặt T114_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ đúng trên mã
   trước T114 và cả hai lần chạy ghi đè ảnh trong docs/t114-evidence/.
   Khung hình lấy từ screencast của Chromium (CDP Page.startScreencast), tức đúng những gì compositor vẽ ra, không phải chụp lại.
   Mỗi ảnh: hai lần chuyển (Tất cả → Khách hàng, Khách hàng → Tất cả), mỗi lần 8 ô là khung hình đang hiện ở các mốc
   0, +33, +67, +100, +133, +167, +200, +300ms kể từ khung đầu tiên có thay đổi trong vùng danh sách. Ô khác khung cuối cùng
   (danh sách đã ổn định) được khoanh đỏ; bản "sau" đọc vị trí ô đỏ của bản "trước" (before/slots.json) và khoanh xanh cùng ô.
   Chạy: npm run test:e2e --t114_shot=before -- tests/e2e/evidence/t114-folder-switch.spec.ts (hoặc --t114_shot=after) */

const { PNG } = pngjs;
const MODE = process.env.T114_SHOT || process.env.npm_config_t114_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T114_SHOT=before hoặc T114_SHOT=after');
const DIR = path.join(process.cwd(), 'docs', 't114-evidence');
const OUT = path.join(DIR, SHOT || 'none');
const STORE_KEY = 'hat-ghi-chu-proto-v1';
const SLOTS = [0, 33, 67, 100, 133, 167, 200, 300];
const SWITCHES: [string, string][] = [['khach-hang', 'Tất cả → Khách hàng'], ['all', 'Khách hàng → Tất cả']];

type Frame = { ts: number; png: Buffer };
type Box = { x: number; y: number; w: number; h: number };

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

/** Tỉ lệ điểm ảnh khác nhau giữa hai khung trong vùng box */
function diffRatio(a: pngjs.PNGWithMetadata, b: pngjs.PNGWithMetadata, box: Box) {
  let diff = 0;
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) {
    const i = (y * a.width + x) * 4;
    if (Math.abs(a.data[i] - b.data[i]) > 24 || Math.abs(a.data[i + 1] - b.data[i + 1]) > 24 || Math.abs(a.data[i + 2] - b.data[i + 2]) > 24) diff++;
  }
  return diff / (box.w * box.h);
}

/** Quay screencast quanh một lần bấm; trả các khung đã giải mã, theo thứ tự thời gian. */
async function record(page: Page, click: () => Promise<void>): Promise<Frame[]> {
  const cdp = await page.context().newCDPSession(page);
  const frames: Frame[] = [];
  cdp.on('Page.screencastFrame', async (f: any) => {
    frames.push({ ts: f.metadata.timestamp, png: Buffer.from(f.data, 'base64') });
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await page.waitForTimeout(150); // có khung "trước" để so
  await click();
  await page.waitForTimeout(700);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  return frames.sort((a, b) => a.ts - b.ts);
}

type Strip = { title: string; slots: { label: string; data: string; flicker: boolean; wasFlicker: boolean }[] };

/** Chọn khung cho từng mốc: mốc tính từ khung đầu tiên khác khung ban đầu trong vùng danh sách (`list`, không tính cột Thư mục). */
function pickSlots(frames: Frame[], list: Box, wasFlicker: number[]): { slots: Strip['slots']; flicker: number[] } {
  const decoded = frames.map(f => PNG.sync.read(f.png));
  const first = decoded[0]; const last = decoded[decoded.length - 1];
  let changeAt = frames.findIndex((_, i) => diffRatio(first, decoded[i], list) > 0.002);
  if (changeAt < 0) changeAt = frames.length - 1;
  const t0 = frames[changeAt].ts;
  const flicker: number[] = [];
  const slots = SLOTS.map((ms, si) => {
    let idx = changeAt;
    for (let i = changeAt; i < frames.length; i++) if ((frames[i].ts - t0) * 1000 <= ms + 1) idx = i;
    if (ms === 0) idx = changeAt;
    const isFlicker = diffRatio(decoded[idx], last, list) > 0.002;
    if (isFlicker) flicker.push(si);
    return { label: ms === 0 ? 'khung đổi đầu tiên' : `+${ms}ms`, data: 'data:image/png;base64,' + frames[idx].png.toString('base64'), flicker: isFlicker, wasFlicker: wasFlicker.includes(si) };
  });
  return { slots, flicker };
}

/** Ghép các ô thành một ảnh bằng canvas của trình duyệt (để vẽ chữ và khung). */
async function compose(page: Page, strips: Strip[], box: Box, file: string, caption: string) {
  const blank = await page.context().newPage();
  const dataUrl = await blank.evaluate(async ({ strips, box, caption, cols }) => {
    const scale = 0.36; const pad = 10; const title = 26; const label = 20;
    const cw = Math.round(box.w * scale); const ch = Math.round(box.h * scale);
    const rows = Math.ceil(strips[0].slots.length / cols);
    const stripH = title + rows * (ch + label + pad);
    const c = document.createElement('canvas'); c.width = cols * (cw + pad) + pad; c.height = 34 + strips.length * (stripH + pad);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111'; g.font = '700 16px system-ui, sans-serif'; g.fillText(caption, pad, 22);
    const load = (src: string) => new Promise<HTMLImageElement>(res => { const im = new Image(); im.onload = () => res(im); im.src = src; });
    let y = 34;
    for (const s of strips) {
      g.fillStyle = '#111'; g.font = '700 15px system-ui, sans-serif'; g.fillText(s.title, pad, y + 17);
      y += title;
      for (const [i, slot] of s.slots.entries()) {
        const x = pad + (i % cols) * (cw + pad); const yy = y + Math.floor(i / cols) * (ch + label + pad);
        const im = await load(slot.data);
        g.drawImage(im, box.x, box.y, box.w, box.h, x, yy + label, cw, ch);
        g.strokeStyle = '#999'; g.lineWidth = 1; g.strokeRect(x + 0.5, yy + label + 0.5, cw - 1, ch - 1);
        g.fillStyle = '#333'; g.font = '600 13px system-ui, sans-serif'; g.fillText(slot.label, x, yy + 14);
        if (slot.flicker || slot.wasFlicker) {
          g.strokeStyle = slot.flicker ? '#d00' : '#0a7d32'; g.lineWidth = 3; g.setLineDash([8, 5]);
          g.strokeRect(x + 2, yy + label + 2, cw - 4, ch - 4); g.setLineDash([]);
          g.fillStyle = slot.flicker ? '#d00' : '#0a7d32';
          const t = slot.flicker ? 'khác khung cuối' : 'đã như khung cuối';
          g.font = '700 12px system-ui, sans-serif'; const w = g.measureText(t).width + 10;
          g.fillRect(x + cw - w - 4, yy + label + 4, w, 18); g.fillStyle = '#fff'; g.fillText(t, x + cw - w + 1, yy + label + 17);
        }
      }
      y += stripH - title + pad;
    }
    return c.toDataURL('image/png');
  }, { strips, box, caption, cols: 4 });
  await blank.close();
  writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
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
      const { slots, flicker } = pickSlots(frames, list, was[i] || []);
      strips.push({ title, slots }); flickers.push(flicker);
    }
    if (SHOT === 'before') writeFileSync(slotsFile, JSON.stringify(flickers));
    const total = flickers.flat().length;
    await compose(page, strips, box, path.join(OUT, `chuyen-thu-muc${suffix}.png`), `${SHOT === 'before' ? 'Trước' : 'Sau'} T114 · giao diện ${theme === 'dark' ? 'tối' : 'sáng'} · ${total ? `${total} ô khác khung cuối (khoanh đỏ)` : 'mọi ô sau khung đổi đầu tiên đều như khung cuối'}`);
    console.log(`T114 ${SHOT} ${theme}: ô khác khung cuối theo từng lần chuyển = ${JSON.stringify(flickers)}`);
    if (SHOT === 'after') expect(flickers.flat()).toEqual([]);
  });
}
