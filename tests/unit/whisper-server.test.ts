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
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-server-'));
vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp } }));
// Tắt server sau 400 ms rảnh thay cho 10 phút (#88); đọc một lần lúc nạp module
const IDLE = 400;
vi.stubEnv('TAWNY_WHISPER_IDLE_MS', String(IDLE));

// Cổng 17821 dùng chung cho cả máy: test khác (hay worktree khác) chạy cùng lúc giành mất cổng giữa lúc kiểm và lúc server mở,
// server giả thoát, warmWhisper trả false. File này luôn lấy một cổng trống bất kỳ; cách chọn cổng có test riêng ở whisper-port.
vi.mock('../../electron/whisper-port', async orig => {
  const m: any = await orig();
  return { ...m, choosePort: () => m.portFree(0) };
});
const { portFree } = await import('../../electron/whisper-port');
const { hideRequestPath, logArgs, newRequestPath, prepareWhisper, serverArgs, stopWhisper, useWhisper, warmWhisper, whisperLogFile, whisperRunning } = await import('../../electron/whisper');

const PIDS = path.join(tmp, 'pids');
/** Số lần spawn whisper-server: mỗi lần run() ghi dòng lệnh (đường dẫn bí mật đã che) vào whisper-server.log */
const spawns = () => { try { return readFileSync(whisperLogFile(), 'utf8').split('--request-path /<hidden>').length - 1; } catch { return 0; } };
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
  it('stdout/stderr của whisper-server vào log: thay đường dẫn bí mật bằng /<hidden>, kể cả khi bị cắt giữa hai lần đọc (#178)', async () => {
    const p = newRequestPath();
    const run = async (chunks: string[]) => {
      const t = hideRequestPath(p); const out: string[] = [];
      t.on('data', d => out.push(d.toString()));
      const done = new Promise(r => t.on('end', r));
      for (const c of chunks) t.write(c);
      t.end(); await done; return out.join('');
    };
    const text = `whisper server listening at http://127.0.0.1:1${p}\nReceived request: tawny.wav\nGET ${p}/inference\nkhông xuống dòng ${p}`;
    for (const at of [0, 30, text.indexOf(p) + 5, text.lastIndexOf(p) + 10]) {
      const got = await run([text.slice(0, at), text.slice(at)]);
      expect(got).not.toContain(p);
      expect(got).toBe(text.split(p).join('/<hidden>'));
    }
    // Từng byte một
    expect(await run([...text])).toBe(text.split(p).join('/<hidden>'));
    // Một dòng rất dài không có xuống dòng, đường dẫn nằm ở chỗ cắt 4096
    const long = 'x'.repeat(4090) + p + 'y'.repeat(5000);
    const parts: string[] = []; for (let i = 0; i < long.length; i += 1000) parts.push(long.slice(i, i + 1000));
    expect(await run(parts)).toBe(long.split(p).join('/<hidden>'));
  });
});

