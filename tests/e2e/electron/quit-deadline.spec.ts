import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { assertTempUserData, launchApp, ROOT, STORE_KEY } from './launch';

/* #137: thoát app luôn xong trong hạn chót (electron/main.ts QUIT_LIMIT_MS, electron/window-life.ts createQuitDeadline).
   Trước bản sửa, renderer không trả lời beforeunload (hay một bước will-quit không xong) thì app.quit() không bao giờ thoát:
   tiến trình chạy tới hết giờ của test và Playwright không dọn được worker (CI macOS, storage-scrub.spec.ts, wipe.spec.ts).
   Quá hạn: ghi bước đang dừng vào userData/logs/quit.log, ghi Local Storage xuống đĩa, rồi thoát; process 'exit' vẫn chạy
   (helper, whisper-server, tách người nói được tắt ở đó). */
const LIMIT_MS = 10_000;
const quitLog = (userData: string) => path.join(userData, 'logs', 'quit.log');
const RESCUE = 'storage-rescue.json';

/** app.close() trong hạn chót + 5 giây; quá thì kill để test báo đỏ thay vì treo */
async function closeWithin(app: ElectronApplication, ms = LIMIT_MS + 5_000): Promise<{ ok: boolean; ms: number }> {
  const t = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ok = await Promise.race([app.close().then(() => true), new Promise<false>(r => { timer = setTimeout(() => r(false), ms); })]).finally(() => clearTimeout(timer));
  if (!ok) app.process().kill('SIGKILL');
  return { ok, ms: Date.now() - t };
}
/** Ghi file khi process 'exit' của tiến trình chính chạy */
async function markExit(app: ElectronApplication, file: string) {
  await app.evaluate((_e, f) => { process.on('exit', () => { (process as any).getBuiltinModule('fs').writeFileSync(f, 'exit'); }); }, file);
}
/** Renderer bận, không trả lời beforeunload */
function hangRenderer(page: Page) {
  void page.evaluate(() => { const end = Date.now() + 600_000; while (Date.now() < end) { /* bận */ } }).catch(() => {});
}
async function relaunch(userData: string) {
  const app = await electron.launch({ args: ['--use-mock-keychain', ROOT], cwd: ROOT, env: { ...process.env, TAWNY_USER_DATA: userData, VITE_DEV_SERVER_URL: '', TAWNY_WHISPER_BIN: 'off', TAWNY_AGENT_PATH: '' } as Record<string, string> });
  await assertTempUserData(app);
  const page = await app.firstWindow();
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  return { app, page };
}
/** Trang chặn beforeunload (như khi đang ghi), hộp hỏi của hệ điều hành trả answer (0 Ở lại, 1 Vẫn đóng) */
async function blockUnload(app: ElectronApplication, page: Page, answer: number) {
  await app.evaluate(({ dialog }, a) => {
    const g = globalThis as any; g.__asks = 0; g.__answer = a;
    dialog.showMessageBoxSync = (() => { g.__asks++; return g.__answer; }) as typeof dialog.showMessageBoxSync;
  }, answer);
  // beforeunload chỉ được hỏi khi trang đã có thao tác của người dùng
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => { window.addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = ''; }); });
}

