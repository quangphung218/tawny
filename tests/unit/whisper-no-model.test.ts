// @vitest-environment node
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/* #56 bản cài không có model whisper: app vẫn có địa chỉ whisper-server nhưng không chạy server khi chưa có model;
   tải xong model đầu tiên thì tự dùng (hai lượt xong cùng lúc chỉ lượt đầu được dùng); lượt tải người dùng đã bấm thì
   mở app tải tiếp (downloads.json), Tạm dừng, Huỷ, SHA sai, HTTP lỗi thì không; mất mạng thì giữ; Xoá toàn bộ dữ liệu xoá file.
   whisper-server giả (tests/e2e/electron/fake-whisper-server.mjs), máy chủ file giả trên 127.0.0.1. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-nomodel-'));
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp },
  ipcMain: { handle: () => {}, on: () => {} },
  net: { fetch: (u: string, i: any) => fetch(u, i) },
}));
// Các file test chạy song song cùng thử cổng ưu tiên 17821: file này luôn lấy một cổng trống bất kỳ, không giành cổng với
// tests/unit/whisper-server.test.ts hay whisper-models.test.ts (cách chọn cổng có test riêng ở whisper-port).
vi.mock('../../electron/whisper-port', async orig => {
  const m: any = await orig();
  return { ...m, choosePort: () => m.portFree(0) };
});
const dl = await import('../../electron/whisper-download');
const whisper = await import('../../electron/whisper');
const intent = await import('../../electron/model-intent');

const A = Buffer.from(Array.from({ length: 200_000 }, (_, i) => (i * 7) % 251));
const B = Buffer.from(Array.from({ length: 150_000 }, (_, i) => (i * 11) % 251));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const srv = { slow: 0, dropAt: 0, hits: [] as string[] };
let server: Server; let base = '';
function handle(req: IncomingMessage, res: any) {
  srv.hits.push(`${req.url} ${req.headers.range || ''}`.trim());
  const body = req.url === '/a.bin' || req.url === '/bad.bin' ? A : req.url === '/b.bin' ? B : null;
  if (!body) { res.writeHead(404); res.end(); return; }
  const m = /bytes=(\d+)-/.exec(String(req.headers.range || '')); const start = m ? Number(m[1]) : 0;
  if (m) res.writeHead(206, { 'Content-Range': `bytes ${start}-${body.length - 1}/${body.length}`, 'Content-Length': body.length - start });
  else res.writeHead(200, { 'Content-Length': body.length });
  const chunk = body.subarray(start);
  if (srv.dropAt) { res.write(chunk.subarray(0, srv.dropAt)); setTimeout(() => res.destroy(), 20); return; }
  if (srv.slow) { let i = 0; const tick = () => { if (i >= chunk.length || res.destroyed) { res.end(); return; } res.write(chunk.subarray(i, i + 20_000)); i += 20_000; setTimeout(tick, srv.slow); }; tick(); return; }
  res.end(chunk);
}
const CAT = path.join(tmp, 'catalog.json');
const modelsRoot = path.join(tmp, 'models');
const intents = () => intent.readIntents(modelsRoot).whisper;
const PIDS = path.join(tmp, 'pids'); const MODELS = path.join(tmp, 'models.log');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };

beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  writeFileSync(CAT, JSON.stringify([
    { id: 'a', file: 'ggml-a.bin', sizeMB: 1, quality: 3, speed: 3, sha256: sha(A), url: base + '/a.bin', recommended: true },
    { id: 'b', file: 'ggml-b.bin', sizeMB: 1, quality: 3, speed: 3, sha256: sha(B), url: base + '/b.bin' },
    { id: 'bad', file: 'ggml-bad.bin', sizeMB: 1, quality: 3, speed: 3, sha256: '0'.repeat(64), url: base + '/bad.bin' },
    { id: 'gone', file: 'ggml-gone.bin', sizeMB: 1, quality: 3, speed: 3, sha256: sha(A), url: base + '/gone.bin' },
  ]));
  vi.stubEnv('TAWNY_WHISPER_CATALOG', CAT);
  const fake = path.join(ROOT, 'tests/e2e/electron/fake-whisper-server.mjs'); chmodSync(fake, 0o755);
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  vi.stubEnv('TAWNY_WHISPER_BIN', bin); vi.stubEnv('FAKE_WHISPER_PIDS', PIDS); vi.stubEnv('FAKE_WHISPER_MODELS', MODELS);
});
afterAll(async () => {
  await whisper.stopWhisper();
  for (const pid of lines(PIDS).map(Number)) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
  server.close(); vi.unstubAllEnvs();
  rmSync(tmp, { recursive: true, force: true });
});
beforeEach(() => { Object.assign(srv, { slow: 0, dropAt: 0, hits: [] }); });

describe.runIf(process.platform !== 'win32')('chưa có model nào', () => {
  let endpoint = '';
  it('có địa chỉ whisper-server nhưng không chạy server; danh sách báo ready false', async () => {
    endpoint = await whisper.prepareWhisper();
    expect(endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/);
    expect(whisper.whisperModelPath()).toBe('');
    expect(dl.listModels().ready).toBe(false);
    expect(await whisper.warmWhisper()).toBe(false);
    const u = await whisper.useWhisper(endpoint + '/inference');
    expect(u?.ok).toBe(false); u?.release();
    expect(lines(MODELS)).toEqual([]);
  });

  it('tải model đầu tiên: tự dùng, lưu lựa chọn, request sau chạy server với model đó', async () => {
    await dl.startDownload('a', fetch);
    const a = path.join(whisper.userModelDir(), 'ggml-a.bin');
    expect(whisper.whisperModelPath()).toBe(a);
    expect(whisper.selectedUserModel()).toBe(a);
    expect(dl.listModels()).toMatchObject({ ready: true });
    expect(dl.listModels().models.find(r => r.id === 'a')).toMatchObject({ state: 'ready', active: true });
    expect(intents()).toEqual([]);
    expect(await whisper.warmWhisper()).toBe(true);
    expect(lines(MODELS)).toEqual([a]);
  }, 20_000);

  it('đã có model: tải thêm model khác không đổi model đang dùng', async () => {
    await dl.startDownload('b', fetch);
    expect(whisper.whisperModelPath()).toBe(path.join(whisper.userModelDir(), 'ggml-a.bin'));
    expect(dl.listModels().models.find(r => r.id === 'b')).toMatchObject({ state: 'ready', active: false });
  });
});

describe('ý định tải (downloads.json)', () => {
  beforeEach(() => { for (const f of ['ggml-a.bin', 'ggml-b.bin']) rmSync(path.join(whisper.userModelDir(), f + '.part'), { force: true }); intent.clearIntents(modelsRoot); });

  it('đang tải: id nằm trong file; Tạm dừng: bỏ id, giữ .part', async () => {
    rmSync(path.join(whisper.userModelDir(), 'ggml-b.bin'), { force: true });
    srv.slow = 20;
    void dl.startDownload('b', fetch);
    expect(intents()).toEqual(['b']);
    await vi.waitFor(() => expect(dl.listModels().models.find(r => r.id === 'b')!.have).toBeGreaterThan(0));
    await dl.pauseDownload('b');
    expect(intents()).toEqual([]);
    expect(existsSync(path.join(whisper.userModelDir(), 'ggml-b.bin.part'))).toBe(true);
  });

  it('Huỷ: bỏ id và .part', async () => {
    srv.slow = 20;
    void dl.startDownload('b', fetch);
    await vi.waitFor(() => expect(dl.listModels().models.find(r => r.id === 'b')!.have).toBeGreaterThan(0));
    await dl.cancelDownload('b');
    expect(intents()).toEqual([]);
    expect(existsSync(path.join(whisper.userModelDir(), 'ggml-b.bin.part'))).toBe(false);
  });

  it('mất mạng (id còn giữ, không lượt tải nào chạy) rồi Huỷ: bỏ id, mở app không tải lại', async () => {
    srv.dropAt = 60_000;
    await dl.startDownload('b', fetch);
    expect(intents()).toEqual(['b']);
    await dl.cancelDownload('b');
    expect(intents()).toEqual([]);
    srv.dropAt = 0;
  });

  it('mất mạng giữa chừng: giữ id; mở app (resumeDownloads) tải tiếp bằng Range tới khi xong rồi bỏ id', async () => {
    srv.dropAt = 60_000;
    await dl.startDownload('b', fetch);
    expect(dl.listModels().models.find(r => r.id === 'b')).toMatchObject({ state: 'partial', error: 'network' });
    expect(intents()).toEqual(['b']);
    srv.dropAt = 0; srv.hits = [];
    dl.resumeDownloads(fetch);
    await vi.waitFor(() => expect(dl.listModels().models.find(r => r.id === 'b')!.state).toBe('ready'));
    expect(srv.hits).toEqual([expect.stringMatching(/^\/b\.bin bytes=[1-9]\d*-$/)]);
    expect(readFileSync(path.join(whisper.userModelDir(), 'ggml-b.bin')).equals(B)).toBe(true);
    expect(intents()).toEqual([]);
  });

  it('SHA sai: bỏ id, mở app không tải lại', async () => {
    await dl.startDownload('bad', fetch);
    expect(dl.listModels().models.find(r => r.id === 'bad')).toMatchObject({ error: 'checksum' });
    expect(intents()).toEqual([]);
    srv.hits = [];
    dl.resumeDownloads(fetch);
    expect(srv.hits).toEqual([]);
  });

  it('máy chủ từ chối (404): bỏ id', async () => {
    await dl.startDownload('gone', fetch);
    expect(dl.listModels().models.find(r => r.id === 'gone')).toMatchObject({ error: 'http' });
    expect(intents()).toEqual([]);
  });

  it('mở app: id trong file mà model đã có, hay id lạ: bỏ id, không tải', () => {
    intent.addIntent(modelsRoot, 'whisper', 'a'); intent.addIntent(modelsRoot, 'whisper', 'khong-co');
    dl.resumeDownloads(fetch);
    expect(srv.hits).toEqual([]);
    expect(intents()).toEqual([]);
  });

  it('file ý định hỏng: mở app không lỗi, không tải gì', () => {
    mkdirSync(modelsRoot, { recursive: true });
    writeFileSync(intent.intentFile(modelsRoot), '{"whisper": [');
    expect(() => dl.resumeDownloads(fetch)).not.toThrow();
    expect(srv.hits).toEqual([]);
  });

  it('Xoá toàn bộ dữ liệu: dừng lượt tải và xoá file ý định (lần mở sau không tải lại)', async () => {
    rmSync(path.join(whisper.userModelDir(), 'ggml-b.bin'), { force: true });
    srv.slow = 20;
    const p = dl.startDownload('b', fetch);
    expect(intents()).toEqual(['b']);
    dl.wipeModelChoice();
    await p;
    expect(existsSync(intent.intentFile(modelsRoot))).toBe(false);
    srv.hits = [];
    dl.resumeDownloads(fetch);
    expect(srv.hits).toEqual([]);
  });
});

describe('chọn model trong thư mục (pickModelIn)', () => {
  it('bỏ qua .part và file không phải ggml-*.bin; ưu tiên model mặc định', () => {
    const d = mkdtempSync(path.join(tmp, 'pick-'));
    writeFileSync(path.join(d, 'ggml-small.bin.part'), 'x'); writeFileSync(path.join(d, 'ghi-chu.txt'), 'x');
    expect(whisper.pickModelIn(d)).toBe('');
    writeFileSync(path.join(d, 'ggml-z.bin'), 'x');
    expect(whisper.pickModelIn(d)).toBe(path.join(d, 'ggml-z.bin'));
    writeFileSync(path.join(d, whisper.DEFAULT_MODEL), 'x');
    expect(whisper.pickModelIn(d)).toBe(path.join(d, whisper.DEFAULT_MODEL));
    expect(whisper.pickModelIn(path.join(d, 'khong-co'))).toBe('');
  });
});
