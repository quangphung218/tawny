// @vitest-environment node
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/* #77: whisper-server đóng gói (electron/whisper.ts) chỉ trả lời ở đường dẫn bí mật mỗi lần mở app, nên trang web khác
   (whisper.cpp trả Access-Control-Allow-Origin: *) không gọi được /load, /inference, /health.
   Chạy với whisper-server giả tests/e2e/electron/fake-whisper-server.mjs, nó nhận --request-path như whisper.cpp v1.7.6. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-whisper-server-'));
vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp } }));

const { logArgs, newRequestPath, serverArgs, startWhisper, stopWhisper, whisperLogFile } = await import('../../electron/whisper');

const PIDS = path.join(tmp, 'pids');
const pids = () => { try { return readFileSync(PIDS, 'utf8').split('\n').filter(Boolean).map(Number); } catch { return []; } };
/** Gọi HTTP thẳng tới server (như trang web khác trên máy), trả mã HTTP hoặc 'down' nếu không kết nối được */
const call = (url: string, method = 'GET', body?: string) => new Promise<string>(resolve => {
  const req = request(url, { method, headers: body ? { 'Content-Type': 'multipart/form-data; boundary=x' } : {} }, res => { res.resume(); resolve(String(res.statusCode)); });
  req.on('error', () => resolve('down'));
  req.end(body);
});
const LOAD = '--x\r\nContent-Disposition: form-data; name="model"\r\n\r\n/etc/hosts\r\n--x--\r\n';

describe('serverArgs, newRequestPath', () => {
  it('nghe 127.0.0.1, mọi route có tiền tố --request-path', () => {
    const p = '/' + 'a'.repeat(32);
    const args = serverArgs('/m.bin', 17821, p);
    expect(args.slice(0, 8)).toEqual(['-m', '/m.bin', '--host', '127.0.0.1', '--port', '17821', '--request-path', p]);
    expect(serverArgs('/m.bin', 1, p, '/vad.bin').slice(-3)).toEqual(['--vad', '-vm', '/vad.bin']);
  });
  it('đường dẫn: / và 32 ký tự hex ngẫu nhiên, mỗi lần một giá trị', () => {
    const a = newRequestPath(), b = newRequestPath();
    expect(a).toMatch(/^\/[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });
  it('không chạy server với đường dẫn rỗng hay đoán được', () => {
    for (const p of ['', '/', '/abc', '/' + 'g'.repeat(32), 'a'.repeat(33)]) expect(() => serverArgs('/m.bin', 1, p), p).toThrow();
  });
  it('log che đường dẫn bí mật', () => {
    const p = newRequestPath();
    const line = logArgs(serverArgs('/m.bin', 1, p)).join(' ');
    expect(line).toContain('--request-path /<hidden>');
    expect(line).not.toContain(p);
  });
});

describe.runIf(process.platform !== 'win32')('startWhisper với whisper-server giả', () => {
  let endpoint = '';
  beforeAll(async () => {
    const fake = path.join(ROOT, 'tests/e2e/electron/fake-whisper-server.mjs');
    chmodSync(fake, 0o755);
    const bin = path.join(tmp, 'whisper-server');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
    writeFileSync(path.join(tmp, 'ggml-test.bin'), 'fake model');
    vi.stubEnv('CU_NOT_WHISPER_BIN', bin);
    vi.stubEnv('CU_NOT_WHISPER_MODEL', path.join(tmp, 'ggml-test.bin'));
    vi.stubEnv('FAKE_WHISPER_PIDS', PIDS);
    endpoint = await startWhisper();
    await vi.waitFor(async () => expect(await call(endpoint + '/')).toBe('200'), { timeout: 10_000, interval: 100 });
  }, 20_000);
  afterAll(async () => {
    await stopWhisper();
    for (const pid of pids()) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
    vi.unstubAllEnvs();
    rmSync(tmp, { recursive: true, force: true });
  });

  it('địa chỉ báo cho renderer có đường dẫn bí mật', () => {
    expect(endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/);
  });

  it('gọi thiếu đường dẫn bí mật (trang web khác): /, /inference, /load, /health đều 404, server vẫn chạy', async () => {
    const origin = new URL(endpoint).origin;
    expect(await call(origin + '/')).toBe('404');
    expect(await call(origin + '/health')).toBe('404');
    expect(await call(origin + '/inference', 'POST', LOAD)).toBe('404');
    expect(await call(origin + '/load', 'POST', LOAD)).toBe('404');
    expect(await call(origin + '/' + 'a'.repeat(32) + '/inference', 'POST', LOAD)).toBe('404');
    expect(await call(endpoint + '/')).toBe('200');
    expect(pids()).toHaveLength(1);
  });

  it('server thoát giữa chừng: chạy lại một lần với cùng cổng và cùng đường dẫn (renderer giữ địa chỉ cũ)', async () => {
    const [first] = pids();
    process.kill(first, 'SIGKILL');
    await vi.waitFor(() => expect(pids()).toHaveLength(2), { timeout: 10_000, interval: 100 });
    await vi.waitFor(async () => expect(await call(endpoint + '/')).toBe('200'), { timeout: 10_000, interval: 100 });
  }, 25_000);

  it('whisper-server.log không có đường dẫn bí mật', () => {
    const log = readFileSync(whisperLogFile(), 'utf8');
    expect(log).toContain('--request-path /<hidden>');
    expect(log).not.toContain(new URL(endpoint).pathname);
  });
});
