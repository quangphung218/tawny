// @vitest-environment node
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

/* #321 lượt tải model không nhận được byte mới, mất mạng hay ổ đĩa đầy: báo đúng lý do, không báo đang tải; có mạng lại thì tự tải tiếp
   từ chỗ dừng. Máy chủ file thật trên 127.0.0.1. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-stall-'));
const h = vi.hoisted(() => ({ handlers: {} as Record<string, (...a: any[]) => any>, full: false }));
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp },
  ipcMain: { handle: (k: string, f: any) => { h.handlers[k] = f; }, on: () => {} },
  net: { fetch: (u: string, i: any) => fetch(u, i) },
}));
vi.mock('node:fs', async orig => {
  const m: any = await orig();
  // Ổ đĩa đầy: ghi mẩu nào cũng lỗi ENOSPC
  const createWriteStream = (...a: any[]) => h.full ? new Writable({ write(_c, _e, cb) { cb(Object.assign(new Error('no space'), { code: 'ENOSPC' })); } }) : m.createWriteStream(...a);
  return { ...m, default: { ...m, createWriteStream }, createWriteStream };
});
const dl = await import('../../electron/whisper-download');
const whisper = await import('../../electron/whisper');
const intent = await import('../../electron/model-intent');

const BODY = Buffer.from(Array.from({ length: 200_000 }, (_, i) => (i * 7) % 251));
const sha = createHash('sha256').update(BODY).digest('hex');
/** hang: gửi chừng này byte rồi giữ kết nối, không gửi thêm (-1: không gửi cả header, -2: chỉ gửi header). drop: gửi rồi cắt kết nối */
const srv = { hang: 0, drop: 0, hits: [] as string[] };
let server: Server;
const rows: any[] = [];
const row = () => dl.listModels().models[0];
const part = () => path.join(whisper.userModelDir(), 'ggml-a.bin.part');
const size = () => { try { return statSync(part()).size; } catch { return 0; } };
const intents = () => intent.readIntents(path.join(tmp, 'models')).whisper;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const IDLE = 250;

