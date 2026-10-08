import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh, load, STORE_KEY } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';
import { clearSample, firstRunDone, isSampleNote, markFirstRun, restoreSample, sampleNotes } from '../../src/screens/first-run';
import { ob } from '../../src/screens/onboarding';

/** Bấm một nút có data-action như người dùng (đi qua bộ lắng nghe click duy nhất). */
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', transcript: [], enhanced: null, raw: '', ...extra });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  ui.current = null; ui.scroll = {};
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('first-run: nhận ra ghi chú mẫu', () => {
  it('isSampleNote đúng với mọi id của makeNotes(), sai với ghi chú tự tạo', () => {
    for (const n of makeNotes()) expect(isSampleNote(n.id)).toBe(true);
    expect(isSampleNote('n-abc123')).toBe(false);
    expect(isSampleNote('')).toBe(false);
  });
});

describe('first-run: clearSample và hoàn tác', () => {
  it('xoá mọi ghi chú mẫu, giữ ghi chú tự tạo; restoreSample đưa về đúng thứ tự cũ', () => {
    state.notes.splice(2, 0, own('n-mine-a') as any);
    state.notes.push(own('n-mine-b') as any);
    const before = state.notes.map(n => n.id);
    const removed = clearSample();
    expect(removed).toHaveLength(makeNotes().length);
    expect(state.notes.map(n => n.id)).toEqual(['n-mine-a', 'n-mine-b']);
    expect(state.settings.sampleCleared).toBe(true);
    restoreSample(removed);
    expect(state.notes.map(n => n.id)).toEqual(before);
    expect(state.settings.sampleCleared).toBe(false);
  });

  it('ghi chú mẫu có ghi âm: bỏ audio khỏi ghi chú, bản sao không trỏ vào file đã xoá', () => {
    state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 1, duration: 1, createdAt: 0 };
    const removed = clearSample();
    expect(removed[0].note.audio).toBeUndefined();
  });

  it('hoàn tác không nhân đôi ghi chú đã có lại', () => {
    const removed = clearSample();
    restoreSample(removed); restoreSample(removed);
    expect(state.notes).toHaveLength(makeNotes().length);
  });
});

describe('first-run: chỉ ob-finish tạo settings.firstRun', () => {
  it('dữ liệu mới, dữ liệu cũ đã onboard và dữ liệu tải lại đều không có firstRun', () => {
    expect(fresh().settings.firstRun).toBeUndefined();
    mem.clear();
    const old = fresh(); old.settings.onboarded = true;
    localStorage.setItem(STORE_KEY, JSON.stringify(old));
    expect(load().settings.firstRun).toBeUndefined();
  });

  it('bấm Đồng ý và bắt đầu thì có firstRun, Trang chủ hiện dải mẫu và thẻ 3 bước', () => {
    state.settings.onboarded = false; render();
    ob.agree = true;
    const b = document.createElement('button'); b.dataset.action = 'ob-finish'; document.body.appendChild(b);
    click(b);
    expect(state.settings.firstRun).toEqual({ dismissed: false, done: {} });
    open('#/home');
    expect($('.sample-bar')?.textContent).toContain(`${makeNotes().length} ghi chú mẫu`);
    expect(document.querySelectorAll('.start-card .start-step')).toHaveLength(3);
    // Thẻ nằm sau hero nên nút Ghi âm ngay vẫn là new-rec đầu tiên
    expect($('[data-action="new-rec"]')?.closest('.hero')).not.toBeNull();
  });

  it('người dùng đã onboard từ trước không thấy dải mẫu hay thẻ', () => {
    open('#/home');
    expect($('.sample-bar')).toBeNull();
    expect($('.start-card')).toBeNull();
  });
});

