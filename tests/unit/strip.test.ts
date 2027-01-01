// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { TranscriptLine } from '../../src/data/types';
import { fmtTimer } from '../../src/core/format';
import * as strip from '../../src/transcript/strip';
import { flagLabel, flags, readTalk } from '../../src/transcript/strip';

/* #351 mảnh 1: cột, chương và cờ của dải cuộc họp. Dữ liệu giả. */
const bars = (l: TranscriptLine[], count: number, duration = 0) => strip.bars(readTalk(l, duration), count);
const chapters = (l: TranscriptLine[], duration = 0) => strip.chapters(readTalk(l, duration));
const stripSeconds = (l: TranscriptLine[], duration = 0) => readTalk(l, duration).seconds;
const words = (n: number) => Array.from({ length: n }, (_, i) => `từ${i}`).join(' ');
/** Một người nói đều `perMin` từ mỗi phút, mỗi dòng 10 giây, từ giây a tới giây b */
const talk = (who: string, a: number, b: number, perMin = 120): TranscriptLine[] => Array.from({ length: Math.round((b - a) / 10) }, (_, i) => [who, words(perMin / 6), a + i * 10, a + i * 10 + 10]);
/** Trao đổi nhanh: mỗi người một dòng 10 giây, lần lượt */
const swap = (who: string[], a: number, b: number, perMin = 60): TranscriptLine[] => Array.from({ length: Math.round((b - a) / 10) }, (_, i) => [who[i % who.length]!, words(perMin / 6), a + i * 10, a + i * 10 + 10]);

describe('cột', () => {
  it('cao theo số từ: nói dài thì cao, trao đổi thưa thì thấp, im lặng là 0', () => {
    const b = bars([...talk('spk2', 0, 100, 120), ...talk('spk3', 100, 200, 30)], 30, 300);
    expect(b).toHaveLength(30);
    expect(b[3]).toEqual({ height: 1, who: 'spk2' }); expect(b[13]!.who).toBe('spk3'); expect(b[13]!.height).toBeCloseTo(0.25); expect(b[25]).toEqual({ height: 0, who: '' });
  });
  it('màu theo người nói nhiều từ nhất trong lát', () => { expect(bars([['spk2', words(5), 0, 10], ['spk3', words(20), 10, 20]], 1, 20)[0]!.who).toBe('spk3'); });
  it('bạn và người khác nói gần bằng nhau (dưới 1,5 lần): nửa trên là người khác, nửa dưới là bạn', () => {
    const at = (me: number, them: number) => bars([['me', words(me), 0, 10], ['spk2', words(them), 10, 20]], 1, 20)[0]!;
    expect(at(10, 14)).toMatchObject({ who: 'spk2', split: { up: 14 / 24, down: 10 / 24 } }); expect(at(14, 10).who).toBe('spk2');
    expect(at(10, 15)).toEqual({ height: 1, who: 'spk2' }); expect(at(15, 10)).toEqual({ height: 1, who: 'me' });
  });
  it('hai người khác nói ngang nhau: không chia nửa', () => { expect(bars([['spk2', words(10), 0, 10], ['spk3', words(10), 10, 20]], 1, 20)[0]!.split).toBeUndefined(); });
  it('từ của một dòng dài rải qua nhiều lát, tổng giữ nguyên', () => {
    const b = bars([['me', words(100), 0, 100]], 10, 100); expect(b.every(x => Math.abs(x.height - 1) < 1e-9)).toBe(true);
  });
  it('một đoạn lặp chữ bất thường không làm các cột khác thấp đi', () => {
    const b = bars([...talk('me', 0, 500), ['me', words(3000), 500, 505]], 51, 510); expect(b[10]!.height).toBeGreaterThan(0.9); expect(b[50]!.height).toBe(1);
  });
  it('tiếng Nhật không có dấu cách vẫn đếm được từ', () => {
    const b = bars([['me', '今回はPDF出力を優先し、連携は一月に行います', 0, 10], ['me', 'はい', 10, 20]], 2, 20); expect(b[0]!.height).toBe(1); expect(b[1]!.height).toBeLessThan(0.2);
  });
});

it('đếm từ: mọi loại khoảng trắng, khoảng trắng ở hai đầu, câu rỗng', () => {
  const count = (s: string) => readTalk([['me', s, 0, 1]]).lines[0]!.words; const all = Array.from({ length: 0x10000 }, (_, i) => String.fromCharCode(i)).filter(c => /\s/.test(c));
  expect(all.length).toBeGreaterThan(20); for (const c of all) expect(count(`${c}a${c}${c}b `), c.charCodeAt(0).toString(16)).toBe(2);
  expect(['', '  ', 'a', 'việc, của “từng” người – 😀'].map(count)).toEqual([0, 0, 1, 6]);
});

