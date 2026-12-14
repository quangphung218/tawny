import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMediaRecorder, installMedia, type MediaEnv } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote, noteById } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { trayAction } from '../../src/desktop/menubar';
import { onClick } from '../../src/events/click';
import { afterRender } from '../../src/router';
import { closeModal, openModal } from '../../src/overlays/modal';
import { media, PENDING_KEY, pendingPart, recStop } from '../../src/recording/capture';
import { draftCount } from '../../src/recording/draft';
import { listMics } from '../../src/recording/devices';
import { recNow } from '../../src/recording/live';
import { recovery } from '../../src/recording/recovery';

/* #232: Ghi âm ngay (Home, ⌘K, menubar, phím tắt) tạo ghi chú trước bước Kiểm tra trước khi ghi. Huỷ bước đó (Huỷ, Esc, nút X,
   hộp lỗi micro, hộp giải thích quyền) thì không còn ghi chú trống. Bấm Bắt đầu thì ghi chú còn và đang ghi. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); },
    delPrefix: async (prefix: string) => { [...db.keys()].filter(k => k.startsWith(prefix)).forEach(k => db.delete(k)); }, clear: async () => { db.clear(); },
  },
}));

let env: MediaEnv;
function click(action: string, data: Record<string, string> = {}) {
  const b = document.createElement('button'); b.dataset.action = action; Object.assign(b.dataset, data); document.body.appendChild(b);
  onClick({ target: b, preventDefault() {} }); b.remove();
}
/** Router xử lý ?rec=1 (hẹn recStart 250 ms), rồi chờ quyền micro, mở micro */
async function routeRec() {
  const [id, qs] = location.hash.replace('#/note/', '').split('?');
  afterRender({ name: 'note', arg: id + (qs ? '?' + qs : '') });
  await vi.advanceTimersByTimeAsync(1500);
  return id;
}
/** Hẹn setTimeout(0) của bước dọn nháp chạy xong, và hộp đang mờ đi được gỡ */
const flush = () => vi.advanceTimersByTimeAsync(400);

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().precheck = true; recCfg().source = 'mic'; recCfg().lastOk = null;
  Object.assign(rec, { active: false, starting: false, opening: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(recovery, { blob: null, meta: null });
  history.replaceState(null, '', '#/home');
  env = installMedia({ 'default': 0.05 });
  await listMics();
});
afterEach(async () => {
  if (rec.active) { recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  closeModal(true); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('#232 huỷ bước Kiểm tra trước khi ghi không để lại ghi chú trống', () => {
  const cancels: Array<[string, () => void]> = [
    ['nút Huỷ', () => click('close-modal')],
    ['nút X ở đầu hộp', () => onClick({ target: document.querySelector<HTMLElement>('#modal-root .modal-head [data-action="close-modal"]')!, preventDefault() {} })],
    ['Esc, bấm ra ngoài hộp (closeModal)', () => closeModal()],
  ];
  for (const [name, cancel] of cancels) {
    it(`Ghi âm ngay ở Home rồi ${name}: số ghi chú không đổi, về lại Home, micro đã tắt`, async () => {
      const count = state.notes.length;
      click('new-rec'); expect(state.notes.length).toBe(count + 1);
      const id = await routeRec();
      expect(modalTitle()).toBe('Check before recording');
      cancel(); await flush();
      expect(state.notes.length).toBe(count);
      expect(noteById(id)).toBeFalsy();
      expect([...mem.values()].join('\n')).not.toContain(id);
      expect(location.hash).toBe('#/home');
      expect(env.streams.every(s => s.track.stop.mock.calls.length > 0)).toBe(true);
    });
  }

  it('⌘K Ghi âm ngay (recNow) từ màn Ghi chú rồi Huỷ: không còn ghi chú, về lại màn Ghi chú', async () => {
    history.replaceState(null, '', '#/notes');
    const count = state.notes.length;
    recNow(); await routeRec();
    click('close-modal'); await flush();
    expect(state.notes.length).toBe(count);
    expect(location.hash).toBe('#/notes');
  });

  it('menubar / phím tắt / menu app (noteForQuickRec) rồi Huỷ: không còn ghi chú', async () => {
    const count = state.notes.length;
    trayAction('start'); expect(state.notes.length).toBe(count + 1);
    await routeRec(); expect(modalTitle()).toBe('Check before recording');
    click('close-modal'); await flush();
    expect(state.notes.length).toBe(count);
  });

  it('Bắt đầu ở hộp kiểm tra: ghi chú còn, đang ghi, dừng ghi xong vẫn còn', async () => {
    const count = state.notes.length;
    click('new-rec'); const id = await routeRec();
    const cb = document.querySelector<HTMLInputElement>('#pc-consent'); if (cb) cb.checked = true;
    click('pc-start'); await vi.advanceTimersByTimeAsync(2000); await flush();
    expect(rec.active).toBe(true); expect(rec.noteId).toBe(id);
    expect(state.notes.length).toBe(count + 1);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(2000); closeModal(true); await flush();
    expect(noteById(id)).toBeTruthy();
  });

  it('micro lỗi (không mở được): đóng hộp lỗi thì không còn ghi chú; Thử lại thì vẫn còn tới khi huỷ', async () => {
    const count = state.notes.length;
    env.getUserMedia.mockRejectedValue(Object.assign(new Error('busy'), { name: 'NotReadableError' }));
    click('new-rec'); const id = await routeRec();
    expect(document.querySelector('#modal-root [data-action="rec-retry"]')).not.toBeNull();
    click('rec-retry', { note: id }); await vi.advanceTimersByTimeAsync(1500); await flush();
    expect(noteById(id)).toBeTruthy();
    expect(document.querySelector('#modal-root [data-action="rec-retry"]')).not.toBeNull();
    closeModal(); await flush();
    expect(state.notes.length).toBe(count);
  });

  it('chưa cấp quyền: hộp giải thích, bấm Để sau thì không còn ghi chú; Tiếp tục thì tới hộp kiểm tra', async () => {
    const count = state.notes.length;
    env.permission = 'prompt';
    click('new-rec'); const id = await routeRec();
    expect(document.querySelector('#modal-root [data-action="perm-continue"]')).not.toBeNull();
    click('perm-continue', { note: id }); await vi.advanceTimersByTimeAsync(1500); await flush();
    expect(modalTitle()).toBe('Check before recording'); expect(noteById(id)).toBeTruthy();
    click('close-modal'); await flush();
    expect(state.notes.length).toBe(count);
  });

  it('Dùng bản mẫu ở hộp lỗi micro: ghi chú còn và ghi mẫu', async () => {
    env.getUserMedia.mockRejectedValue(Object.assign(new Error('busy'), { name: 'NotReadableError' }));
    click('new-rec'); const id = await routeRec();
    click('rec-sample', { note: id }); await flush();
    expect(rec.active).toBe(true); expect(noteById(id)).toBeTruthy();
  });

  it('ghi chú đã có chữ (hoặc đổi tiêu đề) lúc huỷ thì giữ', async () => {
    click('new-rec'); const id = await routeRec();
    noteById(id)!.raw = 'Ghi chú đã gõ';
    click('close-modal'); await flush();
    expect(noteById(id)).toBeTruthy();
    click('new-rec'); const id2 = await routeRec();
    noteById(id2)!.title = 'Họp nhóm';
    click('close-modal'); await flush();
    expect(noteById(id2)).toBeTruthy();
  });

  it('Ghi âm trên ghi chú có sẵn rồi Huỷ: ghi chú có sẵn (kể cả rỗng) không bị xoá', async () => {
    const n: any = blankNote('Họp có sẵn'); state.notes.unshift(n); const count = state.notes.length;
    history.replaceState(null, '', '#/note/' + n.id + '?rec=1'); await routeRec();
    expect(modalTitle()).toBe('Check before recording');
    click('close-modal'); await flush();
    expect(state.notes.length).toBe(count); expect(noteById(n.id)).toBeTruthy();
  });

  it('Ghi âm ngay lần hai (menubar) lúc hộp kiểm tra của lần một còn mở, rồi Huỷ: không còn ghi chú nào, về Home', async () => {
    const count = state.notes.length;
    click('new-rec'); const a = await routeRec();
    const first = env.streams[env.streams.length - 1];
    trayAction('start'); const b = await routeRec();
    // Micro của hộp lần một tắt ngay khi hộp lần hai thay nó (precheck.ts: chỉ dòng guard đầu precheckModal dừng luồng cũ)
    expect(env.streams.length).toBeGreaterThan(1); expect(first.track.readyState).toBe('ended');
    expect(env.streams[env.streams.length - 1].track.readyState).toBe('live');
    // Nháp lần một (rỗng, luồng đã bị thay) được xoá ngay khi tạo nháp lần hai
    expect(b).not.toBe(a); expect(state.notes.length).toBe(count + 1); expect(noteById(a)).toBeFalsy(); expect(modalTitle()).toBe('Check before recording');
    click('close-modal'); await flush();
    expect(state.notes.length).toBe(count); expect(noteById(a)).toBeFalsy(); expect(noteById(b)).toBeFalsy();
    expect(location.hash).toBe('#/home'); expect(draftCount()).toBe(0);
  });

  it('Ghi âm ngay lần hai rồi Bắt đầu: ghi chú đang ghi còn, nháp lần một bị xoá', async () => {
    const count = state.notes.length;
    click('new-rec'); const a = await routeRec();
    trayAction('start'); const b = await routeRec();
    const cb = document.querySelector<HTMLInputElement>('#pc-consent'); if (cb) cb.checked = true;
    click('pc-start'); await vi.advanceTimersByTimeAsync(2000); await flush();
    expect(rec.active).toBe(true); expect(rec.noteId).toBe(b);
    expect(noteById(a)).toBeFalsy(); expect(state.notes.length).toBe(count + 1);
  });

  it('link Đổi trong hộp kiểm tra (đóng hộp, mở Cài đặt): ghi chú bị xoá, ở lại Cài đặt', async () => {
    const count = state.notes.length;
    click('new-rec'); await routeRec();
    // Thẻ <a href="#/settings#recording" data-action="close-modal">: handler đóng hộp, trình duyệt đổi địa chỉ trong cùng lần bấm
    click('close-modal'); history.replaceState(null, '', '#/settings#recording'); await flush();
    expect(state.notes.length).toBe(count);
    expect(location.hash).toBe('#/settings#recording');
  });

  const pending = () => {
    db.set(pendingPart(0), new Blob([new Uint8Array(2048)], { type: 'audio/webm' }));
    mem.set(PENDING_KEY, JSON.stringify({ noteId: 'n-cu', title: 'Họp cũ', mime: 'audio/webm', seconds: 30, parts: 1, at: 1 }));
  };
  it('hộp khôi phục bản ghi dở, chọn Bỏ: nháp bị xoá, về Home', async () => {
    pending(); const count = state.notes.length;
    click('new-rec'); await routeRec();
    expect(modalTitle()).toBe('Recover the unfinished recording?');
    click('recover-drop'); document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click(); await flush();
    expect(state.notes.length).toBe(count); expect(location.hash).toBe('#/home');
  });

  it('hộp khôi phục, chọn Lưu: nháp bị xoá, bản ghi vào ghi chú khôi phục và mở ghi chú đó', async () => {
    pending(); const count = state.notes.length;
    click('new-rec'); const id = await routeRec();
    click('recover-save'); await vi.advanceTimersByTimeAsync(50); await flush();
    expect(noteById(id)).toBeFalsy();
    const restored = state.notes.find(n => n.title === 'Họp cũ')!;
    expect(restored.audio).toBeTruthy(); expect(state.notes.length).toBe(count + 1);
    expect(location.hash).toBe('#/note/' + restored.id);
  });

  it('Bắt đầu ở hộp kiểm tra rồi đếm ngược 3 giây: ghi chú không bị xoá trong lúc đếm (đang chuẩn bị ghi)', async () => {
    recCfg().countdown = true;
    click('new-rec'); const id = await routeRec();
    const cb = document.querySelector<HTMLInputElement>('#pc-consent'); if (cb) cb.checked = true;
    click('pc-start'); await vi.advanceTimersByTimeAsync(500);
    expect(document.querySelector('.countdown')).not.toBeNull(); expect(noteById(id)).toBeTruthy();
    await vi.advanceTimersByTimeAsync(4000);
    expect(rec.active).toBe(true); expect(rec.noteId).toBe(id); expect(noteById(id)).toBeTruthy();
  });

  it('đã ghi (bản mẫu) rồi dừng trước khi có lời thoại: ghi chú không còn là nháp, đóng hộp sau đó không xoá', async () => {
    env.getUserMedia.mockRejectedValue(Object.assign(new Error('busy'), { name: 'NotReadableError' }));
    click('new-rec'); const id = await routeRec();
    click('rec-sample', { note: id }); await flush();
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(100);
    expect(noteById(id)!.transcript).toHaveLength(0);
    openModal({ title: 'x', body: '' }); closeModal(); await flush();
    expect(noteById(id)).toBeTruthy();
  });

  it('huỷ đếm ngược: không còn ghi chú', async () => {
    recCfg().precheck = false; recCfg().countdown = true;
    const count = state.notes.length;
    click('new-rec'); await routeRec();
    document.querySelector<HTMLElement>('.countdown button')!.click(); await flush();
    expect(state.notes.length).toBe(count);
  });
});
