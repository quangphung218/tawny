import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recCfg } from '../../src/config/recording';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { TranscriptLine } from '../../src/data/types';
import type { DiarizeResult } from '../../src/platform/bridge';
import { proc, procEnd } from '../../src/processing';
import { renderSettings } from '../../src/screens/settings';
import { OTHER_NAME, OTHER_SPEAKER } from '../../src/transcript/channels';
import { assignSpeakers, diarizeNote, shouldDiarize } from '../../src/transcript/diarize';
import { aiCfg } from '../../src/config/ai';
import { whisperTranscribe } from '../../src/transcript/whisper';

/* Tách người nói trên máy: src/transcript/diarize.ts (gán spk, huỷ, lỗi) với bridge giả; electron/diarize.ts và
   electron/diarize-worker.ts với tiến trình con và sherpa-onnx giả, không chạy model thật. */

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), on: vi.fn() }, utilityProcess: { fork: vi.fn() }, app: { isPackaged: false, getAppPath: () => '/khong-co', getPath: () => tmpdir() } }));
// jsdom không có IndexedDB: kho file ghi âm trong bộ nhớ, cùng giao diện với AudioDB
const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); } },
}));
const { ipcMain } = await import('electron');
const { runDiarize, abortDiarize, setupDiarize, timeoutMs, DIARIZE_CONFIG } = await import('../../electron/diarize');
const { runJob } = await import('../../electron/diarize-worker');

const WAV = { wav: new Uint8Array([1, 2, 3]), seconds: 60 };
let result: Promise<DiarizeResult>;
const api = { run: vi.fn((_id: number, _wav: Uint8Array, _s: number) => result), abort: vi.fn() };
// Lời thoại sau c1: me / spk2 theo kênh, mốc là giây bắt đầu
const C1: TranscriptLine[] = [['me', 'Chào mọi người.', 0], [OTHER_SPEAKER, 'Chào anh.', 4], [OTHER_SPEAKER, 'Em là Lan.', 10], ['me', 'Bắt đầu nhé.', 20], [OTHER_SPEAKER, 'Em là Minh.', 30]];

function newNote() {
  const n: any = blankNote('Họp nhóm');
  n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: 40, createdAt: 0, channels: 'mic+system' };
  n.transcript = C1.map(l => [...l]); n.tsource = 'whisper-local'; n.speakers = { [OTHER_SPEAKER]: OTHER_NAME };
  state.notes.unshift(n); return n;
}

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null });
  recCfg().diarizeLocal = true;
  api.run.mockClear(); api.abort.mockClear();
  (window as any).cuNot = { platform: 'darwin', diarize: api };
});
afterEach(() => { delete (window as any).cuNot; vi.clearAllTimers(); vi.useRealTimers(); });

describe('assignSpeakers: chia lại đoạn của người bên kia theo chồng lấn', () => {
  it('đoạn spk2 nhận người nói chồng lấn nhiều nhất, người gặp trước là spk2, đoạn của Tôi giữ nguyên', () => {
    // Người 1 nói 4–15 s, người 0 nói 28–40 s; người 1 gặp trước nên thành spk2
    const out = assignSpeakers(C1, [[4, 15, 1], [28, 40, 0]], 40);
    expect(out.map(l => l[0])).toEqual(['me', 'spk2', 'spk2', 'me', 'spk3']);
    expect(out.map(l => l[1])).toEqual(C1.map(l => l[1]));
    expect(out[0]).toBe(C1[0]);
  });

  it('cộng mọi khúc của cùng người, chọn người có tổng chồng lấn lớn nhất', () => {
    // Đoạn 10–20 s: người 0 có 2 + 3 = 5 s, người 1 có 4 s
    const out = assignSpeakers(C1, [[4, 10, 0], [10, 12, 0], [12, 16, 1], [17, 20, 0], [30, 40, 1]], 40);
    expect(out.map(l => l[0])).toEqual(['me', 'spk2', 'spk2', 'me', 'spk3']);
  });

  it('không chồng lấn ai thì giữ spk2', () => {
    expect(assignSpeakers(C1, [[21, 25, 3]], 40).map(l => l[0])).toEqual(C1.map(l => l[0]));
  });
});