describe('không có mốc giờ', () => {
  const plain: TranscriptLine[] = [['me', 'Chào anh'], ['spk2', 'Chào em']];
  it('file chữ không có giờ, lời thoại rỗng: không cột, không chương, độ dài 0', () => { for (const l of [plain, []]) { expect(bars(l, 80)).toEqual([]); expect(chapters(l)).toEqual([]); expect(stripSeconds(l, 60)).toBe(0); } });
  it('chỉ vài dòng có giờ: tính theo các dòng đó', () => { expect(bars([...plain, ['me', 'Có giờ', 5, 8]], 4, 20).map(b => b.who)).toEqual(['', 'me', '', '']); });
});

describe('độ dài', () => {
  it('theo file ghi; không có file, hoặc file ngắn hơn lời thoại, thì tới hết dòng cuối', () => {
    const l = talk('me', 0, 60); expect(stripSeconds(l, 90)).toBe(90); expect(stripSeconds(l)).toBe(60); expect(stripSeconds(l, 30)).toBe(60);
  });
  it('dòng không có giờ kết thúc: đoán theo số từ; dòng cuối bắt đầu đúng lúc file hết vẫn được đếm', () => {
    expect(stripSeconds([['me', words(30), 10]])).toBe(20); expect(bars([['me', 'a b', 0, 2], ['spk2', words(5), 20]], 2, 20)[1]!.who).toBe('spk2');
  });
});

describe('chương', () => {
  const names = (l: TranscriptLine[], d = 0) => chapters(l, d).map(c => [c.who, Math.round(c.from), Math.round(c.to)]);
  it('người nói từ 60% thì dẫn chương; không ai đủ thì là trao đổi', () => {
    const got = chapters([...talk('spk2', 0, 400), ...swap(['me', 'spk2', 'spk3'], 400, 700), ...talk('me', 700, 1000)]);
    expect(got.map(c => c.who)).toEqual(['spk2', null, 'me']); expect(got[2]!.to).toBe(1000);
    // Ranh giới lệch tối đa một lát (10 giây)
    expect(Math.abs(got[1]!.from - 400)).toBeLessThanOrEqual(10); expect(Math.abs(got[2]!.from - 700)).toBeLessThanOrEqual(10); expect(got[1]!.from).toBe(got[0]!.to);
  });
  it('chương của một người bắt đầu lúc người đó nói liền, không lấn sang đoạn trao đổi trước đó', () => {
    // Mẫu của ảnh #351: cuộc họp 45:02, một lát 27 giây. Minh Thu nói liền từ 02:40, Trần Quốc Dũng từ 13:30
    const l = [...swap(['me', 'spk2', 'spk3'], 0, 160, 36), ...talk('spk3', 160, 700, 160), ...swap(['me', 'spk2'], 700, 810, 36), ...talk('spk2', 810, 1330, 160)];
    const lead = chapters(l, 2702).filter(c => c.who).map(c => [c.who, fmtTimer(c.from)]); expect(lead).toEqual([['spk3', '02:42'], ['spk2', '13:30']]);
    // Hết lượt nói liền thì chương cũng hết: đoạn trao đổi thưa sau đó không bị tính cho người vừa nói
    expect(names([...talk('spk3', 0, 500, 160), ...swap(['me', 'spk2', 'spk4'], 500, 1000, 36)])).toEqual([['spk3', 0, 500], [null, 500, 1000]]);
  });
  it('ranh giới 60%', () => {
    const mix = (a: number) => Array.from({ length: 100 }, (_, i): TranscriptLine[] => [['spk2', words(a), i * 10, i * 10 + 5], ['spk3', words(10 - a), i * 10 + 5, i * 10 + 10]]).flat();
    expect(names(mix(6))).toEqual([['spk2', 0, 1000]]); expect(names(mix(5))).toEqual([[null, 0, 1000]]);
  });
  it('một câu chen ngang không cắt chương', () => { expect(names([...talk('spk2', 0, 500), ...talk('me', 500, 510), ...talk('spk2', 510, 1000)])).toEqual([['spk2', 0, 1000]]); });
  it('im lặng dài không thuộc chương nào; im lặng ngắn nằm trong chương', () => {
    expect(names([...talk('spk2', 0, 300), ...talk('spk2', 600, 1000)])).toEqual([['spk2', 0, 300], ['spk2', 600, 1000]]);
    expect(names([...talk('spk2', 0, 300), ...talk('spk2', 320, 1000)])).toEqual([['spk2', 0, 1000]]);
    // Cuộc họp 5 phút: 15 giây không phải khoảng nghỉ
    expect(names([...talk('spk2', 0, 100), ...talk('spk2', 115, 295)], 300)).toHaveLength(1);
  });
  it('im lặng ở đầu và cuối không thuộc chương', () => { expect(names(talk('me', 200, 800), 1000)).toEqual([['me', 200, 800]]); });
  it('tên hiện ra đúng luật 60% trên chính các từ của chương, chương không ngắn hơn 4 lát khi còn chương kề', () => {
    // Lời thoại giả ngẫu nhiên có hạt giống cố định
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let k = 0; k < 40; k++) {
      const l: TranscriptLine[] = []; let t = 0; let who = 'me';
      while (t < 3000) { if (rnd() < 0.3) who = ['me', 'spk2', 'spk3', 'spk4'][Math.floor(rnd() * 4)]!; const d = 3 + rnd() * 20; if (rnd() > 0.05) l.push([who, words(1 + Math.floor(d * 2)), t, t + d]); t += d + (rnd() < 0.02 ? 200 : 0); }
      const got = chapters(l, 3300); expect(got.length).toBeGreaterThan(0);
      got.forEach((c, i) => {
        const by = new Map<string, number>(); let all = 0;
        for (const [w, s, a, b] of l) { const n = s.split(' ').length * Math.max(0, Math.min(b!, c.to) - Math.max(a!, c.from)) / (b! - a!); by.set(w, (by.get(w) || 0) + n); all += n; }
        const [name, most] = [...by].sort((x, y) => y[1] - x[1])[0]!; expect(c.who).toBe(most / all >= 0.6 - 1e-9 ? name : null);
        const near = [got[i - 1]?.to, got[i + 1]?.from].some(x => x !== undefined && (Math.abs(x - c.from) < 1e-6 || Math.abs(x - c.to) < 1e-6)); if (near) expect(c.to - c.from).toBeGreaterThan(3.99 * 33);
      });
    }
  });
});

