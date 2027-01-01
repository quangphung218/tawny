import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { chromiumStall, launchApp, readStore, STORE_KEY, removeTempDir, relaunchApp, todayAt, waitBooted } from './launch';
import { reloadMain, timersSet, waitingTimers, watchTimers } from './main-process';

/* #137: thoát app luôn xong trong hạn chót (electron/main.ts QUIT_LIMIT_MS, electron/window-life.ts createQuitDeadline).
   Trước bản sửa, renderer không trả lời beforeunload (hay một bước will-quit không xong) thì app.quit() không bao giờ thoát:
   tiến trình chạy tới hết giờ của test và Playwright không dọn được worker (CI macOS, storage-scrub.spec.ts, wipe.spec.ts).
   Quá hạn: ghi bước đang dừng vào userData/logs/quit.log, ghi Local Storage xuống đĩa, rồi thoát; process 'exit' vẫn chạy
   (helper, whisper-server, tách người nói được tắt ở đó). */
const LIMIT_MS = 10_000;
const quitLog = (userData: string) => path.join(userData, 'logs', 'quit.log');
/** Bước chỉ có khi JavaScript của app chặn luồng chính lúc đóng cửa sổ. GPU process dừng thì app có thể đứng ở nhiều bước khác, kể cả beforeunload khi máy bận */
const APP_LISTENER = /at: main window closed; main thread blocked/;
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
/** Renderer bận, không trả lời beforeunload. Trả về khi vòng lặp đã bắt đầu: trang tự báo ngay trước đó */
async function hangRenderer(page: Page) {
  const busy = page.waitForEvent('console', m => m.text() === 'e2e: busy');
  void page.evaluate(() => { console.log('e2e: busy'); const end = Date.now() + 600_000; while (Date.now() < end) { /* bận */ } }).catch(() => {});
  await busy;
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
    await hangRenderer(run.page);
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(r.ms).toBeGreaterThanOrEqual(LIMIT_MS - 500);
    expect(readFileSync(quitLog(run.userData), 'utf8')).toMatch(/quit stalled \d+ ms at: closing main window \(beforeunload\); forcing exit/);
    expect(existsSync(exitMark)).toBe(true);
  } finally { removeTempDir(run.userData); }
});

test('một bước will-quit không xong: vẫn thoát trong hạn chót, quit.log ghi will-quit', async () => {
  test.setTimeout(90_000);
  const run = await launchApp();
  try {
    await run.app.evaluate(({ app }) => { app.on('will-quit', e => e.preventDefault()); });
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(readFileSync(quitLog(run.userData), 'utf8')).toMatch(/at: will-quit; forcing exit/);
  } finally { removeTempDir(run.userData); }
});

test('thoát bình thường: không đi đường quá hạn, không có quit.log', async () => {
  test.setTimeout(60_000);
  const run = await launchApp();
  try {
    const r = await closeWithin(run.app);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThan(LIMIT_MS);
    expect(existsSync(quitLog(run.userData))).toBe(false);
  } finally { removeTempDir(run.userData); }
});

test('thoát khi đang ghi, chọn Ở lại: bỏ hạn chót, app vẫn chạy; ⌘Q lần hai chọn Vẫn đóng thì thoát bình thường', async () => {
  test.setTimeout(90_000);
  const run = await launchApp();
  try {
    await blockUnload(run.app, run.page, 0); await watchTimers(run.app, 'window-life', LIMIT_MS);
    await run.app.evaluate(({ app }) => { app.quit(); });
    await expect.poll(() => run.app.evaluate(() => (globalThis as any).__asks)).toBe(1);
    // Hạn chót đã được đặt rồi bỏ: không còn hẹn giờ nào buộc app thoát
    expect(await timersSet(run.app)).toBe(1); await expect.poll(() => waitingTimers(run.app)).toBe(0);
    expect(run.app.process().exitCode).toBeNull();
    expect(await run.page.evaluate(() => document.visibilityState)).toBe('visible');
    expect(existsSync(quitLog(run.userData))).toBe(false);
    await run.app.evaluate(() => { (globalThis as any).__answer = 1; });
    const r = await closeWithin(run.app);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThan(LIMIT_MS);
    expect(existsSync(quitLog(run.userData))).toBe(false);
  } finally { removeTempDir(run.userData); }
});