beforeAll(async () => {
  server = createServer((req, res) => {
    srv.hits.push(String(req.headers.range || ''));
    if (srv.hang === -1) return;
    const start = Number((/bytes=(\d+)-/.exec(String(req.headers.range || '')) || [])[1] || 0);
    if (start) res.writeHead(206, { 'Content-Range': `bytes ${start}-${BODY.length - 1}/${BODY.length}`, 'Content-Length': BODY.length - start });
    else res.writeHead(200, { 'Content-Length': BODY.length });
    if (srv.hang === -2) { res.flushHeaders(); return; }
    if (srv.hang) { res.write(BODY.subarray(start, start + srv.hang)); return; }
    if (srv.drop) { res.write(BODY.subarray(start, start + srv.drop)); setTimeout(() => res.destroy(), 20); return; }
    res.end(BODY.subarray(start));
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.bin`;
  writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([{ id: 'a', file: 'ggml-a.bin', sizeMB: 1, quality: 3, speed: 3, sha256: sha, url, recommended: true }]));
  vi.stubEnv('TAWNY_WHISPER_CATALOG', path.join(tmp, 'catalog.json')); vi.stubEnv('TAWNY_WHISPER_BIN', 'off');
  dl.setupWhisperModels(() => true);
  h.handlers['tawny:wmodels-list']({ senderFrame: { url: '' }, sender: { isDestroyed: () => false, send: (_c: string, r: any) => rows.push(r) } });
});
afterAll(async () => { await dl.cancelDownload('a'); server.closeAllConnections(); server.close(); vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });
beforeEach(async () => {
  Object.assign(srv, { hang: 0, drop: 0 }); h.full = false;
  await dl.cancelDownload('a'); rmSync(path.join(whisper.userModelDir(), 'ggml-a.bin'), { force: true });
  srv.hits = []; rows.length = 0;
});

it('không có byte mới: báo stalled, giữ .part; lượt tự thử không báo đang tải; có dữ liệu lại thì tải tiếp từ chỗ dừng tới khi xong', async () => {
  srv.hang = 60_000;
  await dl.startDownload('a', fetch, IDLE);
  expect(row()).toMatchObject({ state: 'partial', error: 'stalled' });
  expect(size()).toBe(60_000);
  expect(intents()).toEqual(['a']);
  // Máy chủ vẫn không trả lời: lượt tự thử giữ trạng thái bị dừng
  srv.hang = -1; rows.length = 0;
  await vi.waitFor(() => expect(srv.hits).toHaveLength(2), { timeout: 4000 });
  await sleep(IDLE + 100);
  expect(rows.map(r => r.state)).not.toContain('downloading');
  expect(row()).toMatchObject({ state: 'partial', error: 'stalled' });
  srv.hang = 0;
  await vi.waitFor(() => expect(row().state).toBe('ready'), { timeout: 8000 });
  expect(srv.hits.slice(1).every(x => x === 'bytes=60000-')).toBe(true);
  expect(readFileSync(path.join(whisper.userModelDir(), 'ggml-a.bin')).equals(BODY)).toBe(true);
  expect(row().error).toBeUndefined();
}, 15_000);

it('lượt tự thử chỉ nhận được header, chưa có byte mới: vẫn báo bị dừng', async () => {
  srv.drop = 50_000;
  await dl.startDownload('a', fetch, 600);
  srv.drop = 0; srv.hang = -2; rows.length = 0;
  await vi.waitFor(() => expect(srv.hits).toHaveLength(2), { timeout: 4000 });
  await sleep(300);
  expect(rows.map(r => r.state)).not.toContain('downloading');
  expect(row()).toMatchObject({ state: 'partial', error: 'network' });
}, 10_000);

it('gửi chậm nhưng đều: mỗi mẩu đặt lại đồng hồ, không báo stalled', async () => {
  const slow: typeof fetch = async () => new Response(new ReadableStream({ async start(c) { for (let i = 0; i < 5; i++) { await sleep(IDLE * 0.6); c.enqueue(new Uint8Array(BODY.subarray(i * 40_000, (i + 1) * 40_000))); } c.close(); } }), { headers: { 'content-length': String(BODY.length) } });
  await dl.startDownload('a', slow, IDLE);
  expect(row().state).toBe('ready');
  expect(rows.some(r => r.error)).toBe(false);
});

it('mất mạng: báo network ngay, có mạng lại thì tự tải tiếp', async () => {
  srv.drop = 50_000;
  await dl.startDownload('a', fetch, IDLE);
  expect(row()).toMatchObject({ state: 'partial', error: 'network' });
  srv.drop = 0;
  await vi.waitFor(() => expect(row().state).toBe('ready'), { timeout: 5000 });
  expect(srv.hits).toEqual(['', 'bytes=50000-']);
}, 10_000);

it('bấm Thử lại lúc lượt tự thử đang chờ máy chủ: hiện là đang tải, vẫn một request', async () => {
  srv.drop = 50_000;
  await dl.startDownload('a', fetch, 3000);
  srv.drop = 0; srv.hang = -1;
  await vi.waitFor(() => expect(srv.hits).toHaveLength(2), { timeout: 4000 });
  expect(row().state).toBe('partial');
  void dl.startDownload('a', fetch, 3000);
  expect(row()).toMatchObject({ state: 'downloading', have: 50_000 });
  expect(row().error).toBeUndefined();
  expect(srv.hits).toHaveLength(2);
}, 10_000);

it('Tạm dừng, Xoá toàn bộ dữ liệu sau khi mất mạng: không tự tải lại', async () => {
  for (const stop of [() => dl.pauseDownload('a'), async () => dl.wipeModelChoice()]) {
    srv.drop = 20_000;
    await dl.startDownload('a', fetch, IDLE);
    srv.drop = 0; srv.hits = [];
    await stop();
    // Từ đây là tạm dừng, không còn là lỗi mất mạng: không hứa tự tải tiếp
    expect(row()).toEqual(expect.not.objectContaining({ error: expect.anything() }));
    await sleep(2300);
    expect(srv.hits).toEqual([]);
    expect(intents()).toEqual([]);
  }
}, 10_000);

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('thư mục model không cho ghi: báo write, không báo mất mạng, không tự thử lại', async () => {
  const dir = whisper.userModelDir(); chmodSync(dir, 0o500);
  try {
    await dl.startDownload('a', fetch, IDLE);
    expect(row()).toMatchObject({ error: 'write' });
    const hits = srv.hits.length; await sleep(2300); expect(srv.hits).toHaveLength(hits);
  } finally { chmodSync(dir, 0o700); }
}, 10_000);

it('ổ đĩa đầy: báo disk, không tự thử lại, giữ ý định tải; bấm Thử lại khi có chỗ thì xong', async () => {
  h.full = true;
  await dl.startDownload('a', fetch, IDLE);
  expect(row()).toMatchObject({ error: 'disk' });
  expect(intents()).toEqual(['a']);
  srv.hits = [];
  await sleep(2300);
  expect(srv.hits).toEqual([]);
  h.full = false;
  await dl.startDownload('a', fetch, IDLE);
  expect(row().state).toBe('ready');
}, 10_000);

it('máy mất mạng nhập file model có sẵn (#129): không bị báo bận; file sai thì vẫn tự tải tiếp, file đúng thì thôi tải', async () => {
  srv.drop = 20_000;
  await dl.startDownload('a', fetch, IDLE);
  srv.drop = 0; srv.hang = -1;
  await vi.waitFor(() => expect(srv.hits).toHaveLength(2), { timeout: 4000 });
  const usb = mkdtempSync(path.join(tmp, 'usb-')); const f = path.join(usb, 'ggml-a.bin');
  writeFileSync(f, 'hỏng');
  expect((await dl.importModel(f)).result).toBe('checksum');
  expect(intents()).toEqual(['a']);
  writeFileSync(f, BODY);
  expect((await dl.importModel(f)).result).toBe('ok');
  expect(row().state).toBe('ready');
  expect(intents()).toEqual([]);
}, 10_000);
