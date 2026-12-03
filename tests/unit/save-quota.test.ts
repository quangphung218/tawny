import { mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { save } from '../../src/data/save';
import { STORE_KEY } from '../../src/data/store';

const MSG = 'Changes weren’t saved because note storage is full. Back up in Settings › Data, then delete some old notes or transcripts.';
const quota = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
const errorToasts = () => document.querySelectorAll('#toast-root .toast-error');

// Một lần lưu thành công trước mỗi test để xoá cờ "đã báo" còn lại từ test trước.
beforeEach(() => { save(); mem.clear(); mountApp(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('save(): bộ nhớ đầy', () => {
  it('báo lỗi một lần dù save() gọi nhiều lần', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(quota);
    expect(() => { save(); save(); }).not.toThrow();
    expect(errorToasts()).toHaveLength(1);
    expect(toasts()[0]).toContain(MSG);
  });

  it('lưu lại được thì lần đầy kế tiếp báo lại', () => {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(quota);
    save();
    expect(errorToasts()).toHaveLength(1);
    spy.mockRestore();
    save();
    expect(mem.has(STORE_KEY)).toBe(true);
    expect(errorToasts()).toHaveLength(1);
    vi.spyOn(localStorage, 'setItem').mockImplementation(quota);
    save();
    expect(errorToasts()).toHaveLength(2);
  });

  it('thông báo lỗi tự ẩn sau 8 giây', () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(localStorage, 'setItem').mockImplementation(quota);
      save();
      const el = errorToasts()[0];
      vi.advanceTimersByTime(7999);
      expect(el.classList.contains('is-leaving')).toBe(false);
      vi.advanceTimersByTime(1);
      expect(el.classList.contains('is-leaving')).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});
