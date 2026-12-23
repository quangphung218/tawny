import { mem, mountApp, modalTitle, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #330: lời thoại trực tiếp có phần do model nhanh chép thì sau khi dừng ghi, app chép lại cả file bằng model đang chọn.
   File giả: 40 chữ, mỗi chữ 0,4 giây rồi im 0,1 giây; độ lớn của mẫu là số thứ tự chữ. Server giả đọc lại đúng các chữ có trọn trong
   âm thanh nó nhận, viết HOA (chữ của model đang chọn); lời thoại trực tiếp viết thường (model nhanh). */
const h = vi.hoisted(() => ({ db: new Map<string, Blob>(), saves: 0 }));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => true }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async (id: string, b: Blob) => { h.db.set(id, b); }, get: async (id: string) => h.db.get(id), delPrefix: async () => {}, del: async (id: string) => { h.db.delete(id); } } }));

import { aiCfg } from '../../src/config/ai';
import { replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { TranscriptLine } from '../../src/data/types';
import { closeModal } from '../../src/overlays/modal';
import { autoProcess } from '../../src/processing';
import { liveDone } from '../../src/recording/capture';
import { purgeOldAudio } from '../../src/recording/files';
import { reviewModal, reviewSave } from '../../src/recording/review';
import { LiveSession, needsRedo } from '../../src/transcript/live';
import { importAudio } from '../../src/transcript/import';
import { replaceIn, setSpeaker, startEdit } from '../../src/transcript/edit';
import { drainQueue } from '../../src/transcript/queue';
import { whisperCancel, whisperRunning, whisperTranscribe } from '../../src/transcript/whisper';
import { searchQuery } from '../../src/data/search';

const RATE = 16000; const WORDS = 40; const SLOT = 0.5;
const LEN = WORDS * SLOT * RATE; const word = (k: number) => 'chu' + String.fromCharCode(97 + Math.floor(k / 26), 97 + k % 26);
const pcm = Float32Array.from({ length: LEN }, (_, i) => { const k = Math.floor(i / (SLOT * RATE)); return i % (SLOT * RATE) < 0.4 * RATE ? 0.1 + k * 0.01 : 0; });
let mode: 'ok' | 'http' | 'empty' | 'hang' = 'ok'; let n: any; let requests = 0;

async function hear(file: Blob) {
  const v = new DataView(await file.arrayBuffer()); const out: { k: number; from: number; len: number }[] = [];
  for (let i = 0; i < (v.byteLength - 44) / 2; i++) { const x = v.getInt16(44 + i * 2, true) / 32768; if (x < 0.05) continue; const k = Math.round((x - 0.1) / 0.01); const p = out.at(-1); if (p && p.k === k) p.len++; else out.push({ k, from: i, len: 1 }); }
  // Mỗi câu tối đa 5 chữ liền nhau
  const segs: { start: number; end: number; text: string; count: number }[] = [];
  for (const w of out) {
    const text = ' ' + (w.len > 0.35 * RATE ? word(w.k).toUpperCase() : 'SAI'); const p = segs.at(-1); const end = (w.from + w.len) / RATE;
    if (p && p.count < 5 && w.from / RATE - p.end < 0.15) { p.end = end; p.text += text; p.count++; } else segs.push({ start: w.from / RATE, end, text, count: 1 });
  }
  return segs;
}
const settle = async (f: () => boolean = () => false) => { for (let i = 0; i < 3000 && !f(); i++) await new Promise(r => setTimeout(r, 1)); };
const words = () => n.transcript.map((l: TranscriptLine) => l[1].replace(/\./g, '')).join(' ').split(' ');
const want = (own: Record<number, string> = {}, gone: number[] = []) => Array.from({ length: WORDS }, (_, k) => own[k] ?? word(k).toUpperCase()).filter((_, k) => !gone.includes(k));

beforeEach(async () => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.language = 'vi'; h.db.clear(); mode = 'ok'; requests = 0; ui.tEdit = null; ui.reviewing = null;
  aiCfg().stt.provider = 'local-stt';
  // jsdom không có isContentEditable: core/morph.ts dựa vào nó để giữ ô đang gõ
  if (!('isContentEditable' in HTMLElement.prototype)) Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get() { return this.getAttribute('contenteditable') !== null && this.getAttribute('contenteditable') !== 'false'; } });
  if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x });
  vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 1, length: LEN, duration: LEN / RATE, getChannelData: () => pcm }); } close() { return Promise.resolve(); } });
  vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => {
    requests++; if (mode === 'http') return new Response('no', { status: 500 });
    if (mode === 'hang') return new Promise((_r, no) => o.signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));
    return new Response(JSON.stringify({ language: 'vi', segments: mode === 'empty' ? [] : await hear(o.body.get('file')) }), { status: 200 });
  }));
  n = blankNote('Họp'); n.tsource = 'whisper-pending'; n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: 20, createdAt: Date.now() }; h.db.set('a-1', new Blob(['x']));
  // Mỗi dòng trực tiếp một chữ, khoảng thời gian đúng như whisper báo; người nói xen kẽ để dòng không bị gộp
  n.transcript = Array.from({ length: WORDS }, (_, k) => ['me', word(k), k * SLOT, k * SLOT + 0.4]); state.notes.unshift(n);
});
// Không gọi vi.unstubAllGlobals: nó gỡ cả localStorage giả của helpers/env, mọi lần lưu sau đó hỏng
afterEach(async () => { await whisperCancel(n.id); closeModal(true); });
const stop = (hasFile = true) => liveDone(n, Promise.resolve({ ok: true, lines: WORDS, redo: true }), hasFile);

