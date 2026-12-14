import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMediaRecorder, installMedia } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { trayAction } from '../../src/desktop/menubar';
import { det, detectRec } from '../../src/detect';
import { onClick } from '../../src/events/click';
import { paletteItems } from '../../src/overlays/palette';
import { closeModal } from '../../src/overlays/modal';
import { afterRender } from '../../src/router';
import { media, recStop } from '../../src/recording/capture';
import { listMics } from '../../src/recording/devices';
import { pre } from '../../src/recording/precheck';
import { recovery } from '../../src/recording/recovery';

/* #232: Ghi âm ngay (Trang chủ, ⌘K), menubar, thẻ phát hiện tạo ghi chú mới trước hộp Kiểm tra trước khi ghi. Huỷ hộp đó (Huỷ, Esc,
   nút đóng) hay huỷ đếm ngược thì ghi chú còn rỗng bị xoá và quay lại màn trước; Bắt đầu ghi thì ghi chú được giữ và ghi như cũ. */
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

function click(action: string, data: Record<string, string> = {}) {
  const b = document.createElement('button'); b.dataset.action = action; Object.assign(b.dataset, data); document.body.appendChild(b);
  onClick({ target: b, preventDefault() {} }); b.remove();
}
const savedIds = () => (JSON.parse(mem.get('tawny-v1') || '{"notes":[]}').notes as any[]).map(n => n.id);
/** Router mở ghi chú mới với ?rec=1: hẹn recStart, chờ tới khi hộp Kiểm tra hiện ra */
async function openPrecheck() {
  const id = state.notes[0].id;
  expect(location.hash).toBe('#/note/' + id + '?rec=1');
  afterRender({ name: 'note', arg: id + '?rec=1' });
  await vi.advanceTimersByTimeAsync(400);
  expect(modalTitle()).toBe('Check before recording');
  return id;
}

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().precheck = true; recCfg().source = 'mic'; recCfg().consentAsk = false;
  Object.assign(rec, { active: false, starting: false, opening: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(recovery, { blob: null, meta: null });
  history.replaceState(null, '', '#/home');
  installMedia({ 'default': 0.05 });
  await listMics();
});
afterEach(async () => {
  if (rec.active) { recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  closeModal(true); vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('#232 huỷ bước kiểm tra sau Ghi âm ngay', () => {
  it('Trang chủ › Ghi âm ngay › Huỷ: không còn ghi chú mới (state và bản lưu), micro đã trả, quay về Trang chủ', async () => {
    const count = state.notes.length;
    click('new-rec');
    expect(state.notes.length).toBe(count + 1);
    const id = await openPrecheck();
    const stream = pre.stream; expect(stream).not.toBeNull();
    click('close-modal');
    await vi.advanceTimersByTimeAsync(200);
    expect(modalTitle()).toBeNull();
    expect(state.notes.length).toBe(count);
    expect(state.notes.some(n => n.id === id)).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(savedIds()).not.toContain(id);
    expect(stream.getTracks().every((tr: any) => tr.readyState === 'ended')).toBe(true);
    expect(location.hash).toBe('#/home');
    // Lặp lại: không tích thêm ghi chú rỗng
    click('new-rec'); await openPrecheck(); click('close-modal');
    expect(state.notes.length).toBe(count);
  });

  it('⌘K › Ghi âm ngay › đóng hộp (Esc, nút đóng: closeModal): không còn ghi chú mới, quay về màn đang mở', async () => {
    history.replaceState(null, '', '#/tasks');
    const count = state.notes.length;
    const cmd = paletteItems('').find(i => i.icon === 'mic')!;
    cmd.run();
    expect(state.notes.length).toBe(count + 1);
    await openPrecheck();
    closeModal();
    expect(state.notes.length).toBe(count);
    expect(location.hash).toBe('#/tasks');
  });

  it('Bắt đầu ghi: ghi chú được giữ và đang ghi; dừng ghi rồi vẫn còn', async () => {
    const count = state.notes.length;
    click('new-rec');
    const id = await openPrecheck();
    click('pc-start');
    await vi.advanceTimersByTimeAsync(3000);
    expect(rec).toMatchObject({ active: true, noteId: id });
    expect(FakeMediaRecorder.instances.length).toBeGreaterThan(0);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(2000);
    expect(state.notes.length).toBe(count + 1);
    expect(state.notes.some(n => n.id === id)).toBe(true);
  });

  it('huỷ đếm ngược sau Bắt đầu ghi: ghi chú rỗng cũng bị xoá', async () => {
    recCfg().countdown = true;
    const count = state.notes.length;
    click('new-rec');
    const id = await openPrecheck();
    click('pc-start');
    await vi.advanceTimersByTimeAsync(1500);
    const cancel = document.querySelector<HTMLButtonElement>('.countdown button'); expect(cancel).not.toBeNull();
    cancel!.click();
    await vi.advanceTimersByTimeAsync(100);
    expect(rec.active).toBe(false);
    expect(state.notes.some(n => n.id === id)).toBe(false);
    expect(state.notes.length).toBe(count);
  });

  it('ghi chú đã có nội dung hay đã đổi tên thì không xoá', async () => {
    click('new-rec');
    let id = await openPrecheck();
    state.notes[0].raw = 'Ghi kịp một dòng';
    click('close-modal');
    expect(state.notes.some(n => n.id === id)).toBe(true);
    expect(location.hash).toBe('#/note/' + id);

    history.replaceState(null, '', '#/home');
    click('new-rec');
    id = await openPrecheck();
    state.notes[0].title = 'Họp với Linda';
    click('close-modal');
    expect(state.notes.some(n => n.id === id)).toBe(true);
  });

  it('nút Ghi âm của ghi chú có sẵn (kể cả ghi chú rỗng) › Huỷ: ghi chú vẫn còn', async () => {
    const n: any = blankNote('Họp rỗng có sẵn'); state.notes.unshift(n);
    history.replaceState(null, '', '#/note/' + n.id + '?rec=1');
    await openPrecheck();
    click('close-modal');
    expect(state.notes.some(x => x.id === n.id)).toBe(true);
  });

  it('menubar và thẻ phát hiện (ghi nhanh tạo ghi chú mới) › Huỷ: không còn ghi chú mới', async () => {
    const count = state.notes.length;
    trayAction('start');
    expect(state.notes.length).toBe(count + 1);
    await openPrecheck();
    click('close-modal');
    expect(state.notes.length).toBe(count);

    history.replaceState(null, '', '#/home');
    det.card = { kind: 'app', app: 'Zoom' }; detectRec();
    expect(state.notes.length).toBe(count + 1);
    await openPrecheck();
    click('close-modal');
    expect(state.notes.length).toBe(count);
  });
});
