import { FROZEN, freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMediaRecorder, installMedia, type FakeStream, type MediaEnv } from './helpers/media';
import { ollamaStream, sumJSON } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { proc } from '../../src/processing';
import { media, micLost, PENDING_META, recStart, recStop, startCapture } from '../../src/recording/capture';
import { ensureLiveMic, getMic, listMics, needCheck } from '../../src/recording/devices';
import { checkRecovery, recoverSave } from '../../src/recording/recovery';
import { reviewSave } from '../../src/recording/review';
import { whisperTranscribe } from '../../src/transcript/whisper';
import { SPLIT_JOINED, SPLIT_SEGMENTS } from './helpers/whisper';

// jsdom không có IndexedDB: kho file ghi âm trong bộ nhớ, cùng giao diện với AudioDB.
const db = vi.hoisted(() => new Map<string, any>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));

let env: MediaEnv;
function newNote() { const n: any = blankNote('Họp thử ghi âm'); state.notes.unshift(n); return n; }
/** Mở micro rồi bắt đầu thu (như sau bước kiểm tra), không đếm ngược. */
async function startReal(n: any) { const s = (await getMic()) as unknown as FakeStream; await startCapture(n, s); return s; }
const recorder = () => FakeMediaRecorder.instances[FakeMediaRecorder.instances.length - 1];

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(proc, { noteId: null, stage: '', detail: '' });
  ui.noteTab = 'mine';
  history.replaceState(null, '', '#/home');
  env = installMedia({ 'default': 0.05 });
  await listMics();
});
// Không gọi vi.unstubAllGlobals: localStorage, matchMedia… của helpers/env cũng là stub. installMedia cài lại mỗi test.
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('needCheck: khi nào hiện hộp Kiểm tra trước khi ghi (mục 4.1 bước 2)', () => {
  it('GA-08 lần ghi đầu (chưa có recording.lastOk) thì cần kiểm tra', () => {
    expect(recCfg().lastOk).toBeUndefined();
    expect(needCheck()).toBe(true);
  });

  it('GA-08 bấm Ghi âm lần đầu mở hộp Kiểm tra trước khi ghi, chưa ghi', async () => {
    const n = newNote();
    const p = recStart(n.id); await vi.advanceTimersByTimeAsync(10); await p;
    expect(modalTitle()).toBe('Check before recording');
    expect(document.querySelector('#pc-meter')).not.toBeNull();
    expect(rec.active).toBe(false);
  });

  it('GA-10 lần ghi sau, không đổi micro hay nguồn thu thì không kiểm tra', () => {
    recCfg().lastOk = { micId: 'default', source: 'mic', at: FROZEN.getTime() };
    expect(needCheck()).toBe(false);
  });

  it('GA-10 bấm Ghi âm lần nữa: không hiện hộp, bắt đầu ghi ngay kèm câu nhắc báo mọi người', async () => {
    recCfg().lastOk = { micId: 'default', source: 'mic', at: FROZEN.getTime() };
    const n = newNote();
    const p = recStart(n.id); await vi.advanceTimersByTimeAsync(1500); await p;
    expect(modalTitle()).toBeNull();
    expect(rec).toMatchObject({ active: true, mode: 'real', noteId: n.id });
    expect(toasts().some(t => t.includes('Recording started') && t.includes('Remember to tell everyone you’re recording'))).toBe(true);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('GA-11 đổi sang micro khác so với lần ghi trước thì kiểm tra lại', async () => {
    env.devices.push({ deviceId: 'usb-1', kind: 'audioinput', label: 'Tai nghe USB', groupId: 'g' }); await listMics();
    recCfg().lastOk = { micId: 'default', source: 'mic', at: 1 };
    recCfg().micId = 'usb-1';
    expect(needCheck()).toBe(true);
    recCfg().lastOk = { micId: 'usb-1', source: 'mic', at: 1 };
    expect(needCheck()).toBe(false);
  });

  it('GA-11 micro đã chọn bị rút ra (không còn trong danh sách) thì kiểm tra lại', async () => {
    recCfg().micId = 'usb-1'; recCfg().lastOk = { micId: 'usb-1', source: 'mic', at: 1 };
    await listMics();
    expect(needCheck()).toBe(true);
  });

  it('GA-12 đổi nguồn thu sang Micro và âm thanh tab thì kiểm tra lại', () => {
    recCfg().lastOk = { micId: 'default', source: 'mic', at: 1 };
    recCfg().source = 'mic-tab';
    expect(needCheck()).toBe(true);
  });
});

describe('ensureLiveMic: micro im lặng thì thử micro khác (mục 4.1 bước 3)', () => {
  async function setup(levels: Record<string, number>, micId: string) {
    env = installMedia(levels); await listMics(); recCfg().micId = micId;
    const s = (await getMic()) as unknown as FakeStream; env.getUserMedia.mockClear(); return s;
  }

  it('micro có tiếng thì giữ nguyên, không mở micro khác', async () => {
    const s = await setup({ 'default': 0.05, 'usb-1': 0.04, 'usb-2': 0.05 }, 'usb-1');
    const p = ensureLiveMic(s); await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toBe(s);
    expect(env.getUserMedia).not.toHaveBeenCalled();
  });

  it('GA-13 micro đang chọn bị tắt tiếng: sau khoảng 1 giây chuyển sang micro thứ hai có tiếng và báo', async () => {
    const s = await setup({ 'default': 0, 'usb-1': 0, 'usb-2': 0.05 }, 'usb-1');
    let out: any = null; const p = ensureLiveMic(s).then(r => (out = r));
    await vi.advanceTimersByTimeAsync(800);
    expect(out).toBeNull();
    await vi.advanceTimersByTimeAsync(2000); await p;
    expect(out.deviceId).toBe('usb-2');
    expect(recCfg().micId).toBe('usb-2');
    expect(recCfg().lastOk).toMatchObject({ micId: 'usb-2', source: 'mic' });
    expect(s.track.stop).toHaveBeenCalled();
    expect(toasts().some(t => t.includes('isn’t picking up sound') && t.includes('Micro usb-2'))).toBe(true);
  });

  it('GA-14 tất cả micro đều im: vẫn dùng micro đang chọn, không đổi bừa', async () => {
    const s = await setup({ 'default': 0, 'usb-1': 0, 'usb-2': 0 }, 'usb-1');
    const p = ensureLiveMic(s); await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toBe(s);
    expect(recCfg().micId).toBe('usb-1');
    expect(recCfg().lastOk).toBeUndefined();
    expect(s.track.stop).not.toHaveBeenCalled();
    expect(toasts().some(t => t.includes('không thu được tiếng'))).toBe(false);
  });

  it('GA-14 thử tối đa 3 micro khác rồi dừng; micro đã thử đều được đóng', async () => {
    const s = await setup({ 'default': 0, a: 0, b: 0, c: 0, d: 0, e: 0.05 }, 'a');
    const p = ensureLiveMic(s); await vi.advanceTimersByTimeAsync(10000);
    expect(await p).toBe(s);
    const tried = env.getUserMedia.mock.calls.map(c => (c[0] as any).audio.deviceId.exact);
    expect(tried).toEqual(['b', 'c', 'd']);
    expect(recCfg().micId).toBe('a');
    env.streams.filter(x => ['b', 'c', 'd'].includes(x.deviceId)).forEach(x => expect(x.track.stop).toHaveBeenCalled());
  });

  it('#288 ghi từ thẻ nổi: micro im thì nghe các micro khác cùng lúc, xong trong 1,2 giây; micro không chọn đều được đóng', async () => {
    const s = await setup({ 'default': 0, a: 0, b: 0, c: 0.05, d: 0.05 }, 'a');
    let out: any = null; void ensureLiveMic(s, true).then(r => (out = r));
    await vi.advanceTimersByTimeAsync(1200);
    expect(out.deviceId).toBe('c'); expect(recCfg().micId).toBe('c');
    env.streams.filter(x => x.deviceId !== 'c').forEach(x => expect(x.track.stop, x.deviceId).toHaveBeenCalled());
    const quiet = await setup({ 'default': 0, a: 0, b: 0, c: 0, d: 0 }, 'a'); out = null;
    void ensureLiveMic(quiet, true).then(r => (out = r)); await vi.advanceTimersByTimeAsync(1200);
    expect(out).toBe(quiet);
  });
});

describe('Lúc đang ghi: lưu tạm và khôi phục (mục 4.1 bước 5)', () => {
  it('GA-23 cứ 5 giây lưu tạm phần đã ghi vào IndexedDB, kèm thông tin để ghép', async () => {
    const n = newNote(); await startReal(n);
    expect(recorder().state).toBe('recording');
    await vi.advanceTimersByTimeAsync(4900);
    expect(db.size).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(db.get('pending-0')!.size).toBeGreaterThan(0);
    expect(db.get(PENDING_META)).toMatchObject({ noteId: n.id, title: n.title, mime: 'audio/webm;codecs=opus', secs: [5] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(db.get(PENDING_META).secs).toEqual([5, 10]);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    // Dừng bình thường thì xoá bản lưu tạm
    expect([...db.keys()].some(k => k.startsWith('pending'))).toBe(false);
  });

  it('GA-23 trình duyệt bị tắt khi ghi ~30 giây: mở lại hỏi khôi phục, khôi phục được file 25–30 giây', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(32000);
    // Giả trình duyệt bị tắt: mọi bộ đếm biến mất, không kịp chạy recStop
    vi.clearAllTimers(); Object.assign(rec, { active: false, mode: null, noteId: null }); mountApp();
    await checkRecovery();
    expect(modalTitle()).toBe('Recover the unfinished recording?');
    expect(document.querySelector('#modal-root')!.textContent).toContain(n.title);
    await recoverSave();
    expect(n.audio).toMatchObject({ recovered: true, mime: 'audio/webm;codecs=opus' });
    expect(n.audio.duration).toBeGreaterThanOrEqual(25);
    expect(n.audio.duration).toBeLessThanOrEqual(30);
    expect(db.get(n.audio.id)!.size).toBeGreaterThan(0);
    expect([...db.keys()].some(k => k.startsWith('pending'))).toBe(false);
    expect(location.hash).toBe('#/note/' + n.id);
  });

  it.each([['nhập sau khi app tắt: bản khôi phục sang ghi chú riêng', 60_000, true], ['có từ trước lần ghi (đã đồng ý ghi đè): thay như lúc dừng ghi', -60_000, false]])('khôi phục khi ghi chú đã có file, %s', async (_n, later, own) => {
    const n = newNote(); await startReal(n); await vi.advanceTimersByTimeAsync(12_000); const now = Date.now();
    vi.clearAllTimers(); Object.assign(rec, { active: false, mode: null, noteId: null }); mountApp();
    const file = { id: 'a-khac', mime: 'audio/wav', size: 9, duration: 30, createdAt: now + later, imported: true }; n.audio = file; db.set('a-khac', new Blob(['x'])); const before = state.notes.length;
    await checkRecovery(); await recoverSave(); await vi.advanceTimersByTimeAsync(10);
    expect(state.notes).toHaveLength(before + (own ? 1 : 0)); const to: any = own ? state.notes[0] : n; expect(to).toMatchObject({ title: n.title, audio: { recovered: true } }); expect(db.has(to.audio.id)).toBe(true);
    if (own) { expect(n.audio).toEqual(file); expect(db.has('a-khac')).toBe(true); } expect(location.hash).toBe('#/note/' + to.id);
  });

  it('GA-23 không có bản lưu tạm thì không hỏi gì', async () => {
    await checkRecovery();
    expect(modalTitle()).toBeNull();
  });

  it('GA-20 rút micro khi chỉ ghi micro: dừng, lưu file và báo kèm thời lượng đã ghi', async () => {
    const n = newNote(); const s = await startReal(n);
    await vi.advanceTimersByTimeAsync(12000);
    expect(s.track.onended).toBe(micLost);
    s.track.onended!();
    expect(rec.active).toBe(false);
    expect(modalTitle()).toBe('Microphone disconnected');
    expect(document.querySelector('#modal-root')!.textContent).toContain('00:12');
    await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toMatchObject({ duration: 12, mime: 'audio/webm;codecs=opus' });
    expect(db.get(n.audio.id)!.size).toBeGreaterThan(0);
    // Không mở hộp Xem lại hay chạy nền đè lên thông báo
    expect(modalTitle()).toBe('Microphone disconnected');
    expect(proc.noteId).toBeNull();
  });
});

describe('Ghi đè bản ghi cũ', () => {
  it('thời lượng ghi chú tính lại theo lần ghi mới, không cộng dồn với bản cũ', async () => {
    state.settings.autoEnhance = false;
    const n = newNote();
    db.set('a-old', new Blob(['x']));
    Object.assign(n, { duration: 30, audio: { id: 'a-old', mime: 'audio/webm', size: 1, duration: 1800, createdAt: 1 }, transcript: [['me', 'Cũ']] });
    await recStart(n.id, { sample: true });
    expect(modalTitle()).toBe('Replace the old recording?');
    (document.querySelector('[data-action="confirm-ok"]') as HTMLElement).click();
    expect(rec).toMatchObject({ active: true, mode: 'sample', noteId: n.id });
    expect(n.audio).toBeUndefined();
    await vi.advanceTimersByTimeAsync(120000);
    recStop('user');
    expect(n.duration).toBe(2);
  });
});

describe('recStop: sau khi dừng ghi theo settings.autoEnhance (mục 4.1 bước 6)', () => {
  // Không còn model mặc định: đặt model Ollama như người dùng đã chọn, nếu không tự tóm tắt mở hộp Chưa chọn model
  beforeEach(() => { aiCfg().llm.model = 'qwen2.5:7b'; });
  /** Server giả: whisper.cpp và Ollama trả lời khi test gọi release(). */
  function servers(segments: unknown[] = [{ start: 0, text: 'Mình chốt phương án hai.' }]) {
    const waits: Record<string, () => void> = {};
    const gate = (k: string) => new Promise<void>(r => { waits[k] = r; });
    const calls: string[] = [];
    const f = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith('/inference')) { await gate('whisper'); return new Response(JSON.stringify({ segments, language: 'vi' }), { status: 200 }); }
      if (url.endsWith('/api/chat')) { await gate('llm'); return ollamaStream(sumJSON('GA')); }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', f);
    return { calls, release: (k: string) => waits[k] && waits[k]() };
  }

  it('GA-26 tự xử lý bật, có whisper.cpp: không hiện hộp, thanh dưới chạy Đang tạo lời thoại rồi Đang tóm tắt, mở tab Bản tóm tắt', async () => {
    const srv = servers();
    aiCfg().stt.provider = 'local-stt';
    const n = newNote(); await startReal(n);
    expect(n.tsource).toBe('whisper-pending');
    await vi.advanceTimersByTimeAsync(30000);
    recStop('user');
    await vi.waitFor(() => expect(proc.stage).toBe('Creating transcript'));
    expect(modalTitle()).toBeNull();
    expect(proc.noteId).toBe(n.id);
    // release() chỉ có tác dụng khi fetch tới whisper.cpp đã được gọi (sau bước chuyển WAV)
    await vi.waitFor(() => expect(srv.calls.some(u => u.endsWith('/inference'))).toBe(true));
    srv.release('whisper');
    await vi.waitFor(() => expect(proc.stage).toBe('Summarizing'));
    expect(n.tsource).toBe('whisper-local');
    expect(modalTitle()).toBeNull();
    srv.release('llm');
    await vi.waitFor(() => expect(proc.noteId).toBeNull());
    expect(n.enhanced).toMatchObject({ generated: true, by: { provider: 'ollama' } });
    expect(ui.noteTab).toBe('enhanced');
    expect(srv.calls.map(u => u.replace(/^https?:\/\/[^/]+/, ''))).toEqual(['/inference', '/api/chat']);
    expect(modalTitle()).toBeNull();
  });

  it('ghi live bằng whisper.cpp: chữ có dấu bị tách giữa hai đoạn ("k" + "ế hoạch") được ghép thành "kế hoạch"', async () => {
    const srv = servers(SPLIT_SEGMENTS);
    aiCfg().stt.provider = 'local-stt';
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(5000);
    recStop('user');
    await vi.waitFor(() => expect(srv.calls.some(u => u.endsWith('/inference'))).toBe(true));
    srv.release('whisper');
    await vi.waitFor(() => expect(n.tsource).toBe('whisper-local'));
    expect(n.transcript).toEqual([['me', SPLIT_JOINED, 0, 4]]);
    srv.release('llm');
    await vi.waitFor(() => expect(proc.noteId).toBeNull());
  });

  it('file tải lên chạy whisper.cpp: chữ có dấu bị tách giữa hai đoạn được ghép thành "kế hoạch"', async () => {
    const srv = servers(SPLIT_SEGMENTS);
    aiCfg().stt.provider = 'local-stt';
    const n = newNote();
    db.set('a-up', new Blob(['x']));
    Object.assign(n, { audio: { id: 'a-up', mime: 'audio/wav', size: 1, duration: 4, createdAt: 1, imported: true, name: 'xin-chao.wav' }, transcript: [], tsource: 'whisper-pending' });
    // Như importAudio (src/transcript/import.ts) sau khi lưu file
    const done = whisperTranscribe(n.id, { confirmed: true });
    await vi.waitFor(() => expect(srv.calls.some(u => u.endsWith('/inference'))).toBe(true));
    srv.release('whisper'); await done;
    expect(n.tsource).toBe('whisper-local');
    expect(n.transcript).toEqual([['me', SPLIT_JOINED, 0, 4]]);
  });

  it('GA-27 tự xử lý bật, không có whisper.cpp (lời thoại mẫu): đi thẳng tới bước tóm tắt trên thanh dưới', async () => {
    const srv = servers();
    const n = newNote(); await startReal(n);
    expect(n.tsource).toBe('model-sample');
    await vi.advanceTimersByTimeAsync(12000);
    expect(n.transcript.length).toBeGreaterThan(0);
    recStop('user');
    await vi.waitFor(() => expect(proc.stage).toBe('Summarizing'));
    expect(modalTitle()).toBeNull();
    expect(srv.calls.some(u => u.endsWith('/inference'))).toBe(false);
    srv.release('llm');
    await vi.waitFor(() => expect(proc.noteId).toBeNull());
    expect(n.enhanced.generated).toBe(true);
  });

  it('GA-32 tắt tự xử lý → hộp Xem lại; đổi tên người nói, Giữ file, Lưu: tên mới hiện trong lời thoại, file còn, chưa tóm tắt', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    state.settings.autoEnhance = false;
    const n = newNote(); history.replaceState(null, '', '#/note/' + n.id);
    await startReal(n);
    await vi.advanceTimersByTimeAsync(12000);
    expect(n.transcript.some(l => l[0] === 'minh')).toBe(true);
    recStop('user'); await vi.advanceTimersByTimeAsync(10);
    expect(modalTitle()).toBe('Review recording');
    (document.querySelector('[data-spk="minh"]') as HTMLInputElement).value = 'Anh Minh';
    expect((document.querySelector('input[name="rv-keep"]:checked') as HTMLInputElement).value).toBe('keep');
    reviewSave(n, 'none');
    await vi.advanceTimersByTimeAsync(500);
    expect(n.speakers).toEqual({ minh: 'Anh Minh' });
    expect(document.querySelector('#view')!.textContent).toContain('Anh Minh');
    expect(n.audio).toBeDefined();
    expect(db.has(n.audio.id)).toBe(true);
    expect(n.enhanced).toBeNull();
    expect(proc.noteId).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(toasts()).toContain('Recording saved.');
  });

  it('GA-32 tắt tự xử lý nhưng là lời thoại mẫu (không có file) thì không mở hộp Xem lại', async () => {
    state.settings.autoEnhance = false;
    const n = newNote();
    Object.assign(rec, { active: true, noteId: n.id, mode: 'sample', seconds: 5 });
    recStop('user');
    expect(modalTitle()).toBeNull();
    expect(toasts()).toContain('Recording stopped.');
  });
});

describe('recStop: không lưu được file ghi âm', () => {
  afterEach(() => { delete (window as any).tawny; });

  it('desktop: giữ file và tự thử lại, không tải file về (#405)', async () => {
    (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true };
    const put = vi.spyOn(AudioDB, 'putDurable').mockRejectedValue(new Error('quota'));
    const dl = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(3000);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    expect(put).toHaveBeenCalled();
    expect(dl).not.toHaveBeenCalled();
    dl.mockRestore();
    expect(toasts()).toContain('Couldn’t save the recording yet. Tawny keeps it and tries again. Don’t quit Tawny.');
    expect(n.audio).toBeFalsy();
    put.mockRestore();
  });
});
