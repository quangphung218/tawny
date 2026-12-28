import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, FakeMediaRecorder, installMedia, type FakeStream, type MediaEnv } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, recOpening, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { trayAction } from '../../src/desktop/menubar';
import { det, detectRec } from '../../src/detect';
import { onClick } from '../../src/events/click';
import { afterRender } from '../../src/router';
import { closeModal } from '../../src/overlays/modal';
import { media, PENDING_KEY, pendingPart, recStart, recStop, startCapture } from '../../src/recording/capture';
import { fakeStream } from './helpers/media';
import { getMic, listMics } from '../../src/recording/devices';
import { recovery } from '../../src/recording/recovery';

/* Lỗi luồng ghi âm từ đợt review 2026-10-20 (#1–#4): bắt đầu ghi chạy song song, xoá khi đang ghi để lại file,
   recorder tự dừng làm mất bản ghi, đóng hộp khôi phục rồi ghi mới làm mất bản dở. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));
import { AudioDB } from '../../src/data/audio-db';

let env: MediaEnv;
function newNote() { const n: any = blankNote('Họp thử'); state.notes.unshift(n); return n; }
async function startReal(n: any) { await startCapture(n, (await getMic()) as unknown as FakeStream); }
function click(action: string, data: Record<string, string> = {}) {
  const b = document.createElement('button'); b.dataset.action = action; Object.assign(b.dataset, data); document.body.appendChild(b);
  onClick({ target: b, preventDefault() {} }); b.remove();
}
const confirmOk = () => document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click();
/** Khoá file ghi âm thật (không phải mẩu dự phòng pending-*) */
const audioKeys = () => [...db.keys()].filter(k => !k.startsWith('pending'));
/** recStart chờ đo mức micro (~0,9 giây, ensureLiveMic) và đếm ngược 3 giây bằng đồng hồ giả: chạy đồng hồ tới khi xong */
async function settle<T>(p: Promise<T>, ms = 5000) { await vi.advanceTimersByTimeAsync(ms); return p; }

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().precheck = false; recCfg().source = 'mic';
  Object.assign(rec, { active: false, starting: false, opening: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(recovery, { blob: null, meta: null });
  history.replaceState(null, '', '#/home');
  env = installMedia({ 'default': 0.05 });
  await listMics();
});
afterEach(async () => {
  if (rec.active) { recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  closeModal(true); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('#1 bắt đầu ghi lần hai trong lúc lần một còn đang chuẩn bị', () => {
  beforeEach(() => { recCfg().countdown = true; });

  it('bấm Ghi âm lần nữa trong lúc đếm ngược: chỉ một MediaRecorder, một luồng micro, đồng hồ đếm đơn', async () => {
    const n = newNote();
    const first = recStart(n.id, { confirmed: true });
    // 0,5 giây: đang đo mức micro, chưa hiện đếm ngược (phím r lọt qua ở đây)
    await vi.advanceTimersByTimeAsync(500);
    expect(rec.active).toBe(false);
    const second = recStart(n.id, { confirmed: true });
    // 1,5 giây: đang đếm ngược
    await vi.advanceTimersByTimeAsync(1000);
    const third = recStart(n.id, { confirmed: true });
    await settle(Promise.all([first, second, third]));
    expect(rec.active).toBe(true);
    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(env.getUserMedia).toHaveBeenCalledTimes(1);
    const s0 = rec.seconds;
    await vi.advanceTimersByTimeAsync(5000);
    expect(rec.seconds - s0).toBe(5);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(2000);
    expect(rec.seconds).toBe(0);
    expect(env.streams.every(s => s.track.readyState === 'ended')).toBe(true);
  });

  it('menubar Bắt đầu ghi và thẻ phát hiện bị bỏ qua khi đang chuẩn bị ghi', async () => {
    const n = newNote();
    const first = recStart(n.id, { confirmed: true });
    await vi.advanceTimersByTimeAsync(500);
    trayAction('start');
    det.card = { kind: 'app', app: 'Zoom' }; detectRec();
    expect(location.hash).toBe('#/home');
    await settle(first);
    expect(FakeMediaRecorder.instances).toHaveLength(1);
  });

  it('Ghi âm ngay lúc đang chuẩn bị ghi: không tạo thêm ghi chú trống', async () => {
    const n = newNote(); const count = state.notes.length;
    const first = recStart(n.id, { confirmed: true });
    await vi.advanceTimersByTimeAsync(500);
    click('new-rec');
    expect(state.notes.length).toBe(count);
    await settle(first);
    expect(FakeMediaRecorder.instances).toHaveLength(1);
  });

  // QA-004 (docs/qa/bugs.md): rec.starting chỉ bật khi recStart chạy, sau hashchange và 250 ms router hẹn
  it('bấm đúp Ghi âm ngay (lần hai trước khi router xử lý ?rec=1): một ghi chú mới', () => {
    const count = state.notes.length;
    click('new-rec'); click('new-rec');
    expect(state.notes.length).toBe(count + 1);
  });

  it('bấm Ghi âm ngay, menubar, thẻ phát hiện sau khi router đã hẹn recStart: không tạo thêm ghi chú, chỉ một lần ghi', async () => {
    const count = state.notes.length;
    click('new-rec');
    const id = state.notes[0].id;
    afterRender({ name: 'note', arg: id + '?rec=1' });
    expect(location.hash).toBe('#/note/' + id);
    click('new-rec');
    trayAction('start');
    det.card = { kind: 'app', app: 'Zoom' }; detectRec();
    expect(state.notes.length).toBe(count + 1);
    expect(location.hash).toBe('#/note/' + id);
    await settle(Promise.resolve());
    expect(rec.active).toBe(true);
    expect(rec.noteId).toBe(id);
    expect(FakeMediaRecorder.instances).toHaveLength(1);
    // Lần ghi sau không bị chặn mãi
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(2000);
    expect(recOpening()).toBe(false);
  });

  it('Bắt đầu ở hộp kiểm tra (startCapture) lúc đang chuẩn bị hoặc đang ghi: trả micro, không thu thêm', async () => {
    const n = newNote();
    const first = recStart(n.id, { confirmed: true });
    await vi.advanceTimersByTimeAsync(500);
    const s1 = fakeStream('default', 0.05);
    await startCapture(newNote(), s1 as any);
    expect(s1.track.stop).toHaveBeenCalled();
    await settle(first);
    expect(rec.active).toBe(true);
    const s2 = fakeStream('default', 0.05);
    await startCapture(newNote(), s2 as any);
    expect(s2.track.stop).toHaveBeenCalled();
    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(rec.noteId).toBe(n.id);
  });

  it('huỷ đếm ngược thì bắt đầu ghi lại được', async () => {
    const n = newNote();
    const first = recStart(n.id, { confirmed: true });
    await vi.advanceTimersByTimeAsync(1500);
    document.querySelector<HTMLElement>('.countdown button')!.click(); await first;
    expect(rec.starting).toBe(false);
    await settle(recStart(n.id, { confirmed: true }));
    expect(rec.active).toBe(true);
  });
});

describe('#2 xoá khi đang ghi không để lại file ghi âm', () => {
  it('Xoá ghi chú đang ghi: hỏi, dừng ghi, vào thùng rác kèm bản ghi âm; Hoàn tác thì nghe lại được (#316)', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(6000);
    click('delete-note', { note: n.id }); expect(document.querySelector('#modal-root .modal')!.textContent).toMatch(/thùng rác|trash/);
    confirmOk();
    expect(rec.active).toBe(false); expect(state.notes.some(x => x.id === n.id)).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(state.trash!.map(x => x.id)).toEqual([n.id]);
    await vi.advanceTimersByTimeAsync(300); expect(document.querySelector('#modal-root .modal')).toBeNull(); // không mở Xem lại
    // Chỉ còn file của ghi chú, không còn mẩu dự phòng
    expect([...db.keys()]).toEqual([n.audio.id]);
    expect(env.streams[0].track.readyState).toBe('ended');
    document.querySelector<HTMLElement>('[data-toast-undo]')!.click();
    expect(state.notes.find(x => x.id === n.id)!.audio!.id).toBe([...db.keys()][0]);
  });

  it('Xoá ngay khi bản ghi còn đang lưu: không để lại file nào trong kho (#316)', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(6000);
    const put = AudioDB.putDurable; let go!: () => void; const wait = new Promise<void>(r => { go = r; });
    const spy = vi.spyOn(AudioDB, 'putDurable').mockImplementation(async (id: string, b: Blob) => { await wait; return put.call(AudioDB, id, b); });
    click('delete-note', { note: n.id }); confirmOk();
    await vi.advanceTimersByTimeAsync(10); expect(spy).toHaveBeenCalled(); expect(n.audio).toBeFalsy();
    click('trash-delete', { note: n.id }); confirmOk(); await vi.advanceTimersByTimeAsync(10);
    go(); await vi.advanceTimersByTimeAsync(50);
    expect([state.notes.includes(n), state.trash]).toEqual([false, []]);
    expect(db.size).toBe(0);
    spy.mockRestore();
  });

  it('Đặt lại dữ liệu demo khi đang ghi: không còn file nào trong kho', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(6000);
    click('reset-data'); confirmOk();
    await vi.advanceTimersByTimeAsync(10);
    expect(db.size).toBe(0);
    expect(state.notes.some(x => x.audio)).toBe(false);
  });
});

