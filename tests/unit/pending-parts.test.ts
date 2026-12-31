import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { blankNote } from '../../src/data/query';
import { save } from '../../src/data/save';
import { dropHeld } from '../../src/data/unsaved';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { clearPending, media, PENDING_KEY, PENDING_META, recStart, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { checkRecovery, recoverSave, recovery } from '../../src/recording/recovery';

// jsdom không có IndexedDB: kho file ghi âm trong bộ nhớ, cùng giao diện với AudioDB.
const db = vi.hoisted(() => new Map<string, any>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));

const MIME = 'audio/webm;codecs=opus';
const meta = () => db.get(PENDING_META);
const text = async (b: Blob) => new TextDecoder().decode(await b.arrayBuffer());
function newNote() { const n: any = blankNote('Họp dài'); state.notes.unshift(n); return n; }
async function startReal(n: any) { await startCapture(n, (await getMic()) as unknown as FakeStream); }

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp(); dropHeld();
  replaceState(fresh()); state.settings.onboarded = true;
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(recovery, { blob: null, meta: null, dropped: false });
  history.replaceState(null, '', '#/home');
  installMedia({ 'default': 0.05 });
  await listMics();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Bản ghi dở lưu từng mẩu', () => {
  it('mỗi 5 giây chỉ lưu các chunk mới dưới khoá pending-<số>, pending-meta ghi số giây của từng mẩu', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(5000);
    // MediaRecorder giả phát 1 KB mỗi giây
    expect(db.get('pending-0')!.size).toBe(5 * 1024);
    expect(meta()).toMatchObject({ noteId: n.id, mime: MIME, secs: [5] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(db.get('pending-0')!.size).toBe(5 * 1024);
    expect(db.get('pending-1')!.size).toBe(5 * 1024);
    expect(meta()).toMatchObject({ secs: [5, 10] });
    expect(db.has('pending')).toBe(false);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('lưu một mẩu bị lỗi thì lần sau lưu lại đúng mẩu đó, kèm chunk mới', async () => {
    const n = newNote(); await startReal(n);
    const put = vi.spyOn(AudioDB, 'putAll').mockRejectedValueOnce(new Error('quota'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(db.size).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).toHaveBeenLastCalledWith([['pending-0', expect.any(Blob)], [PENDING_META, expect.anything()]]);
    expect(db.get('pending-0')!.size).toBe(10 * 1024);
    expect(meta().secs).toEqual([10]);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('lần lưu đầu treo quá 5 giây thì lần kế bị bỏ qua; xong rồi lưu tiếp phần còn lại ở mẩu liền kề', async () => {
    const n = newNote(); await startReal(n);
    // Mỗi chunk mang số thứ tự riêng để kiểm thứ tự, thiếu hay trùng khi ghép
    const onData = media.recorder.ondataavailable; let i = 0;
    media.recorder.ondataavailable = () => onData({ data: new Blob([`c${i++};`]) });
    let finish!: () => void;
    const put = vi.spyOn(AudioDB, 'putAll').mockImplementationOnce(list => new Promise<void>(r => { finish = () => { for (const [id, v] of list) db.set(id, v); r(); }; }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenLastCalledWith([['pending-0', expect.any(Blob)], [PENDING_META, expect.anything()]]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).toHaveBeenCalledTimes(1);
    expect(db.size).toBe(0);

    await vi.advanceTimersByTimeAsync(2000);
    finish(); await vi.advanceTimersByTimeAsync(0);
    expect(await text(db.get('pending-0')!)).toBe('c0;c1;c2;c3;c4;');
    // Lưu xong ở giây 12, nhưng mẩu chỉ có 5 giây
    expect(meta().secs).toEqual([5]);

    await vi.advanceTimersByTimeAsync(3000);
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith([['pending-1', expect.any(Blob)], [PENDING_META, expect.anything()]]);
    expect(await text(db.get('pending-1')!)).toBe(Array.from({ length: 10 }, (_, k) => `c${k + 5};`).join(''));
    expect([...db.keys()].sort()).toEqual(['pending-0', 'pending-1', PENDING_META]);
    expect(meta()).toMatchObject({ secs: [5, 15] });

    // Trang đóng giữa chừng: khôi phục ghép đủ 15 chunk theo thứ tự
    await checkRecovery();
    expect(await text(recovery.blob)).toBe(Array.from({ length: 15 }, (_, k) => `c${k};`).join(''));
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('khôi phục dữ liệu của 0.3.4: ghép các mẩu theo thứ tự từ mẩu 0', async () => {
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
  const pendingKeys = () => [...db.keys()].filter(k => k.startsWith('pending') && k !== PENDING_META).sort();
  /** Lần lưu file cuối (khoá không phải pending-*) treo tới khi gọi release() */
  function holdFinalPut() {
    const real = AudioDB.putDurable; let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    vi.spyOn(AudioDB, 'putDurable').mockImplementation(async (id, b) => { await held; return real(id, b); });
    return () => release();
  }

  it('lưu file cuối còn dở: meta và pending-* vẫn còn; lưu xong mới xoá', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pendingKeys()).toEqual(['pending-0', 'pending-1']);
    const release = holdFinalPut();
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    // Đã ngừng lưu mẩu mới; renderer crash lúc này thì lần mở sau vẫn hỏi khôi phục được 10 giây đã ghi
    expect(media.persist).toBeNull();
    expect(meta()).toMatchObject({ noteId: n.id, secs: [5, 10] });
    expect(pendingKeys()).toEqual(['pending-0', 'pending-1']);
    expect(n.audio).toBeFalsy();
    release(); await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toMatchObject({ duration: 10 });
    expect(db.get(n.audio.id)!.size).toBe(11 * 1024);
    expect(meta()).toBeUndefined();
    expect(pendingKeys()).toEqual([]);
    expect(JSON.parse(localStorage.getItem('tawny-v1')!).notes.find((x: any) => x.id === n.id).audio.id).toBe(n.audio.id);
  });

  it('bắt đầu ghi mới ngay khi lần dừng trước còn đang lưu: không hỏi khôi phục nhầm, file cũ đầy đủ', async () => {
    recCfg().precheck = false; recCfg().source = 'mic';
    const a = newNote(); await startReal(a);
    await vi.advanceTimersByTimeAsync(10_000);
    const release = holdFinalPut();
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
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
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
  });

  it('một mẩu pending đang lưu dở lúc dừng: chờ nó xong rồi mới xoá, không để lại mẩu hay meta', async () => {
    const n = newNote(); await startReal(n);
    let finishPart!: () => void;
    vi.spyOn(AudioDB, 'putAll').mockImplementationOnce(list => new Promise<void>(r => { finishPart = () => { for (const [id, v] of list) db.set(id, v); r(); }; }));
    await vi.advanceTimersByTimeAsync(5000);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toBeFalsy();
    finishPart(); await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toMatchObject({ duration: 5 });
    expect(pendingKeys()).toEqual([]);
    expect(meta()).toBeUndefined();
  });
});

/* #303, #305: app bị tắt đột ngột (Force Quit, hết pin). Nguồn là các khoá pending-* trong IndexedDB, không phải localStorage. */
describe('Khôi phục theo các mẩu có thật trên đĩa', () => {
  const put = (...parts: string[]) => parts.forEach((p, i) => db.set(`pending-${i}`, new Blob([p], { type: MIME })));
  const info = (o: object) => db.set(PENDING_META, { noteId: '', title: 'Họp A', mime: MIME, channels: '', micOnly: false, secs: [5], at: 1, ...o });
  const old = (o: object) => localStorage.setItem(PENDING_KEY, JSON.stringify({ noteId: '', title: 'Họp cũ', mime: MIME, seconds: 5, parts: 1, at: 1, ...o }));
  const tick = () => vi.advanceTimersByTimeAsync(10);
  const gapText = 'Part of this recording is missing';
  const modalText = () => document.querySelector('#modal-root')!.textContent!;
  /** App bị tắt: bộ đếm mất, recStop không chạy, localStorage chưa kịp xuống đĩa */
  function kill() { vi.clearAllTimers(); Object.assign(rec, { active: false, mode: null, noteId: null }); localStorage.removeItem(PENDING_KEY); mountApp(); }

  it.each([[6, 5], [12, 10], [40, 40]])('ghi thật %i giây rồi app bị tắt, không còn gì trong localStorage: khôi phục %i giây', async (at, got) => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(at * 1000); kill();
    expect(await checkRecovery()).toBe(true);
    await recoverSave(); await tick();
    expect(n.audio).toMatchObject({ recovered: true, mime: MIME, duration: got, size: got * 1024 });
    expect(n.duration).toBe(1);
    expect([...db.keys()]).toEqual([n.audio.id]);
  });

  it('bản ghi 2 kênh: file khôi phục có channels; chỉ thu được giọng mình thì có micOnly như lúc dừng bình thường', async () => {
    const n = newNote(); await startReal(n); media.channels = 'mic+system'; rec.other = 'wait';
    await vi.advanceTimersByTimeAsync(6000); kill();
    await checkRecovery(); await recoverSave(); await tick();
    expect(n.audio).toMatchObject({ channels: 'mic+system', micOnly: true });
  });

  it('ghi chú có thời lượng theo phút của bản khôi phục', async () => {
    const n = newNote(); put('A', 'B'); info({ noteId: n.id, secs: [5, 200] });
    await checkRecovery(); await recoverSave();
    expect(n.audio).toMatchObject({ duration: 200 }); expect(n.audio.channels).toBeUndefined(); expect(n.audio.micOnly).toBeUndefined();
    expect(n.duration).toBe(3);
  });

  it('localStorage còn thông tin của lần ghi khác: dùng thông tin đi kèm các mẩu', async () => {
    const a = newNote(); const b = newNote();
    old({ noteId: a.id, title: 'Họp khác', seconds: 900, parts: 1 }); put('A', 'B'); info({ noteId: b.id, title: b.title, secs: [5, 10] });
    await checkRecovery(); await recoverSave();
    expect(a.audio).toBeFalsy(); expect(b.audio).toMatchObject({ duration: 10, size: 2 });
  });

  it('mẩu nằm sau số mẩu của pending-meta là của bản ghi khác: không ghép vào, không xoá', async () => {
    const n = newNote(); put('A', 'B', 'X'); info({ noteId: n.id, secs: [5, 10] });
    await checkRecovery(); expect(modalText()).not.toContain(gapText);
    await recoverSave(); await tick();
    expect(await text(db.get(n.audio.id))).toBe('AB'); expect(db.has('pending-2')).toBe(true);
  });

  it.each([['có pending-meta', true], ['của 0.3.4', false]])('thiếu mẩu giữa (%s): báo trong hộp, khôi phục phần trước chỗ thiếu, giữ mẩu còn lại', async (_n, meta) => {
    const n = newNote(); put('HEAD', 'B', 'C', 'D'); db.delete('pending-2');
    if (meta) info({ noteId: n.id, secs: [5, 10, 15, 20] }); else old({ noteId: n.id, seconds: 20, parts: 4 });
    expect(await checkRecovery()).toBe(true); expect(modalText()).toContain(gapText);
    await recoverSave(); await tick();
    expect(await text(db.get(n.audio.id))).toBe('HEADB'); expect(n.audio.duration).toBe(10);
    expect([...db.keys()].filter(k => k.startsWith('pending'))).toEqual(['pending-3']);
    mountApp(); expect(await checkRecovery()).toBe(false); expect(modalTitle()).toBeNull(); expect(db.has('pending-3')).toBe(true);
  });

  it('0.3.4: localStorage ít mẩu hơn trên đĩa: lấy đủ mẩu, thời lượng tính cả mẩu thêm', async () => {
    const n = newNote(); put(...'ABCDEFGHIJKLMNO'); old({ noteId: n.id, title: n.title, seconds: 55, parts: 11 });
    await checkRecovery(); expect(modalText()).not.toContain(gapText); expect(modalText()).toContain('01:15');
    await recoverSave(); await tick();
    expect(n.audio).toMatchObject({ duration: 75, size: 15 }); expect([...db.keys()]).toEqual([n.audio.id]);
  });

  it.each([['mic-tab', 'mic+system'], ['mic', undefined]])('0.3.4 mất hẳn localStorage: vẫn hỏi, lưu vào ghi chú mới; header 2 kênh với nguồn %s thì channels là %s', async (source, channels) => {
    recCfg().source = source as any;
    const count = state.notes.length;
    db.set('pending-0', new Blob([new Uint8Array(40), 'OpusHead', new Uint8Array([1, 2]), new Uint8Array(20)], { type: MIME })); db.set('pending-1', new Blob(['B'], { type: MIME }));
    expect(await checkRecovery()).toBe(true); await recoverSave();
    expect(state.notes).toHaveLength(count + 1);
    expect(state.notes[0]).toMatchObject({ title: 'Untitled recording', duration: 1, audio: { mime: MIME, duration: 10 } });
    expect(state.notes[0].audio!.channels).toBe(channels);
  });

  it('0.3.4 ghi Chỉ micro, bản nâng cấp đã đổi nguồn: header 2 kênh không thành mic+system', async () => {
    recCfg().source = 'mic-tab'; recCfg().lastOk = { micId: 'default', source: 'mic', at: 1 };
    db.set('pending-0', new Blob([new Uint8Array(40), 'OpusHead', new Uint8Array([1, 2]), new Uint8Array(20)], { type: MIME }));
    await checkRecovery(); await recoverSave(); expect(state.notes[0].audio!.channels).toBeUndefined();
  });

  it('0.3.4: localStorage còn trỏ tới ghi chú đã có file của lần ghi trước: không đè file đó', async () => {
    const a = newNote(); a.audio = { id: 'a-1', mime: MIME, size: 9, duration: 60, createdAt: 1 }; db.set('a-1', new Blob(['FILE-CUA-A']));
    put('B1', 'B2'); old({ noteId: a.id, title: a.title, seconds: 60, parts: 12 });
    expect(await checkRecovery()).toBe(true); expect(modalText()).not.toContain(gapText); expect(modalText()).toContain('00:10'); await recoverSave(); await tick();
    expect(a.audio.id).toBe('a-1'); expect(db.has('a-1')).toBe(true);
    expect(state.notes[0]).toMatchObject({ audio: { recovered: true, duration: 10 } });
  });

  it.each([['dừng bình thường, app tắt trước khi xoá mẩu', true], ['0.3.4', false]])('phần còn sót của bản đã lưu (%s): không hỏi, dọn các mẩu', async (_n, meta) => {
    const n = newNote(); n.audio = { id: 'a-1', mime: MIME, size: 5, duration: 12, createdAt: 1 }; db.set('a-1', new Blob(['ABCDE']));
    put('AB', 'C'); if (meta) info({ noteId: n.id, secs: [5, 10] }); else old({ noteId: n.id, seconds: 10, parts: 2 });
    expect(await checkRecovery()).toBe(false); await tick();
    expect(modalTitle()).toBeNull(); expect([...db.keys()]).toEqual(['a-1']); expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('dừng ghi lúc bộ nhớ đầy: ghi chú có file nhưng chưa xuống đĩa thì vẫn hỏi, giữ các mẩu', async () => {
    const n = newNote(); n.audio = { id: 'a-1', mime: MIME, size: 5, duration: 12, createdAt: 1 }; db.set('a-1', new Blob(['ABCDE'])); put('AB', 'C'); info({ noteId: n.id, secs: [5, 10] });
    const real = localStorage.setItem; const full = vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => { if (k === 'tawny-v1') throw new DOMException('full', 'QuotaExceededError'); real.call(localStorage, k, v); });
    expect(save()).toBe(false);
    expect(await checkRecovery()).toBe(true); await tick(); expect(db.has('pending-0') && db.has('pending-1')).toBe(true);
    full.mockRestore(); expect(save()).toBe(true);
  });

  it('bấm Khôi phục hai lần liền: chỉ một file, một ghi chú', async () => {
    const count = state.notes.length; put('A'); info({}); await checkRecovery();
    await Promise.all([recoverSave(), recoverSave()]); await tick();
    expect(state.notes).toHaveLength(count + 1); expect(db.size).toBe(1);
  });

  it('file của ghi chú chỉ giống mẩu đầu: vẫn hỏi, không xoá mẩu nào', async () => {
    const n = newNote(); n.audio = { id: 'a-1', mime: MIME, size: 5, duration: 12, createdAt: 1 }; db.set('a-1', new Blob(['ABXYZ']));
    put('AB', 'C'); info({ secs: [5, 10] });
    expect(await checkRecovery()).toBe(true); await tick();
    expect(db.has('pending-0') && db.has('pending-1')).toBe(true);
  });

  it('lưu file khôi phục hỏng (đĩa đầy): tải về máy và giữ các mẩu, lần mở sau hỏi lại', async () => {
    const n = newNote(); put('A', 'B'); info({ noteId: n.id, secs: [5, 10] });
    URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
    await checkRecovery(); vi.spyOn(AudioDB, 'putDurable').mockRejectedValueOnce(new Error('quota'));
    await recoverSave(); await tick();
    expect(n.audio).toBeFalsy(); expect(db.has('pending-0') && db.has('pending-1') && db.has(PENDING_META)).toBe(true);
    mountApp(); expect(await checkRecovery()).toBe(true);
  });

  it.each([['liệt kê khoá', 'keys'], ['đọc mẩu 0', 'get']] as const)('kho đọc lỗi (%s): lúc mở app không hỏi; bấm Ghi thì báo và không ghi đè; không xoá gì', async (_n, m) => {
    (window as any).indexedDB = {}; recCfg().precheck = false; recCfg().source = 'mic';
    put('A', 'B'); info({ secs: [5, 10] }); old({}); vi.spyOn(AudioDB, m).mockRejectedValue(new Error('idb')); const del = vi.spyOn(AudioDB, 'del');
    expect(await checkRecovery()).toBe(false); expect(modalTitle()).toBeNull();
    const n = newNote(); void recStart(n.id, { confirmed: true }); await vi.advanceTimersByTimeAsync(3000);
    expect(modalTitle()).toBe('Can’t check for an unfinished recording'); expect(rec.active).toBe(false);
    expect(del).not.toHaveBeenCalled(); expect([...db.keys()]).toEqual(['pending-0', 'pending-1', PENDING_META]); expect(localStorage.getItem(PENDING_KEY)).not.toBeNull();
    delete (window as any).indexedDB;
  });

  it.each([['có pending-meta', 'meta'], ['chỉ localStorage', 'ls'], ['mất cả hai', '']])('thiếu mẩu 0 (%s): không hỏi, không xoá mẩu còn lại', async (_n, src) => {
    put('A', 'B'); db.delete('pending-0'); if (src === 'meta') info({ secs: [5, 10] }); if (src === 'ls') old({ parts: 2, seconds: 10 });
    expect(await checkRecovery()).toBe(false); await tick();
    expect(modalTitle()).toBeNull(); expect(db.has('pending-1')).toBe(true); expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('mất cả hai nguồn thông tin và thiếu mẩu giữa: vẫn hỏi và báo thiếu', async () => {
    put('A', 'B', 'C'); db.delete('pending-1');
    expect(await checkRecovery()).toBe(true); expect(modalText()).toContain(gapText); expect(modalText()).toContain('00:05');
  });

  it('khoá pending của bản cũ, mất localStorage: vẫn hỏi', async () => {
    db.set('pending', new Blob(['OLD'], { type: MIME }));
    expect(await checkRecovery()).toBe(true); await recoverSave(); await tick();
    expect(await text(db.get(state.notes[0].audio!.id))).toBe('OLD'); expect(db.has('pending')).toBe(false);
  });

  it('dừng ghi mà file cuối không lưu được, rồi app mở lại: giữ các mẩu, lần ghi sau hỏi khôi phục', async () => {
    recCfg().precheck = false; recCfg().source = 'mic';
    const dl = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {}); URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
    const n = newNote(); await startReal(n); await vi.advanceTimersByTimeAsync(10_000);
    vi.spyOn(AudioDB, 'putDurable').mockRejectedValueOnce(new Error('quota'));
    recStop('user', { silentReview: true }); await tick();
    expect(dl).toHaveBeenCalled(); expect(n.audio).toBeFalsy(); expect([...db.keys()]).toEqual(['pending-0', PENDING_META, 'pending-1']);
    dropHeld(); // app mở lại: file trong bộ nhớ không còn
    void recStart(n.id, { confirmed: true }); await vi.advanceTimersByTimeAsync(3000);
    expect(modalTitle()).toBe('Recover the unfinished recording?'); expect(rec.active).toBe(false);
  });

  it('kho không mở được: báo trước khi ghi; bấm Bỏ bản ghi thì ghi mới được', async () => {
    recCfg().precheck = false; recCfg().source = 'mic'; const n = newNote(); (window as any).indexedDB = {};
    try {
      const err = async () => { throw new Error('open'); };
      for (const k of ['keys', 'del', 'delPrefix'] as const) vi.spyOn(AudioDB, k).mockImplementation(err as any);
      const press = (sel: string) => onClick({ target: document.querySelector(sel), preventDefault() {} } as any);
      void recStart(n.id, { confirmed: true }); await vi.advanceTimersByTimeAsync(3000);
      expect(modalTitle()).toBe('Can’t check for an unfinished recording'); expect(rec.active).toBe(false);
      press('[data-action="recover-drop"]'); document.querySelector<HTMLElement>('[data-action="confirm-ok"]')!.click(); await tick();
      expect(toasts().some(x => x.includes('couldn’t delete the unfinished recording'))).toBe(true);
      void recStart(n.id, { confirmed: true }); await vi.advanceTimersByTimeAsync(3000);
      expect(rec.active).toBe(true);
    } finally { delete (window as any).indexedDB; }
  });

  it('đóng hộp khôi phục bằng Esc rồi ghi mới, localStorage trống: hỏi lại, không đè các mẩu', async () => {
    recCfg().precheck = false; recCfg().source = 'mic'; put('A'); info({}); const n = newNote();
    dropHeld(); // app mở lại: file trong bộ nhớ không còn
    void recStart(n.id, { confirmed: true }); await vi.advanceTimersByTimeAsync(3000);
    expect(modalTitle()).toBe('Recover the unfinished recording?'); expect(rec.active).toBe(false); expect(await text(db.get('pending-0'))).toBe('A');
  });
});
