import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, SUMMARY, noteOf, recordFor, recordFromHome, watchModals, watchProcBar } from '../recording/helpers';
import { launchApp, STORE_KEY, type Launched, removeTempDir } from './launch';

/* whisper.cpp đóng gói (electron/whisper.ts): tiến trình chính tự chạy whisper-server, renderer dùng nó làm mặc định.
   whisper-server giả (fake-whisper-server.mjs) nhận cùng tham số với whisper.cpp và trả JSON như /inference.
   Ollama giả là server HTTP trên 127.0.0.1 để chạy hết luồng GA-26 tới tóm tắt. */

test.describe.configure({ mode: 'serial' });

let run: Launched;
let app: ElectronApplication;
let page: Page;
let ollama: Server;
let ollamaBase: string;
const ollamaCalls: string[] = [];
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-'));
const PIDS = path.join(tmp, 'pids');
const CALLS = path.join(tmp, 'calls');

const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const pids = () => lines(PIDS).map(Number);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const endpoint = () => page.evaluate(() => (window as any).tawny.whisper?.endpoint as string | undefined);
const logPath = () => page.evaluate(() => (window as any).tawny.whisper?.log as string | undefined);
/** GET / tới whisper-server qua tiến trình chính, trả mã HTTP hoặc lỗi */
const ping = (base: string) => page.evaluate(u => new Promise<string>(resolve => {
  (window as any).tawny.http.fetch(Math.floor(Math.random() * 1e6) + 5000, { url: u + '/', method: 'GET', headers: [] }, () => {}).then((h: any) => resolve(String(h.status)), (e: Error) => resolve('error: ' + e.message));
}), base);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  ollama = createServer(async (req, res) => {
    ollamaCalls.push(req.url || '');
    if (req.method === 'POST' && req.url === '/api/chat') {
      for await (const _ of req) { /* đọc hết body */ }
      await new Promise(r => setTimeout(r, 1500));
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.write(JSON.stringify({ model: 'qwen2.5:7b', message: { role: 'assistant', content: JSON.stringify(SUMMARY) }, done: false }) + '\n');
      res.end(JSON.stringify({ model: 'qwen2.5:7b', message: { role: 'assistant', content: '' }, done: true }) + '\n');
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise<void>(r => ollama.listen(0, '127.0.0.1', () => r()));
  ollamaBase = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}`;

  // Tiến trình chính chạy thẳng file whisper-server: bọc script giả trong một file thực thi
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  const model = path.join(tmp, 'ggml-test.bin');
  writeFileSync(model, 'fake model');

  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_CALLS: CALLS, FAKE_SERVER_STAY: '1' } });
  ({ app, page } = run);
  // Micro giả của Chromium: cho phép không cần hộp xin quyền của macOS
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  await page.evaluate(([k, base]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.ai = { ...s.settings.ai, llm: { ...s.settings.ai.llm, provider: 'ollama', model: 'qwen2.5:7b', endpoint: base } };
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, ollamaBase]);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
});

test.afterAll(async () => {
  // Ca cuối đã đóng app; nếu dừng giữa chừng thì đóng ở đây
  await run?.close().catch(() => {});
  await new Promise(r => ollama?.close(r));
  for (const pid of pids()) if (alive(pid)) process.kill(pid, 'SIGKILL');
  removeTempDir(tmp);
});

test('khởi động: chỉ chọn cổng, chưa chạy whisper-server (#88); request đầu chạy nó trên 127.0.0.1 với -m model, ghi log vào userData/logs', async () => {
  const base = await endpoint();
  // Địa chỉ có đường dẫn bí mật mỗi lần mở app (#77): gọi thiếu đường dẫn thì 404
  expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/);
  // Mở app mà chưa tạo lời thoại: không có tiến trình whisper-server giữ model trong bộ nhớ
  await page.waitForTimeout(1000);
  expect(pids()).toEqual([]);
  expect(await ping(base!)).toBe('200');
  expect(pids()).toHaveLength(1);
  expect(await ping(new URL(base!).origin)).toBe('404');
  const logFile = path.join(run.userData, 'logs', 'whisper-server.log');
  // Hộp lỗi whisper lấy đường dẫn này, đúng userData thật của Electron (không viết cứng tên thư mục)
  expect(await logPath()).toBe(logFile);
  const log = readFileSync(logFile, 'utf8');
  expect(log).toContain(`-m ${path.join(tmp, 'ggml-test.bin')} --host 127.0.0.1 --port ${new URL(base!).port} --request-path /<hidden>`);
  expect(log).not.toContain(new URL(base!).pathname);
  expect(log).toContain('whisper server listening');
});

test('mặc định lời thoại bằng whisper.cpp đóng gói, không có Nhận dạng của trình duyệt', async () => {
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  const stt = page.locator('section.ai-slot[aria-labelledby="ai-stt-title"]');
  await expect(stt.locator('[data-action="ai-provider"][data-value="local-stt"]')).toHaveAttribute('aria-checked', 'true');
  await expect(stt.locator('[data-action="ai-provider"][data-value="browser"]')).toHaveCount(0);
  // #178: ô trống, gợi ý chỉ máy và cổng; đường dẫn bí mật không có ở đâu trên màn
  const base = (await endpoint())!;
  await expect(stt.locator('#ai-stt-endpoint')).toHaveValue('');
  await expect(stt.locator('#ai-stt-endpoint')).toHaveAttribute('placeholder', new URL(base).origin);
  expect(await page.content()).not.toContain(new URL(base).pathname);
  await stt.locator('[data-action="ai-test"]').click();
  await expect(page.locator('#toast-root')).toContainText('Connected to whisper.cpp.');
  await page.evaluate(() => { location.hash = '#/settings'; });
  await expect(page.locator('#s-recognition')).toHaveCount(1);
  await expect(page.locator('#cloud-speech-select')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/home'; });
});

test('GA-26 trên desktop: ghi rồi dừng, thanh dưới hiện Đang tạo lời thoại rồi Đang tóm tắt, lời thoại từ whisper-server đóng gói', async () => {
  test.setTimeout(90_000);
  await page.evaluate(() => {
    const w = window as any; w.__speech = 0;
    // Web Speech không được gọi trên desktop
    for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) if (w[k]) w[k] = function () { w.__speech++; };
  });
  const id = await recordFromHome(page);
  await recordFor(page, 3);
  await watchModals(page);
  await watchProcBar(page);
  await page.locator('[data-action="rec-stop"]').first().click();

  const bar = page.locator('#recbar-root .recbar.is-proc');
  await expect(bar).toContainText('Creating transcript');
  await expect(page.locator('#sum-state h2')).toHaveText('Writing the minutes…', { timeout: 20_000 });
  await expect(page.locator('[data-action="note-tab"][data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
  await expect(bar).toHaveCount(0);

  expect(await page.evaluate(() => (window as any).__stages)).toEqual(['Creating transcript', 'Writing the minutes…']);
  expect(await page.evaluate(() => (window as any).__modals)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__speech)).toBe(0);
  // Cài mới theo giao diện English: ngôn ngữ cuộc họp mặc định là en (src/data/store.ts blank())
  // Chép trực tiếp (#61): các request là từng đoạn trong lúc ghi (cả xem trước) và đoạn cuối lúc dừng, không chạy lại cả file
  const sent = lines(CALLS).map(l => JSON.parse(l));
  expect(sent.length).toBeGreaterThanOrEqual(1);
  // Server giả không chạy với --vad: không có request làm nóng (#192), mọi request là lời thoại thật
  for (const c of sent) expect(c).toEqual({ wav: true, lang: 'en', format: 'verbose_json', vad: '', file: 'tawny.wav' });
  expect(ollamaCalls).toEqual(['/api/chat']);
  const n = await noteOf(page, id);
  expect(n.tsource).toBe('whisper-local');
  expect(n.whisper.live).toBe(true);
  expect(n.transcript[0][1]).toMatch(/^Xin chào mọi người, mình bắt đầu nhé\./);
  expect(n.enhanced.summary).toBe(SUMMARY.tong_quan);
});

test('Tạo lời thoại bấm tay (#173, #178): hộp tiến trình không có đường dẫn bí mật; cửa sổ ẩn thì có thông báo và số trên Dock', async () => {
  test.setTimeout(60_000);
  const base = (await endpoint())!;
  const id = await page.evaluate(() => (window as any).tawny.notes.load().notes.find((n: any) => n.audio && n.tsource === 'whisper-local').id as string);
  await app.evaluate(({ Notification }) => { const g = globalThis as any; g.__notes = []; Notification.prototype.show = function () { g.__notes.push(this.title); }; });
  // Ca GA-26 trước đã để lại số trên Dock (cửa sổ dưới Playwright không có focus thật): focus xoá số như người dùng nhìn cửa sổ
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.emit('focus'); });
  if (process.platform === 'darwin') expect(await app.evaluate(({ app: a }) => a.getBadgeCount())).toBe(0);
  await page.evaluate(n => { location.hash = '#/note/' + n; }, id);
  await page.locator('.toolbar [data-action="open-note-menu"]').click(); await page.locator('.menu [data-action="whisper-run"]:not([data-lang])').click();
  // Đã có lời thoại thật: hỏi thay
  await page.locator('#modal-root .modal-foot .btn-primary').click();
  const modal = page.locator('#modal-root .modal');
  await expect(modal).toContainText(/Running for \d\d:\d\d\./);
  await expect(modal).not.toContainText('Time depends on the model and computer.');
  await expect(modal).not.toContainText('Audio stays on this computer');
  expect(await modal.innerHTML()).not.toContain(new URL(base).pathname.slice(1));
  // Người dùng đóng cửa sổ (ẩn) khi còn đang chép
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.hide());
  await expect.poll(() => app.evaluate(() => (globalThis as any).__notes), { timeout: 20_000 }).toEqual(['Transcript ready']);
  if (process.platform === 'darwin') expect(await app.evaluate(({ app: a }) => a.getBadgeCount())).toBe(1);
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!; w.show(); w.focus(); w.emit('focus'); });
});

test('whisper-server chết: tự khởi động lại một lần trên cùng cổng', async () => {
  const base = (await endpoint())!;
  const [first] = pids();
  process.kill(first, 'SIGKILL');
  await expect.poll(pids, { timeout: 10_000 }).toHaveLength(2);
  const second = pids()[1];
  expect(second).not.toBe(first);
  await expect.poll(() => ping(base)).toBe('200');
  expect(await endpoint()).toBe(base);
});

test('thoát app: không còn tiến trình whisper-server', async () => {
  const all = pids();
  expect(all.some(alive)).toBe(true);
  await run.close();
  await expect.poll(() => all.filter(alive), { timeout: 10_000 }).toEqual([]);
});