describe('#2 xoá lúc đang chuẩn bị ghi (chưa có rec.active)', () => {
  beforeEach(() => { recCfg().countdown = true; });

  it('Xoá ghi chú: huỷ ghi, trả micro, không có recorder hay file nào', async () => {
    const n = newNote();
    const p = recStart(n.id, { confirmed: true });
    await vi.advanceTimersByTimeAsync(500);
    click('delete-note', { note: n.id }); // chưa ghi gì nên không hỏi (#316)
    await settle(p);
    expect(rec.active).toBe(false);
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(env.streams.every(s => s.track.readyState === 'ended')).toBe(true);
    expect(db.size).toBe(0);
  });

  it('Đặt lại dữ liệu demo khi đang chuẩn bị ghi một ghi chú mẫu (id còn trong dữ liệu mới): vẫn huỷ ghi', async () => {
    const n = state.notes[0];
    const p = recStart(n.id, { confirmed: true });
    await vi.advanceTimersByTimeAsync(500);
    click('reset-data'); confirmOk();
    await settle(p);
    expect(rec.active).toBe(false);
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(env.streams.every(s => s.track.readyState === 'ended')).toBe(true);
  });
});

describe('#3 recorder đã tự dừng (micro bị rút, lỗi encoder)', () => {
  it('micro bị ngắt sau khi recorder tự dừng: vẫn lưu phần đã ghi, tắt micro, đóng AudioContext', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(6000);
    const track = env.streams[0].track; const onEnded = track.onended!;
    // Stream mất track: MediaRecorder tự dừng trước, sự kiện ended của track tới sau
    media.recorder.stop(); await vi.advanceTimersByTimeAsync(0);
    onEnded();
    await vi.advanceTimersByTimeAsync(10);
    expect(rec.active).toBe(false);
    expect(modalTitle()).toBe('Microphone disconnected');
    expect(n.audio).toBeTruthy();
    expect(n.audio.size).toBe(7 * 1024);
    expect(audioKeys()).toEqual([n.audio.id]);
    expect(track.stop).toHaveBeenCalled();
    expect(FakeAudioContext.instances[0].state).toBe('closed');
    expect(media.recorder).toBeNull();
  });

  it('recorder báo lỗi: dừng ghi và lưu phần đã ghi', async () => {
    const n = newNote(); await startReal(n);
    await vi.advanceTimersByTimeAsync(6000);
    const r = media.recorder; r.stop(); await vi.advanceTimersByTimeAsync(0);
    r.onerror?.(new Event('error'));
    await vi.advanceTimersByTimeAsync(10);
    expect(rec.active).toBe(false);
    expect(n.audio).toBeTruthy();
    expect(n.audio.size).toBe(7 * 1024);
    expect(toasts().some(t => t.includes('Recording failed'))).toBe(true);
  });
});

