import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome } from '../recording/helpers';
import { closeApp, launchApp, STORE_KEY, type Launched, removeTempDir } from './launch';

/* #56 bản cài không có model: app có whisper-server (giả) nhưng chưa có model nào.
   - Thẻ Bắt đầu mời tải model nên dùng.
   - Ghi xong: ghi chú vào hàng chờ (không gọi whisper-server, không lời thoại trực tiếp), hộp mời tải; tải xong (máy chủ file giả
     trên 127.0.0.1, danh mục thay thế TAWNY_WHISPER_CATALOG) thì tự dùng model đó và tự chép lời ghi chú đang chờ.
   - Bật Tách người nói: tải hai file model onnx (TAWNY_DIARIZE_CATALOG) vào userData/models/diarize, tiến độ dưới công tắc. */

test.describe.configure({ mode: 'serial' });

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-mq-'));
const userData = path.join(tmp, 'user');
const CALLS = path.join(tmp, 'calls'); const MODELS = path.join(tmp, 'models.log'); const PIDS = path.join(tmp, 'pids');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const MODEL = Buffer.from(Array.from({ length: 1_500_000 }, (_, i) => (i * 17) % 251));
const SEG = Buffer.alloc(300_000, 5); const EMB = Buffer.alloc(400_000, 6);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
let server: Server; let base = '';
let run: Launched | null = null;
let page: Page;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  // Máy chủ file gửi chậm từng mẩu: kịp thấy tiến độ
  server = createServer((req, res) => {
    const body = req.url === '/model.bin' ? MODEL : req.url === '/seg.onnx' ? SEG : req.url === '/emb.onnx' ? EMB : null;
    if (!body) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Length': body.length });
    let i = 0;
    const tick = () => { if (res.destroyed) return; if (i >= body.length) { res.end(); return; } res.write(body.subarray(i, i + 100_000)); i += 100_000; setTimeout(tick, 60); };
    tick();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([
    { id: 'test', file: 'ggml-test.bin', sizeMB: 2, quality: 3, speed: 4, sha256: sha(MODEL), url: base + '/model.bin', recommended: true },
  ]));
  writeFileSync(path.join(tmp, 'dcatalog.json'), JSON.stringify({
    'pyannote-segmentation-3-0.onnx': { url: base + '/seg.onnx', sha256: sha(SEG) },
    '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx': { url: base + '/emb.onnx', sha256: sha(EMB) },
  }));
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  // Không đặt TAWNY_WHISPER_MODEL: app chưa có model nào (repo không có resources/whisper/models)
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: {
    TAWNY_USER_DATA: userData, TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_CATALOG: path.join(tmp, 'catalog.json'),
    TAWNY_DIARIZE_CATALOG: path.join(tmp, 'dcatalog.json'), TAWNY_DIARIZE_DIR: path.join(tmp, 'no-diarize'),
    FAKE_WHISPER_CALLS: CALLS, FAKE_WHISPER_MODELS: MODELS, FAKE_WHISPER_PIDS: PIDS,
  } });
  page = run.page;
  await run.app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  // Người dùng vừa qua màn chào (#190: firstRun không còn cờ ẩn hướng dẫn)
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.firstRun = { done: {} };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
});
test.afterAll(async () => {
  if (run) await closeApp(run.app).catch(() => {});
  server?.close();
  for (const pid of lines(PIDS).map(Number)) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
  removeTempDir(tmp);
});

test('chưa có model: dải đầu Trang chủ mời tải model chép lời; Model AI báo chưa có model', async () => {
  const box = page.locator('#start-model');
  await expect(box).toBeVisible();
  await expect(box).toContainText('Download the recommended one (~2 MB) once.');
  await expect(box.getByRole('button', { name: 'Download' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  await expect(page.locator('#wm-table')).toContainText('No speech model yet.');
  await page.evaluate(() => { location.hash = '#/home'; });
});

test('ghi xong khi chưa có model: ghi chú chờ, không gọi whisper-server; tải model ở hộp thì tự dùng model đó và tự chép lời', async () => {
  test.setTimeout(90_000);
  const id = await recordFromHome(page);
  await recordFor(page, 3);
  await page.locator('[data-action="rec-stop"]').first().click();
  const modal = page.locator('.modal');
  await expect(modal.locator('#modal-title')).toHaveText('No speech model yet');
  await expect(modal).toContainText('is waiting for a transcript');
  // Không lời thoại trực tiếp, không request nào tới whisper-server, chưa chạy server
  expect(lines(CALLS)).toEqual([]);
  expect(lines(MODELS)).toEqual([]);
  expect((await noteOf(page, id)).whisperQueue).toBeTruthy();
  await modal.getByRole('button', { name: /Download model \(~2 MB\)/ }).click();
  // Tải xong: tự dùng model, ghi chú đang chờ được chép lời bằng whisper-server với model đó
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 45_000 }).toBe('whisper-local');
  const n = await noteOf(page, id);
  expect(n.whisperQueue).toBeUndefined();
  expect(n.transcript[0][1]).toBe('Xin chào mọi người, mình bắt đầu nhé.');
  expect(lines(MODELS)).toEqual([path.join(userData, 'models', 'whisper', 'ggml-test.bin')]);
  expect(lines(CALLS)).toHaveLength(1);
  expect(JSON.parse(readFileSync(path.join(userData, 'whisper-model.json'), 'utf8'))).toEqual({ file: 'ggml-test.bin' });
  // Dải đầu Trang chủ không còn mời tải
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#start-model')).toBeHidden();
});

test('bật Tách người nói: tải hai file model vào userData/models/diarize, dòng trạng thái dưới công tắc báo sẵn sàng', async () => {
  test.setTimeout(60_000);
  await page.evaluate(() => { location.hash = '#/settings'; });
  const sw = page.locator('input[data-key="recording.diarizeLocal"]');
  await sw.scrollIntoViewIfNeeded();
  await page.locator('label.switch', { has: sw }).click();
  const status = page.locator('#dm-status');
  await expect(status).toContainText('Speaker separation model ready.', { timeout: 30_000 });
  const dir = path.join(userData, 'models', 'diarize');
  expect(readFileSync(path.join(dir, 'pyannote-segmentation-3-0.onnx')).equals(SEG)).toBe(true);
  expect(readFileSync(path.join(dir, '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx')).equals(EMB)).toBe(true);
  expect(existsSync(path.join(userData, 'models', 'downloads.json')) ? JSON.parse(readFileSync(path.join(userData, 'models', 'downloads.json'), 'utf8')) : { diarize: [] }).toMatchObject({ diarize: [] });
});
