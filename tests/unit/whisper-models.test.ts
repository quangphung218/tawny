// @vitest-environment node
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODEL_SHA256 } from '../../scripts/whisper-dev-env.mjs';

/* #56 Model whisper tải theo nhu cầu: danh mục, trình tải (Range, 206/200/416, chuyển hướng, SHA-256, huỷ, mất kết nối),
   quản lý (một lượt tải mỗi model, không xoá model đang dùng) và đổi model chạy lại whisper-server (whisper-server giả). */

const ROOT = path.resolve(import.meta.dirname, '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-wmodels-'));
const sent: { channel: string; row: any }[] = [];
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp },
  ipcMain: { handle: () => {}, on: () => {} },
  net: { fetch: (u: string, i: any) => fetch(u, i) },
}));
// Cổng 17821 dùng chung cho cả máy: test khác (hay worktree khác) chạy cùng lúc giành mất cổng giữa lúc kiểm và lúc server mở,
// server giả thoát, warmWhisper trả false. File này luôn lấy một cổng trống bất kỳ; cách chọn cổng có test riêng ở whisper-port.
vi.mock('../../electron/whisper-port', async orig => {
  const m: any = await orig();
  return { ...m, choosePort: () => m.portFree(0) };
});
const { CATALOG, DownloadError, downloadModel, parseCatalog, HF_BASE } = await import('../../electron/whisper-models');
const dl = await import('../../electron/whisper-download');
const whisper = await import('../../electron/whisper');