describe('first-run: đánh dấu bước', () => {
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; });

  it('ghi chú mẫu không làm xong bước nào', () => {
    expect(firstRunDone()).toEqual({ record: false, summary: false, tasks: false });
  });

  it('ghi chú tự tạo có lời thoại hoặc ghi âm: xong bước 1; có tóm tắt: xong bước 2', () => {
    state.notes.push(own('n-a', { audio: { id: 'x', mime: 'audio/webm', size: 1, duration: 1, createdAt: 0 } }) as any);
    expect(firstRunDone()).toMatchObject({ record: true, summary: false });
    state.notes.push(own('n-b', { transcript: [['me', 'xin chào']], enhanced: makeNotes()[0].enhanced }) as any);
    expect(firstRunDone()).toMatchObject({ record: true, summary: true });
  });

  it('đã xong thì không quay lại khi xoá ghi chú', () => {
    state.notes.push(own('n-a', { transcript: [['me', 'xin chào']] }) as any);
    firstRunDone();
    state.notes = state.notes.filter(n => n.id !== 'n-a');
    expect(firstRunDone().record).toBe(true);
  });

  it('mở #/tasks đánh dấu bước 3 và đọc qua #sr-live', () => {
    open('#/tasks');
    expect(state.settings.firstRun!.done.tasks).toBe(true);
    vi.advanceTimersByTime(50);
    expect($('#sr-live')?.textContent).toBe('Xong bước 3 trên 3 của hướng dẫn Bắt đầu: Xem việc cần làm.');
    expect(markFirstRun('tasks')).toBe('');
  });

  it('xong cả 3 bước: câu thông báo riêng và thẻ chúc mừng', () => {
    state.settings.firstRun!.done = { record: true, summary: true };
    expect(markFirstRun('tasks')).toBe('Xong cả 3 bước. Bạn đã sẵn sàng dùng Cú Nốt.');
    open('#/home');
    expect($('.start-card h2')?.textContent).toBe('Bạn đã sẵn sàng!');
  });

  it('không có firstRun hoặc đã ẩn thì không đánh dấu', () => {
    state.settings.firstRun!.dismissed = true;
    expect(markFirstRun('tasks')).toBe('');
    delete state.settings.firstRun;
    expect(markFirstRun('tasks')).toBe('');
  });

  it('bước 1 chưa xong: bước 2 khoá, nút Ghi âm thử vô hiệu khi đang ghi', () => {
    rec.active = true; open('#/home');
    expect($('.start-step.is-later .step-hint')?.textContent).toBe('Cần xong bước 1 trước.');
    const b = $('.start-card [data-action="new-rec"]');
    expect(b?.getAttribute('aria-disabled')).toBe('true');
    expect(b?.getAttribute('title')).toBe('Đang ghi một cuộc họp khác');
  });
});

describe('first-run: Ẩn hướng dẫn và Xoá dữ liệu mẫu', () => {
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; open('#/home'); });

  it('Ẩn hướng dẫn: lưu dismissed, focus về Ghi âm ngay, không hiện lại sau tải lại', () => {
    click($('[data-action="first-run-dismiss"]'));
    expect($('.start-card')).toBeNull();
    expect(document.activeElement?.closest('.hero')).not.toBeNull();
    expect(toasts().join()).toContain('Đã ẩn hướng dẫn Bắt đầu.');
    expect(load().settings.firstRun?.dismissed).toBe(true);
  });

  it('Hoàn tác ẩn: thẻ hiện lại', () => {
    click($('[data-action="first-run-dismiss"]'));
    $('#toast-root [data-toast-undo]')!.click();
    expect($('.start-card')).not.toBeNull();
    expect(state.settings.firstRun!.dismissed).toBe(false);
  });

  it('Xoá dữ liệu mẫu: hỏi xác nhận (focus Huỷ), xoá, Hoàn tác khôi phục đúng thứ tự', () => {
    const before = state.notes.map(n => n.id);
    click($('[data-action="sample-clear"]'));
    expect(modalTitle()).toBe('Xoá dữ liệu mẫu?');
    expect(document.activeElement?.textContent).toBe('Huỷ');
    expect($('#modal-root .btn-danger')?.textContent).toBe('Xoá dữ liệu mẫu');
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(sampleNotes()).toHaveLength(0);
    expect($('.sample-bar')).toBeNull();
    expect(toasts().join()).toContain(`Đã xoá ${before.length} ghi chú mẫu.`);
    $('#toast-root [data-toast-undo]')!.click();
    expect(state.notes.map(n => n.id)).toEqual(before);
    expect($('.sample-bar')).not.toBeNull();
  });
});
