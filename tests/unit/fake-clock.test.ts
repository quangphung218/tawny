import { freezeTime } from './helpers/env';
import { afterEach, expect, it, vi } from 'vitest';

/* Đồng hồ giả của helpers/env: các interval cùng hạn chạy theo thứ tự tạo, như Chromium (keepIntervalOrder) */
afterEach(() => { vi.useRealTimers(); });

it('interval 1 giây tạo trước chạy trước interval 5 giây ở cùng thời điểm, ở mọi vòng', () => {
  freezeTime(); let n = 0; const seen: number[] = [];
  setInterval(() => { n++; }, 1000); setInterval(() => { seen.push(n); }, 5000);
  vi.advanceTimersByTime(20_000);
  expect(seen).toEqual([5, 10, 15, 20]);
});

it('interval tạo sau chạy sau; clearInterval dừng đúng interval; vi.useRealTimers trả lại hàm thật', () => {
  const real = globalThis.setInterval; freezeTime(); const log: string[] = [];
  setInterval(() => log.push('5'), 5000); const one = setInterval(() => log.push('1'), 1000);
  vi.advanceTimersByTime(5000); expect(log.slice(-2)).toEqual(['5', '1']);
  clearInterval(one); log.length = 0; vi.advanceTimersByTime(5000); expect(log).toEqual(['5']);
  vi.useRealTimers(); expect(globalThis.setInterval).toBe(real);
});
