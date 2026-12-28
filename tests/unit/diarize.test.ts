import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recCfg } from '../../src/config/recording';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { putInTrash } from '../../src/data/trash';
import type { TranscriptLine } from '../../src/data/types';
import type { DiarizeResult } from '../../src/platform/bridge';
import type { DiarizeJob, DiarizeReply } from '../../electron/diarize-worker';
import { proc, procEnd } from '../../src/processing';
import { renderSettings } from '../../src/screens/settings';
import { OTHER_NAME, OTHER_SPEAKER } from '../../src/transcript/channels';
import { assignSpeakers, diarizeNote, shouldDiarize } from '../../src/transcript/diarize';
import { aiCfg } from '../../src/config/ai';
import { whisperTranscribe } from '../../src/transcript/whisper';

/* Tách người nói trên máy: src/transcript/diarize.ts (gán spk, huỷ, lỗi) với bridge giả; electron/diarize.ts và
   electron/diarize-worker.ts với tiến trình con giả thay binary sherpa-onnx, không chạy model thật. */

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), on: vi.fn() }, app: { isPackaged: false, getAppPath: () => '/khong-co', getPath: () => tmpdir(), on: vi.fn() } }));
// jsdom không có IndexedDB: kho file ghi âm trong bộ nhớ, cùng giao diện với AudioDB
const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); } },
}));
const { app, ipcMain } = await import('electron');
const { runDiarize, abortDiarize, setupDiarize, sweepTempAudio, tempDir, timeoutMs, findDiarizer, BINARY, DIARIZE_CONFIG, EMBEDDING_FILE, SEGMENTATION_FILE } = await import('../../electron/diarize');
const { diarizeArgs, parseDuration, parseSegments, splitRusage, startJob } = await import('../../electron/diarize-worker');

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
  (window as any).tawny = { platform: 'darwin', diarize: api };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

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

  it('"Bạn" nói chen giữa câu (#287): câu của người bên kia được xét tới mốc kết thúc của nó', () => {
    const out = assignSpeakers([['spk2', 'A', 0, 5], ['spk2', 'Câu dài', 10, 17], ['me', 'Vâng', 10.3, 11]], [[0, 5, 0], [10, 11.2, 0], [11.2, 17, 1]], 20);
    expect(out.map(l => l[0])).toEqual(['spk2', 'spk3', 'me']);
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
    expect(proc.stage).toBe('Separating speakers');
    expect(document.querySelector('[data-action="proc-cancel"]')).not.toBeNull();
    expect(api.run.mock.calls[0].slice(1)).toEqual([WAV.wav, 60]);
    resolve({ ok: true, segments: [[4, 15, 1], [28, 40, 0]] });
    expect(await done).toBe(true);
    expect(n.transcript.map((l: TranscriptLine) => l[0])).toEqual(['me', 'spk2', 'spk2', 'me', 'spk3']);
    expect(n.speakers).toEqual({ spk2: 'Other side 1', spk3: 'Other side 2' });
    expect(proc.noteId).toBeNull();
    expect(toasts().join(' ')).toContain('Separated 2 people on the other side.');
  });

  it('tên người dùng đã đặt cho spk2 thì giữ', async () => {
    const n = newNote(); n.speakers.spk2 = 'Chị Hà';
    result = Promise.resolve({ ok: true, segments: [[4, 15, 1], [28, 40, 0]] });
    expect(await diarizeNote(n.id, async () => WAV)).toBe(true);
    expect(n.speakers).toEqual({ spk2: 'Chị Hà', spk3: 'Other side 2' });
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
    expect(toasts().join(' ')).toContain('Speaker separation cancelled.');
  });

  it.each([
    ['error', 'Couldn’t separate speakers.'],
    ['missing', 'The speaker separation model isn’t downloaded yet'],
    ['timeout', 'Speaker separation took too long and was stopped.'],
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
    expect(toasts().join(' ')).toContain('Couldn’t separate speakers.');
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
    vi.stubGlobal('fetch', vi.fn(async (url: string, o: any) => {
      if (!url.endsWith('/inference')) return new Response('', { status: 404 });
      // Mỗi request nghe một track (#287): micro có tiếng ngay giây đầu, kênh máy im tới giây 2
      const v = new DataView(await o.body.get('file').arrayBuffer()); const me = Math.abs(v.getInt16(44 + RATE, true)) > 1000;
      return new Response(JSON.stringify({ segments: me ? SEGS.slice(0, 1) : SEGS.slice(1), language: 'vi' }), { status: 200 });
    }));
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
    expect(JSON.parse(mem.get('tawny-v1')!).notes.find((x: any) => x.id === n.id).audio).toBeUndefined();
  });

  it('tách lỗi: vẫn xoá file như đã chọn, giữ Tôi / Người bên kia và báo lý do', async () => {
    const n = recorded();
    result = Promise.resolve({ ok: false, kind: 'error' });
    await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    expect(api.run).toHaveBeenCalled();
    expect(n.transcript.map((l: TranscriptLine) => l[0])).toEqual(['me', OTHER_SPEAKER, OTHER_SPEAKER]);
    expect(n.audio).toBeUndefined();
    await vi.waitFor(() => expect(db.has('a-2')).toBe(false));
    expect(toasts().join(' ')).toContain('Couldn’t separate speakers.');
  });

  it('ghi chú vào thùng rác lúc đang tách: giữ file ghi âm để khôi phục, không đổi lời thoại, không báo gì (#316)', async () => {
    const n = recorded(); let resolve!: (r: DiarizeResult) => void; result = new Promise(r => { resolve = r; });
    const done = whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true }); await vi.waitFor(() => expect(api.run).toHaveBeenCalled());
    const lines = JSON.stringify(n.transcript); const said = toasts().length; putInTrash(n); resolve({ ok: true, segments: [[2, 3, 0], [3, 4, 1]] }); await done;
    expect(n.audio?.id).toBe('a-2'); expect(db.has('a-2')).toBe(true); expect(JSON.stringify(n.transcript)).toBe(lines); expect(toasts()).toHaveLength(said);
  });

  it('Tách người nói tắt: không lấy kênh máy, vẫn xoá file', async () => {
    recCfg().diarizeLocal = false;
    const n = recorded(); n.diarized = 'a-2'; // lần chép trước đã tách: chép lại thì spk2 lại là cả kênh máy (#154)
    await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    expect(api.run).not.toHaveBeenCalled();
    expect(n.audio).toBeUndefined(); expect(n.diarized).toBeUndefined(); expect(n.splitNames).toBeDefined();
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
    expect(sw.closest('label')!.textContent).toContain('Runs after recording, adds a few minutes for long meetings');
  });

  it('bản web không có công tắc', () => {
    delete (window as any).tawny;
    const box = document.createElement('div'); box.innerHTML = renderSettings();
    expect(box.querySelector('input[data-key="recording.diarizeLocal"]')).toBeNull();
  });
});

