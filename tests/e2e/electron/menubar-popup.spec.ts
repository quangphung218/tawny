import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, passPrecheck, settingsOf, waitRecording } from '../recording/helpers';
import { launchApp, STORE_KEY, todayAt, type Launched } from './launch';

/* Menubar và popup nổi kiểu Granola (electron/main.ts, electron/meeting-popup.ts, electron/tray.ts, src/detect/index.ts).
   Bấm đóng chỉ ẩn cửa sổ chính; app họp bật micro khi cửa sổ ẩn thì hiện popup.html không lấy focus;
   app họp nhả micro khi đang ghi thì tự dừng sau 3 giây, không có thẻ kết thúc.
   Helper giả mic-users đọc FAKE_MIC_FILE như meeting-detect.spec.ts. Giờ đóng băng 09:15, không có ghi chú mẫu và lịch.
   Trạng thái menubar: nghe tin tawny:rec-state renderer gửi cho tiến trình chính (globalThis.__recStates). */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-popup-'));
const ZOOM = [{ pid: 4242, bundleId: 'us.zoom.xos', name: 'zoom.us' }];
let run: Launched | null = null;
let micFile = '';
let launches = 0;

const micUsers = (apps: object[]) => writeFileSync(micFile, JSON.stringify(apps));
const card = (page: Page) => page.locator('#detect-root .detect-card');
// URL trang chính có hash (index.html#/home): so theo pathname
const isPopup = (url: string) => URL.canParse(url) && new URL(url).pathname.endsWith('popup.html');

async function open() {
  micFile = path.join(tmp, `mic-${++launches}.json`);
  micUsers([]);
  run = await launchApp({ now: todayAt(9, 15), args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: 'mic-users', FAKE_MIC_FILE: micFile } });
  const { app, page } = run;
  // Thoát app khi đang ghi: beforeunload do Electron xử lý (will-prevent-unload, hộp hỏi đã thay ở dưới),
  // Playwright vẫn nhận sự kiện hộp thoại và tự dismiss thì báo "No dialog is showing"
  page.on('dialog', d => { d.accept().catch(() => {}); });
  await app.evaluate(({ dialog, ipcMain, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
    const g = globalThis as any; g.__recStates = [];
    ipcMain.on('tawny:rec-state', (_e, s) => g.__recStates.push(s));
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    // Ghi chú nằm trong userData/notes/ (#160): xoá hết qua cầu nối
    { const nb = (window as any).tawny.notes; const cur = nb.load(); nb.writeSync({ put: [], del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id) : [], order: [] }); }
    s.settings.calendars = { google: false, outlook: false, macos: false };
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  expect((await settingsOf(page)).detect.apps).toBe(true);
  return run;
}

/** Trạng thái cửa sổ chính (trang index.html) và popup (popup.html) đọc trong tiến trình chính */
function windows() {
  return run!.app.evaluate(({ BrowserWindow }) => {
    const all = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed());
    // Cửa sổ popup vừa tạo chưa có URL
    const pathOf = (u: string) => { try { return new URL(u).pathname; } catch { return ''; } };
    const pick = (end: string) => all.filter(w => pathOf(w.webContents.getURL()).endsWith(end)).map(w => ({ visible: w.isVisible(), focused: w.isFocused() }));
    return { main: pick('index.html'), popup: pick('popup.html') };
  });
}
/** Bấm đóng cửa sổ chính như nút đỏ/⌘W */
async function closeMain() {
  await run!.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find(w => new URL(w.webContents.getURL()).pathname.endsWith('index.html'))?.close();
  });
  await expect.poll(async () => (await windows()).main).toEqual([{ visible: false, focused: false }]);
  await unfocusPage(run!.page);
}
/* Playwright bật giả lập focus nên document.hasFocus() luôn true; cửa sổ chính có backgroundThrottling:false nên visibilityState
   vẫn 'visible' khi ẩn. Tắt giả lập để renderer thấy đúng là cửa sổ không có focus như ngoài đời (điều kiện hiện popup).
   Giả lập vẫn bật lại được thì thay hasFocus trong trang. */