test('còn ghi chú chưa lưu được (#405): ⌘Q hỏi đúng một lần mỗi lần thoát; Ở lại thì app chạy tiếp; ổ đĩa có chỗ thì thoát không hỏi', async () => {
  test.setTimeout(90_000);
  const run = await launchApp(); const notes = path.join(run.userData, 'notes');
  try {
    await run.app.evaluate(({ dialog }) => { const g = globalThis as any; g.__said = []; dialog.showMessageBoxSync = ((_w: unknown, o: { message: string }) => { g.__said.push(o.message); return 0; }) as unknown as typeof dialog.showMessageBoxSync; });
    const said = () => run.app.evaluate(() => (globalThis as any).__said as string[]);
    // Thư mục ghi chú không cho ghi: tiến trình chính nhận lỗi thật khi ghi file, như khi ổ đĩa đầy
    chmodSync(notes, 0o500);
    const id = (await readStore(run.page)).notes[0].id; await run.page.evaluate(x => { location.hash = '#/note/' + x; }, id); await run.page.locator('#note-title-input').fill('Tên mới');
    await expect(run.page.locator('#note-unsaved')).toBeVisible({ timeout: 10_000 });
    await run.app.evaluate(({ app }) => { app.quit(); });
    await expect.poll(said).toEqual(['Some of your notes are not saved yet']);
    await new Promise(r => setTimeout(r, 1_000)); expect(await said()).toHaveLength(1); expect(run.app.process().exitCode).toBeNull();
    chmodSync(notes, 0o700);
    await expect(run.page.locator('#note-unsaved')).toBeHidden({ timeout: 30_000 });
    expect((await closeWithin(run.app)).ok).toBe(true); expect(existsSync(quitLog(run.userData))).toBe(false);
  } finally { chmodSync(notes, 0o700); removeTempDir(run.userData); }
});

test('tải lại trang khi đang ghi, chọn Vẫn đóng: không phải thoát, không đặt hạn chót, app vẫn chạy', async () => {
  test.setTimeout(90_000);
  // 14:02: cuộc họp mẫu lúc 14:00 mở thẻ hỏi ghi, nên app có thêm cửa sổ nổi
  const run = await launchApp({ now: todayAt(14, 2) });
  try {
    await expect.poll(() => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
    await blockUnload(run.app, run.page, 1); await watchTimers(run.app, 'window-life', LIMIT_MS);
    await run.page.evaluate(() => { (window as any).__tawnyReloading = true; });
    await reloadMain(run.app);
    await expect.poll(() => run.app.evaluate(() => (globalThis as any).__asks)).toBe(1);
    // Không phải thoát: hạn chót chưa từng được đặt
    expect(await timersSet(run.app)).toBe(0);
    expect(run.app.process().exitCode).toBeNull();
    expect(existsSync(quitLog(run.userData))).toBe(false);
    await waitBooted(run.page);
    expect((await closeWithin(run.app)).ok).toBe(true);
  } finally { removeTempDir(run.userData); }
});

test('đang viết lại Local Storage mà renderer không trả lời: buộc thoát, lần mở sau lấy lại đủ dữ liệu từ file rescue', async () => {
  test.setTimeout(120_000);
  const run = await launchApp();
  const { userData } = run;
  try {
    await run.page.evaluate(k => { localStorage.setItem('tawny-e2e-other', 'keep-me'); return k; }, STORE_KEY);
    const before = await readStore(run.page);
    // Bước 1 của lần viết lại (ghi rescue, xoá localStorage), rồi renderer không trả lời nữa, không ghi lại
    await run.page.evaluate(async () => {
      const snap: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) as string; snap[k] = localStorage.getItem(k) as string; }
      await (window as any).tawny.compactStorage(snap);
    });
    expect(existsSync(path.join(userData, RESCUE))).toBe(true);
    await hangRenderer(run.page);
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(readFileSync(quitLog(userData), 'utf8')).toMatch(/forcing exit/);
    expect(existsSync(path.join(userData, RESCUE))).toBe(true);
    rmSync(quitLog(userData));
    const b = await relaunchApp(userData);
    const s = await readStore(b.page);
    expect(s.notes.map((n: any) => n.id)).toEqual(before.notes.map((n: any) => n.id));
    expect(s.settings.onboarded).toBe(true);
    expect(await b.page.evaluate(() => localStorage.getItem('tawny-e2e-other'))).toBe('keep-me');
    await expect.poll(() => existsSync(path.join(userData, RESCUE))).toBe(false);
    expect((await closeWithin(b.app)).ok).toBe(true);
    expect(existsSync(quitLog(userData))).toBe(false);
  } finally { removeTempDir(userData); }
});

