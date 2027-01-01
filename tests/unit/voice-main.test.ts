// @vitest-environment node
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiarizeReply } from '../../electron/diarize-worker';

/* Nhận giọng ở tiến trình chính (#154): electron/voices.ts và electron/diarize.ts qua đúng handler IPC, với bộ tách và voice-embed giả
   (tests/e2e/electron/fake-voices.mjs) chạy thành tiến trình con thật. Kiểm thứ tới renderer và log không có embedding. */
const dirs = vi.hoisted(() => ({ user: '' }));
const handlers = vi.hoisted(() => new Map<string, (...a: any[]) => any>());
vi.mock('electron', () => ({ ipcMain: { handle: (c: string, f: any) => { handlers.set(c, f); }, on: vi.fn() }, app: { isPackaged: false, getAppPath: () => '/khong-co', getPath: () => dirs.user, on: vi.fn() } }));
const { runDiarize, setupDiarize, abortDiarize, AFTER_MS } = await import('../../electron/diarize');
const { eraseVoices, hearSpeakers, setupVoices } = await import('../../electron/voices');
const { wipeUserData } = await import('../../electron/wipe');

const WAV = new Uint8Array([1, 2, 3]); const PAGE = { sender: { id: 7 }, senderFrame: { url: 'app://tawny/index.html' } };
// diarize.ts nhớ đường dẫn log cho cả tiến trình: một userData cho cả file test
dirs.user = mkdtempSync(path.join(tmpdir(), 'tawny-voice-user-')); afterAll(() => { rmSync(dirs.user, { recursive: true, force: true }); });
let root: string; const cfg = (c: object) => writeFileSync(path.join(root, 'voices-cfg.json'), JSON.stringify(c));
const ipc = (op: string, ...a: unknown[]) => handlers.get('tawny:voices')!(PAGE, op, ...a);
const split = (id: number) => handlers.get('tawny:diarize')!(PAGE, id, WAV, 60);
const file = () => path.join(dirs.user, 'voices.json');
const log = () => readFileSync(path.join(dirs.user, 'logs', 'diarize.log'), 'utf8');
const FIRST = { segments: [[0, 20, 0], [21, 40, 1]], voices: { 0: 3, 1: 5 } };

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'tawny-voice-main-')); const bin = path.join(root, 'bin'); mkdirSync(bin); mkdirSync(path.join(dirs.user, 'logs'), { recursive: true }); writeFileSync(path.join(dirs.user, 'logs', 'diarize.log'), '');
  for (const name of ['sherpa-onnx-offline-speaker-diarization', 'voice-embed']) { copyFileSync('tests/e2e/electron/fake-voices.mjs', path.join(bin, `${name}.mjs`)); writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "$0.mjs" "$@"\n`); chmodSync(path.join(bin, name), 0o755); }
  for (const m of ['pyannote-segmentation-3-0.onnx', '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx']) writeFileSync(path.join(root, m), 'x');
  vi.stubEnv('TAWNY_DIARIZE_DIR', root); vi.stubEnv('FAKE_VOICES', path.join(root, 'voices-cfg.json')); cfg(FIRST);
  handlers.clear(); setupVoices(u => u.startsWith('app://')); setupDiarize(u => u.startsWith('app://'), hearSpeakers);
});
afterEach(async () => { await eraseVoices(); vi.unstubAllEnvs(); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });

describe.skipIf(process.platform === 'win32')('IPC tawny:voices', () => {
  it('đặt tên ở cuộc họp đầu, cuộc họp sau điền đúng hai tên; kết quả gửi renderer và log không có embedding hay tên', async () => {
    const replies: unknown[] = [await ipc('enable', true), await split(1), await ipc('bind', 1, 'n1', { spk2: 0, spk3: 1 }, []), await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }])];
    cfg({ segments: [[0, 15, 0], [16, 30, 1], [31, 45, 2]], voices: { 0: 5, 1: 9, 2: 3 } });
    replies.push(await split(2), await ipc('bind', 2, 'n2', { spk2: 0, spk3: 1, spk4: 2 }, ['Me']), await ipc('state'));
    expect(replies[5]).toEqual({ names: { spk2: 'Hùng', spk4: 'Lan' }, kept: [] }); expect(replies[1]).toEqual({ ok: true, segments: FIRST.segments });
    const vectors = JSON.parse(readFileSync(file(), 'utf8')).profiles.flatMap((p: any) => p.samples.map((x: any) => x.embedding as number[])); expect(vectors[0]).toHaveLength(16);
    const out = JSON.stringify(replies); expect(out).not.toMatch(/embedding|samples/); for (const v of vectors) expect(out + log()).not.toContain(String(v[0]));
    expect(log()).toContain('voices: 3 of 3 speakers heard'); expect(log()).not.toMatch(/Lan|Hùng/); expect(readdirSync(path.join(dirs.user, 'tmp'))).toEqual([]);
  });
  it('đang tắt: không chạy voice-embed, không tạo file', async () => {
    cfg({ ...FIRST, embed: 'hang' }); expect(await split(1)).toEqual({ ok: true, segments: FIRST.segments }); expect(await ipc('bind', 1, 'n1', { spk2: 0 }, [])).toBeNull(); expect(existsSync(file())).toBe(false);
  });
  it('voice-embed lỗi: tách người nói vẫn có kết quả', async () => {
    await ipc('enable', true); cfg({ ...FIRST, embed: 'fail' }); expect(await split(1)).toEqual({ ok: true, segments: FIRST.segments }); expect(await ipc('bind', 1, 'n1', { spk2: 0 }, [])).toEqual({ names: {}, kept: [] }); expect(log()).toContain('voices: exited with code 1');
  });
  it('nghe lại từ file ghi âm theo giờ của từng dòng', async () => {
    await ipc('enable', true); expect(await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan' }])).toEqual({ need: ['spk2'] });
    expect(await ipc('listen', 'n1', WAV, 60, { spk3: [[0, 12]] })).toBe(false); expect(log()).toBe(''); // không ai cần nghe thì không chạy tiến trình
    expect(await ipc('listen', 'n1', WAV, 60, { spk2: [[0, 12]], spk3: [[13, 30]] })).toBe(true); expect(log()).toContain('voices: 1 of 1 speakers heard'); expect(await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan', heard: true }])).toEqual({ need: [] });
    expect((await ipc('state')).profiles).toMatchObject([{ name: 'Lan', count: 1 }]); expect(readdirSync(path.join(dirs.user, 'tmp'))).toEqual([]);
  });
  it('lượt tách đi qua IPC: đặt tên, tách lại, chỉ tên đã xác nhận ở đúng lượt mới được giữ', async () => {
    const WHO = { spk2: 0, spk3: 1 }; await ipc('enable', true); await split(1); await ipc('bind', 1, 'n1', WHO, [], 'a.1', {});
    expect(await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }], 'a.1')).toEqual({ need: [] });
    await split(2); expect(await ipc('bind', 2, 'n1', WHO, [], 'a.2', { spk2: 'a.1', spk3: 'a.' })).toEqual({ names: { spk3: 'Hùng' }, kept: ['spk2'] });
  });
  it('nghe lại một người đang là gợi ý: keep giữ mẫu trong hồ sơ, không có keep thì bỏ', async () => {
    const names = async () => (await ipc('state')).profiles.map((p: any) => p.name);
    await ipc('enable', true); await split(1); await ipc('bind', 1, 'n1', { spk2: 0 }, [], 'a.1', {}); await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan' }], 'a.1');
    await ipc('set', 'n1', [{ id: 'spk2', redo: true, keep: true, name: null }], 'a.1'); expect(await names()).toEqual(['Lan']);
    await ipc('set', 'n1', [{ id: 'spk2', redo: true, name: null }], 'a.1'); expect(await names()).toEqual([]);
  });
  it('nghe lại từ file ghi âm: mẫu chỉ vào đúng lượt đã hỏi', async () => {
    await ipc('enable', true); expect(await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan' }], 'a.1')).toEqual({ need: ['spk2'] });
    expect(await ipc('listen', 'n1', WAV, 60, { spk2: [[0, 12]] }, 'a.2')).toBe(false);
    expect(await ipc('listen', 'n1', WAV, 60, { spk2: [[0, 12]] }, 'a.1')).toBe(true); await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan', heard: true }], 'a.1');
    expect((await ipc('state')).profiles).toMatchObject([{ name: 'Lan', count: 1 }]);
  });
  it('trang lạ và lệnh lạ bị từ chối; đầu vào sai dạng không làm hỏng file', async () => {
    expect(() => handlers.get('tawny:voices')!({ sender: { id: 1 }, senderFrame: { url: 'https://la.example/' } }, 'state')).toThrow('Not allowed'); expect(() => ipc('constructor')).toThrow('Unknown operation');
    await ipc('enable', true); await ipc('set', 'n1', 'x'); await ipc('set', 5, [{ id: 'a', name: 'b' }]); await ipc('bind', 1, 'n1', null, null); await ipc('remove', {}); expect(await ipc('listen', 'n1', 'x', 1, {})).toBe(false);
    expect(await ipc('state')).toEqual({ on: true, broken: false, profiles: [] });
  });
  it('Xoá toàn bộ lúc đang nghe giọng: dừng việc, xoá file, không ghi lại', async () => {
    await ipc('enable', true); cfg({ ...FIRST, embed: 'hang' }); const job = split(1); await vi.waitFor(() => expect(log()).toContain('done:'), 15_000);
    await wipeUserData({ stopJobs: () => abortDiarize('7:1'), clearStorageData: async () => {}, clearCache: async () => {}, wipeVoices: eraseVoices, userData: dirs.user });
    expect(await job).toEqual({ ok: false, kind: 'cancel' }); await ipc('bind', 1, 'n1', { spk2: 0 }, []); await ipc('set', 'n1', [{ id: 'spk2', name: 'Lan' }]); expect(existsSync(file())).toBe(false);
  });
});

describe('việc chạy sau khi tách (runDiarize after)', () => {
  const SEG: [number, number, number][] = [[0, 9, 0]]; const D = { bin: '/b', segmentation: '/s', embedding: '/e' };
  const start = () => ({ done: Promise.resolve<DiarizeReply>({ ok: true, segments: SEG, rss: 0, maxRss: 0, seconds: 9 }), kill() {} });
  it('quá hạn: dừng việc sau, vẫn trả kết quả tách, xoá file tạm', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); let killed = 0; let wav = '';
    const p = runDiarize('1:1', WAV, 9, { diarizer: D, start, after: async (_k, f) => { wav = f; return { done: new Promise(() => {}), kill: () => { killed++; } }; } });
    await vi.waitFor(() => expect(wav).not.toBe('')); expect(existsSync(wav)).toBe(true); await vi.advanceTimersByTimeAsync(AFTER_MS + 1);
    expect(await p).toEqual({ ok: true, segments: SEG }); expect(killed).toBe(1); expect(existsSync(wav)).toBe(false);
  });
  it('việc sau ném lỗi: vẫn trả kết quả tách', async () => { expect(await runDiarize('1:2', WAV, 9, { diarizer: D, start, after: async () => { throw new Error('x'); } })).toEqual({ ok: true, segments: SEG }); });
  it('huỷ trong lúc chờ: việc sau không được để chạy tiếp', async () => {
    let go!: (r: any) => void; let killed = 0; const p = runDiarize('1:3', WAV, 9, { diarizer: D, start, after: () => new Promise(r => { go = r; }) });
    await vi.waitFor(() => expect(go).toBeTruthy()); abortDiarize('1:3'); expect(await p).toEqual({ ok: false, kind: 'cancel' }); go({ done: new Promise(() => {}), kill: () => { killed++; } }); await vi.waitFor(() => expect(killed).toBe(1));
  });
});

it('không xoá được voices.json: các bước xoá khác vẫn chạy, rồi mới báo lỗi', async () => {
  const done: string[] = []; await expect(wipeUserData({ stopJobs() {}, wipeVoices: async () => { throw new Error('EPERM'); }, clearStorageData: async () => { done.push('storage'); }, clearCache: async () => { done.push('cache'); }, userData: dirs.user })).rejects.toThrow('EPERM'); expect(done).toEqual(['storage', 'cache']);
});