describe.runIf(process.platform !== 'win32')('prepareWhisper, useWhisper với whisper-server giả', () => {
  let endpoint = '';
  beforeAll(async () => {
    const fake = path.join(ROOT, 'tests/e2e/electron/fake-whisper-server.mjs');
    chmodSync(fake, 0o755);
    const bin = path.join(tmp, 'whisper-server');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
    writeFileSync(path.join(tmp, 'ggml-test.bin'), 'fake model');
    vi.stubEnv('TAWNY_WHISPER_BIN', bin);
    vi.stubEnv('TAWNY_WHISPER_MODEL', path.join(tmp, 'ggml-test.bin'));
    vi.stubEnv('FAKE_WHISPER_PIDS', PIDS);
    endpoint = await prepareWhisper();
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

  it('#88: mở app chỉ chọn cổng, chưa chạy whisper-server', async () => {
    expect(pids()).toEqual([]);
    expect(whisperRunning()).toBe(false);
    expect(await call(endpoint + '/')).toBe('down');
  });

  it('#88: cổng đã chọn được giữ khi server chưa chạy: app khác (Tawny thứ hai) thấy bận và chọn cổng khác', async () => {
    expect(await portFree(Number(new URL(endpoint).port))).toBe(0);
  });

  it('#88: request không phải của server đóng gói (Ollama, server tự chạy, cùng cổng khác đường dẫn) không chạy server', async () => {
    const origin = new URL(endpoint).origin;
    for (const u of ['http://127.0.0.1:11434/api/chat', origin + '/inference', endpoint + 'ff/inference', '']) expect(await useWhisper(u), u).toBeNull();
    expect(pids()).toEqual([]);
  });

  it('#88: request đầu tiên chạy server và chờ nó trả lời; hai request cùng lúc chỉ chạy một tiến trình', async () => {
    const [a, b] = await Promise.all([useWhisper(endpoint + '/inference'), useWhisper(endpoint + '/')]);
    expect(a?.ok).toBe(true); expect(b?.ok).toBe(true);
    expect(await call(endpoint + '/')).toBe('200');
    expect(pids()).toHaveLength(1);
    // Còn giữ: quá giờ rảnh vẫn không tắt
    await new Promise(r => setTimeout(r, IDLE * 2));
    a!.release(); a!.release();
    await new Promise(r => setTimeout(r, IDLE * 2));
    expect(whisperRunning()).toBe(true);
    b!.release();
  });

  it('gọi thiếu đường dẫn bí mật (trang web khác): /, /inference, /load, /health đều 404, server vẫn chạy', async () => {
    const hold = await useWhisper(endpoint + '/');
    const origin = new URL(endpoint).origin;
    expect(await call(origin + '/')).toBe('404');
    expect(await call(origin + '/health')).toBe('404');
    expect(await call(origin + '/inference', 'POST', LOAD)).toBe('404');
    expect(await call(origin + '/load', 'POST', LOAD)).toBe('404');
    expect(await call(origin + '/' + 'a'.repeat(32) + '/inference', 'POST', LOAD)).toBe('404');
    expect(await call(endpoint + '/')).toBe('200');
    hold!.release();
  });

  it('#88: rảnh quá giờ thì tiến trình thoát; request sau chạy lại trên cùng cổng và đường dẫn', async () => {
    const first = pids().at(-1)!;
    const spawned = spawns();
    await vi.waitFor(() => expect(whisperRunning()).toBe(false), { timeout: 5_000, interval: 50 });
    expect(() => process.kill(first, 0)).toThrow();
    expect(await call(endpoint + '/')).toBe('down');
    // Server tắt thì cổng lại được giữ
    expect(await portFree(Number(new URL(endpoint).port))).toBe(0);
    // Tắt có chủ ý: không tự chạy lại. Đếm số lần spawn trong log, không chỉ đọc trạng thái cuối: server chạy lại sẽ thua cổng
    // (holdPort đã giữ) rồi thoát, nên whisperRunning() vẫn false dù đã nạp model thêm một lần
    await new Promise(r => setTimeout(r, 300));
    expect(whisperRunning()).toBe(false);
    expect(spawns()).toBe(spawned);
    expect(await warmWhisper()).toBe(true);
    expect(pids().at(-1)).not.toBe(first);
    expect(await call(endpoint + '/')).toBe('200');
  }, 15_000);

  it('server thoát giữa chừng: chạy lại một lần với cùng cổng và cùng đường dẫn (renderer giữ địa chỉ cũ)', async () => {
    const hold = await useWhisper(endpoint + '/inference');
    const n = pids().length;
    process.kill(pids().at(-1)!, 'SIGKILL');
    await vi.waitFor(() => expect(pids()).toHaveLength(n + 1), { timeout: 10_000, interval: 100 });
    await vi.waitFor(async () => expect(await call(endpoint + '/')).toBe('200'), { timeout: 10_000, interval: 100 });
    hold!.release();
  }, 25_000);

  it('#88: mỗi lần chạy theo nhu cầu lại được tự chạy lại một lần (đếm lần chạy lại về 0)', async () => {
    // Lần chạy lại ở ca trước đã dùng hết lượt; tắt vì rảnh rồi chạy lại theo nhu cầu
    await vi.waitFor(() => expect(whisperRunning()).toBe(false), { timeout: 5_000, interval: 50 });
    const hold = await useWhisper(endpoint + '/inference');
    expect(hold?.ok).toBe(true);
    const n = pids().length;
    process.kill(pids().at(-1)!, 'SIGKILL');
    await vi.waitFor(() => expect(pids()).toHaveLength(n + 1), { timeout: 10_000, interval: 100 });
    await vi.waitFor(async () => expect(await call(endpoint + '/')).toBe('200'), { timeout: 10_000, interval: 100 });
    hold!.release();
  }, 25_000);

  it('whisper-server.log không có đường dẫn bí mật', () => {
    const log = readFileSync(whisperLogFile(), 'utf8');
    expect(log).toContain('--request-path /<hidden>');
    expect(log).not.toContain(new URL(endpoint).pathname);
    // Server giả in đường dẫn ra stdout và stderr (#178): log chỉ có bản đã che
    expect(log).toContain('request path: /<hidden>');
    expect(log).toContain('routes: /<hidden>/inference /<hidden>/load');
  });
});
