import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { clearPending, media, PENDING_KEY, recStart, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { checkRecovery, recoverSave, recovery } from '../../src/recording/recovery';

// jsdom không có IndexedDB: kho file ghi âm trong bộ nhớ, cùng giao diện với AudioDB.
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

const MIME = 'audio/webm;codecs=opus';
const meta = () => JSON.parse(localStorage.getItem(PENDING_KEY)!);
const text = async (b: Blob) => new TextDecoder().decode(await b.arrayBuffer());
function newNote() { const n: any = blankNote('Họp dài'); state.notes.unshift(n); return n; }
async function startReal(n: any) { await startCapture(n, (await getMic()) as unknown as FakeStream); }

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(recovery, { blob: null, meta: null });
  history.replaceState(null, '', '#/home');
  installMedia({ 'default': 0.05 });
  await listMics();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Bản ghi dở lưu từng mẩu', () => {
  it('mỗi 5 giây chỉ lưu các chunk mới dưới khoá pending-<số>, meta ghi số mẩu', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(5000);
    // MediaRecorder giả phát 1 KB mỗi giây
    expect(db.get('pending-0')!.size).toBe(5 * 1024);
    expect(meta()).toMatchObject({ noteId: n.id, mime: MIME, seconds: 5, parts: 1 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(db.get('pending-0')!.size).toBe(5 * 1024);
    expect(db.get('pending-1')!.size).toBe(5 * 1024);
    expect(meta()).toMatchObject({ seconds: 10, parts: 2 });
    expect(db.has('pending')).toBe(false);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('lưu một mẩu bị lỗi thì lần sau lưu lại đúng mẩu đó, kèm chunk mới', async () => {
    const n = newNote(); await startReal(n);
    const put = vi.spyOn(AudioDB, 'put').mockRejectedValueOnce(new Error('quota'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(db.size).toBe(0);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).toHaveBeenLastCalledWith('pending-0', expect.any(Blob));
    expect(db.get('pending-0')!.size).toBe(10 * 1024);
    expect(meta().parts).toBe(1);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('lần lưu đầu treo quá 5 giây thì lần kế bị bỏ qua; xong rồi lưu tiếp phần còn lại ở mẩu liền kề', async () => {
    const n = newNote(); await startReal(n);
    // Mỗi chunk mang số thứ tự riêng để kiểm thứ tự, thiếu hay trùng khi ghép
    const onData = media.recorder.ondataavailable; let i = 0;
    media.recorder.ondataavailable = () => onData({ data: new Blob([`c${i++};`]) });
    let finish!: () => void;
    const put = vi.spyOn(AudioDB, 'put').mockImplementationOnce((id, b) => new Promise<void>(r => { finish = () => { db.set(id, b); r(); }; }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenLastCalledWith('pending-0', expect.any(Blob));
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();

    await vi.advanceTimersByTimeAsync(2000);
    finish(); await vi.advanceTimersByTimeAsync(0);
    expect(await text(db.get('pending-0')!)).toBe('c0;c1;c2;c3;c4;');
    expect(meta().parts).toBe(1);

    await vi.advanceTimersByTimeAsync(3000);
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith('pending-1', expect.any(Blob));
    expect(await text(db.get('pending-1')!)).toBe(Array.from({ length: 10 }, (_, k) => `c${k + 5};`).join(''));
    expect([...db.keys()].sort()).toEqual(['pending-0', 'pending-1']);
    expect(meta()).toMatchObject({ seconds: 15, parts: 2 });

    // Trang đóng giữa chừng: khôi phục ghép đủ 15 chunk theo thứ tự
    await checkRecovery();
    expect(await text(recovery.blob)).toBe(Array.from({ length: 15 }, (_, k) => `c${k};`).join(''));
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('khôi phục kiểu mới: ghép các mẩu theo thứ tự từ mẩu 0', async () => {
    const n = newNote();
    db.set('pending-0', new Blob(['HEAD'])); db.set('pending-1', new Blob(['-B'])); db.set('pending-2', new Blob(['-C']));
    localStorage.setItem(PENDING_KEY, JSON.stringify({ noteId: n.id, title: n.title, mime: MIME, seconds: 15, parts: 3, at: 1 }));
    await checkRecovery();
    expect(modalTitle()).toBe('Recover the unfinished recording?');
    expect(await text(recovery.blob)).toBe('HEAD-B-C');
    expect(recovery.blob.type).toBe(MIME);
    await recoverSave();
    expect(n.audio).toMatchObject({ recovered: true, mime: MIME, duration: 15 });
    expect(n.recLang).toBe(state.settings.language); // #318: chép lời sau này theo ngôn ngữ lúc này, dù đổi giao diện
    expect(await text(db.get(n.audio.id)!)).toBe('HEAD-B-C');
    expect([...db.keys()].some(k => k.startsWith('pending'))).toBe(false);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('khôi phục kiểu mới: thiếu mẩu giữa thì chỉ lấy phần liền từ mẩu 0; thiếu mẩu 0 thì không hỏi', async () => {
    const n = newNote();
    db.set('pending-0', new Blob(['HEAD'])); db.set('pending-2', new Blob(['-C']));
    localStorage.setItem(PENDING_KEY, JSON.stringify({ noteId: n.id, title: n.title, mime: MIME, seconds: 15, parts: 3, at: 1 }));
    await checkRecovery();
    expect(await text(recovery.blob)).toBe('HEAD');

    mountApp(); db.delete('pending-0'); recovery.blob = null;
    await checkRecovery();
    expect(modalTitle()).toBeNull();
    expect(db.size).toBe(0);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('khôi phục kiểu cũ: một khoá pending, meta không có parts', async () => {
    const n = newNote(); n.recLang = 'vi';
    db.set('pending', new Blob(['OLD'], { type: MIME }));
    localStorage.setItem(PENDING_KEY, JSON.stringify({ noteId: n.id, title: n.title, mime: MIME, seconds: 7, at: 1 }));
    await checkRecovery();
    expect(modalTitle()).toBe('Recover the unfinished recording?');
    expect(await text(recovery.blob)).toBe('OLD');
    await recoverSave();
    expect(n.audio).toMatchObject({ recovered: true, mime: MIME, duration: 7 });
    expect(n.recLang).toBe('vi'); // ngôn ngữ lúc ghi thắng Cài đặt lúc khôi phục
    expect(db.has('pending')).toBe(false);
  });

  it('clearPending xoá pending cũ, mọi pending-* và meta, giữ file ghi âm khác', async () => {
    db.set('pending', new Blob(['x'])); db.set('pending-0', new Blob(['a'])); db.set('pending-11', new Blob(['b'])); db.set('a-1', new Blob(['keep']));
    localStorage.setItem(PENDING_KEY, '{}');
    clearPending(); await vi.advanceTimersByTimeAsync(0);
    expect([...db.keys()]).toEqual(['a-1']);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });
});

/* #87: renderer crash (hết bộ nhớ) trong lúc Dừng ghi đang lưu file cuối (vài chục MB) thì pending-* là phần duy nhất còn lại.
   Chỉ xoá chúng sau khi ghi chú đã trỏ tới file mới. */
describe('Dừng ghi: giữ bản ghi dở tới khi file cuối đã lưu', () => {
  const pendingKeys = () => [...db.keys()].filter(k => k.startsWith('pending')).sort();
  /** Lần lưu file cuối (khoá không phải pending-*) treo tới khi gọi release() */
  function holdFinalPut() {
    const real = AudioDB.put; let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    vi.spyOn(AudioDB, 'put').mockImplementation(async (id, b) => { if (!String(id).startsWith('pending')) await held; return real(id, b); });
    return () => release();
  }

  it('lưu file cuối còn dở: meta và pending-* vẫn còn; lưu xong mới xoá', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pendingKeys()).toEqual(['pending-0', 'pending-1']);
    const release = holdFinalPut();
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    // Đã ngừng lưu mẩu mới; renderer crash lúc này thì lần mở sau vẫn hỏi khôi phục được 10 giây đã ghi
    expect(media.persist).toBeNull();
    expect(meta()).toMatchObject({ noteId: n.id, parts: 2 });
    expect(pendingKeys()).toEqual(['pending-0', 'pending-1']);
    expect(n.audio).toBeFalsy();
    release(); await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toMatchObject({ duration: 10 });
    expect(db.get(n.audio.id)!.size).toBe(11 * 1024);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(pendingKeys()).toEqual([]);
    expect(JSON.parse(localStorage.getItem('tawny-v1')!).notes.find((x: any) => x.id === n.id).audio.id).toBe(n.audio.id);
  });

  it('bắt đầu ghi mới ngay khi lần dừng trước còn đang lưu: không hỏi khôi phục nhầm, file cũ đầy đủ', async () => {
    recCfg().precheck = false; recCfg().source = 'mic';
    const a = newNote(); await startReal(a);
    await vi.advanceTimersByTimeAsync(10_000);
    const release = holdFinalPut();
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    const b = newNote();
    const next = recStart(b.id, { confirmed: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(modalTitle()).toBeNull();
    expect(rec.active).toBe(false);
    release(); await vi.advanceTimersByTimeAsync(3000); await next;
    expect(modalTitle()).toBeNull();
    expect(a.audio).toMatchObject({ duration: 10 });
    expect(a.audio.recovered).toBeUndefined();
    expect(db.get(a.audio.id)!.size).toBe(11 * 1024);
    expect(rec.active).toBe(true);
    expect(rec.noteId).toBe(b.id);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('một mẩu pending đang lưu dở lúc dừng: chờ nó xong rồi mới xoá, không để lại mẩu hay meta', async () => {
    const n = newNote(); await startReal(n);
    let finishPart!: () => void;
    vi.spyOn(AudioDB, 'put').mockImplementationOnce((id, b) => new Promise<void>(r => { finishPart = () => { db.set(id, b); r(); }; }));
    await vi.advanceTimersByTimeAsync(5000);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toBeFalsy();
    finishPart(); await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toMatchObject({ duration: 5 });
    expect(pendingKeys()).toEqual([]);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });
});

