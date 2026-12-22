import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { pendingAudio } from '../recording/helpers';
import { closeApp, killApp, launchApp, readNotes, relaunchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* #87: renderer crash (hết bộ nhớ, lỗi GPU) hay treo. Tiến trình chính tải lại trang, báo một lần bằng tiếng Việt, dừng phần
   ghi âm ở tiến trình chính; bản ghi đang dở được hỏi khôi phục từ các mẩu đã lưu. Crash lần thứ 3 trong 5 phút thì hỏi
   Tải lại / Thoát. Hộp thoại của macOS được thay bằng hàm giả trong tiến trình chính (ghi lại câu hỏi, trả nút đã định). */

test.describe.configure({ mode: 'serial' });

const FAKE_MEDIA = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const RELOADED = 'Tawny hit an error and reloaded.';

/** Chạy JS trong trang của cửa sổ chính (không phải popup họp). Page của Playwright không dùng lại được sau khi renderer crash
    (cùng webContents nạp lại nhưng Playwright giữ trạng thái đã crash), nên đọc và bấm qua webContents.executeJavaScript. */
function js<T>(app: ElectronApplication, code: string): Promise<T> {
  return app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.webContents.executeJavaScript(c), code) as Promise<T>;
}
const text = (app: ElectronApplication, sel: string) => js<string>(app, `document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`);
const click = (app: ElectronApplication, sel: string) => js<void>(app, `document.querySelector(${JSON.stringify(sel)}).click()`);
// Ghi chú nằm trong userData/notes/ (#160): ghép tawny-v1 với kho đọc qua cầu nối
const store = (app: ElectronApplication) => js<any>(app, `(() => { const s = JSON.parse(localStorage.getItem(${JSON.stringify(STORE_KEY)})); s.notes = window.tawny.notes.load().notes; return s; })()`);

/** forcefullyCrashRenderer trên cửa sổ chính, như renderer bị macOS dừng vì hết bộ nhớ */
async function crash(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!;
    (globalThis as any).__loads = 0;
    w.webContents.once('did-finish-load', () => { (globalThis as any).__loads++; });
    w.webContents.forcefullyCrashRenderer();
  });
}
const reloaded = (app: ElectronApplication) => app.evaluate(() => (globalThis as any).__loads as number);
const mainVisible = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.isVisible());

/** Thay dialog.showMessageBox: ghi câu hỏi vào __asked, trả nút `response` */
async function stubDialog(app: ElectronApplication, response: number) {
  await app.evaluate(({ dialog }, r) => {
    (globalThis as any).__asked = [];
    (dialog as any).showMessageBox = async (_w: unknown, o: { message: string }) => { (globalThis as any).__asked.push(o.message); return { response: r, checkboxChecked: false }; };
  }, response);
}
const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as any).__asked as string[]);

/** Bỏ bước kiểm tra và đếm ngược để Ghi âm ngay bắt đầu thu luôn từ micro giả */
async function quickRecording(page: Page) {
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.recording = { ...(s.settings.recording || {}), precheck: false, countdown: false, source: 'mic', consentAsk: false };
    s.settings.policyAccepted = { at: Date.now(), version: 1 };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}
async function startRecording(app: ElectronApplication) {
  await click(app, '[data-action="new-rec"]');
  await expect.poll(() => js<boolean>(app, `!!document.querySelector('[data-action="rec-stop"]')`), { timeout: 15_000 }).toBe(true);
}
const recSeconds = async (app: ElectronApplication) => {
  const t = (await text(app, '[data-rec-timer]')) || '00:00';
  const [m, s] = t.split(':').map(Number); return m * 60 + s;
};