describe('chép lại cả file sau khi dừng', () => {
  it('lời thoại cuối cùng là của model đang chọn, xong thì hết chờ và tóm tắt', async () => {
    await stop(); expect(needsRedo(n)).toBe(true); expect(n.tsource).toBe('whisper-local'); expect(n.transcript).toHaveLength(WORDS);
    autoProcess(n); await settle(() => !!n.enhanced);
    expect(words()).toEqual(want()); expect(n.whisperQueue).toBeUndefined(); expect(n.whisper.live).toBeUndefined(); expect(n.enhanced).not.toBeNull();
  });
  it('sửa chữ, đổi người nói, Thay tất cả, xoá dòng: giữ đúng, dòng ngay trước và ngay sau không mất và không lặp, không hỏi gì', async () => {
    n.transcript[5][1] = 'sửa tay'; n.transcript[5][4] = 1;
    replaceIn(n.transcript, searchQuery(word(20), true)!, 'thay thế');
    await stop();
    setSpeaker(n.id, 11, 'spk2'); location.hash = '#/note/' + n.id;
    const { commitEdit } = await import('../../src/transcript/edit'); const { render } = await import('../../src/router'); render();
    // Xoá dòng 30: mở ô sửa, xoá hết chữ, Enter
    startEdit(n.id, 30); const el = document.querySelector<HTMLElement>('[data-tedit]')!; el.textContent = ''; commitEdit();
    expect(n.transcript).toHaveLength(WORDS - 1);
    autoProcess(n); await settle(() => !!n.enhanced);
    expect(words().join(' ')).toBe(want({ 5: 'sửa tay', 11: word(11), 20: 'thay thế' }, [30]).join(' '));
    expect(n.transcript.find((l: any) => l[1] === word(11))[0]).toBe('spk2'); expect(n.tGone).toBeUndefined();
  });
  it('ô sửa đang mở lúc bản chép lại tới: chữ đang gõ được lưu', async () => {
    const { render } = await import('../../src/router'); location.hash = '#/note/' + n.id; render();
    await stop(); startEdit(n.id, 7); const el = document.querySelector<HTMLElement>('[data-tedit]')!; el.tabIndex = 0; el.focus(); el.textContent = 'đang gõ dở';
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(ui.tEdit).toBeNull(); expect(words().join(' ')).toBe(want({ 7: 'đang gõ dở' }).join(' '));
  });
  it('hoàn tác xoá dòng khi đang chép lại: dòng đó trở lại, không mất', async () => {
    const { render } = await import('../../src/router'); const { commitEdit } = await import('../../src/transcript/edit'); location.hash = '#/note/' + n.id; render();
    await stop(); startEdit(n.id, 9); document.querySelector<HTMLElement>('[data-tedit]')!.textContent = ''; commitEdit(); expect(n.tGone).toHaveLength(1);
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true }); await settle(() => requests > 0);
    document.querySelector<HTMLElement>('#toast-root button')!.click(); await job;
    expect(words().join(' ')).toBe(want({ 9: word(9) }).join(' '));
  });
  it.each([['server lỗi', 'http'], ['không ra dòng nào', 'empty'], ['người dùng huỷ', 'hang']] as const)('%s: giữ lời thoại trực tiếp, gộp dòng, vẫn tóm tắt, không mở hộp lỗi', async (_n, m) => {
    mode = m; await stop(); const before = words();
    autoProcess(n); await settle(() => requests > 0); if (m === 'hang') void whisperCancel(n.id, { quiet: false }); await settle(() => !!n.enhanced);
    expect(words()).toEqual(before); expect(n.transcript.length).toBeLessThan(WORDS); expect(n.enhanced).not.toBeNull(); expect(needsRedo(n)).toBe(false);
    expect(modalTitle() || '').not.toMatch(/whisper|transcri/i);
  });
  it('file ghi âm không lưu được: lời thoại trực tiếp là bản cuối, không chờ', async () => {
    await stop(); n.audio = { ...n.audio, id: 'a-khac' }; expect(needsRedo(n)).toBe(false); n.tsource = 'whisper-pending'; delete n.whisperQueue;
    delete n.audio; await stop(false); expect(n.whisperQueue).toBeUndefined(); expect(n.tsource).toBe('whisper-local'); expect(n.transcript).toHaveLength(1);
  });
});

