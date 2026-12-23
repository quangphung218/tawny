import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { TrayAction, TrayRecState } from '../../src/platform/bridge';

/* Icon menubar phía renderer (src/desktop/menubar.ts) với window.tawny.tray giả: Bắt đầu/Dừng ghi và trạng thái gửi lên. */

const spies = vi.hoisted(() => ({ go: vi.fn(), recStop: vi.fn(), quick: vi.fn(), toggle: vi.fn() }));
vi.mock('../../src/router', async orig => ({ ...(await orig<typeof import('../../src/router')>()), go: spies.go }));
vi.mock('../../src/recording/capture', async orig => ({ ...(await orig<typeof import('../../src/recording/capture')>()), recStop: spies.recStop, recTogglePause: () => { spies.toggle(); rec.paused = !rec.paused; } }));
// Giữ hàm thật, chỉ ghi lại lời gọi để chắc menubar dùng chung noteForQuickRec với thẻ phát hiện
vi.mock('../../src/detect', async orig => {
  const m = await orig<typeof import('../../src/detect')>();
  return { ...m, noteForQuickRec: (label: string) => { spies.quick(label); return m.noteForQuickRec(label); } };
});
const { initMenubar, syncTray, trayAction } = await import('../../src/desktop/menubar');

let sent: TrayRecState[] = [];
let onAction: ((a: TrayAction) => void) | null = null;
const NONE = { ask: '', hidden: false, last: '' };
const calNote = (id: string, start: string, end: string) =>
  ({ id, title: 'Họp ' + id, date: '2026-10-02', start, end, calendar: true, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes.length = 0;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  spies.go.mockClear(); spies.recStop.mockClear(); spies.quick.mockClear(); spies.toggle.mockClear();
  sent = [];
  (window as any).tawny = { platform: 'darwin', tray: { state: (s: TrayRecState) => sent.push(s), onAction: (cb: (a: TrayAction) => void) => { onAction = cb; } } };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('menubar: Bắt đầu/Dừng ghi', () => {
  it('Bắt đầu ghi khi không có họp trong lịch: tạo ghi chú “Quick note <giờ>” rồi vào ghi chú với ?rec=1', () => {
    trayAction('start');
    expect(state.notes).toHaveLength(1);
    const n = state.notes[0];
    expect(n.title).toBe('Quick note 13:45');
    expect(spies.quick).toHaveBeenCalledWith('Quick note 13:45');
    expect(spies.go).toHaveBeenCalledWith('note/' + n.id + '?rec=1');
  });

  it('Bắt đầu ghi giữa cuộc họp trong lịch: ghi vào ghi chú của cuộc họp đó, không tạo ghi chú mới', () => {
    state.notes.push(calNote('c1', '13:30', '14:30') as any);
    trayAction('start');
    expect(state.notes).toHaveLength(1);
    expect(spies.go).toHaveBeenCalledWith('note/c1?rec=1');
  });

  it('Bắt đầu ghi khi đang ghi: không làm gì', () => {
    Object.assign(rec, { active: true, noteId: 'x' });
    trayAction('start');
    expect(spies.go).not.toHaveBeenCalled();
    expect(state.notes).toHaveLength(0);
    expect(document.querySelector('#toast-root .toast')).toBeNull();
  });

  it('Bắt đầu ghi khi chưa qua onboarding: không ghi, hiện toast nhắc làm quen', () => {
    state.settings.onboarded = false;
    trayAction('start');
    expect(spies.go).not.toHaveBeenCalled();
    expect(spies.quick).not.toHaveBeenCalled();
    expect(state.notes).toHaveLength(0);
    expect(document.querySelector('#toast-root .toast')?.textContent).toContain('Finish getting started before recording.');
  });

  it('Dừng ghi gọi recStop khi đang ghi, bỏ qua khi không ghi', () => {
    trayAction('stop');
    expect(spies.recStop).not.toHaveBeenCalled();
    Object.assign(rec, { active: true, noteId: 'x' });
    trayAction('stop');
    expect(spies.recStop).toHaveBeenCalledTimes(1);
  });

  it('#176 Tạm dừng / Ghi tiếp là ý định: chỉ đảo khi trạng thái khác, không ghi thì bỏ qua', () => {
    trayAction('pause'); trayAction('resume');
    expect(spies.toggle).not.toHaveBeenCalled();
    Object.assign(rec, { active: true, paused: false, noteId: 'x' });
    trayAction('pause');
    expect(spies.toggle).toHaveBeenCalledTimes(1); expect(rec.paused).toBe(true);
    // Menu cũ (dựng trước khi người dùng tạm dừng trong cửa sổ) vẫn hiện Tạm dừng: bấm lần nữa không chạy lại bản ghi
    trayAction('pause');
    expect(spies.toggle).toHaveBeenCalledTimes(1); expect(rec.paused).toBe(true);
    trayAction('resume');
    expect(spies.toggle).toHaveBeenCalledTimes(2); expect(rec.paused).toBe(false);
    trayAction('resume');
    expect(spies.toggle).toHaveBeenCalledTimes(2); expect(rec.paused).toBe(false);
    expect(spies.recStop).not.toHaveBeenCalled();
  });

  it('#176 Tạm dừng từ menubar khi có hộp thoại đang mở: vẫn chạy như Dừng ghi (không mở hộp, không đóng hộp đang gõ)', () => {
    document.querySelector('#modal-root')!.innerHTML = '<div class="modal"><input id="typing" value="đang gõ"></div>';
    Object.assign(rec, { active: true, paused: false, noteId: 'x' });
    trayAction('pause');
    expect(rec.paused).toBe(true);
    expect((document.querySelector('#typing') as HTMLInputElement).value).toBe('đang gõ');
  });
});

describe('menubar: trạng thái ghi', () => {
  it('initMenubar đăng ký nghe action và gửi trạng thái mỗi giây khi đổi', () => {
    state.notes.push(calNote('c2', '13:30', '14:30') as any);
    initMenubar();
    expect(onAction).toBe(trayAction);
    Object.assign(rec, { active: true, paused: false, noteId: 'c2', seconds: 5 });
    vi.advanceTimersByTime(1000);
    expect(sent.at(-1)).toEqual({ active: true, paused: false, seconds: 5, title: 'Họp c2', companion: NONE });
    // Không đổi thì không gửi lại
    const count = sent.length;
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(count);
    rec.seconds = 6; vi.advanceTimersByTime(1000);
    expect(sent.at(-1)).toEqual({ active: true, paused: false, seconds: 6, title: 'Họp c2', companion: NONE });
    rec.paused = true; vi.advanceTimersByTime(1000);
    expect(sent.at(-1)).toMatchObject({ active: true, paused: true });
    Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0 });
    syncTray();
    expect(sent.at(-1)).toEqual({ active: false, paused: false, seconds: 0, title: '', companion: NONE });
  });

  it('bản web (không có window.tawny.tray) không gửi gì', () => {
    delete (window as any).tawny;
    Object.assign(rec, { active: true, noteId: 'web', seconds: 99 });
    expect(() => syncTray()).not.toThrow();
    expect(sent).toHaveLength(0);
  });
});
