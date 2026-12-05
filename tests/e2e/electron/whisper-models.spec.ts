import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, launchApp, type Launched } from './launch';

/* #56 Model AI › whisper.cpp trên bản desktop: tải model từ máy chủ file giả trên 127.0.0.1 (danh mục thay thế
   TAWNY_WHISPER_CATALOG), tạm dừng, tiếp tục (kể cả sau khi mở lại app), file hỏng bị loại, Dùng model này: request sau chạy
   whisper-server giả với -m mới cùng địa chỉ (server chạy theo nhu cầu, #88), xoá model không dùng.
   Không đặt TAWNY_WHISPER_MODEL: biến này đè lựa chọn. */

test.describe.configure({ mode: 'serial' });

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-wm-'));
const userData = path.join(tmp, 'user');
const MODELS = path.join(tmp, 'models.log');
const PIDS = path.join(tmp, 'pids');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const BYTES = Buffer.from(Array.from({ length: 2_000_000 }, (_, i) => (i * 13) % 251));
const SHA = createHash('sha256').update(BYTES).digest('hex');
const SEED = Buffer.from('seed model');
const hits: string[] = [];
let server: Server; let base = '';
let run: Launched | null = null;

function catalog() {
  return [
    { id: 'seed', file: 'ggml-seed.bin', sizeMB: 1, quality: 1, speed: 5, sha256: createHash('sha256').update(SEED).digest('hex'), url: base + '/seed.bin' },
    { id: 'test', file: 'ggml-test.bin', sizeMB: 2, quality: 3, speed: 4, sha256: SHA, url: base + '/file.bin', recommended: true },
    { id: 'bad', file: 'ggml-bad.bin', sizeMB: 2, quality: 5, speed: 1, sha256: '0'.repeat(64), url: base + '/file.bin' },
  ];
}
async function open() {
  const bin = path.join(tmp, 'whisper-server');
  run = await launchApp({ env: { TAWNY_USER_DATA: userData, TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_CATALOG: path.join(tmp, 'catalog.json'), FAKE_WHISPER_MODELS: MODELS, FAKE_WHISPER_PIDS: PIDS } });
  await run.page.goto(run.page.url().replace(/#.*$/, '') + '#/ai');
  await expect(row(run.page, 'test')).toBeVisible();
  return run.page;
}
const row = (page: Page, id: string) => page.locator(`#wm-table [data-wm="${id}"]`);
const endpoint = (page: Page) => page.evaluate(() => (window as any).tawny.whisper?.endpoint as string);
const ping = (page: Page, u: string) => page.evaluate(url => new Promise<string>(resolve => {
  (window as any).tawny.http.fetch(Math.floor(Math.random() * 1e6) + 5000, { url: url + '/', method: 'GET', headers: [] }, () => {}).then((h: any) => resolve(String(h.status)), (e: Error) => resolve('error: ' + e.message));
}), u);

test.beforeAll(async () => {
  // Máy chủ file: hỗ trợ Range, gửi chậm từng mẩu để kịp bấm Tạm dừng
  server = createServer((req, res) => {
    hits.push(`${req.url} ${req.headers.range || ''}`.trim());
    const body = req.url === '/seed.bin' ? SEED : req.url === '/file.bin' ? BYTES : null;
    if (!body) { res.writeHead(404); res.end(); return; }
    const m = /bytes=(\d+)-/.exec(String(req.headers.range || ''));
    const start = m ? Number(m[1]) : 0;
    if (m) res.writeHead(206, { 'Content-Range': `bytes ${start}-${body.length - 1}/${body.length}`, 'Content-Length': body.length - start });
    else res.writeHead(200, { 'Content-Length': body.length });
    let i = start;
    const tick = () => { if (res.destroyed) return; if (i >= body.length) { res.end(); return; } res.write(body.subarray(i, i + 40_000)); i += 40_000; setTimeout(tick, 40); };
    tick();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify(catalog()));
  writeFileSync(path.join(tmp, 'whisper-server'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  // Người dùng đã chọn một model tải từ trước (repo không có model đóng gói trong resources/whisper)
  mkdirSync(path.join(userData, 'models', 'whisper'), { recursive: true });
  writeFileSync(path.join(userData, 'models', 'whisper', 'ggml-seed.bin'), SEED);
  writeFileSync(path.join(userData, 'whisper-model.json'), JSON.stringify({ file: 'ggml-seed.bin' }));
});
test.afterAll(async () => {
  if (run) await closeApp(run.app).catch(() => {});
  server?.close();
  for (const pid of lines(PIDS).map(Number)) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
  rmSync(tmp, { recursive: true, force: true });
});

test('bảng model: model đang dùng, model chưa tải kèm cỡ và Nên dùng; tải, tạm dừng, tiếp tục; tắt app giữa chừng rồi mở lại tự tải tiếp; Tạm dừng rồi tắt app thì không', async () => {
  // Ba lần mở app
  test.setTimeout(90_000);
  let page = await open();
  // Server chạy ở request đầu tiên, với model người dùng đã chọn
  expect(await ping(page, await endpoint(page))).toBe('200');
  expect(lines(MODELS)).toEqual([path.join(userData, 'models', 'whisper', 'ggml-seed.bin')]);
  await expect(row(page, 'seed')).toContainText('In use');
  await expect(row(page, 'test')).toContainText('Not downloaded');
  await expect(row(page, 'test')).toContainText('Recommended');
  await expect(page.locator('#wm-table')).toContainText('free on disk');

  await row(page, 'test').getByRole('button', { name: 'Download' }).click();
  await expect(row(page, 'test')).toContainText(/Downloading \d+% · \d+ MB \/ 2 MB/);
  await row(page, 'test').getByRole('button', { name: 'Pause' }).click();
  await expect(row(page, 'test')).toContainText('Paused');
  await row(page, 'test').getByRole('button', { name: 'Resume' }).click();
  await expect(row(page, 'test')).toContainText(/Downloading/);
  // Tạm dừng rồi tắt app: mở lại vẫn Tạm dừng, không tự tải (người dùng đã dừng)
  await row(page, 'test').getByRole('button', { name: 'Pause' }).click();
  await expect(row(page, 'test')).toContainText('Paused');
  await closeApp(run!.app); run = null;
  let before = hits.length;
  page = await open();
  await expect(row(page, 'test')).toContainText('Paused');
  await page.waitForTimeout(1000);
  expect(hits.slice(before)).toEqual([]);
  // Tiếp tục rồi tắt app giữa chừng (#56): .part còn trên đĩa, mở lại thì tự tải tiếp bằng Range, không cần bấm
  await row(page, 'test').getByRole('button', { name: 'Resume' }).click();
  await expect(row(page, 'test')).toContainText(/Downloading/);
  await closeApp(run!.app); run = null;
  before = hits.length;
  page = await open();
  await expect(row(page, 'test')).toContainText('Downloaded', { timeout: 30_000 });
  expect(hits.slice(before)).toEqual([expect.stringMatching(/^\/file\.bin bytes=[1-9]\d*-$/)]);
  expect(readFileSync(path.join(userData, 'models', 'whisper', 'ggml-test.bin')).equals(BYTES)).toBe(true);
});

test('file tải về sai SHA-256: báo hỏng, không giữ file', async () => {
  const page = run!.page;
  await row(page, 'bad').getByRole('button', { name: 'Download' }).click();
  await expect(row(page, 'bad')).toContainText('The downloaded file was damaged and has been deleted.', { timeout: 30_000 });
  await expect(row(page, 'bad')).toContainText('Not downloaded');
});

test('Dùng model này: request sau chạy whisper-server với -m mới, cùng địa chỉ; model cũ xoá được, model đang dùng thì không có nút Xoá', async () => {
  const page = run!.page;
  const ep = await endpoint(page);
  expect(await ping(page, ep)).toBe('200');
  const before = lines(MODELS).length;
  await row(page, 'test').getByRole('button', { name: 'Use this model' }).click();
  await expect(page.locator('#toast-root')).toContainText('Speech model changed. The next transcript uses it.');
  await expect(row(page, 'test')).toContainText('In use');
  // Server model cũ đã dừng và không tự chạy lại
  expect(lines(MODELS)).toHaveLength(before);
  expect(await endpoint(page)).toBe(ep);
  expect(await ping(page, ep)).toBe('200');
  expect(lines(MODELS).slice(before)).toEqual([path.join(userData, 'models', 'whisper', 'ggml-test.bin')]);
  expect(JSON.parse(readFileSync(path.join(userData, 'whisper-model.json'), 'utf8'))).toEqual({ file: 'ggml-test.bin' });
  await expect(row(page, 'test').getByRole('button', { name: 'Delete' })).toHaveCount(0);

  await row(page, 'seed').getByRole('button', { name: 'Delete' }).click();
  await page.locator('.modal [data-action="confirm-ok"]').click();
  await expect(row(page, 'seed')).toContainText('Not downloaded');
});