describe('phần còn lại chỉ thành một đoạn (bản ghi ngắn, sửa phần đầu)', () => {
  // Mỗi dòng 8 chữ, 4 giây
  const group = () => { n.transcript = Array.from({ length: 5 }, (_, i) => ['me', Array.from({ length: 8 }, (_, k) => word(i * 8 + k)).join(' '), i * 4, i * 4 + 3.9]); };
  /** Mỗi dòng chép lại bắt đầu đúng lúc chữ đầu của nó được nói */
  const inTime = () => { for (const l of n.transcript as TranscriptLine[]) { const k = Array.from({ length: WORDS }, (_, i) => i).find(i => word(i).toUpperCase() === l[1].split(' ')[0]); if (k != null) expect(Math.abs(l[2]! - k * SLOT)).toBeLessThan(0.15); } };
  it('sửa dòng đầu: mọi chữ sau nó còn đủ, đúng thứ tự, đúng mốc', async () => {
    group(); n.transcript[0][1] = 'dòng đầu đã sửa'; n.transcript[0][4] = 1; await stop(); await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(requests).toBe(1); expect(words().join(' ')).toBe(['dòng đầu đã sửa', ...want().slice(8)].join(' ')); expect(n.transcript[0].slice(2, 4)).toEqual([0, 3.9]); inTime();
  });
  it('đổi người nói dòng đầu: không mất chữ', async () => {
    group(); setSpeaker(n.id, 0, 'spk2'); await stop(); await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(words().map((w: string) => w.toUpperCase())).toEqual(want()); expect(n.transcript[0][0]).toBe('spk2'); inTime();
  });
  it('xoá dòng đầu: dòng đó không trở lại, phần sau còn đủ và đúng mốc', async () => {
    group(); n.transcript.shift(); n.tGone = [[0, 3.9]]; await stop(); await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(words()).toEqual(want().slice(8)); expect(n.transcript[0][2]).toBeGreaterThan(3.8); inTime();
  });
});

