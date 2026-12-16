import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { aiCfg } from '../../src/config/ai';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { save, saveResult, STORAGE_LIMIT, storageUsed } from '../../src/data/save';
import { fresh, STORE_KEY } from '../../src/data/store';
import { proc } from '../../src/processing';
import { media, PENDING_KEY, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { reviewModal, reviewSave } from '../../src/recording/review';
import { storeMeterRow } from '../../src/screens/settings';
import { stopNoteFiles, useNoteFiles } from '../../src/data/notes-store';
import { whisperTranscribe } from '../../src/transcript/whisper';
import type { WModelRow } from '../../src/platform/bridge';

/* #160 bước 4: bộ nhớ ghi chú đầy (localStorage.setItem ném QuotaExceeded ở khoá chính).
   - Chỉ giữ lời thoại: lời thoại chưa lưu được thì không xoá file ghi âm (whisper xong, Xem lại).
   - Dừng ghi mà lưu hỏng thì giữ bản ghi dở để lần mở sau khôi phục.
   - Mỗi lần lưu kết quả cuộc họp hỏng đều báo lỗi, không chỉ lần đầu trong phiên.
   - Đồng hồ bộ nhớ ở Cài đặt › Dữ liệu tính đúng số ký tự. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async (prefix: string) => { [...db.keys()].filter(k => k.startsWith(prefix)).forEach(k => db.delete(k)); },
    clear: async () => { db.clear(); },
  },
}));

const MSG = 'Changes weren’t saved because note storage is full. Back up in Settings › Data, then delete some old notes or transcripts.';
let full = false;
const errors = () => toasts().filter(x => x.includes(MSG)).length;
const EP = 'http://127.0.0.1:17821/' + 'a'.repeat(32);
const row = (): WModelRow => ({ id: 'small-q5_1', file: 'ggml-small-q5_1.bin', sizeMB: 190, quality: 3, speed: 4, recommended: true, state: 'ready', have: 190e6, total: 190e6, active: true });

function recorded(title = 'Họp nhóm') {
  const n: any = blankNote(title);
  const id = 'a-' + Math.random().toString(36).slice(2);
  n.audio = { id, mime: 'audio/webm', size: 10, duration: 4, createdAt: Date.now(), channels: 'mic' };
  n.tsource = 'whisper-pending'; n.transcript = []; state.notes.unshift(n); db.set(id, new Blob(['x']));
  return n;
}

beforeEach(async () => {
  full = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { if (full && k === STORE_KEY) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(),
    get length() { return mem.size; }, key: (i: number) => [...mem.keys()][i] ?? null,
  });
  vi.stubGlobal('CSS', { escape: (x: string) => String(x).replace(/["\\]/g, '\\$&') });
  freezeTime(); mem.clear(); mountApp(); db.clear();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  save();
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null });
  aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = '';
  class AC { decodeAudioData() { return Promise.resolve({ sampleRate: 16000, numberOfChannels: 1, length: 16000, duration: 1, getChannelData: () => new Float32Array(16000) }); } close() { return Promise.resolve(); } }
  vi.stubGlobal('AudioContext', AC);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/inference') ? new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'Xin chào cả nhóm.' }] }), { status: 200 }) : new Response('', { status: 404 })));
  (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP, log: '/tmp/w.log' }, whisperStart: async () => true,
    whisperModels: { list: async () => ({ models: [row()], bundled: null, free: 1e10, dir: '/tmp', ready: true }), download: vi.fn(), pause: vi.fn(), cancel: vi.fn(), remove: vi.fn(), use: vi.fn(), onProgress: vi.fn() } };
});
afterEach(() => { delete (window as any).tawny; save(); vi.unstubAllGlobals(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('Chỉ giữ lời thoại khi bộ nhớ đầy', () => {
  it('đối chứng: lưu được thì whisper xong xoá file ghi âm như đã chọn', async () => {
    const n = recorded(); const id = n.audio.id;
    await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    expect(n.transcript.length).toBe(1);
    expect(n.audio).toBeUndefined();
    expect(db.has(id)).toBe(false);
  });

  it('lưu lời thoại hỏng: giữ file ghi âm (cả n.audio và bản trong kho), báo lỗi', async () => {
    const n = recorded(); const id = n.audio.id;
    full = true;
    await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    expect(n.transcript.length).toBe(1);
    expect(n.audio?.id).toBe(id);
    expect(db.has(id)).toBe(true);
    expect(errors()).toBeGreaterThanOrEqual(1);
  });

  it('bản desktop (kho file): lời thoại gửi đi nhưng ghi xuống đĩa hỏng: giữ file ghi âm', async () => {
    const n = recorded(); const id = n.audio.id;
    let writes = 0;
    (window as any).tawny.notes = { write: async () => { writes++; return false; }, writeSync: () => false };
    useNoteFiles(JSON.parse(JSON.stringify(state.notes)));
    try {
      await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
      expect(writes).toBeGreaterThan(0);
      expect(n.transcript.length).toBe(1);
      expect(n.audio?.id).toBe(id);
      expect(db.has(id)).toBe(true);
    } finally { stopNoteFiles(); }
  });

  it('bản desktop (kho file): ghi xuống đĩa xong thì xoá file ghi âm như đã chọn', async () => {
    const n = recorded(); const id = n.audio.id;
    (window as any).tawny.notes = { write: async () => true, writeSync: () => true };
    useNoteFiles(JSON.parse(JSON.stringify(state.notes)));
    try {
      await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
      expect(n.audio).toBeUndefined();
      expect(db.has(id)).toBe(false);
    } finally { stopNoteFiles(); }
  });

  it('hai cuộc họp lưu hỏng liên tiếp: báo lỗi cả hai lần (không chỉ lần đầu trong phiên)', async () => {
    full = true;
    const a = recorded('Họp A');
    await whisperTranscribe(a.id, { confirmed: true, bg: true });
    const first = errors();
    expect(first).toBeGreaterThanOrEqual(1);
    const b = recorded('Họp B');
    await whisperTranscribe(b.id, { confirmed: true, bg: true });
    expect(errors()).toBeGreaterThan(first);
  });

  it('Xem lại, chọn Chỉ giữ lời thoại, lưu hỏng: giữ file, không báo "đã lưu"', async () => {
    const n = recorded(); const id = n.audio.id;
    n.tsource = 'browser'; n.transcript = [['me', 'Xin chào', 0]];
    reviewModal(n);
    (document.querySelector('input[name="rv-keep"][value="drop"]') as HTMLInputElement).checked = true;
    full = true;
    reviewSave(n, 'none');
    await vi.advanceTimersByTimeAsync(10);
    expect(n.audio?.id).toBe(id);
    expect(db.has(id)).toBe(true);
    expect(errors()).toBe(1);
    expect(toasts().some(x => /Recording saved|Transcript saved/.test(x))).toBe(false);
  });

  it('Xem lại ở bản desktop (kho file), lô hỏng: giữ file; ghi được thì xoá', async () => {
    const n = recorded(); const id = n.audio.id; let ok = false;
    n.tsource = 'browser'; n.transcript = [['me', 'Xin chào', 0]];
    (window as any).tawny.notes = { write: async () => ok, writeSync: () => ok };
    useNoteFiles([]);
    const review = async () => { reviewModal(n); (document.querySelector('input[name="rv-keep"][value="drop"]') as HTMLInputElement).checked = true; reviewSave(n, 'none'); await vi.advanceTimersByTimeAsync(10); };
    try {
      await review(); expect(n.audio?.id).toBe(id); expect(db.has(id)).toBe(true);
      ok = true; await review(); expect(n.audio).toBeUndefined(); expect(db.has(id)).toBe(false);
    } finally { stopNoteFiles(); }
  });

  it('đối chứng Xem lại: lưu được thì xoá file như đã chọn', async () => {
    const n = recorded(); const id = n.audio.id;
    n.tsource = 'browser'; n.transcript = [['me', 'Xin chào', 0]];
    reviewModal(n);
    (document.querySelector('input[name="rv-keep"][value="drop"]') as HTMLInputElement).checked = true;
    reviewSave(n, 'none');
    await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toBeUndefined();
    expect(db.has(id)).toBe(false);
  });
});

describe('Dừng ghi khi bộ nhớ đầy', () => {
  beforeEach(async () => {
    privCfg().persistAsked = true; recCfg().countdown = false;
    Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
    Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
    history.replaceState(null, '', '#/home');
    installMedia({ 'default': 0.05 });
    await listMics();
  });
  async function recordAndStop(): Promise<any> {
    const n: any = blankNote('Họp dài'); state.notes.unshift(n);
    await startCapture(n, (await getMic()) as unknown as FakeStream);
    await vi.advanceTimersByTimeAsync(6000);
    expect(db.has('pending-0')).toBe(true);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    return n;
  }
  it('đối chứng: lưu được thì xoá bản ghi dở', async () => {
    const n = await recordAndStop();
    expect(n.audio).toBeDefined();
    expect(mem.has(PENDING_KEY)).toBe(false);
    expect(db.has('pending-0')).toBe(false);
  });
  it('lưu hỏng lúc dừng: giữ meta và mẩu bản ghi dở, báo lỗi', async () => {
    const n: any = blankNote('Họp dài'); state.notes.unshift(n);
    await startCapture(n, (await getMic()) as unknown as FakeStream);
    await vi.advanceTimersByTimeAsync(6000);
    full = true;
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    expect(mem.has(PENDING_KEY)).toBe(true);
    expect(db.has('pending-0')).toBe(true);
    expect(errors()).toBeGreaterThanOrEqual(1);
  });
});

describe('saveResult', () => {
  it('lưu gộp đã báo một lần: saveResult vẫn báo thêm mỗi lần', () => {
    full = true;
    save(); save();
    expect(errors()).toBe(1);
    expect(saveResult()).toBe(false);
    expect(saveResult()).toBe(false);
    expect(errors()).toBe(3);
  });
  it('lưu được thì trả true, không báo', () => {
    expect(saveResult()).toBe(true);
    expect(errors()).toBe(0);
  });
});

describe('Đồng hồ bộ nhớ ghi chú (Cài đặt › Dữ liệu)', () => {
  const row = (title: string, hint: string, control: string) => `<div class="settings-row"><strong>${title}</strong><span class="hint">${hint}</span>${control}</div>`;
  it('đếm khoá + giá trị theo đơn vị UTF-16, hiện số triệu ký tự và phần trăm', () => {
    mem.clear();
    mem.set('ab', 'x'.repeat(998)); mem.set(STORE_KEY, 'y'.repeat(2_616_183));
    expect(storageUsed()).toBe(2 + 998 + STORE_KEY.length + 2_616_183);
    document.body.innerHTML = storeMeterRow(row);
    const m = document.querySelector('[data-store-meter] meter') as HTMLMeterElement;
    expect(m.getAttribute('max')).toBe(String(STORAGE_LIMIT));
    expect(document.body.textContent).toContain('2.6 / 5.2 million characters (50%)');
    expect(document.querySelector('[data-store-warn]')).toBeNull();
  });
  it('từ 90% thì có câu nhắc sao lưu', () => {
    mem.clear(); mem.set(STORE_KEY, 'y'.repeat(Math.round(STORAGE_LIMIT * 0.95)));
    document.body.innerHTML = storeMeterRow(row);
    expect(document.querySelector('[data-store-warn]')?.textContent).toBe('Almost full: back up, then delete old notes or transcripts');
  });
  it('#194: bản desktop đã chuyển ghi chú sang file: không có meter 5,2 triệu, chỉ ghi số ghi chú', () => {
    mem.clear(); mem.set(STORE_KEY, 'y'.repeat(Math.round(STORAGE_LIMIT * 0.95)));
    const notes = [blankNote('A'), blankNote('B'), blankNote('C')];
    replaceState({ ...state, notes });
    useNoteFiles(notes);
    try {
      document.body.innerHTML = storeMeterRow(row);
      expect(document.querySelector('meter')).toBeNull();
      expect(document.querySelector('[data-store-meter]')).toBeNull();
      expect(document.querySelector('[data-store-warn]')).toBeNull();
      expect(document.body.textContent).not.toContain('5.2');
      // #281: chỉ còn số ghi chú, không có câu tả cách lưu
      expect(document.body.textContent).not.toContain('Each note is saved as its own file');
      expect(document.querySelector('[data-store-files]')?.textContent).toBe('3 notes');
      replaceState({ ...state, notes: notes.slice(0, 1) });
      document.body.innerHTML = storeMeterRow(row);
      expect(document.querySelector('[data-store-files]')?.textContent).toBe('1 note');
    } finally { stopNoteFiles(); }
    // Chưa chuyển sang file (bản web, desktop chưa di chuyển): đồng hồ cũ
    document.body.innerHTML = storeMeterRow(row);
    expect(document.querySelector('[data-store-meter] meter')).not.toBeNull();
  });
});