async function unfocusPage(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const lost = await expect.poll(() => page.evaluate(() => document.hasFocus()), { timeout: 3000 }).toBe(false).then(() => true, () => false);
  if (!lost) {
    test.info().annotations.push({ type: 'note', description: 'Tắt giả lập focus không có tác dụng: thay document.hasFocus trong trang' });
    await page.evaluate(() => { document.hasFocus = () => false; });
  }
}
/** Tin tawny:rec-state cuối cùng renderer gửi cho icon menubar */
const lastRecState = () => run!.app.evaluate(() => { const s = (globalThis as any).__recStates; return s[s.length - 1] ?? null; });
const recording = (page: Page) => page.locator('[data-action="rec-stop"]').first();

/** Zoom bật micro khi cửa sổ chính đang mở; bấm Ghi âm trên thẻ, qua hộp kiểm tra, đang ghi với Zoom giữ micro */
async function recordWithZoom(page: Page) {
  micUsers(ZOOM);
  await expect(card(page).locator('#detect-title')).toHaveText('Zoom is using the mic');
  await card(page).locator('[data-action="detect-rec"]').click();
  await passPrecheck(page);
  await waitRecording(page);
}

test.afterEach(async () => {
  await run?.close().catch(() => {});
  run = null;
});
test.afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

test('đóng cửa sổ chính: app vẫn chạy, cửa sổ ẩn; activate (bấm Dock) hiện lại đúng cửa sổ đó', async () => {
  test.setTimeout(90_000);
  const { app, page } = await open();
  await page.evaluate(() => { (window as any).__alive = 1; });

  await closeMain();
  // Renderer không bị huỷ: biến đặt trước khi đóng vẫn còn
  expect(await page.evaluate(() => (window as any).__alive)).toBe(1);

  await app.evaluate(({ app }) => { app.emit('activate'); });
  await expect.poll(async () => (await windows()).main.map(w => w.visible)).toEqual([true]);
  expect(await page.evaluate(() => (window as any).__alive)).toBe(1);
});

test('cửa sổ ẩn, Zoom bật micro: popup hiện không lấy focus; Ghi âm trên popup mở cửa sổ chính và ghi', async () => {
  test.setTimeout(90_000);
  const { app, page } = await open();
  await closeMain();
  micUsers(ZOOM);

  await expect.poll(async () => (await windows()).popup, { timeout: 10_000 }).toEqual([{ visible: true, focused: false }]);
  const popup = app.windows().find(p => isPopup(p.url()));
  expect(popup).toBeTruthy();
  await expect(popup!.locator('#popup-title')).toHaveText('Zoom is using the mic');
  // #177: cùng thứ tự với thẻ trong cửa sổ, Ghi âm không rơi một mình xuống hàng riêng
  await expect(popup!.locator('.popup-actions button')).toHaveText(['Dismiss', 'Don’t ask for Zoom', 'Record']);
  const tops = await popup!.locator('.popup-actions button').evaluateAll(bs => bs.map(b => Math.round(b.getBoundingClientRect().bottom)));
  expect(new Set(tops).size, `đáy các nút: ${tops}`).toBeLessThanOrEqual(2);
  expect(tops[2]).toBeLessThanOrEqual(Math.max(tops[0], tops[1]));
  // Thẻ trong cửa sổ chính vẫn có, popup chỉ là bản nổi của nó
  await expect(card(page).locator('#detect-title')).toHaveText('Zoom is using the mic');

  await popup!.locator('[data-act="rec"]').click();
  await expect.poll(async () => (await windows()).main.map(w => w.visible)).toEqual([true]);
  await expect.poll(async () => (await windows()).popup.map(w => w.visible)).toEqual([false]);
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('#note-title-input')).toHaveValue('Zoom meeting 09:15');
  await passPrecheck(page);
  await waitRecording(page);
  // Menubar nhận trạng thái đang ghi
  await expect.poll(async () => (await lastRecState())?.active).toBe(true);
});