describe('diarizeNote', () => {
  it('mặc định tắt: không gọi bộ tách', async () => {
    recCfg().diarizeLocal = false; delete (state.settings.recording as any).diarizeLocal;
    const n = newNote();
    expect(recCfg().diarizeLocal).toBe(false);
    expect(shouldDiarize(n)).toBe(false);
    expect(await diarizeNote(n.id, async () => WAV)).toBe(false);
    expect(api.run).not.toHaveBeenCalled();
  });

  it('file chỉ micro thì không chạy', async () => {
    const n = newNote(); delete n.audio.channels;
    expect(await diarizeNote(n.id, async () => WAV)).toBe(false);
    expect(api.run).not.toHaveBeenCalled();
  });

  it('hiện bước Đang tách người nói, chia lại lời thoại và đặt tên Người bên kia 1, 2', async () => {
    const n = newNote();
    let resolve!: (r: DiarizeResult) => void; result = new Promise(r => { resolve = r; });
    const done = diarizeNote(n.id, async () => WAV);
    await vi.waitFor(() => expect(api.run).toHaveBeenCalled());
    expect(proc.stage).toBe('Đang tách người nói');
    expect(document.querySelector('[data-action="proc-cancel"]')).not.toBeNull();
    expect(api.run.mock.calls[0].slice(1)).toEqual([WAV.wav, 60]);
    resolve({ ok: true, segments: [[4, 15, 1], [28, 40, 0]] });
    expect(await done).toBe(true);
    expect(n.transcript.map((l: TranscriptLine) => l[0])).toEqual(['me', 'spk2', 'spk2', 'me', 'spk3']);
    expect(n.speakers).toEqual({ spk2: 'Người bên kia 1', spk3: 'Người bên kia 2' });
    expect(proc.noteId).toBeNull();
    expect(toasts().join(' ')).toContain('Đã tách 2 người bên kia.');
  });

  it('tên người dùng đã đặt cho spk2 thì giữ', async () => {
    const n = newNote(); n.speakers.spk2 = 'Chị Hà';
    result = Promise.resolve({ ok: true, segments: [[4, 15, 1], [28, 40, 0]] });
    expect(await diarizeNote(n.id, async () => WAV)).toBe(true);
    expect(n.speakers).toEqual({ spk2: 'Chị Hà', spk3: 'Người bên kia 2' });
  });

  it('Huỷ trên thanh xử lý: báo main dừng, giữ kết quả theo kênh', async () => {
    const n = newNote();
    let resolve!: (r: DiarizeResult) => void; result = new Promise(r => { resolve = r; });
    const done = diarizeNote(n.id, async () => WAV);
    await vi.waitFor(() => expect(api.run).toHaveBeenCalled());
    // Như nút Huỷ (events/click.ts, proc-cancel)
    proc.ctrl.abort(); procEnd();
    expect(api.abort).toHaveBeenCalledWith(api.run.mock.calls[0][0]);
    resolve({ ok: false, kind: 'cancel' });
    expect(await done).toBe(false);
    expect(n.transcript).toEqual(C1);
    expect(proc.noteId).toBeNull();
    expect(toasts().join(' ')).toContain('Đã huỷ tách người nói.');
  });

  it.each([
    ['error', 'Không tách được người nói.'],
    ['missing', 'Bản Cú Nốt này chưa có bộ tách người nói.'],
    ['timeout', 'Tách người nói chạy quá lâu nên đã dừng.'],
  ] as const)('lỗi %s: giữ kết quả theo kênh và báo lý do', async (kind, msg) => {
    const n = newNote();
    result = Promise.resolve({ ok: false, kind });
    expect(await diarizeNote(n.id, async () => WAV)).toBe(false);
    expect(n.transcript).toEqual(C1);
    expect(n.speakers).toEqual({ [OTHER_SPEAKER]: OTHER_NAME });
    expect(proc.noteId).toBeNull();
    expect(toasts().join(' ')).toContain(msg);
  });

  it('không đọc được kênh máy: giữ kết quả theo kênh, không gọi bộ tách', async () => {
    const n = newNote();
    expect(await diarizeNote(n.id, async () => { throw new Error('mono'); })).toBe(false);
    expect(api.run).not.toHaveBeenCalled();
    expect(n.transcript).toEqual(C1);
    expect(toasts().join(' ')).toContain('Không tách được người nói.');
  });

  it('chỉ một người bên kia thì không đổi lời thoại', async () => {
    const n = newNote();
    result = Promise.resolve({ ok: true, segments: [[0, 40, 0]] });
    expect(await diarizeNote(n.id, async () => WAV)).toBe(false);
    expect(n.transcript).toEqual(C1);
  });
});

