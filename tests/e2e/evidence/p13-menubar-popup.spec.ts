import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, passPrecheck, waitRecording } from '../recording/helpers';
import { launchApp, ROOT, STORE_KEY, todayAt, type Launched } from '../electron/launch';
import { around, GREEN, mark, RED } from './mark';

/* Ảnh bằng chứng P13 (menubar, popup nổi, tự dừng 3 giây), chạy trên vỏ Electron với helper giả mic-users như
   tests/e2e/electron/menubar-popup.spec.ts (docs/p13-evidence/README.md). Giờ đóng băng 09:15, không có ghi chú mẫu và lịch.
   Chỉ chạy khi đặt P13_SHOT (hoặc --p13_shot); không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì mỗi lần chạy
   ghi đè ảnh trong docs/p13-evidence/.
   (b) tu-dung-3-giay.png: đang ghi, Zoom nhả micro; 3 giây sau app tự dừng, cả cửa sổ chính, khoanh đỏ toast lý do.
   (c) popup-sang.png, popup-toi.png: cửa sổ chính đã đóng (ẩn), Zoom bật micro; chụp riêng cửa sổ popup.html, đặt lên nền
       giả màn hình, phóng 2 lần, khoanh đỏ nút Ghi âm và Bỏ qua.
   (d) cai-dat-popup-truoc-sau.png: Cài đặt › Tự phát hiện. Phải là dòng "Floating popup when a meeting starts" khoanh xanh; trái là cùng mục
       sau khi gỡ dòng đó khỏi DOM (mục này chỉ thêm đúng dòng đó), vạch đỏ ở chỗ dòng sẽ chèn vào.
   Icon menubar (Tray) không nằm trong trang nào nên Playwright không chụp được.
   Chạy: npm run test:e2e --p13_shot=1 -- tests/e2e/evidence/p13-menubar-popup.spec.ts */

const SHOT = process.env.P13_SHOT || process.env.npm_config_p13_shot;
test.skip(!SHOT, 'chỉ chạy khi đặt P13_SHOT=1');
test.describe.configure({ mode: 'serial' });

const OUT = path.join(ROOT, 'docs', 'p13-evidence');
const FAKE_HELPER = path.join(ROOT, 'tests', 'e2e', 'electron', 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-p13-shot-'));
const ZOOM = [{ pid: 4242, bundleId: 'us.zoom.xos', name: 'zoom.us' }];
let run: Launched | null = null;
let micFile = '';
let launches = 0;

const micUsers = (apps: object[]) => writeFileSync(micFile, JSON.stringify(apps));
const isPopup = (url: string) => URL.canParse(url) && new URL(url).pathname.endsWith('popup.html');

async function open(theme: 'light' | 'dark' = 'light') {
  micFile = path.join(tmp, `mic-${++launches}.json`);
  micUsers([]);
  run = await launchApp({ now: todayAt(9, 15), args: FAKE_MEDIA_ARGS, env: { CU_NOT_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: 'mic-users', FAKE_MIC_FILE: micFile } });
  const { app, page } = run;
  page.on('dialog', d => { d.accept().catch(() => {}); });
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
  await page.evaluate(({ k, theme }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.notes = [];
    s.settings.theme = theme;
    s.settings.calendars = { google: false, outlook: false, macos: false };
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, theme });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  mkdirSync(OUT, { recursive: true });
  return run;
}

/** Popup đang hiện (đọc trong tiến trình chính) */
const popupVisible = () => run!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
  .filter(w => !w.isDestroyed() && (() => { try { return new URL(w.webContents.getURL()).pathname.endsWith('popup.html'); } catch { return false; } })())
  .some(w => w.isVisible()));

/** Bấm đóng cửa sổ chính như nút đỏ/⌘W, rồi cho renderer thấy là không có focus (như menubar-popup.spec.ts) */
async function closeMain(page: Page) {
  await run!.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find(w => new URL(w.webContents.getURL()).pathname.endsWith('index.html'))?.close();
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const lost = await expect.poll(() => page.evaluate(() => document.hasFocus()), { timeout: 3000 }).toBe(false).then(() => true, () => false);
  if (!lost) await page.evaluate(() => { document.hasFocus = () => false; });
}