/* ---------- Luồng chính đứng (#137, electron/quit-guard.ts) ----------
   Hẹn giờ của hạn chót không chạy được. Script ngoài app buộc thoát sau 12 giây. */
/** Dừng GPU process của chính app này, như khi driver đồ hoạ không trả lời. Đóng cửa sổ thì tiến trình chính chờ nó mãi (macOS) */
async function stopGpu(app: ElectronApplication): Promise<number> {
  const pid = await app.evaluate(({ app: a }) => a.getAppMetrics().find(m => m.type === 'GPU')!.pid);
  process.kill(pid, 'SIGSTOP');
  return pid;
}
const procs = () => execFileSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,pgid=,stat=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n')
  .map(l => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter(m => !!m).map(m => ({ pid: +m[1], pgid: +m[3], stat: m[4], command: m[5] })).filter(p => !p.stat.startsWith('Z'));
/** Mọi tiến trình của app (Playwright mở app thành nhóm tiến trình riêng) */
const family = (app: ElectronApplication) => procs().filter(p => p.pgid === app.process().pid).map(p => p.pid);
/** Script buộc thoát đang chạy cho app này */
const guards = (userData: string) => procs().filter(p => p.command.includes('tawny-quit-guard') && p.command.includes(path.basename(userData))).length;
/** Mở ghi chú đầu tiên, đổi tên, không chờ lưu: lần lưu cuối xảy ra lúc đóng trang */
async function rename(page: Page, title: string) {
  const id = (await readStore(page)).notes[0].id;
  await page.evaluate(x => { location.hash = '#/note/' + x; }, id);
  await page.locator('#note-title-input').fill(title);
}
const firstTitle = async (page: Page) => (await readStore(page)).notes[0].title;

test('GPU process không trả lời: ⌘Q vẫn thoát trong 15 giây, có quit.log, ghi chú vừa gõ còn đủ, không tiến trình nào ở lại', async () => {
  test.setTimeout(120_000);
  const run = await launchApp();
  const { userData } = run; let pids: number[] = [];
  try {
    const before = await readStore(run.page);
    pids = family(run.app);
    expect(pids.length).toBeGreaterThan(2);
    await rename(run.page, 'Gõ ngay trước khi thoát');
    await stopGpu(run.app);
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    // Đứng trong Chromium: mọi spec khác coi lần thoát này là cảnh báo, không phải lỗi của app
    const stalled = readFileSync(quitLog(userData), 'utf8');
    expect(stalled).toMatch(/quit stalled \d+ ms at: .+; main thread blocked, killing the app/);
    expect(stalled).not.toMatch(APP_LISTENER);
    await expect.poll(() => procs().filter(p => pids.includes(p.pid))).toEqual([]);
    await expect.poll(() => guards(userData)).toBe(0);
    rmSync(quitLog(userData));
    const b = await relaunchApp(userData);
    expect(await firstTitle(b.page)).toBe('Gõ ngay trước khi thoát');
    const s = await readStore(b.page);
    expect(s.notes.map((n: any) => n.id)).toEqual(before.notes.map((n: any) => n.id));
    expect(s.settings.onboarded).toBe(true);
    expect((await closeWithin(b.app)).ok).toBe(true);
    expect(existsSync(quitLog(userData))).toBe(false);
  } finally { for (const p of pids) try { process.kill(p, 'SIGKILL'); } catch { /* đã thoát */ } removeTempDir(userData); }
});

test('GPU process không trả lời, trang chặn đóng: Ở lại thì script dừng và app chạy tiếp; Vẫn đóng thì thoát trong 15 giây', async () => {
  test.setTimeout(120_000);
  const run = await launchApp(); let gpu = 0;
  try {
    await blockUnload(run.app, run.page, 0);
    gpu = await stopGpu(run.app);
    await run.app.evaluate(({ app }) => { app.quit(); });
    await expect.poll(() => run.app.evaluate(() => (globalThis as any).__asks)).toBe(1);
    await expect.poll(() => guards(run.userData)).toBe(0);
    expect(run.app.process().exitCode).toBeNull();
    await run.app.evaluate(() => { (globalThis as any).__answer = 1; });
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(readFileSync(quitLog(run.userData), 'utf8')).toMatch(/main thread blocked, killing the app/);
  } finally { if (gpu) try { process.kill(gpu, 'SIGKILL'); } catch { /* đã thoát */ } removeTempDir(run.userData); }
});

/* app.quit() đóng cửa sổ nổi trước, vì nó không có beforeunload. GPU process không trả lời thì app đứng ngay ở đó: cửa sổ chính phải lưu và hỏi trước */
test('GPU process không trả lời khi có cửa sổ nổi: cửa sổ chính vẫn lưu và hỏi trước; Ở lại thì cửa sổ nổi còn; Vẫn đóng thì thoát trong 15 giây', async () => {
  test.setTimeout(120_000);
  const run = await launchApp({ now: todayAt(14, 2) }); const { userData } = run; let gpu = 0;
  const windows = () => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  try {
    await expect.poll(windows).toBe(2);
    await blockUnload(run.app, run.page, 0);
    await rename(run.page, 'Gõ khi có cửa sổ nổi');
    gpu = await stopGpu(run.app);
    await run.app.evaluate(({ app }) => { app.quit(); });
    await expect.poll(() => run.app.evaluate(() => (globalThis as any).__asks)).toBe(1);
    await expect.poll(() => guards(userData)).toBe(0);
    expect(await windows()).toBe(2);
    await run.app.evaluate(() => { (globalThis as any).__answer = 1; });
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    const stalled = readFileSync(quitLog(userData), 'utf8');
    expect(stalled).toMatch(/main thread blocked, killing the app/);
    expect(stalled).not.toMatch(APP_LISTENER);
    const b = await relaunchApp(userData);
    expect(await firstTitle(b.page)).toBe('Gõ khi có cửa sổ nổi');
    expect((await closeWithin(b.app)).ok).toBe(true);
  } finally { if (gpu) try { process.kill(gpu, 'SIGKILL'); } catch { /* đã thoát */ } removeTempDir(userData); }
});

test('có cửa sổ nổi: ⌘Q thoát bình thường, ghi chú vừa gõ còn, không có quit.log', async () => {
  test.setTimeout(60_000);
  const run = await launchApp({ now: todayAt(14, 2) }); const { userData } = run;
  try {
    await expect.poll(() => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
    await rename(run.page, 'Thoát khi có cửa sổ nổi');
    expect((await closeWithin(run.app)).ok).toBe(true);
    expect(existsSync(quitLog(userData))).toBe(false);
    const b = await relaunchApp(userData);
    expect(await firstTitle(b.page)).toBe('Thoát khi có cửa sổ nổi');
    expect((await closeWithin(b.app)).ok).toBe(true);
  } finally { removeTempDir(userData); }
});

test('luồng chính đứng sau khi mọi cửa sổ đã đóng: vẫn thoát trong 15 giây, quit.log ghi bước sau quit', async () => {
  test.setTimeout(90_000);
  const run = await launchApp();
  try {
    // Như lúc Chromium chờ thread pool ở bước dọn cuối: không còn cửa sổ, hẹn giờ không chạy
    await run.app.evaluate(({ app }) => { app.on('quit', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120_000); }); });
    const pids = family(run.app);
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(readFileSync(quitLog(run.userData), 'utf8')).toMatch(/at: Chromium shutdown \(after quit\); main thread blocked/);
    await expect.poll(() => procs().filter(p => pids.includes(p.pid))).toEqual([]);
  } finally { removeTempDir(run.userData); }
});

