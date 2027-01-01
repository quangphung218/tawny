import { mountApp } from './helpers/env';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from '../../src/core/toast';

/* #392: hết chỗ trống cạnh hộp thoại thì thông báo chờ (.is-waiting, overlays/toast-place.ts); lúc chờ không tính vào thời gian hiện */
beforeEach(() => { mountApp(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const el = () => document.querySelector('#toast-root .toast');

it('đang chờ thì không hết giờ; hiện ra rồi mới đếm đủ', () => {
  toast('Đã lưu', 'success', 3000); el()!.classList.add('is-waiting'); vi.advanceTimersByTime(20_000); expect(el()).not.toBeNull();
  el()!.classList.remove('is-waiting'); vi.advanceTimersByTime(2900); expect(el()!.classList.contains('is-leaving')).toBe(false);
  vi.advanceTimersByTime(700); expect(el()).toBeNull();
});
it('không phải chờ: tự tắt đúng giờ', () => { toast('Đã lưu', 'success', 3000); vi.advanceTimersByTime(3200); expect(el()).toBeNull(); });