describe('Chỉ giữ lời thoại', () => {
  const saveDrop = () => { reviewModal(n); document.querySelector<HTMLInputElement>('input[name="rv-keep"][value="drop"]')!.checked = true; reviewSave(n, 'none'); };
  it('chép lại xong thì mới xoá file ghi âm', async () => {
    await stop(); saveDrop(); await settle(() => !n.audio); expect(words()).toEqual(want()); expect(n.audio).toBeUndefined(); expect(h.db.has('a-1')).toBe(false);
  });
  it.each([['server lỗi', 'http'], ['không ra dòng nào', 'empty'], ['bấm Huỷ trong hộp', 'hang']] as const)('%s: giữ file ghi âm và báo cho người dùng', async (_n, m) => {
    mode = m; await stop(); const before = words(); saveDrop(); await settle(() => requests > 0);
    if (m === 'hang') document.querySelector<HTMLElement>('#w-cancel')!.click();
    await settle(() => !whisperRunning(n.id)); await new Promise(r => setTimeout(r, 50));
    expect(n.audio?.id).toBe('a-1'); expect(h.db.has('a-1')).toBe(true); expect(words()).toEqual(before); expect(toasts().join(' ')).toContain('Tawny kept the recording');
  });
});

describe('sửa dòng ở chỗ cắt không có khoảng nghỉ', () => {
  // Nói liền 20 giây: giữa hai chữ tiếng chỉ nhỏ đi 50 ms, không có khoảng nghỉ
  const talk = Float32Array.from({ length: LEN }, (_, i) => { const k = Math.floor(i / (SLOT * RATE)); return i % (SLOT * RATE) < 0.45 * RATE ? 0.1 + k * 0.01 : 0.06; });
  const heard = (a: Float32Array) => Array.from({ length: WORDS }, (_, k) => k).filter(k => { let c = 0; for (const x of a) if (Math.abs(x - (0.1 + k * 0.01)) < 0.001) c++; return c > 0.35 * RATE; }).map(word);
  async function live() {
    const out: TranscriptLine[] = [];
    const s = new LiveSession({ transcribe: async g => { const w = heard(g.mic); return w.length ? [['me', w.join(' '), 0, g.mic.length / RATE]] : []; }, preview: async () => '', onPartial() {}, onLine: l => { out.push(l); }, now: () => 0 });
    for (let i = 0; i < LEN; i += 1600) { s.feed(talk.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    await s.finish(); return out;
  }
  it.each([0, 1, 2])('sửa dòng %i rồi chép lại: mỗi chữ có đúng một lần', async i => {
    vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 1, length: LEN, duration: LEN / RATE, getChannelData: () => talk }); } close() { return Promise.resolve(); } });
    vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => {
      const v = new DataView(await o.body.get('file').arrayBuffer()); const a = Float32Array.from({ length: (v.byteLength - 44) / 2 }, (_, k) => v.getInt16(44 + k * 2, true) / 32768); const w = heard(a);
      return new Response(JSON.stringify({ language: 'vi', segments: w.length ? [{ start: 0, end: a.length / RATE, text: ' ' + w.join(' ') }] : [] }), { status: 200 });
    }));
    n.transcript = await live(); expect(n.transcript.length).toBeGreaterThanOrEqual(3); const all = Array.from({ length: WORDS }, (_, k) => word(k)).join(' '); expect(words().join(' ')).toBe(all);
    n.transcript[i][1] += ' (sửa)'; n.transcript[i][4] = 1; await stop(); await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(words().filter((w: string) => w !== '(sửa)').join(' ')).toBe(all);
  });
});