test.describe('một lần app: crash, crash khi đang ghi, crash lần 3 → Thoát', () => {
  let run: Launched;
  let app: ElectronApplication;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    run = await launchApp({ args: FAKE_MEDIA });
    app = run.app;
    await quickRecording(run.page);
  });
  test.afterAll(async () => { await run?.close().catch(() => {}); });

  test('renderer crash: trong 5 giây trang được tải lại và báo bằng tiếng Việt', async () => {
    await crash(app);
    await expect.poll(() => reloaded(app), { timeout: 5_000 }).toBe(1);
    await expect.poll(() => text(app, '#view h1'), { timeout: 5_000 }).not.toBe('');
    await expect.poll(() => text(app, '#toast-root')).toContain(RELOADED);
  });

  test('crash khi đang ghi 7 giây và cửa sổ đang ẩn: cửa sổ hiện lại, hỏi khôi phục phần đã ghi', async () => {
    await startRecording(app);
    await expect.poll(() => recSeconds(app), { timeout: 15_000 }).toBeGreaterThanOrEqual(7);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.hide());
    expect(await mainVisible(app)).toBe(false);
    await crash(app);
    await expect.poll(() => reloaded(app), { timeout: 5_000 }).toBe(1);
    expect(await mainVisible(app)).toBe(true);
    await expect.poll(() => text(app, '#modal-root #modal-title'), { timeout: 5_000 }).toBe('Recover the unfinished recording?');
    await expect.poll(() => text(app, '#toast-root')).toContain('what was recorded is kept so you can restore it');
    // Khôi phục: ghi chú có file ghi âm từ các mẩu đã lưu
    await click(app, '[data-action="recover-save"]');
    await expect.poll(() => text(app, '#toast-root')).toContain('Recording recovered.');
    const audio = (await store(app)).notes.find((n: any) => n.audio?.recovered)?.audio;
    expect(audio.duration).toBeGreaterThanOrEqual(5);
    expect(audio.size).toBeGreaterThan(0);
  });

  test('crash lần thứ 3 trong 5 phút: hỏi Tải lại / Thoát thay vì tải lại; chọn Thoát thì app thoát hẳn', async () => {
    await stubDialog(app, 1);
    const pid = app.process().pid!;
    const closed = app.waitForEvent('close', { timeout: 15_000 });
    await crash(app);
    // Không có hộp hỏi (hay chọn Tải lại) thì trang được nạp lại và app chạy tiếp: thoát được là đã hỏi và chọn Thoát
    await closed;
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    await expect.poll(alive, { timeout: 10_000 }).toBe(false);
  });
});