test('đang ghi, Zoom nhả micro: tự dừng sau 3 giây, không có thẻ kết thúc; menubar về không ghi', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  await recordWithZoom(page);
  await expect.poll(async () => (await lastRecState())?.active).toBe(true);

  micUsers([]);
  const t0 = Date.now();
  // Chưa đủ 3 giây: vẫn ghi
  await page.waitForTimeout(2500);
  await expect(recording(page)).toBeVisible();
  await expect(page.locator('#toast-root')).toContainText('Recording stopped because', { timeout: 6500 - (Date.now() - t0) });
  await expect(page.locator('#toast-root')).toContainText('Recording stopped because Zoom turned off the mic.');
  expect(Date.now() - t0).toBeLessThanOrEqual(6500);
  await expect(recording(page)).toBeHidden();
  await expect(page.locator('.detect-card').filter({ hasText: /ended|is over/i })).toHaveCount(0);
  await expect.poll(async () => (await lastRecState())?.active).toBe(false);
});

test('#176 menu icon menubar: Tạm dừng / Ghi tiếp khi cửa sổ ẩn, không hiện cửa sổ; tiêu đề dài cắt ở ranh giới từ', async () => {
  test.skip(process.platform !== 'darwin', 'Icon menubar chỉ có trên macOS');
  test.setTimeout(90_000);
  const { app, page } = await open();
  // Ghi lại menu mỗi lần tray dựng lại (menu thật không mở được trong test)
  await app.evaluate(({ Tray }) => {
    const g = globalThis as any; const orig = Tray.prototype.setContextMenu;
    Tray.prototype.setContextMenu = function (m) { g.__trayMenu = m; return orig.call(this, m); };
  });
  const labels = () => app.evaluate(() => ((globalThis as any).__trayMenu?.items || []).filter((i: any) => i.type !== 'separator').map((i: any) => i.label as string));
  const click = (label: string) => app.evaluate((_e, l) => (globalThis as any).__trayMenu.items.find((i: any) => i.label === l).click(), label);
  await recordWithZoom(page);
  await page.locator('#note-title-input').fill('Weekly product sync with the Dawnlight Co. design and engineering leads, Q1 roadmap review');
  await expect.poll(labels).toEqual(['Recording: Weekly product sync with the Dawnlight…', 'Pause', 'Stop recording', 'Open Tawny', 'Quit Tawny']);
  await closeMain();
  await click('Pause');
  await expect.poll(async () => (await lastRecState())?.paused).toBe(true);
  await expect.poll(labels).toEqual(['Paused: Weekly product sync with the Dawnlight…', 'Resume', 'Stop recording', 'Open Tawny', 'Quit Tawny']);
  expect((await windows()).main.map(w => w.visible)).toEqual([false]);
  await click('Resume');
  await expect.poll(async () => (await lastRecState())?.paused).toBe(false);
  expect((await windows()).main.map(w => w.visible)).toEqual([false]);
  await expect.poll(async () => (await lastRecState())?.active).toBe(true);
});

test('Zoom nhả rồi bật lại micro trong 1 giây: vẫn ghi', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  await recordWithZoom(page);

  micUsers([]);
  await page.waitForTimeout(500);
  micUsers(ZOOM);
  // Quá hạn 3 giây tính từ lúc nhả: hẹn tự dừng đã bị huỷ
  await page.waitForTimeout(5000);
  await expect(recording(page)).toBeVisible();
  await expect(page.locator('#toast-root')).not.toContainText('Recording stopped because');
  await expect(page.locator('.detect-card').filter({ hasText: /ended|is over/i })).toHaveCount(0);
});

test('tắt Popup nổi khi vào họp: cửa sổ ẩn, Zoom bật micro thì không có popup', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  await page.evaluate(() => { location.hash = '#/settings'; });
  const toggle = page.locator('label.switch', { has: page.locator('input[data-key="detect.popup"]') });
  await expect(toggle).toContainText('Floating popup when a meeting starts');
  await toggle.click();
  await expect.poll(async () => (await settingsOf(page)).detect.popup).toBe(false);

  await closeMain();
  micUsers(ZOOM);
  // Vẫn phát hiện Zoom (thẻ trong cửa sổ chính), chỉ không có popup
  await expect(card(page).locator('#detect-title')).toHaveText('Zoom is using the mic');
  await page.waitForTimeout(1500);
  expect((await windows()).popup.filter(w => w.visible)).toEqual([]);
});