type Box = { x: number; y: number; w: number; h: number; color: string; text: string; below?: boolean };
type Pane = { png: Buffer; w: number; h: number; label: string; color: string; bg: string; boxes: Box[]; lines?: Box[] };

/** Ghép các ảnh (kích thước CSS w×h) cạnh nhau trên canvas, phóng `scale` lần, vẽ khung nét đứt kèm nhãn như mark.ts,
    `lines` là vạch đặc (chỗ chưa có gì). Trên đầu một dòng nói ảnh cho thấy gì. */
async function compose(browser: Browser, file: string, caption: string, panes: Pane[], scale = 1) {
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(async ({ caption, panes, scale }) => {
    const pad = 56; const head = 44; const label = 30;
    const sizes = panes.map(p => ({ w: p.w * scale, h: p.h * scale }));
    const c = document.createElement('canvas');
    c.width = pad + sizes.reduce((s, z) => s + z.w + pad, 0);
    c.height = head + label + Math.max(...sizes.map(z => z.h)) + pad;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111'; g.font = '700 18px system-ui, sans-serif'; g.fillText(caption, 16, 28);
    const load = (src: string) => new Promise<HTMLImageElement>(res => { const im = new Image(); im.onload = () => res(im); im.src = src; });
    const pill = (text: string, color: string, x: number, y: number) => {
      g.font = '600 13px system-ui, sans-serif'; const tw = g.measureText(text).width + 14;
      g.fillStyle = color; g.beginPath(); g.roundRect(x, y, tw, 22, 6); g.fill();
      g.fillStyle = '#fff'; g.fillText(text, x + 7, y + 15);
    };
    let x = pad;
    for (const [i, p] of panes.entries()) {
      const { w, h } = sizes[i]; const y = head + label;
      g.fillStyle = p.color; g.font = '700 15px system-ui, sans-serif'; g.fillText(p.label, x, head + 18);
      // Nền giả màn hình (popup trong suốt) hay nền trang
      g.fillStyle = p.bg; g.fillRect(x - 24, y - 4, w + 48, h + 28);
      g.drawImage(await load(p.src), x, y, w, h);
      // Nhãn của vạch nằm trên vạch, sát phải (dòng cài đặt có chữ ở bên trái), để không đè chữ của dòng kề
      for (const b of p.lines || []) {
        g.fillStyle = b.color; g.fillRect(x + b.x * scale, y + b.y * scale - 2, b.w * scale, 4);
        g.font = '600 13px system-ui, sans-serif';
        pill(b.text, b.color, x + (b.x + b.w) * scale - g.measureText(b.text).width - 14, y + b.y * scale - 28);
      }
      for (const b of p.boxes) {
        const bx = x + b.x * scale; const by = y + b.y * scale; const bw = b.w * scale; const bh = b.h * scale;
        g.strokeStyle = b.color; g.lineWidth = 3; g.setLineDash([9, 5]); g.strokeRect(bx, by, bw, bh); g.setLineDash([]);
        pill(b.text, b.color, bx, b.below ? by + bh + 4 : by - 26);
      }
      x += w + pad;
    }
    return c.toDataURL('image/png');
  }, { caption, scale, panes: panes.map(p => ({ ...p, png: undefined, src: 'data:image/png;base64,' + p.png.toString('base64') })) });
  await page.close();
  writeFileSync(path.join(OUT, file), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

test('P13 (b) đang ghi, Zoom nhả micro: 3 giây sau tự dừng, chỉ còn toast', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  micUsers(ZOOM);
  const card = page.locator('#detect-root .detect-card');
  await expect(card.locator('#detect-title')).toHaveText('Zoom đang dùng micro');
  await card.locator('[data-action="detect-rec"]').click();
  await passPrecheck(page);
  await waitRecording(page);

  micUsers([]);
  const toast = page.locator('#toast-root .toast', { hasText: 'Mình đã tự dừng ghi vì Zoom đã tắt micro.' });
  await expect(toast).toBeVisible({ timeout: 6500 });
  await expect(page.locator('.detect-card').filter({ hasText: 'kết thúc' })).toHaveCount(0);
  await page.waitForTimeout(300); // toast trượt vào xong
  await mark(page, [await around(toast, RED, 'Tự dừng 3 giây sau khi Zoom tắt micro, chỉ báo lý do')]);
  await page.screenshot({ path: path.join(OUT, 'tu-dung-3-giay.png'), caret: 'hide' });
});

for (const theme of ['light', 'dark'] as const) {
  const name = theme === 'dark' ? 'tối' : 'sáng';
  test(`P13 (c) popup nổi khi Zoom bật micro, giao diện ${name}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { app, page } = await open(theme);
    await closeMain(page);
    micUsers(ZOOM);
    await expect.poll(popupVisible, { timeout: 10_000 }).toBe(true);
    const popup = app.windows().find(p => isPopup(p.url()))!;
    await expect(popup.locator('#popup-title')).toHaveText('Zoom đang dùng micro');
    await expect(popup.locator('html')).toHaveAttribute('data-theme', theme);
    await popup.waitForTimeout(600); // hiệu ứng trượt vào xong
    const size = await popup.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    const box = async (sel: string, color: string, text: string, below = false): Promise<Box> => {
      const b = (await popup.locator(sel).boundingBox())!;
      return { x: b.x - 3, y: b.y - 3, w: b.width + 6, h: b.height + 6, color, text, below };
    };
    // Popup rộng 376px nên Bỏ qua và Ghi âm xuống hai dòng: nhãn Bỏ qua ở trên, Ghi âm ở dưới để không đè lên nhau
    const boxes = [await box('[data-act="dismiss"]', RED, 'Bỏ qua'), await box('[data-act="rec"]', RED, 'Ghi âm', true)];
    const png = await popup.screenshot({ omitBackground: true });
    await compose(browser, `popup-${theme === 'dark' ? 'toi' : 'sang'}.png`, `Sau · Popup nổi góc phải trên khi Zoom bật micro, Cú Nốt đang ẩn (giao diện ${name}, phóng 2 lần)`,
      [{ png, ...size, label: 'Cửa sổ popup.html', color: '#111', bg: theme === 'dark' ? '#2b2d33' : '#dfe3ea', boxes }], 2);
  });
}

test('P13 (d) Cài đặt › Tự phát hiện: dòng mới Floating popup when a meeting starts', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page } = await open();
  await page.evaluate(() => { location.hash = '#/settings'; });
  const sec = page.locator('#s-detect');
  await sec.scrollIntoViewIfNeeded();
  const row = sec.locator('.settings-row', { has: page.locator('input[data-key="detect.popup"]') });
  await expect(row).toContainText('Floating popup when a meeting starts');
  await page.waitForTimeout(400);
  const s = (await sec.boundingBox())!; const r = (await row.boundingBox())!;
  const rel = { x: r.x - s.x - 4, y: r.y - s.y - 4, w: r.width + 8, h: r.height + 8 };
  const after = await sec.screenshot({ caret: 'hide' });
  // Bản trước: mục này chỉ thêm đúng dòng popup (src/screens/settings.ts), gỡ dòng đó là ra mục như trước
  await row.evaluate(el => el.remove());
  const s2 = (await sec.boundingBox())!;
  const before = await sec.screenshot({ caret: 'hide' });
  await compose(browser, 'cai-dat-popup-truoc-sau.png', 'Cài đặt › Tự phát hiện (bản desktop): thêm công tắc tắt popup nổi', [
    { png: before, w: s2.width, h: s2.height, label: 'Trước · chưa có cách tắt popup', color: RED, bg: '#fff', boxes: [],
      lines: [{ x: 8, y: r.y - s.y, w: s.width - 16, h: 0, color: RED, text: 'Chưa có dòng này' }] },
    { png: after, w: s.width, h: s.height, label: 'Sau · dòng "Floating popup when a meeting starts", mặc định bật', color: GREEN, bg: '#fff',
      boxes: [{ ...rel, color: GREEN, text: 'Dòng mới', below: true }] },
  ]);
});