test.describe('lần app khác: crash khi mới ghi, treo, stream đang chạy, hỏi rồi Tải lại', () => {
  let run: Launched;
  let app: ElectronApplication;
  let server: Server | null = null;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    run = await launchApp({ args: FAKE_MEDIA });
    app = run.app;
    await quickRecording(run.page);
  });
  test.afterAll(async () => { server?.close(); await run?.close().catch(() => {}); });

  test('crash khi đang ghi chưa tới 5 giây (chưa lưu mẩu nào): không hứa khôi phục, báo thẳng là chưa kịp lưu', async () => {
    await startRecording(app);
    // Renderer báo trạng thái ghi cho tiến trình chính mỗi giây (desktop/menubar.ts syncTray): ghi 2 giây, chưa tới mẩu đầu (5 giây)
    await expect.poll(() => recSeconds(app), { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    expect(await recSeconds(app)).toBeLessThan(5);
    await crash(app);
    await expect.poll(() => reloaded(app), { timeout: 5_000 }).toBe(1);
    await expect.poll(() => text(app, '#toast-root'), { timeout: 5_000 }).toContain('stopped before any of it was saved');
    expect(await text(app, '#modal-root')).toBe('');
  });

  test('trang không phản hồi: hỏi Chờ thêm / Tải lại; chọn Tải lại thì trang nạp lại, không hỏi thêm hộp crash', async () => {
    await stubDialog(app, 1);
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!;
      (globalThis as any).__loads = 0;
      w.webContents.once('did-finish-load', () => { (globalThis as any).__loads++; });
      w.emit('unresponsive');
    });
    await expect.poll(() => reloaded(app), { timeout: 5_000 }).toBe(1);
    expect(await asked(app)).toEqual(['Tawny is not responding']);
    await expect.poll(() => text(app, '#toast-root'), { timeout: 5_000 }).toContain(RELOADED);
  });

  test('crash khi đang đọc stream từ server trên máy: tiến trình chính huỷ request cũ', async () => {
    let closedAt = 0; let got = 0;
    server = createServer((req, res) => {
      got++;
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      const t = setInterval(() => res.write('{"x":1}\n'), 100);
      req.socket.on('close', () => { clearInterval(t); closedAt = Date.now(); });
    });
    await new Promise<void>(r => server!.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/stream`;
    await js(app, `void window.tawny.http.fetch(1, { url: ${JSON.stringify(url)}, method: 'GET', headers: [] }, () => {}); 0`);
    await expect.poll(() => got).toBe(1);
    await new Promise(r => setTimeout(r, 300));
    expect(closedAt).toBe(0);
    await crash(app);
    await expect.poll(() => closedAt, { timeout: 5_000 }).toBeGreaterThan(0);
    await expect.poll(() => reloaded(app), { timeout: 5_000 }).toBe(1);
  });

  test('crash lần thứ 3: hộp hỏi, chọn Tải lại thì nạp lại và đếm lại từ đầu', async () => {
    // Đã crash 2 lần (ghi < 5 giây, stream); lần treo trên đi đường Tải lại đã chọn, không đếm
    await stubDialog(app, 0);
    await crash(app);
    await expect.poll(() => reloaded(app), { timeout: 5_000 }).toBe(1);
    expect(await asked(app)).toEqual(['Tawny ran into a problem and needs to reload']);
    await stubDialog(app, 0);
    await crash(app);
    await expect.poll(() => reloaded(app), { timeout: 5_000 }).toBe(1);
    expect(await asked(app)).toEqual([]);
    // Trang đang ở ghi chú của lần ghi trước (không có h1): kiểm màn đã vẽ và có báo
    await expect.poll(() => text(app, '#view')).not.toBe('');
    await expect.poll(() => text(app, '#toast-root')).toContain(RELOADED);
  });
});

/* #303: cả app bị tắt (Force Quit, hết pin), không chỉ renderer. Chromium ghi localStorage xuống đĩa trễ hàng chục giây, nên hộp
   khôi phục phải dựa vào các mẩu trong IndexedDB. */
for (const count of [1, 4]) test(`kill -9 tiến trình chính khi đã lưu ${count} mẩu: mở lại đề nghị đủ ${count} mẩu trên đĩa; khôi phục xong thì không hỏi lại`, async () => {
  test.setTimeout(120_000);
  const run = await launchApp({ args: FAKE_MEDIA });
  let app = run.app;
  try {
    await quickRecording(run.page);
    await startRecording(app);
    await expect.poll(async () => (await pendingAudio(run.page)).parts, { timeout: 40_000, intervals: [200] }).toBe(count);
    await killApp(app);

    let page; ({ app, page } = await relaunchApp(run.userData));
    await expect(page.locator('#modal-root #modal-title')).toHaveText('Recover the unfinished recording?', { timeout: 10_000 });
    const disk = await pendingAudio(page);
    expect(disk.parts).toBe(count);
    const sec = disk.secs.at(-1)!;
    expect(sec).toBeGreaterThanOrEqual(count * 5 - 1);
    await expect(page.locator('#modal-root .modal')).toContainText(`00:${String(sec).padStart(2, '0')}`);
    await page.locator('[data-action="recover-save"]').click();
    await expect(page.locator('#toast-root')).toContainText('Recording recovered.');
    await expect.poll(async () => (await readNotes(page)).find(n => n.audio?.recovered)?.audio).toMatchObject({ size: disk.bytes, duration: sec });
    await expect.poll(async () => (await pendingAudio(page)).parts).toBe(0);
    await closeApp(app, { userData: run.userData });

    ({ app, page } = await relaunchApp(run.userData));
    // recoverAfterBoot chạy 400 ms sau khi mở
    await page.waitForTimeout(1500);
    await expect(page.locator('#modal-root')).toBeEmpty();
  } finally {
    await closeApp(app, { userData: run.userData }).catch(() => {});
    removeTempDir(run.userData);
  }
});