describe('whisper.cpp rồi tách người nói, Chỉ giữ lời thoại (drop)', () => {
  // File 4 giây, 16 kHz, 2 kênh: micro to ở 0–2 s, máy to ở 2–4 s
  const RATE = 16000, LEN = 4 * RATE;
  const mic = Float32Array.from({ length: LEN }, (_, i) => (i < 2 * RATE ? 0.5 : 0));
  const sys = Float32Array.from({ length: LEN }, (_, i) => (i < 2 * RATE ? 0 : 0.25));
  const SEGS = [{ start: 0, end: 2, text: 'Chào mọi người.' }, { start: 2, end: 3, text: 'Em là Lan.' }, { start: 3, end: 4, text: 'Em là Minh.' }];
  let decodes = 0;

  beforeEach(() => {
    db.clear(); decodes = 0;
    aiCfg().stt.provider = 'local-stt';
    class AC {
      constructor(public o?: { sampleRate?: number }) {}
      decodeAudioData() { decodes++; return Promise.resolve({ sampleRate: RATE, numberOfChannels: 2, length: LEN, duration: 4, getChannelData: (c: number) => (c ? sys : mic) }); }
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal('AudioContext', AC);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/inference') ? new Response(JSON.stringify({ segments: SEGS, language: 'vi' }), { status: 200 }) : new Response('', { status: 404 })));
  });

  function recorded() {
    const n: any = blankNote('Họp nhóm');
    n.audio = { id: 'a-2', mime: 'audio/webm', size: 10, duration: 4, createdAt: 0, channels: 'mic+system' };
    n.tsource = 'whisper-pending'; state.notes.unshift(n); db.set('a-2', new Blob(['x']));
    return n;
  }

  it('tách chạy trên kênh máy lấy từ lần giải mã cho whisper, xong rồi mới xoá file', async () => {
    const n = recorded();
    let resolve!: (r: DiarizeResult) => void; result = new Promise(r => { resolve = r; });
    const done = whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    await vi.waitFor(() => expect(api.run).toHaveBeenCalled());
    // Đang tách: file vẫn còn
    expect(n.audio).toBeTruthy();
    expect(db.has('a-2')).toBe(true);
    const [, wav, seconds] = api.run.mock.calls[0];
    expect(seconds).toBe(4);
    const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(wav.byteLength).toBe(44 + LEN * 2);
    expect([v.getInt16(44, true), v.getInt16(44 + (3 * RATE) * 2, true)]).toEqual([0, Math.trunc(0.25 * 0x7fff)]);
    expect(decodes).toBe(1);
    resolve({ ok: true, segments: [[2, 3, 0], [3, 4, 1]] });
    await done;
    expect(n.transcript.map((l: TranscriptLine) => l[0])).toEqual(['me', 'spk2', 'spk3']);
    expect(n.audio).toBeUndefined();
    await vi.waitFor(() => expect(db.has('a-2')).toBe(false));
    expect(JSON.parse(mem.get('hat-ghi-chu-proto-v1')!).notes.find((x: any) => x.id === n.id).audio).toBeUndefined();
  });

  it('tách lỗi: vẫn xoá file như đã chọn, giữ Tôi / Người bên kia và báo lý do', async () => {
    const n = recorded();
    result = Promise.resolve({ ok: false, kind: 'error' });
    await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    expect(api.run).toHaveBeenCalled();
    expect(n.transcript.map((l: TranscriptLine) => l[0])).toEqual(['me', OTHER_SPEAKER, OTHER_SPEAKER]);
    expect(n.audio).toBeUndefined();
    await vi.waitFor(() => expect(db.has('a-2')).toBe(false));
    expect(toasts().join(' ')).toContain('Không tách được người nói.');
  });

  it('Tách người nói tắt: không lấy kênh máy, vẫn xoá file', async () => {
    recCfg().diarizeLocal = false;
    const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    expect(api.run).not.toHaveBeenCalled();
    expect(n.audio).toBeUndefined();
  });
});

describe('Cài đặt: Tách người nói', () => {
  it('bản desktop có công tắc tại chỗ, mặc định tắt', () => {
    delete (state.settings.recording as any).diarizeLocal;
    const box = document.createElement('div'); box.innerHTML = renderSettings();
    const sw = box.querySelector<HTMLInputElement>('input[data-key="recording.diarizeLocal"]')!;
    expect(sw).not.toBeNull();
    expect(sw.dataset.action).toBe('setting-toggle');
    expect(sw.checked).toBe(false);
    expect(sw.closest('label')!.textContent).toContain('Chạy trên máy sau khi ghi, tốn thêm vài phút với cuộc họp dài');
  });

  it('bản web không có công tắc', () => {
    delete (window as any).cuNot;
    const box = document.createElement('div'); box.innerHTML = renderSettings();
    expect(box.querySelector('input[data-key="recording.diarizeLocal"]')).toBeNull();
  });
});

/* ---------- Tiến trình chính và worker ---------- */
class FakeWorker extends EventEmitter {
  job: any = null; killed = false;
  postMessage(m: any) { this.job = m; }
  kill() { this.killed = true; return true; }
}
const MODELS = { segmentation: '/m/seg.onnx', embedding: '/m/emb.onnx' };

describe('runDiarize (electron/diarize.ts)', () => {
  let dir: string;
  beforeEach(() => { vi.useRealTimers(); dir = mkdtempSync(path.join(tmpdir(), 'cunot-diarize-test-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('ghi WAV ra file tạm, gửi cấu hình cho worker, trả đoạn rồi xoá file và kết thúc worker', async () => {
    const w = new FakeWorker();
    const p = runDiarize('1:1', WAV.wav, 60, { models: MODELS, fork: () => w, dir });
    expect(w.job).toMatchObject({ ...MODELS, threshold: 0.5, minOn: 0.3, minOff: 0.5 });
    expect(existsSync(w.job.wav)).toBe(true);
    w.emit('message', { ok: true, segments: [[0, 2, 0]], rss: 1, maxRss: 2, seconds: 60 });
    expect(await p).toEqual({ ok: true, segments: [[0, 2, 0]] });
    expect(w.killed).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('huỷ: kết thúc worker, xoá file tạm', async () => {
    const w = new FakeWorker();
    const p = runDiarize('1:2', WAV.wav, 60, { models: MODELS, fork: () => w, dir });
    abortDiarize('1:2');
    expect(await p).toEqual({ ok: false, kind: 'cancel' });
    expect(w.killed).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('cu-not:diarize-abort chỉ nhận từ trang của app', async () => {
    setupDiarize(url => url.startsWith('app://'));
    const onAbort = vi.mocked(ipcMain.on).mock.calls.find(c => c[0] === 'cu-not:diarize-abort')![1] as (e: any, id: number) => void;
    const w = new FakeWorker();
    const p = runDiarize('7:9', WAV.wav, 60, { models: MODELS, fork: () => w, dir });
    onAbort({ sender: { id: 7 }, senderFrame: { url: 'https://la.example/' } }, 9);
    onAbort({ sender: { id: 7 }, senderFrame: null }, 9);
    expect(w.killed).toBe(false);
    onAbort({ sender: { id: 7 }, senderFrame: { url: 'app://cu-not/index.html' } }, 9);
    expect(await p).toEqual({ ok: false, kind: 'cancel' });
    expect(w.killed).toBe(true);
  });

  it('quá giờ theo độ dài audio', async () => {
    vi.useFakeTimers();
    const w = new FakeWorker();
    const p = runDiarize('1:3', WAV.wav, 600, { models: MODELS, fork: () => w, dir });
    vi.advanceTimersByTime(timeoutMs(600) - 1);
    w.emit('noop');
    vi.advanceTimersByTime(1);
    expect(await p).toEqual({ ok: false, kind: 'timeout' });
    expect(w.killed).toBe(true);
    expect(timeoutMs(600)).toBe(120_000 + 300_000);
  });

  it('worker chết giữa chừng hoặc báo lỗi thì error; thiếu model thì missing', async () => {
    const w = new FakeWorker();
    const p = runDiarize('1:4', WAV.wav, 60, { models: MODELS, fork: () => w, dir });
    w.emit('exit', 1);
    expect(await p).toEqual({ ok: false, kind: 'error' });
    expect(await runDiarize('1:5', WAV.wav, 60, { models: null, dir })).toEqual({ ok: false, kind: 'missing' });
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('runJob (electron/diarize-worker.ts)', () => {
  const job = { wav: '/tmp/x.wav', ...MODELS, ...DIARIZE_CONFIG };
  it('cấu hình OfflineSpeakerDiarization và đổi kết quả thành [start, end, speaker]', () => {
    let config: any = null;
    const sherpa = {
      OfflineSpeakerDiarization: class { sampleRate = 16000; constructor(c: unknown) { config = c; } process() { return [{ start: 0.5, end: 3, speaker: 1 }]; } },
      readWave: () => ({ samples: new Float32Array(32000), sampleRate: 16000 }),
    };
    const r = runJob(job, () => sherpa);
    expect(r).toMatchObject({ ok: true, segments: [[0.5, 3, 1]], seconds: 2 });
    expect(r.ok && r.maxRss).toBeGreaterThan(0);
    expect(config).toMatchObject({ segmentation: { pyannote: { model: MODELS.segmentation } }, embedding: { model: MODELS.embedding }, clustering: { numClusters: -1, threshold: 0.5 }, minDurationOn: 0.3, minDurationOff: 0.5 });
  });

  it('không nạp được sherpa-onnx-node thì missing', () => {
    expect(runJob(job, () => { throw new Error('Cannot find module'); })).toMatchObject({ ok: false, kind: 'missing' });
  });
});