/* ---------- Máy chủ file giả: hỗ trợ Range, đếm request, đổi cách trả theo cờ ---------- */
const BYTES = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) % 251));
const SHA = createHash('sha256').update(BYTES).digest('hex');
const srv = { ignoreRange: false, wrongStart: false, corrupt: false, dropAt: 0, slow: false, hits: [] as { url: string; range: string }[] };
let server: Server; let base = '';
function handle(req: IncomingMessage, res: any) {
  srv.hits.push({ url: req.url || '', range: String(req.headers.range || '') });
  if (req.url === '/redirect.bin') { res.writeHead(302, { Location: '/file.bin' }); res.end(); return; }
  if (req.url !== '/file.bin') { res.writeHead(404); res.end(); return; }
  const body = srv.corrupt ? Buffer.from(BYTES).fill(1, 1000, 2000) : BYTES;
  const m = /bytes=(\d+)-/.exec(String(req.headers.range || ''));
  let start = 0;
  if (m && !srv.ignoreRange) {
    start = Number(m[1]);
    if (start >= body.length) { res.writeHead(416, { 'Content-Range': `bytes */${body.length}` }); res.end(); return; }
    if (srv.wrongStart) start = Math.max(0, start - 10);
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${body.length - 1}/${body.length}`, 'Content-Length': body.length - start });
  } else res.writeHead(200, { 'Content-Length': body.length });
  const chunk = body.subarray(start);
  if (srv.dropAt) { res.write(chunk.subarray(0, srv.dropAt)); setTimeout(() => res.destroy(), 20); return; }
  if (srv.slow) { let i = 0; const tick = () => { if (i >= chunk.length || res.destroyed) { res.end(); return; } res.write(chunk.subarray(i, i + 10_000)); i += 10_000; setTimeout(tick, 15); }; tick(); return; }
  res.end(chunk);
}
beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
let dir = '';
beforeEach(() => {
  Object.assign(srv, { ignoreRange: false, wrongStart: false, corrupt: false, dropAt: 0, slow: false, hits: [] });
  dir = mkdtempSync(path.join(tmp, 'd-'));
});
const dest = () => path.join(dir, 'ggml-test.bin');
const part = () => dest() + '.part';
const get = (extra: Record<string, any> = {}) => downloadModel({ url: base + '/file.bin', dest: dest(), sha256: SHA, ...extra });
const content = (f: string) => readFileSync(f);

describe('danh mục model', () => {
  it('SHA-256 trùng bảng của scripts/whisper-dev-env.mjs, URL ở huggingface.co/ggerganov/whisper.cpp', () => {
    expect(CATALOG.map(m => m.id)).toEqual(['tiny', 'base-q5_1', 'small-q5_1', 'medium-q5_0', 'large-v3-turbo-q5_0', 'large-v3-turbo']);
    for (const m of CATALOG) { expect(MODEL_SHA256[m.file], m.file).toBe(m.sha256); expect(m.url).toBe(HF_BASE + m.file); }
    expect(CATALOG.filter(m => m.recommended).map(m => m.id)).toEqual(['small-q5_1']);
  });
  it('danh mục thay thế (dev, e2e) bỏ mục sai dạng: tên file, SHA, URL', () => {
    const ok = { id: 'x', file: 'ggml-x.bin', sha256: 'a'.repeat(64), url: 'http://127.0.0.1/x' };
    expect(parseCatalog([ok, { ...ok, file: '../x.bin' }, { ...ok, sha256: 'zz' }, { ...ok, url: 'file:///etc/passwd' }, null]).map(m => m.id)).toEqual(['x']);
    expect(parseCatalog({})).toEqual([]);
  });
});

describe('downloadModel', () => {
  it('tải đủ: SHA khớp, đổi tên .part thành file thật, tiến độ tới tổng số byte', async () => {
    const prog: number[] = [];
    await get({ onProgress: (h: number, t: number) => { prog.push(h); expect(t).toBe(BYTES.length); } });
    expect(content(dest()).equals(BYTES)).toBe(true);
    expect(existsSync(part())).toBe(false);
    expect(prog.at(-1)).toBe(BYTES.length);
  });
  it('tiếp tục từ .part bằng Range: chỉ tải phần còn thiếu', async () => {
    writeFileSync(part(), BYTES.subarray(0, 100_000));
    await get();
    expect(srv.hits).toEqual([{ url: '/file.bin', range: 'bytes=100000-' }]);
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('máy chủ bỏ qua Range (200): viết lại từ đầu, không nối trùng', async () => {
    srv.ignoreRange = true; writeFileSync(part(), BYTES.subarray(0, 50_000));
    await get();
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('206 bắt đầu lệch chỗ đang có: bỏ .part, tải lại từ đầu', async () => {
    srv.wrongStart = true; writeFileSync(part(), BYTES.subarray(0, 50_000));
    await get();
    expect(srv.hits.map(h => h.range)).toEqual(['bytes=50000-', '']);
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('416 khi .part đã đủ byte (app tắt sau byte cuối, trước khi đổi tên): kiểm SHA rồi đổi tên, không tải lại', async () => {
    writeFileSync(part(), BYTES);
    await get();
    expect(srv.hits).toHaveLength(1);
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('.part dài hơn file (416, SHA sai): xoá rồi tải lại từ đầu', async () => {
    writeFileSync(part(), Buffer.concat([BYTES, Buffer.from('rác')]));
    await get();
    expect(srv.hits.map(h => h.range)).toEqual([`bytes=${BYTES.length + Buffer.byteLength('rác')}-`, '']);
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('file hỏng (SHA không khớp): báo checksum, xoá .part, không có file thật', async () => {
    srv.corrupt = true;
    const e = await get().catch(x => x);
    expect(e).toBeInstanceOf(DownloadError); expect(e.kind).toBe('checksum');
    expect(existsSync(part())).toBe(false); expect(existsSync(dest())).toBe(false);
  });
  it('chuyển hướng 302 (CDN): Range đi theo, vẫn tải tiếp từ .part', async () => {
    writeFileSync(part(), BYTES.subarray(0, 70_000));
    await downloadModel({ url: base + '/redirect.bin', dest: dest(), sha256: SHA });
    expect(srv.hits.map(h => [h.url, h.range])).toEqual([['/redirect.bin', 'bytes=70000-'], ['/file.bin', 'bytes=70000-']]);
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('mất kết nối giữa chừng: báo network, giữ .part; lần sau tải tiếp đủ file', async () => {
    srv.dropAt = 120_000;
    const e = await get().catch(x => x);
    expect(e.kind).toBe('network');
    expect(statSync(part()).size).toBe(120_000);
    srv.dropAt = 0;
    await get();
    expect(srv.hits.at(-1)!.range).toBe('bytes=120000-');
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('huỷ (tạm dừng): báo aborted, giữ .part để tiếp tục', async () => {
    srv.slow = true; const ctrl = new AbortController();
    const p = get({ signal: ctrl.signal, onProgress: (h: number) => { if (h >= 50_000) ctrl.abort(); } });
    const e = await p.catch(x => x);
    expect(e.kind).toBe('aborted');
    const have = statSync(part()).size; expect(have).toBeGreaterThan(0); expect(have).toBeLessThan(BYTES.length);
    srv.slow = false; await get();
    expect(content(dest()).equals(BYTES)).toBe(true);
  });
  it('lỗi HTTP (404): báo http kèm mã, không tạo file', async () => {
    const e = await downloadModel({ url: base + '/khong-co.bin', dest: dest(), sha256: SHA }).catch(x => x);
    expect([e.kind, e.status]).toEqual(['http', 404]);
    expect(existsSync(dest())).toBe(false);
  });
});

describe('quản lý model (whisper-download.ts)', () => {
  const CAT = path.join(tmp, 'catalog.json');
  beforeAll(() => {
    writeFileSync(CAT, JSON.stringify([{ id: 'test', file: 'ggml-test.bin', sizeMB: 1, quality: 3, speed: 3, sha256: SHA, url: '' }]));
    vi.stubEnv('TAWNY_WHISPER_CATALOG', CAT);
  });
  beforeEach(() => {
    writeFileSync(CAT, JSON.stringify([{ id: 'test', file: 'ggml-test.bin', sizeMB: 1, quality: 3, speed: 3, sha256: SHA, url: base + '/file.bin' }]));
    rmSync(whisper.userModelDir(), { recursive: true, force: true });
  });

  it('bấm Tải hai lần: một lượt tải, một request', async () => {
    srv.slow = true;
    const a = dl.startDownload('test', fetch); const b = dl.startDownload('test', fetch);
    expect(a).toBe(b);
    expect(dl.listModels().models[0].state).toBe('downloading');
    await a;
    expect(srv.hits).toHaveLength(1);
    expect(dl.listModels().models[0]).toMatchObject({ state: 'ready', have: BYTES.length });
  });
  it('tạm dừng giữ .part (trạng thái Tạm dừng), huỷ thì xoá .part', async () => {
    srv.slow = true;
    void dl.startDownload('test', fetch);
    await vi.waitFor(() => expect(dl.listModels().models[0].have).toBeGreaterThan(0));
    await dl.pauseDownload('test');
    expect(dl.listModels().models[0].state).toBe('partial');
    await dl.cancelDownload('test');
    expect(dl.listModels().models[0]).toMatchObject({ state: 'none', have: 0 });
  });
  it('xoá: đang tải thì từ chối; id lạ thì missing; file đã có thì xoá', async () => {
    srv.slow = true;
    const p = dl.startDownload('test', fetch);
    expect(dl.removeModel('test')).toBe('busy');
    await p;
    expect(dl.removeModel('khong-co')).toBe('missing');
    expect(dl.removeModel('test')).toBe('ok');
    expect(dl.listModels().models[0].state).toBe('none');
  });
  it('SHA sai: trạng thái lỗi checksum, không có file', async () => {
    srv.corrupt = true;
    await dl.startDownload('test', fetch);
    expect(dl.listModels().models[0]).toMatchObject({ state: 'none', error: 'checksum' });
  });
  it('dùng model chưa tải: missing, không ghi lựa chọn', async () => {
    expect(await dl.useModel('test')).toBe('missing');
    expect(whisper.selectedUserModel()).toBe('');
  });
});

/* Đổi model (whisper-server giả). Server chạy theo nhu cầu (#88): đổi model thì dừng server đang chạy, request sau chạy model mới
   cùng cổng, cùng đường dẫn. TAWNY_WHISPER_MODEL không đặt: lúc dev biến này đè lựa chọn của người dùng. */
describe.runIf(process.platform !== 'win32')('đổi model: request sau chạy whisper-server với model mới, cùng địa chỉ', () => {
  const PIDS = path.join(tmp, 'pids'); const MODELS = path.join(tmp, 'models.log');
  const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  const call = (url: string) => new Promise<string>(resolve => { const req = request(url, res => { res.resume(); resolve(String(res.statusCode)); }); req.on('error', () => resolve('down')); req.end(); });
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  let endpoint = ''; let bundled = '';
  beforeAll(async () => {
    const fake = path.join(ROOT, 'tests/e2e/electron/fake-whisper-server.mjs'); chmodSync(fake, 0o755);
    const bin = path.join(tmp, 'whisper-server');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
    // Model đóng gói: <getAppPath>/resources/whisper/models
    mkdirSync(path.join(tmp, 'resources', 'whisper', 'models'), { recursive: true });
    bundled = path.join(tmp, 'resources', 'whisper', 'models', 'ggml-bundled.bin'); writeFileSync(bundled, 'bundled');
    vi.stubEnv('TAWNY_WHISPER_BIN', bin); vi.stubEnv('FAKE_WHISPER_PIDS', PIDS); vi.stubEnv('FAKE_WHISPER_MODELS', MODELS);
    endpoint = await whisper.prepareWhisper();
    expect(await whisper.warmWhisper()).toBe(true);
  }, 20_000);
  afterAll(async () => {
    await whisper.stopWhisper();
    for (const pid of lines(PIDS).map(Number)) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
    vi.unstubAllEnvs();
    rmSync(tmp, { recursive: true, force: true });
  });

  it('mở app chưa chọn gì: chạy model đóng gói', () => {
    expect(lines(MODELS)).toEqual([bundled]);
    expect(whisper.whisperModelPath()).toBe(bundled);
  });

  it('Dùng model đã tải: server cũ dừng hẳn (không tự chạy lại model cũ); request sau chạy -m mới cùng địa chỉ; lựa chọn được lưu', async () => {
    mkdirSync(whisper.userModelDir(), { recursive: true });
    writeFileSync(path.join(whisper.userModelDir(), 'ggml-test.bin'), BYTES);
    const [first] = lines(PIDS).map(Number);
    expect(await dl.useModel('test')).toBe('ok');
    const mine = path.join(whisper.userModelDir(), 'ggml-test.bin');
    expect(alive(first)).toBe(false);
    expect(whisper.whisperModelPath()).toBe(mine);
    expect(whisper.selectedUserModel()).toBe(mine);
    // Cổng vẫn được giữ (không app nào khác lấy được), server chưa chạy lại
    await new Promise(r => setTimeout(r, 500));
    expect(lines(MODELS)).toEqual([bundled]);
    expect(await call(endpoint + '/')).toBe('down');
    // Log: sau khi dừng vì đổi model, không có lần chạy nào với model cũ
    const log = readFileSync(whisper.whisperLogFile(), 'utf8');
    const after = log.slice(log.lastIndexOf('stopping whisper-server: speech model changed'));
    expect(after).toContain('speech model changed');
    expect(after).not.toContain(`-m ${bundled}`);
    const u = await whisper.useWhisper(endpoint + '/inference');
    expect(u?.ok).toBe(true); u?.release();
    expect(lines(MODELS)).toEqual([bundled, mine]);
    expect(await call(endpoint + '/')).toBe('200');
    // Đang dùng thì không xoá được
    expect(dl.removeModel('test')).toBe('active');
  }, 20_000);

  it('server mới chết giữa chừng: vẫn tự chạy lại một lần, với model mới', async () => {
    const pid = lines(PIDS).map(Number).at(-1)!;
    process.kill(pid, 'SIGKILL');
    await vi.waitFor(() => expect(lines(MODELS)).toHaveLength(3), { timeout: 10_000, interval: 100 });
    expect(lines(MODELS).at(-1)).toBe(path.join(whisper.userModelDir(), 'ggml-test.bin'));
    await vi.waitFor(async () => expect(await call(endpoint + '/')).toBe('200'), { timeout: 10_000, interval: 100 });
  }, 20_000);

  it('Xoá toàn bộ dữ liệu: bỏ lựa chọn, quay về model đóng gói', async () => {
    dl.wipeModelChoice();
    await vi.waitFor(() => expect(whisper.whisperModelPath()).toBe(bundled), { timeout: 10_000, interval: 1 });
    expect(whisper.selectedUserModel()).toBe('');
    expect(await whisper.warmWhisper()).toBe(true);
    expect(lines(MODELS).at(-1)).toBe(bundled);
  }, 20_000);

  // #302: request tới khi server cũ chưa dừng xong phải chờ, không được giao cho server cũ
  it('request ngay sau khi đổi model: chờ đổi xong, chạy model mới; hai lượt đổi liền nhau thì chạy model của lượt sau', async () => {
    const mine = path.join(whisper.userModelDir(), 'ggml-test.bin'); mkdirSync(whisper.userModelDir(), { recursive: true }); writeFileSync(mine, BYTES);
    const last = () => lines(PIDS).map(Number).at(-1)!;
    let old = last(); const n = lines(MODELS).length;
    let change = whisper.restartWhisper(mine);
    const u = await whisper.useWhisper(endpoint + '/inference');
    expect(u?.ok).toBe(true); expect(alive(old)).toBe(false);
    expect(lines(MODELS).slice(n)).toEqual([mine]);
    expect(await call(endpoint + '/')).toBe('200');
    u?.release(); expect(await change).toBe(true);

    old = last(); void whisper.restartWhisper(bundled); change = whisper.restartWhisper(mine);
    expect(await whisper.warmWhisper()).toBe(true); expect(alive(old)).toBe(false);
    expect(lines(MODELS).slice(n)).toEqual([mine, mine]);
    expect(await change).toBe(true);

    // Lượt đổi xếp thêm trong lúc request đang chờ: lượt đầu hỏng (thiếu file) nên server cũ vẫn chạy, phải chờ cả lượt sau
    old = last(); const missing = whisper.restartWhisper(mine + '.missing'); const warm = whisper.warmWhisper(); void whisper.restartWhisper(bundled);
    expect(await warm).toBe(true); expect(await missing).toBe(false); expect(alive(old)).toBe(false);
    expect(lines(MODELS).slice(n)).toEqual([mine, mine, bundled]);
  }, 20_000);
});