/* ---------- Tiến trình chính và binary sherpa-onnx ---------- */
/** Việc tách giả: done do test quyết định, ghi lại job và việc kill */
class FakeWorker {
  job: any = null; killed = false; private settle!: (r: DiarizeReply) => void;
  done = new Promise<DiarizeReply>(r => { this.settle = r; });
  start = (job: DiarizeJob) => { this.job = job; return { done: this.done, kill: () => { this.killed = true; this.settle({ ok: false, kind: 'error', message: 'killed' }); } }; };
  reply(r: DiarizeReply) { this.settle(r); }
}
const MODELS = { bin: '/m/bin/sherpa-onnx-offline-speaker-diarization', segmentation: '/m/seg.onnx', embedding: '/m/emb.onnx' };

describe('runDiarize (electron/diarize.ts)', () => {
  let dir: string;
  beforeEach(() => { vi.useRealTimers(); dir = mkdtempSync(path.join(tmpdir(), 'tawny-diarize-test-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('ghi WAV ra file tạm, chạy binary với cấu hình, trả đoạn rồi xoá file và kết thúc tiến trình', async () => {
    const w = new FakeWorker();
    const p = runDiarize('1:1', WAV.wav, 60, { diarizer: MODELS, start: w.start, dir });
    expect(w.job).toMatchObject({ ...MODELS, threshold: 0.5, minOn: 0.3, minOff: 0.5 });
    expect(existsSync(w.job.wav)).toBe(true);
    w.reply({ ok: true, segments: [[0, 2, 0]], rss: 1, maxRss: 2, seconds: 60 });
    expect(await p).toEqual({ ok: true, segments: [[0, 2, 0]] });
    expect(w.killed).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('huỷ: kết thúc tiến trình, xoá file tạm', async () => {
    const w = new FakeWorker();
    const p = runDiarize('1:2', WAV.wav, 60, { diarizer: MODELS, start: w.start, dir });
    abortDiarize('1:2');
    expect(await p).toEqual({ ok: false, kind: 'cancel' });
    expect(w.killed).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('tawny:diarize-abort chỉ nhận từ trang của app', async () => {
    setupDiarize(url => url.startsWith('app://'));
    const onAbort = vi.mocked(ipcMain.on).mock.calls.find(c => c[0] === 'tawny:diarize-abort')![1] as (e: any, id: number) => void;
    const w = new FakeWorker();
    const p = runDiarize('7:9', WAV.wav, 60, { diarizer: MODELS, start: w.start, dir });
    onAbort({ sender: { id: 7 }, senderFrame: { url: 'https://la.example/' } }, 9);
    onAbort({ sender: { id: 7 }, senderFrame: null }, 9);
    expect(w.killed).toBe(false);
    onAbort({ sender: { id: 7 }, senderFrame: { url: 'app://tawny/index.html' } }, 9);
    expect(await p).toEqual({ ok: false, kind: 'cancel' });
    expect(w.killed).toBe(true);
  });

  it('#93: không chỉ thư mục thì ghi file tạm vào userData/tmp (0700, file 0600), không vào TMPDIR chung', async () => {
    const w = new FakeWorker();
    const p = runDiarize('1:5', WAV.wav, 60, { diarizer: MODELS, start: w.start });
    expect(path.dirname(w.job.wav)).toBe(tempDir());
    expect(statSync(tempDir()).mode & 0o777).toBe(0o700);
    expect(statSync(w.job.wav).mode & 0o777).toBe(0o600);
    w.reply({ ok: true, segments: [], rss: 1, maxRss: 1, seconds: 60 });
    await p;
    expect(existsSync(w.job.wav)).toBe(false);
  });

  it('#93: mở app xoá file tạm tawny-diarize-*.wav lần trước để lại (app bị buộc thoát), không đụng file khác', () => {
    const other = mkdtempSync(path.join(tmpdir(), 'tawny-sweep-'));
    try {
      for (const d of [dir, other]) { writeFileSync(path.join(d, 'tawny-diarize-aaa.wav'), 'RIFF'); writeFileSync(path.join(d, 'ghi-chu.wav'), 'x'); writeFileSync(path.join(d, 'tawny-diarize-aaa.txt'), 'x'); }
      expect(sweepTempAudio([dir, other, path.join(dir, 'khong-co')])).toBe(2);
      for (const d of [dir, other]) expect(readdirSync(d).sort()).toEqual(['ghi-chu.wav', 'tawny-diarize-aaa.txt']);
    } finally { rmSync(other, { recursive: true, force: true }); }
  });

  it('#93: setupDiarize dọn file tạm trong userData/tmp lúc mở app', () => {
    mkdirSync(tempDir(), { recursive: true });
    const left = path.join(tempDir(), 'tawny-diarize-left.wav'); writeFileSync(left, 'RIFF');
    setupDiarize(url => url.startsWith('app://'));
    expect(existsSync(left)).toBe(false);
  });

  // #87: renderer crash rồi nạp lại thì id việc đếm lại từ đầu; việc cũ còn chạy sẽ trùng khoá với việc mới
  it('renderer của webContents 7 crash: huỷ việc 7:*, giữ việc của 17 và 70', async () => {
    setupDiarize(url => url.startsWith('app://'));
    const gone = (vi.mocked(app.on).mock.calls as unknown as [string, (e: any, wc: { id: number }) => void][]).find(c => c[0] === 'render-process-gone')![1];
    const w7 = new FakeWorker(); const w17 = new FakeWorker(); const w70 = new FakeWorker();
    const p7 = runDiarize('7:1', WAV.wav, 60, { diarizer: MODELS, start: w7.start, dir });
    runDiarize('17:1', WAV.wav, 60, { diarizer: MODELS, start: w17.start, dir });
    runDiarize('70:1', WAV.wav, 60, { diarizer: MODELS, start: w70.start, dir });
    gone({}, { id: 7 });
    expect(await p7).toEqual({ ok: false, kind: 'cancel' });
    expect(w7.killed).toBe(true);
    expect(w17.killed).toBe(false);
    expect(w70.killed).toBe(false);
    abortDiarize('17:1'); abortDiarize('70:1');
  });

  it('quá giờ theo độ dài audio', async () => {
    vi.useFakeTimers();
    const w = new FakeWorker();
    const p = runDiarize('1:3', WAV.wav, 600, { diarizer: MODELS, start: w.start, dir });
    vi.advanceTimersByTime(timeoutMs(600) - 1);
    expect(w.killed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(await p).toEqual({ ok: false, kind: 'timeout' });
    expect(w.killed).toBe(true);
    expect(timeoutMs(600)).toBe(120_000 + 300_000);
  });

  it('binary lỗi thì error; thiếu binary hay model thì missing', async () => {
    const w = new FakeWorker();
    const p = runDiarize('1:4', WAV.wav, 60, { diarizer: MODELS, start: w.start, dir });
    w.reply({ ok: false, kind: 'error', message: 'thoát mã 1' });
    expect(await p).toEqual({ ok: false, kind: 'error' });
    expect(await runDiarize('1:5', WAV.wav, 60, { diarizer: null, dir })).toEqual({ ok: false, kind: 'missing' });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('findDiarizer: cần binary chạy được và đủ hai model', () => {
    const put = (f: string, mode = 0o644) => { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, 'x', { mode }); };
    put(path.join(dir, SEGMENTATION_FILE)); put(path.join(dir, EMBEDDING_FILE));
    expect(findDiarizer(dir)).toBeNull();
    put(path.join(dir, BINARY));
    expect(findDiarizer(dir)).toBeNull();
    chmodSync(path.join(dir, BINARY), 0o755);
    expect(findDiarizer(dir)).toEqual({ bin: path.join(dir, BINARY), segmentation: path.join(dir, SEGMENTATION_FILE), embedding: path.join(dir, EMBEDDING_FILE) });
  });
});

/** Tiến trình con giả của child_process.spawn */
class FakeProc extends EventEmitter {
  pid = 4242; stdout = new EventEmitter(); stderr = new EventEmitter(); killed = false;
  kill() { this.killed = true; this.emit('close', null, 'SIGTERM'); return true; }
}

describe('binary sherpa-onnx-offline-speaker-diarization (electron/diarize-worker.ts)', () => {
  const job = { wav: '/tmp/x.wav', ...MODELS, ...DIARIZE_CONFIG };

  it('tham số dòng lệnh theo cấu hình, không biết trước số người, file WAV cuối cùng', () => {
    expect(diarizeArgs(job)).toEqual([
      '--segmentation.pyannote-model=/m/seg.onnx', '--segmentation.num-threads=2',
      '--embedding.model=/m/emb.onnx', '--embedding.num-threads=2',
      '--clustering.num-clusters=-1', '--clustering.cluster-threshold=0.5',
      '--min-duration-on=0.3', '--min-duration-off=0.5', '/tmp/x.wav',
    ]);
  });

  it('đọc dòng "start -- end speaker_NN", bỏ qua cấu hình và log', () => {
    const out = 'OfflineSpeakerDiarizationConfig(segmentation=...)\nStarted\n0.318 -- 6.865 speaker_00\n7.017 -- 10.747 speaker_01 confidence=0.910\n\n';
    expect(parseSegments(out)).toEqual([[0.318, 6.865, 0], [7.017, 10.747, 1]]);
    expect(parseDuration('progress 100.00%\nDuration : 12.500 s\nElapsed seconds: 1.2 s\n')).toBe(12.5);
    expect(parseDuration('')).toBe(0);
  });

  it('chạy binary, đo RSS bằng pid, trả đoạn khi thoát mã 0', async () => {
    vi.useFakeTimers();
    const p = new FakeProc(); let call: [string, string[]] | null = null;
    const rss = [100, 300, 200].map(k => k * 1048576); let i = 0;
    const run = startJob(job, { spawn: (bin, args) => { call = [bin, args]; return p as any; }, rssOf: async pid => (pid === 4242 ? rss[Math.min(i++, 2)] : 0), every: 5 });
    expect(call![0]).toBe(MODELS.bin);
    expect(call![1].at(-1)).toBe('/tmp/x.wav');
    await vi.advanceTimersByTimeAsync(30);
    p.stdout.emit('data', Buffer.from('Started\n0.5 -- 3.000 speaker_01\n'));
    p.stderr.emit('data', 'Duration : 2.000 s\n');
    p.emit('close', 0, null);
    const r = await run.done;
    expect(r).toEqual({ ok: true, segments: [[0.5, 3, 1]], rss: 200 * 1048576, maxRss: 300 * 1048576, seconds: 2 });
  });

  // Phần `/usr/bin/time -l` của macOS in ra stderr khi binary thoát (ru_maxrss tính bằng byte)
  const RUSAGE = '        0.42 real         0.61 user         0.08 sys\n           123731968  maximum resident set size\n                   0  average shared memory size\n               12345  page reclaims\n           118000000  peak memory footprint\n';

  it('audio ngắn xong trước lần lấy mẫu ps: đỉnh RSS lấy từ rusage lúc thoát, Duration và lỗi không lẫn phần rusage', async () => {
    expect(splitRusage(`Duration : 1.000 s\n${RUSAGE}`)).toEqual({ stderr: 'Duration : 1.000 s\n', maxRss: 123731968 });
    expect(splitRusage('Duration : 1.000 s\n')).toEqual({ stderr: 'Duration : 1.000 s\n', maxRss: 0 });

    const p = new FakeProc();
    const run = startJob(job, { spawn: () => p as any, rssOf: async () => 0, every: 500 });
    p.stdout.emit('data', '0.0 -- 1.000 speaker_00\n');
    p.stderr.emit('data', `Duration : 1.000 s\n${RUSAGE}`);
    p.emit('close', 0, null);
    expect(await run.done).toEqual({ ok: true, segments: [[0, 1, 0]], rss: 0, maxRss: 123731968, seconds: 1 });

    // ps đo được số lớn hơn rusage thì giữ số của ps
    const p2 = new FakeProc();
    const run2 = startJob(job, { spawn: () => p2 as any, rssOf: async () => 200 * 1048576, every: 500 });
    await Promise.resolve();
    p2.stderr.emit('data', RUSAGE);
    p2.emit('close', 0, null);
    expect(await run2.done).toMatchObject({ maxRss: 200 * 1048576 });

    const p3 = new FakeProc();
    const run3 = startJob(job, { spawn: () => p3 as any, rssOf: async () => 0 });
    p3.stderr.emit('data', `Error: sample rate 8000 != 16000\n${RUSAGE}`);
    p3.emit('close', 1, null);
    expect(await run3.done).toEqual({ ok: false, kind: 'error', message: 'exited with code 1: Error: sample rate 8000 != 16000' });
  });

  // Tiến trình thật: script shell đóng vai binary, chạy qua spawn mặc định (macOS: dưới /usr/bin/time -l)
  it.runIf(process.platform === 'darwin')('tiến trình thật xong ngay: đỉnh RSS > 0 từ rusage; kill() kết thúc cả binary chạy dưới time', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tawny-fake-diarize-'));
    try {
      const quick = path.join(dir, 'quick'); writeFileSync(quick, '#!/bin/sh\necho "0.000 -- 1.000 speaker_00"\necho "Duration : 1.000 s" >&2\n'); chmodSync(quick, 0o755);
      const r = await startJob({ ...job, bin: quick }).done;
      expect(r).toMatchObject({ ok: true, segments: [[0, 1, 0]], seconds: 1 });
      expect((r as any).maxRss).toBeGreaterThan(0);

      const slow = path.join(dir, 'slow'); writeFileSync(slow, `#!/bin/sh\necho $$ > "${dir}/pid"\nsleep 30\n`); chmodSync(slow, 0o755);
      const run = startJob({ ...job, bin: slow });
      await vi.waitFor(() => expect(existsSync(path.join(dir, 'pid'))).toBe(true), { timeout: 10_000 });
      const pid = Number(readFileSync(path.join(dir, 'pid'), 'utf8'));
      run.kill();
      expect(await run.done).toMatchObject({ ok: false, kind: 'error' });
      // time đã chết nên binary thành con của launchd; chờ nó được thu dọn
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 10_000 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30_000);

  it('thoát mã khác 0 thì error kèm dòng cuối stderr; không chạy được binary thì missing; kill() kết thúc tiến trình', async () => {
    const rssOf = async () => 0;
    const p1 = new FakeProc();
    const r1 = startJob(job, { spawn: () => p1 as any, rssOf });
    p1.stderr.emit('data', 'Error: sample rate 8000 != 16000\n');
    p1.emit('close', 1, null);
    expect(await r1.done).toEqual({ ok: false, kind: 'error', message: 'exited with code 1: Error: sample rate 8000 != 16000' });

    const p2 = new FakeProc();
    const r2 = startJob(job, { spawn: () => p2 as any, rssOf });
    p2.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }));
    expect(await r2.done).toMatchObject({ ok: false, kind: 'missing' });

    const p3 = new FakeProc();
    const r3 = startJob(job, { spawn: () => p3 as any, rssOf });
    r3.kill();
    expect(p3.killed).toBe(true);
    expect(await r3.done).toMatchObject({ ok: false, kind: 'error', message: 'exited SIGTERM' });
  });
});
