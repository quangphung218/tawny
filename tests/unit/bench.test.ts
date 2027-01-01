// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compareSpeed, median } from './helpers/bench';

/* compareSpeed (helpers/bench.ts) với đồng hồ giả: cài nhanh tốn 1 ms, cài chậm 3 ms (tỉ lệ thật 3). Máy bận trong một quãng
   [from, to) của đồng hồ: mỗi lần chạy bắt đầu trong quãng đó tốn thêm 4 ms, như runner CI dùng chung bị tiến trình khác chiếm CPU. */
function clock(from: number, to: number) {
  let t = 0;
  const cost = (ms: number) => () => { t += ms + (t >= from && t < to ? 4 : 0); };
  return { now: () => t, fast: cost(1), slow: cost(3) };
}
/** Cách đo cũ của attach-times.test.ts: 7 lần cài nhanh liền nhau rồi 7 lần cài chậm, tỉ lệ hai median */
function sequential(fast: () => void, slow: () => void, now: () => number) {
  fast(); slow();
  const time = (f: () => void) => { const t0 = now(); f(); return now() - t0; };
  const a = Array.from({ length: 7 }, () => time(fast)); const b = Array.from({ length: 7 }, () => time(slow));
  return median(b) / median(a);
}

describe('compareSpeed: máy bận một quãng không làm lệch tỉ lệ', () => {
  it('đối chứng: đo cả loạt rồi mới đo loạt kia thì quãng bận rơi trọn vào loạt cài nhanh, tỉ lệ 3 đo ra dưới 3', () => {
    const c = clock(4, 40);
    expect(sequential(c.fast, c.slow, c.now)).toBeLessThan(3);
  });
  for (const [name, from, to] of [['đầu', 8, 50], ['giữa', 25, 65], ['cuối', 40, 130]] as const) {
    it(`quãng bận ở ${name}: tỉ lệ vẫn đúng 3, median từng cài đúng thời gian thật`, () => {
      const c = clock(from, to);
      expect(compareSpeed(c.fast, c.slow, { now: c.now })).toEqual({ fast: 1, slow: 3, ratio: 3 });
      // Quãng bận có rơi vào lúc đo: không bận thì 2 lần làm ấm + 15 vòng tốn đúng 68 ms
      expect(c.now()).toBeGreaterThan(68);
    });
  }
  it('không bận: 68 ms, tỉ lệ 3', () => {
    const c = clock(0, 0);
    expect(compareSpeed(c.fast, c.slow, { now: c.now })).toEqual({ fast: 1, slow: 3, ratio: 3 });
    expect(c.now()).toBe(68);
  });
  it('đổi thứ tự mỗi vòng: cài chạy trước không luôn là một cài', () => {
    const order: string[] = [];
    compareSpeed(() => { order.push('f'); }, () => { order.push('s'); }, { rounds: 4, warm: 0, now: () => 0 });
    expect(order.join('')).toBe('fssffssf');
  });
});