describe('#4 còn bản ghi dang dở mà bắt đầu ghi mới', () => {
  it('hỏi khôi phục trước, không ghi đè các mẩu pending', async () => {
    const old = new Blob([new Uint8Array(2048)], { type: 'audio/webm' });
    db.set(pendingPart(0), old);
    mem.set(PENDING_KEY, JSON.stringify({ noteId: 'n-cu', title: 'Họp cũ', mime: 'audio/webm', seconds: 30, parts: 1, at: 1 }));
    const n = newNote();
    await settle(recStart(n.id, { confirmed: true }));
    expect(modalTitle()).toBe('Recover the unfinished recording?');
    expect(rec.active).toBe(false);
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(db.get(pendingPart(0))).toBe(old);
    expect(mem.has(PENDING_KEY)).toBe(true);
  });

  it('mẩu dự phòng đã mất thì dọn meta và ghi bình thường', async () => {
    mem.set(PENDING_KEY, JSON.stringify({ noteId: 'n-cu', title: 'Họp cũ', mime: 'audio/webm', seconds: 30, parts: 1, at: 1 }));
    const n = newNote();
    await settle(recStart(n.id, { confirmed: true }));
    expect(modalTitle()).not.toBe('Recover the unfinished recording?');
    expect(rec.active).toBe(true);
  });
});