describe('cờ', () => {
  const at = (times: (number | null | undefined)[], width = 1000) => flags(times, 1000, width).map(f => [f.x, flagLabel(f.numbers)]);
  it('mỗi quyết định có giờ một cờ, số như trong biên bản; không có giờ thì không có cờ', () => { expect(at([100, null, 500, undefined])).toEqual([[100, '1'], [500, '3']]); expect(at([null])).toEqual([]); expect(at([])).toEqual([]); });
  it('cách dưới 36 px thì gộp, đúng 36 px thì không', () => { expect(at([100, 200, 235])).toEqual([[100, '1'], [200, '2–3']]); expect(at([100, 136])).toEqual([[100, '1'], [136, '2']]); });
  it('dải hẹp hơn thì gộp nhiều hơn', () => { expect(at([100, 200, 300], 1000)).toHaveLength(3); expect(at([100, 200, 300], 300)).toEqual([[30, '1–2'], [90, '3']]); });
  it('quyết định không theo thứ tự thời gian: cờ theo thời gian, số không liền nhau thì liệt kê', () => { expect(at([500, 100, 510])).toEqual([[100, '2'], [500, '1, 3']]); expect(flagLabel([1, 3, 4, 5, 8])).toBe('1, 3–5, 8'); });
  it('giờ quá cuối bản ghi nằm ở cuối dải; giờ sai thì bỏ; không có độ dài thì không có cờ', () => { expect(at([2000, NaN, -5])).toEqual([[1000, '1']]); expect(flags([1], 0, 100)).toEqual([]); });
});

it('cuộc họp 2 giờ, 1.145 dòng: cột và chương dưới 5 ms', () => {
  const l: TranscriptLine[] = Array.from({ length: 1145 }, (_, i) => [['me', 'spk2', 'spk3', 'spk4'][Math.floor(i / 7) % 4]!, 'phần này bàn về kế hoạch phát hành và việc của từng người trong tuần tới', i * 6.3, i * 6.3 + 5]);
  const run = () => { const t = performance.now(); const talk = readTalk(l, 7260); strip.bars(talk, 86); strip.chapters(talk); return performance.now() - t; };
  const took = Array.from({ length: 15 }, run).sort((a, b) => a - b); console.log(`strip 1145 dòng: giữa ${took[7]!.toFixed(2)} ms, lần đầu nằm trong ${took[14]!.toFixed(2)} ms`);
  expect(took[7]).toBeLessThan(5);
});