/* Agent chạy ở nhóm tiến trình riêng (electron/child-groups.ts). Agent ở đây không in gì: agent in stdout đều đặn tự thoát khi pipe đóng, nên test vẫn xanh
   khi script buộc thoát không dừng nó. */
test('agent im lặng đang chạy, luồng chính đứng trong listener closed của app: thoát trong 15 giây, agent cũng dừng', async () => {
  test.setTimeout(90_000);
  const run = await launchApp(); let agent = 0;
  const alive = () => procs().filter(p => p.pid === agent && p.command.includes('sleep 300'));
  try {
    const work = path.join(run.userData, 'agent-work'), cli = path.join(work, 'quiet-agent'), pidFile = path.join(work, 'pid');
    mkdirSync(work);
    writeFileSync(cli, `#!/bin/sh\n[ "$1" = --version ] && exit 0\necho $$ > '${pidFile}'\nexec sleep 300\n`, { mode: 0o755 });
    await run.app.evaluate(({ dialog }, dir) => {
      dialog.showMessageBox = (async () => ({ response: 1, checkboxChecked: false })) as typeof dialog.showMessageBox;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [dir] })) as typeof dialog.showOpenDialog;
    }, work);
    await run.page.evaluate(async template => {
      const { agents } = (window as any).tawny;
      const { id } = await agents.save({ name: 'Quiet', template }); await agents.warn();
      void agents.run(1, { agent: id, cwd: await agents.pickDir(), prompt: 'x' }, () => {});
    }, `'${cli}' {prompt}`);
    await expect.poll(() => { agent = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : 0; return alive().length; }).toBe(1);
    await run.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.on('closed', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120_000); });
    });
    const r = await closeWithin(run.app);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    await expect.poll(alive).toEqual([]);
    // Đứng trong JavaScript của app: noForcedQuit (launch.ts) không bỏ qua
    const log = readFileSync(quitLog(run.userData), 'utf8');
    expect(log).toMatch(/at: main window closed; main thread blocked/);
    expect(chromiumStall(log)).toBeNull();
  } finally { if (agent && alive().length) process.kill(agent, 'SIGKILL'); removeTempDir(run.userData); }
});