describe('đường nào cũng chép lại', () => {
  it('đóng hộp Xem lại mà không lưu', async () => {
    await stop(); const skip = vi.fn(); reviewModal(n, skip); closeModal(true); expect(skip).toHaveBeenCalledTimes(1);
  });
  it('bấm lưu ở Xem lại: chép lại một lần, không gọi đường đóng hộp', async () => {
    await stop(); const skip = vi.fn(); reviewModal(n, skip); reviewSave(n, 'none'); await settle(() => !whisperRunning(n.id) && requests > 0);
    expect(skip).not.toHaveBeenCalled(); expect(words()).toEqual(want());
  });
  it('hộp Xem lại còn mở: hàng chờ không chạy trước lựa chọn của người dùng', async () => {
    const { models } = await import('../../src/desktop/model-status'); const EP = 'http://127.0.0.1:8/main';
    (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP }, whisperStart: async () => true }; aiCfg().stt.endpoint = EP; models.list = { ready: true, models: [] } as any;
    await stop(); reviewModal(n); await drainQueue(); expect(requests).toBe(0); closeModal(true);
    await drainQueue(); expect(words()).toEqual(want()); delete (window as any).tawny; models.list = null as any;
  });
  it('file ghi âm bị thay giữa lúc chép lại: dừng, không làm tiếp bước sau của file cũ', async () => {
    mode = 'hang'; await stop(); autoProcess(n); await settle(() => requests > 0);
    n.audio = { ...n.audio, id: 'a-2' }; await whisperCancel(n.id); expect(n.enhanced).toBeNull(); expect(n.transcript).toHaveLength(WORDS);
  });
  it('nhập file khác giữa lúc chép lại: không tóm tắt lời thoại của file cũ, lựa chọn xoá file cũ không áp cho file mới', async () => {
    vi.stubGlobal('Audio', class { duration = 30; preload = ''; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } });
    URL.createObjectURL ??= () => 'blob:x'; URL.revokeObjectURL ??= () => {};
    mode = 'hang'; await stop(); void whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance', drop: true }); await settle(() => requests > 0); expect(n.whisperQueue).toMatchObject({ redo: 'a-1', drop: true });
    await importAudio(new File(['y'], 'khac.mp3', { type: 'audio/mpeg' }), { target: n.id, batch: true }); document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click();
    await settle(() => n.audio?.name === 'khac.mp3' && !whisperRunning(n.id)); await new Promise(r => setTimeout(r, 50));
    expect(n.audio.name).toBe('khac.mp3'); expect(n.transcript).toEqual([]); expect(n.enhanced).toBeNull(); expect(n.whisperQueue).toBeUndefined();
  });
  it('model đang chọn bị xoá trước lúc chép lại: ghi chú vào hàng chờ, có model thì chép lại rồi mới xoá file', async () => {
    const { models } = await import('../../src/desktop/model-status'); const EP = 'http://127.0.0.1:8/main';
    (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP }, whisperStart: async () => true }; aiCfg().stt.endpoint = EP; models.list = { ready: false, models: [] } as any;
    await stop(); await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true, quiet: true });
    expect(requests).toBe(0); expect(n.whisperQueue).toMatchObject({ redo: 'a-1', drop: true }); expect(needsRedo(n)).toBe(true);
    models.list = { ready: true, models: [] } as any; await drainQueue(); expect(words()).toEqual(want()); expect(n.audio).toBeUndefined();
    delete (window as any).tawny; models.list = null as any;
  });
  it('app tắt giữa lúc chép: mở lại thì hàng chờ chép tiếp, giữ bước tóm tắt; Tự xoá không xoá file đang chờ', async () => {
    const { models } = await import('../../src/desktop/model-status');
    mode = 'hang'; await stop(); autoProcess(n); await settle(() => requests > 0);
    expect(JSON.parse(JSON.stringify(n.whisperQueue))).toMatchObject({ redo: 'a-1', then: 'enhance' });
    n.audio.createdAt = 1; state.settings.recording = { ...(state.settings.recording || {}), keepDays: 1 } as any; purgeOldAudio(); expect(n.audio).toBeTruthy();
    // Lần mở app sau: cùng dữ liệu đã lưu, không lượt nào đang chạy
    const saved = JSON.parse(JSON.stringify(n)); state.notes = state.notes.filter(x => x !== n); await whisperCancel(n.id); await settle(() => !whisperRunning(n.id));
    n = { ...saved, id: saved.id + '-2' }; state.notes.unshift(n); mode = 'ok';
    const EP = 'http://127.0.0.1:8/main'; (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP }, whisperStart: async () => true }; aiCfg().stt.endpoint = EP; models.list = { ready: true, models: [] } as any;
    await drainQueue(); await settle(() => !!n.enhanced);
    expect(words()).toEqual(want()); expect(n.enhanced).not.toBeNull(); delete (window as any).tawny; models.list = null as any;
  });
});
