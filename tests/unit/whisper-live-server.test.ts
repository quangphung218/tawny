// @vitest-environment node
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/* #330: whisper-server thứ hai (electron/whisper-live.ts) chạy model nhỏ đã tải cho lời thoại trực tiếp. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-live-'));
const ipc = vi.hoisted(() => new Map<string, (e: any, ...a: any[]) => any>());
vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp }, BrowserWindow: { getAllWindows: () => [] }, dialog: {}, ipcMain: { handle(ch: string, f: any) { ipc.set(ch, f); } }, net: {} }));
vi.stubEnv('TAWNY_WHISPER_IDLE_MS', '700');
vi.mock('../../electron/whisper-port', async orig => { const m: any = await orig(); return { ...m, choosePort: () => m.portFree(0) }; });
const main = await import('../../electron/whisper');
const live = await import('../../electron/whisper-live');
const dl = await import('../../electron/whisper-download');

const PIDS = path.join(tmp, 'pids'); const MODELS = path.join(tmp, 'models.log'); const CALLS = path.join(tmp, 'calls');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const DIR = path.join(tmp, 'models', 'whisper'); const SMALL = path.join(DIR, 'ggml-small.bin'); const BIG = path.join(DIR, 'ggml-big.bin');

describe.runIf(process.platform !== 'win32')('server model nhanh', () => {
  beforeAll(async () => {
    const fake = path.join(ROOT, 'tests/e2e/electron/fake-whisper-server.mjs'); chmodSync(fake, 0o755);
    const bin = path.join(tmp, 'whisper-server'); writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
    mkdirSync(DIR, { recursive: true }); writeFileSync(BIG, 'x'.repeat(500)); writeFileSync(path.join(tmp, 'vad.bin'), 'vad');
    const row = (id: string, more = {}) => ({ id, file: `ggml-${id}.bin`, sizeMB: 1, quality: 3, speed: 3, sha256: '0'.repeat(64), url: 'http://127.0.0.1/x', ...more });
    writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([row('small', { recommended: true }), row('big')]));
    for (const [k, v] of Object.entries({ TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_VAD: path.join(tmp, 'vad.bin'), TAWNY_WHISPER_CATALOG: path.join(tmp, 'catalog.json'), FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_MODELS: MODELS, FAKE_WHISPER_CALLS: CALLS, FAKE_WHISPER_MS_PER_S: '1' })) vi.stubEnv(k, v);
    writeFileSync(path.join(tmp, 'whisper-model.json'), JSON.stringify({ file: 'ggml-big.bin' }));
    await main.prepareWhisper();
  }, 20_000);
  beforeEach(() => { writeFileSync(SMALL, 'small'); });
  afterAll(async () => {
    await main.stopWhisper(); await live.stopLiveWhisper();
    for (const pid of lines(PIDS).map(Number)) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
    vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true });
  });
  const stopped = () => vi.waitFor(() => expect(live.liveWhisperRunning()).toBe(false), { timeout: 8000, interval: 20 });

  it('chọn model nên dùng đã tải khi nó nhỏ hơn model đang chọn; chưa tải thì không có', async () => {
    expect(main.whisperModelPath()).toBe(BIG); expect(await dl.liveModel()).toBe(SMALL);
    writeFileSync(SMALL, 'x'.repeat(900)); expect(await dl.liveModel()).toBe('');
    rmSync(SMALL); expect(await dl.liveModel()).toBe(''); expect(await live.startLiveWhisper('')).toBe('');
  });
  it('chạy đúng model, làm nóng trước, giữ khi có request, tự tắt khi rảnh; địa chỉ cũ bị từ chối', async () => {
    const [a, b] = await Promise.all([live.startLiveWhisper(SMALL), live.startLiveWhisper(SMALL)]);
    expect(a).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/.{16,}/); expect(b).toBe(a); expect(lines(MODELS)).toEqual([SMALL]);
    expect(lines(CALLS).map(l => JSON.parse(l).file)).toEqual(['tawny-warmup.wav']);
    expect(await live.useLiveWhisper('http://127.0.0.1:1/other/inference')).toBeNull();
    const held = await live.useLiveWhisper(a + '/inference'); expect(held!.ok).toBe(true);
    await new Promise(r => setTimeout(r, 1000)); expect(live.liveWhisperRunning()).toBe(true); held!.release();
    await stopped(); await expect(live.useLiveWhisper(a + '/inference')).rejects.toThrow('stopped');
    const c = await live.startLiveWhisper(SMALL); expect(c).not.toBe(a); expect((await fetch(c + '/')).status).toBe(200);
  }, 20_000);
  it('xoá model nhỏ giữa lúc ghi: server nhanh dừng trước, request sau bị từ chối để gửi lại tới server chính', async () => {
    const url = await live.startLiveWhisper(SMALL); expect(url).toBeTruthy();
    await live.releaseLiveModel(BIG); expect(live.liveWhisperRunning()).toBe(true);
    await live.releaseLiveModel(SMALL); expect(live.liveWhisperRunning()).toBe(false); expect(dl.removeModel('small')).toBe('ok');
    await expect(live.useLiveWhisper(url + '/inference')).rejects.toThrow('stopped'); expect(await dl.liveModel()).toBe('');
  }, 20_000);
  it('nút Xoá model trong Cài đặt: dừng server nhanh trước rồi mới xoá file', async () => {
    dl.setupWhisperModels(() => true); expect(await live.startLiveWhisper(SMALL)).toBeTruthy(); const pid = Number(lines(PIDS).at(-1));
    const r = await ipc.get('tawny:wmodels-remove')!({ senderFrame: { url: 'x' }, sender: {} }, 'small');
    expect(r.result).toBe('ok'); expect(live.liveWhisperRunning()).toBe(false); expect(alive(pid)).toBe(false);
  }, 20_000);
  it('file model hỏng, server không chạy được: trả rỗng', async () => {
    expect(await live.startLiveWhisper(path.join(DIR, 'khong-co.bin'))).toBe('');
  }, 20_000);
  it('thoát app: dừng hẳn, không chạy lại', async () => {
    expect(await live.startLiveWhisper(SMALL)).toBeTruthy(); const pid = Number(lines(PIDS).at(-1));
    await live.stopLiveWhisper(); expect(alive(pid)).toBe(false); expect(await live.startLiveWhisper(SMALL)).toBe('');
  }, 20_000);
});
