// @vitest-environment node
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/* #192: whisper.cpp v1.7.6 với --vad chết (SIGSEGV) khi request verbose_json đầu tiên của server vừa chạy không có tiếng.
   electron/whisper.ts gửi một request làm nóng (1 giây im lặng, vad=false, json) ngay khi server sẵn sàng, trước mọi request
   của renderer, cả khi server tự chạy lại sau khi thoát. Server giả (tests/e2e/electron/fake-whisper-server.mjs) với
   FAKE_WHISPER_CRASH_FRESH=1 chết như vậy ở request verbose_json đầu tiên của tiến trình. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-warm-'));
vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp } }));
vi.stubEnv('TAWNY_WHISPER_IDLE_MS', '60000');
vi.mock('../../electron/whisper-port', async orig => {
  const m: any = await orig();
  return { ...m, choosePort: () => m.portFree(0) };
});
const { prepareWhisper, restartWhisper, stopWhisper, useWhisper, warmWav, WARM_FIELDS, whisperLogFile } = await import('../../electron/whisper');

const PIDS = path.join(tmp, 'pids'); const CALLS = path.join(tmp, 'calls');
const pids = () => { try { return readFileSync(PIDS, 'utf8').split('\n').filter(Boolean).map(Number); } catch { return []; } };
/** Số lần spawn whisper-server (mỗi lần ghi dòng lệnh vào log) */
const spawns = () => { try { return readFileSync(whisperLogFile(), 'utf8').split('--request-path /<hidden>').length - 1; } catch { return 0; } };
const calls = () => { try { return readFileSync(CALLS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
/** Gửi một request lời thoại như renderer (verbose_json, VAD của server): status HTTP, hoặc 'down' khi server chết giữa chừng */
async function transcribe(endpoint: string): Promise<number | 'down'> {
  const held = await useWhisper(endpoint + '/inference');
  try {
    expect(held?.ok).toBe(true);
    const fd = new FormData(); fd.append('file', new Blob([warmWav()], { type: 'audio/wav' }), 'tawny.wav'); fd.append('response_format', 'verbose_json');
    return (await fetch(endpoint + '/inference', { method: 'POST', body: fd })).status;
  } catch { return 'down'; } finally { held?.release(); }
}

describe('warmWav, WARM_FIELDS', () => {
  it('1 giây im lặng, WAV 16 kHz mono 16-bit; tắt VAD, trả json (không dò ngôn ngữ)', () => {
    const w = Buffer.from(warmWav());
    expect(w.toString('latin1', 0, 4)).toBe('RIFF'); expect(w.toString('latin1', 8, 16)).toBe('WAVEfmt ');
    expect(w.readUInt32LE(24)).toBe(16000); expect(w.readUInt16LE(22)).toBe(1); expect(w.readUInt16LE(34)).toBe(16);
    expect(w.readUInt32LE(40)).toBe(32000); expect(w.length).toBe(44 + 32000);
    expect(w.subarray(44).every(b => b === 0)).toBe(true);
    expect(Object.fromEntries(WARM_FIELDS)).toMatchObject({ response_format: 'json', vad: 'false' });
  });
});

describe.runIf(process.platform !== 'win32')('whisper-server có --vad: làm nóng trước request đầu tiên', () => {
  let endpoint = '';
  beforeAll(async () => {
    const fake = path.join(ROOT, 'tests/e2e/electron/fake-whisper-server.mjs');
    chmodSync(fake, 0o755);
    const bin = path.join(tmp, 'whisper-server');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
    writeFileSync(path.join(tmp, 'ggml-test.bin'), 'fake model');
    writeFileSync(path.join(tmp, 'vad.bin'), 'fake vad');
    vi.stubEnv('TAWNY_WHISPER_BIN', bin);
    vi.stubEnv('TAWNY_WHISPER_MODEL', path.join(tmp, 'ggml-test.bin'));
    vi.stubEnv('TAWNY_WHISPER_VAD', path.join(tmp, 'vad.bin'));
    vi.stubEnv('FAKE_WHISPER_PIDS', PIDS);
    vi.stubEnv('FAKE_WHISPER_CALLS', CALLS);
    vi.stubEnv('FAKE_WHISPER_MS_PER_S', '1');
    vi.stubEnv('FAKE_WHISPER_CRASH_FRESH', '1');
    endpoint = await prepareWhisper();
  }, 20_000);
  afterAll(async () => {
    await stopWhisper();
    for (const pid of pids()) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
    vi.unstubAllEnvs();
    rmSync(tmp, { recursive: true, force: true });
  });

  it('request lời thoại đầu tiên của server mới không làm server chết; request làm nóng tới trước', async () => {
    expect(await transcribe(endpoint)).toBe(200);
    expect(pids()).toHaveLength(1);
    expect(calls().map(c => [c.file, c.format, c.vad])).toEqual([['tawny-warmup.wav', 'json', 'false'], ['tawny.wav', 'verbose_json', '']]);
    expect(readFileSync(whisperLogFile(), 'utf8')).toMatch(/whisper-server warm-up done in \d+ ms/);
  });

  it('server thoát giữa chừng: lượt tự chạy lại cũng làm nóng; request tới lúc server mới còn đang nạp model thì chờ', async () => {
    const n = calls().length; const spawned = spawns();
    // Server mới mở cổng sau 600 ms (nạp model): request tới trước đó phải chờ sẵn sàng và làm nóng, không gửi ngay
    vi.stubEnv('FAKE_WHISPER_LOAD_MS', '600');
    process.kill(pids().at(-1)!, 'SIGKILL');
    await vi.waitFor(() => expect(spawns()).toBe(spawned + 1), { timeout: 10_000, interval: 10 });
    expect(await transcribe(endpoint)).toBe(200);
    expect(calls().slice(n).map(c => c.file)).toEqual(['tawny-warmup.wav', 'tawny.wav']);
    vi.stubEnv('FAKE_WHISPER_LOAD_MS', '');
  }, 20_000);

  it('request làm nóng làm server chết một lần: request đang chờ nhận server của lượt tự chạy lại (đã làm nóng), không báo lỗi', async () => {
    await restartWhisper(path.join(tmp, 'ggml-test.bin'));
    const spawned = spawns(); const n = calls().length;
    vi.stubEnv('FAKE_WHISPER_CRASH_WARM_ONCE', path.join(tmp, 'crashed-once'));
    expect(await transcribe(endpoint)).toBe(200);
    expect(spawns()).toBe(spawned + 2);
    expect(calls().slice(n).map(c => c.file)).toEqual(['tawny-warmup.wav', 'tawny-warmup.wav', 'tawny.wav']);
    vi.stubEnv('FAKE_WHISPER_CRASH_WARM_ONCE', '');
  }, 30_000);

  it('chính request làm nóng làm server chết: tự chạy lại một lần; lần đó cũng chết thì báo không sẵn sàng, không treo', async () => {
    // Dừng có chủ ý (như đổi model): request sau chạy server theo nhu cầu, lượt tự chạy lại đếm lại từ 0
    await restartWhisper(path.join(tmp, 'ggml-test.bin'));
    const spawned = spawns();
    vi.stubEnv('FAKE_WHISPER_CRASH_WARM', '1');
    const held = await useWhisper(endpoint + '/inference');
    held?.release();
    expect(held?.ok).toBe(false);
    expect(spawns()).toBe(spawned + 2);
    // Hết lỗi: request sau chạy lại server, làm nóng rồi chép được
    vi.stubEnv('FAKE_WHISPER_CRASH_WARM', '');
    expect(await transcribe(endpoint)).toBe(200);
  }, 30_000);
});