test('lần lưu cuối lâu hơn hạn chót (ổ đĩa rất chậm): ghi xong mới buộc thoát, ghi chú vừa gõ còn', async () => {
  test.setTimeout(120_000);
  const run = await launchApp();
  const { userData } = run;
  try {
    const slow = path.join(userData, 'slow-mark');
    await rename(run.page, 'Chưa kịp lưu');
    // Lần fsync kế tiếp mất 15 giây, dài hơn hạn của script
    await run.app.evaluate((_e, mark) => {
      const mod = (n: string) => (process as any).getBuiltinModule(n); const fs = mod('fs'); const sync = fs.fsyncSync;
      fs.fsyncSync = (fd: number) => { fs.fsyncSync = sync; mod('module').syncBuiltinESMExports(); fs.writeFileSync(mark, 'slow'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15_000); sync(fd); };
      mod('module').syncBuiltinESMExports();
    }, slow);
    await run.page.locator('#note-title-input').fill('Lưu lúc ổ đĩa chậm');
    const r = await closeWithin(run.app, 40_000);
    expect(r.ok, `app.close() quá ${r.ms} ms`).toBe(true);
    expect(existsSync(slow)).toBe(true);
    expect(readFileSync(quitLog(userData), 'utf8')).not.toMatch(/main thread blocked/);
    rmSync(quitLog(userData));
    const b = await relaunchApp(userData);
    expect(await firstTitle(b.page)).toBe('Lưu lúc ổ đĩa chậm');
    expect((await closeWithin(b.app)).ok).toBe(true);
  } finally { removeTempDir(userData); }
});
