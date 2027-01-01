// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { opusMs, webmGaps } from '../../src/transcript/webm-gaps';
import { PACKET_MS, times, videoTrack, webm } from './helpers/webm';

/* #404: chỗ mất âm thanh trong file ghi, đọc từ mốc của các gói Opus. */
const gaps = (t: number[], opts = {}) => webmGaps(webm(t, opts).buffer).map(g => [+g.at.toFixed(2), +g.len.toFixed(2)]);

describe('chỗ mất âm thanh trong webm', () => {
  it('file liền, mốc lệch vài mili giây: không có chỗ nào', () => { expect(gaps(times(30))).toEqual([]); expect(gaps(times(30).map((t, i) => t + (i * 7) % 5))).toEqual([]); });
  it('mất 1,02 giây ở hai chỗ: đúng chỗ (tính trong âm thanh đã giải mã) và đúng độ dài', () => { expect(gaps(times(30, [[6, 7.02], [18, 19.02]]))).toEqual([[6, 1.02], [16.98, 1.02]]); });
  it('các gói tới trễ rồi được phát bù: không phải mất', () => { const t = times(30).map(x => (x >= 9000 && x < 11000 ? 11000 + (x - 9000) / 1000 : x)); expect(gaps(t)).toEqual([]); });
  it('vừa trễ vừa mất: chỉ tính phần mất', () => { const t = times(30, [[9, 9.6]]).map(x => (x >= 9600 && x < 10800 ? 10800 : x)); expect(gaps(t)).toEqual([[9, 0.6]]); });
  it('mất nhiều mẩu nhỏ: cộng lại đủ, không chỗ nào lệch quá một gói', () => { const t = times(60).map(x => Math.round(x + x / 1000 * 5)); const g = gaps(t); expect(g.reduce((s, x) => s + x[1], 0)).toBeGreaterThan(0.2); expect(Math.max(...g.map(x => x[1]))).toBeLessThan(0.1); });
  it('máy ngủ 8 giờ giữa lúc ghi: không chèn, chỗ mất sau đó vẫn đúng', () => { const t = times(30, [[18, 19.02]]).map(x => (x >= 9000 ? x + 8 * 3600e3 : x)); expect(gaps(t)).toEqual([[18, 1.02]]); });
  it('có thêm track hình ở trước; tiếng không phải Opus; không phải webm; file cụt: không lỗi', () => {
    expect(gaps(times(30, [[6, 7.02]]), { before: [videoTrack()] })).toEqual([[6, 1.02]]); expect(gaps(times(30, [[6, 7.02]]), { codec: 'A_VORBIS' })).toEqual([]);
    expect(webmGaps(new Uint8Array([1, 2, 3]).buffer)).toEqual([]); expect(webmGaps(new ArrayBuffer(0))).toEqual([]);
    const whole = webm(times(30, [[6, 7.02]])); for (const n of [5, 40, 90, whole.length - 5]) expect(() => webmGaps(whole.slice(0, n).buffer)).not.toThrow(); expect(webmGaps(whole.slice(0, whole.length - 5).buffer)).toHaveLength(1);
  });
  it('độ dài gói Opus theo byte đầu', () => { expect([opusMs(0x58), opusMs(0xfc), opusMs(0xf8), opusMs(0xe1), opusMs(0xfb, 3)]).toEqual([PACKET_MS, 20, 20, 5, 60]); });
});
