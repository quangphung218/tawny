import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';

/* Phím tắt toàn cục phía renderer (src/desktop/shortcut.ts) với window.tawny.shortcut giả: dùng chung luồng của menubar */

const spies = vi.hoisted(() => ({ go: vi.fn(), recStop: vi.fn() }));
vi.mock('../../src/router', async orig => ({ ...(await orig<typeof import('../../src/router')>()), go: spies.go }));
vi.mock('../../src/recording/capture', async orig => ({ ...(await orig<typeof import('../../src/recording/capture')>()), recStop: spies.recStop }));
const { initShortcut, shortcutToggle } = await import('../../src/desktop/shortcut');

let onToggle: (() => void) | null = null;
beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes.length = 0;
  Object.assign(rec, { active: false, paused: false, starting: false, opening: false, noteId: null, seconds: 0, mode: null });
  history.replaceState(null, '', '#/home');
  spies.go.mockClear(); spies.recStop.mockClear();
  (window as any).tawny = { platform: 'darwin', shortcut: { onToggle: (cb: () => void) => { onToggle = cb; } } };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('shortcutToggle', () => {
  it('chưa ghi: vào ghi chú nhanh với ?rec=1 (luồng bắt đầu ghi hiện có)', () => {
    shortcutToggle();
    expect(state.notes).toHaveLength(1);
    expect(spies.go).toHaveBeenCalledWith('note/' + state.notes[0].id + '?rec=1');
  });

  it('đang ghi: gọi recStop', () => {
    Object.assign(rec, { active: true, noteId: 'x' });
    shortcutToggle();
    expect(spies.recStop).toHaveBeenCalledTimes(1);
    expect(spies.go).not.toHaveBeenCalled();
  });

  it('đang chuẩn bị ghi (starting): không bắt đầu thêm, chỉ nhắc', () => {
    rec.starting = true;
    shortcutToggle();
    expect(spies.go).not.toHaveBeenCalled();
    expect(spies.recStop).not.toHaveBeenCalled();
    expect(state.notes).toHaveLength(0);
    expect(document.querySelector('#toast-root .toast')?.textContent).toContain('Getting ready to record');
  });

  // QA-004: lần bắt đầu trước còn trên đường (router đã hẹn recStart, hoặc địa chỉ còn ?rec=1 chưa xử lý)
  it.each([
    ['router đã hẹn recStart', () => { rec.opening = true; }],
    ['địa chỉ còn ?rec=1', () => { history.replaceState(null, '', '#/note/n1?rec=1'); }],
  ])('đang chờ bắt đầu (%s): không tạo ghi chú, không dừng, chỉ nhắc', (_label, arrange) => {
    arrange();
    shortcutToggle();
    expect(spies.go).not.toHaveBeenCalled();
    expect(spies.recStop).not.toHaveBeenCalled();
    expect(state.notes).toHaveLength(0);
    expect(document.querySelector('#toast-root .toast')?.textContent).toContain('Getting ready to record');
  });

  // Đang ghi A, bấm Ghi âm ở thẻ Sắp họp của B: router không xoá ?rec=1 khi đang ghi, phím tắt vẫn phải dừng được
  it('đang ghi, địa chỉ còn ?rec=1 của ghi chú khác: phím tắt vẫn dừng ghi', () => {
    Object.assign(rec, { active: true, noteId: 'a' });
    history.replaceState(null, '', '#/note/b?rec=1');
    shortcutToggle();
    expect(spies.recStop).toHaveBeenCalledTimes(1);
    expect(spies.go).not.toHaveBeenCalled();
    expect(document.querySelector('#toast-root .toast')?.textContent ?? '').not.toContain('Getting ready to record');
  });

  it('chưa onboarding: không ghi, nhắc làm quen', () => {
    state.settings.onboarded = false;
    shortcutToggle();
    expect(spies.go).not.toHaveBeenCalled();
    expect(document.querySelector('#toast-root .toast')?.textContent).toContain('Finish getting started');
  });
});

describe('initShortcut', () => {
  it('đăng ký nghe lần bấm phím; bản web (không có shortcut) không làm gì', () => {
    initShortcut();
    expect(onToggle).toBe(shortcutToggle);
  });
  it('bản web không lỗi', () => {
    delete (window as any).tawny;
    expect(() => initShortcut()).not.toThrow();
  });
});