test('renderer không trả lời: ⌘Q vẫn thoát trong hạn chót, ghi bước đang dừng vào quit.log, process exit vẫn chạy', async () => {
  test.setTimeout(90_000);
  const run = await launchApp();
  try {
    const exitMark = path.join(run.userData, 'exit-mark');
    await markExit(run.app, exitMark);
    hangRenderer(run.page);
    await new Promise(r => setTimeout(r, 300));
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(r.ms).toBeGreaterThanOrEqual(LIMIT_MS - 500);
    expect(readFileSync(quitLog(run.userData), 'utf8')).toMatch(/quit stalled \d+ ms at: closing main window \(beforeunload\); forcing exit/);
    expect(existsSync(exitMark)).toBe(true);
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

test('một bước will-quit không xong: vẫn thoát trong hạn chót, quit.log ghi will-quit', async () => {
  test.setTimeout(90_000);
  const run = await launchApp();
  try {
    await run.app.evaluate(({ app }) => { app.on('will-quit', e => e.preventDefault()); });
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(readFileSync(quitLog(run.userData), 'utf8')).toMatch(/at: will-quit; forcing exit/);
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

test('thoát bình thường: không đi đường quá hạn, không có quit.log', async () => {
  test.setTimeout(60_000);
  const run = await launchApp();
  try {
    const r = await closeWithin(run.app);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThan(LIMIT_MS);
    expect(existsSync(quitLog(run.userData))).toBe(false);
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

test('thoát khi đang ghi, chọn Ở lại: quá hạn chót app vẫn chạy; ⌘Q lần hai chọn Vẫn đóng thì thoát bình thường', async () => {
  test.setTimeout(90_000);
  const run = await launchApp();
  try {
    await blockUnload(run.app, run.page, 0);
    await run.app.evaluate(({ app }) => { app.quit(); });
    await expect.poll(() => run.app.evaluate(() => (globalThis as any).__asks)).toBe(1);
    await new Promise(r => setTimeout(r, LIMIT_MS + 2_000));
    expect(run.app.process().exitCode).toBeNull();
    expect(await run.page.evaluate(() => document.visibilityState)).toBe('visible');
    expect(existsSync(quitLog(run.userData))).toBe(false);
    await run.app.evaluate(() => { (globalThis as any).__answer = 1; });
    const r = await closeWithin(run.app);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThan(LIMIT_MS);
    expect(existsSync(quitLog(run.userData))).toBe(false);
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

test('tải lại trang khi đang ghi, chọn Vẫn đóng: không phải thoát, quá hạn chót app vẫn chạy', async () => {
  test.setTimeout(90_000);
  const run = await launchApp();
  try {
    await blockUnload(run.app, run.page, 1);
    await run.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.reload(); });
    await expect.poll(() => run.app.evaluate(() => (globalThis as any).__asks)).toBe(1);
    await new Promise(r => setTimeout(r, LIMIT_MS + 2_000));
    expect(run.app.process().exitCode).toBeNull();
    expect(existsSync(quitLog(run.userData))).toBe(false);
    await run.page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
    expect((await closeWithin(run.app)).ok).toBe(true);
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

test('đang viết lại Local Storage mà renderer không trả lời: buộc thoát, lần mở sau lấy lại đủ dữ liệu từ file rescue', async () => {
  test.setTimeout(120_000);
  const run = await launchApp();
  const { userData } = run;
  try {
    await run.page.evaluate(k => { localStorage.setItem('tawny-e2e-other', 'keep-me'); return k; }, STORE_KEY);
    const before = await run.page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);
    // Bước 1 của lần viết lại (ghi rescue, xoá localStorage), rồi renderer không trả lời nữa, không ghi lại
    await run.page.evaluate(async () => {
      const snap: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) as string; snap[k] = localStorage.getItem(k) as string; }
      await (window as any).tawny.compactStorage(snap);
    });
    expect(existsSync(path.join(userData, RESCUE))).toBe(true);
    hangRenderer(run.page);
    await new Promise(r => setTimeout(r, 300));
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(readFileSync(quitLog(userData), 'utf8')).toMatch(/forcing exit/);
    expect(existsSync(path.join(userData, RESCUE))).toBe(true);
    rmSync(quitLog(userData));
    const b = await relaunch(userData);
    const s = await b.page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);
    expect(s.notes.map((n: any) => n.id)).toEqual(before.notes.map((n: any) => n.id));
    expect(s.settings.onboarded).toBe(true);
    expect(await b.page.evaluate(() => localStorage.getItem('tawny-e2e-other'))).toBe('keep-me');
    await expect.poll(() => existsSync(path.join(userData, RESCUE))).toBe(false);
    expect((await closeWithin(b.app)).ok).toBe(true);
    expect(existsSync(quitLog(userData))).toBe(false);
  } finally { rmSync(userData, { recursive: true, force: true }); }
});
