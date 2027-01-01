// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { HOLD_MS, louder, SWITCH_MS, Voices } from '../../src/detect/voices';

/* Tên người đang nói trong cửa sổ nổi, theo mức âm hai kênh (#328, check 3, 4, 5). Nhịp 100 ms như TICK_MS. */
const STEP = 100;
/** Chạy hàm mức âm [mic, sys] theo thời gian; trả các lần đổi tên { at, who } */
function run(ms: number, level: (t: number) => [number, number], v = new Voices(), from = 0) {
  const out: { at: number; who: string }[] = []; let was = v.who;
  for (let t = from + STEP; t <= from + ms; t += STEP) { const who = v.push(...level(t - from), t); if (who !== was) { out.push({ at: t - from, who }); was = who; } }
  return out;
}

it('louder: dưới ngưỡng là im; lệch dưới 1,5 lần là cả hai', () => {
  expect([louder(0.05, 0.05), louder(0.3, 0), louder(0, 0.3), louder(0.3, 0.25), louder(0.3, 0.1), louder(0.2, 0.35)]).toEqual(['', 'me', 'them', 'both', 'me', 'them']);
});

describe('Voices', () => {
  it('người khác nói: có tên trong 0,5 giây (check 3)', () => {
    const c = run(1000, () => [0, 0.4]); expect(c).toHaveLength(1); expect(c[0].who).toBe('them'); expect(c[0].at).toBeLessThanOrEqual(500); expect(c[0].at).toBeGreaterThanOrEqual(SWITCH_MS);
  });
  it('tiếng ngắn dưới 0,3 giây không đổi tên', () => {
    const v = new Voices(); run(2000, () => [0.4, 0], v); expect(v.who).toBe('me');
    expect(run(3000, t => (t % 1000 > 0 && t % 1000 <= 200 ? [0, 0.4] : [0, 0]), v, 2000)).toEqual([]);
  });
  it('hai bên thay nhau nói mỗi 0,5 giây trong 20 giây: đổi tối đa một lần mỗi 1,2 giây, vẫn có đổi (check 4)', () => {
    const c = run(20_000, t => (Math.floor((t - 1) / 500) % 2 ? [0, 0.4] : [0.4, 0]));
    expect(c.length).toBeGreaterThan(5);
    for (let i = 1; i < c.length; i++) expect(c[i].at - c[i - 1].at).toBeGreaterThanOrEqual(HOLD_MS);
  });
  it('hai người cùng nói to ngang nhau: cả hai (check 5); một bên to hơn 1,5 lần thì về một người', () => {
    const v = new Voices(); run(2000, () => [0.4, 0], v);
    expect(run(2000, () => [0.4, 0.35], v, 2000).map(x => x.who)).toEqual(['both']);
    expect(run(2000, () => [0.1, 0.4], v, 4000).map(x => x.who)).toEqual(['them']);
  });
  it('im lặng giữ tên cuối', () => {
    const v = new Voices(); run(1000, () => [0, 0.4], v); expect(run(10_000, () => [0, 0], v, 1000)).toEqual([]); expect(v.who).toBe('them');
  });
});
