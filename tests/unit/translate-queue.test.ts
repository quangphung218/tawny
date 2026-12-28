import './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TranscriptLine } from '../../src/data/types';
import { namesIn } from '../../src/data/terms';
import { type Ask, BEFORE, HOLD_MS, LATE_MS, lineTr, linesBefore, Translator } from '../../src/transcript/translate';

/* #287: hàng đợi dịch trực tiếp, không mạng, không DOM */
const line = (text: string, at = 0): TranscriptLine => ['spk2', text, at, at + 1];
function setup() {
  const sent: { a: Ask; done: (tr: string) => void; fail: () => void }[] = []; const aborted: number[] = []; const changed: string[] = [];
  const t = new Translator({ send: a => new Promise((done, no) => { sent.push({ a, done, fail: () => no(new Error('x')) }); }), abort: id => { aborted.push(id); }, onChange: l => { changed.push(l[1]); } });
  return { t, sent, aborted, changed, texts: () => sent.map(s => s.a.text), add: (l: TranscriptLine) => t.add(l, [], { names: [] }) };
}
const tick = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('hàng đợi dịch', () => {
  it('một request một lúc, câu mới nhất trước', async () => {
    const q = setup(); const [a, b, c] = ['A', 'B', 'C'].map(x => line(x)); q.add(a!); q.add(b!); q.add(c!);
    expect(q.texts()).toEqual(['A']); expect(lineTr(a)).toMatchObject({ tr: '', wait: true });
    q.sent[0]!.done('a'); await tick(); expect(q.texts()).toEqual(['A', 'C']); expect(lineTr(a)).toMatchObject({ tr: 'a', wait: false });
    q.sent[1]!.done('c'); await tick(); q.sent[2]!.done('b'); await tick(); expect(lineTr(b)!.tr).toBe('b'); expect(q.changed).toEqual(['A', 'C', 'B']);
  });
  it('câu trễ hơn 8 giây bị bỏ, kể cả câu còn đang chờ tới lượt; bản dịch tới sau không hiện', async () => {
    const q = setup(); const a = line('A'); const b = line('B'); q.add(a); q.add(b);
    await vi.advanceTimersByTimeAsync(LATE_MS - 1); expect(lineTr(a)!.wait).toBe(true); expect(q.aborted).toEqual([]);
    await vi.advanceTimersByTimeAsync(1); expect(q.aborted).toEqual([q.sent[0]!.a.id]); expect(q.texts()).toEqual(['A']);
    for (const s of q.sent) s.done('muộn'); await tick();
    expect(lineTr(a)).toMatchObject({ tr: '', wait: false }); expect(lineTr(b)).toMatchObject({ tr: '', wait: false });
    const c = line('C'); q.add(c); q.sent.at(-1)!.done('c'); await tick(); expect(lineTr(c)!.tr).toBe('c');
  });
  it('hẹn giờ chạy muộn (cửa sổ ẩn): bản dịch tới sau 8 giây vẫn bị bỏ', async () => {
    const q = setup(); const a = line('A'); q.add(a); const now = performance.now(); vi.spyOn(performance, 'now').mockReturnValue(now + LATE_MS + 1);
    q.sent[0]!.done('a'); await tick(); expect(lineTr(a)).toMatchObject({ tr: '', wait: false }); vi.restoreAllMocks();
  });
  it('whisper đang chép: huỷ câu đang dịch, không gửi câu mới; xong thì gửi lại, câu mới trước', async () => {
    const q = setup(); const a = line('A'); q.add(a); q.t.hold(true); expect(q.aborted).toEqual([q.sent[0]!.a.id]);
    q.sent[0]!.done('bị huỷ'); await tick(); expect(lineTr(a)).toMatchObject({ tr: '', wait: true });
    q.add(line('B')); expect(q.texts()).toEqual(['A']);
    q.t.hold(false); expect(q.texts()).toEqual(['A', 'B']); q.sent[1]!.done('b'); await tick(); expect(q.texts()).toEqual(['A', 'B', 'A']); q.sent[2]!.done('a'); await tick(); expect(lineTr(a)!.tr).toBe('a');
  });
  it('whisper bận liên tục 60 giây: vẫn có bản dịch, không câu nào bị huỷ quá một lần', async () => {
    const q = setup(); q.t.hold(true); let ok = 0; const all: TranscriptLine[] = [];
    // Mỗi 6 giây một câu, model dịch mất 1 giây
    for (let s = 0; s < 60; s++) { if (s % 6 === 0) { const l = line(`S${s}`); all.push(l); q.add(l); } await vi.advanceTimersByTimeAsync(500); q.sent.filter(x => x.a).forEach(x => x.done('dịch')); await vi.advanceTimersByTimeAsync(500); }
    ok = all.filter(l => lineTr(l)!.tr).length; expect(ok).toBe(10); expect(q.aborted).toEqual([]);
  });
  it('whisper bận từng lượt ngắn liên tiếp: câu đã nhường một lần thì chạy tới hết', async () => {
    const q = setup(); const a = line('A'); q.add(a); q.t.hold(true); q.t.hold(false); q.t.hold(true); q.t.hold(false); q.t.hold(true); expect(q.aborted).toHaveLength(1); expect(q.texts()).toEqual(['A', 'A']); q.sent[1]!.done('a'); await tick(); expect(lineTr(a)!.tr).toBe('a');
    const b = line('B'); q.add(b); expect(q.texts()).toHaveLength(2); await vi.advanceTimersByTimeAsync(HOLD_MS); expect(q.texts()).toHaveLength(3); q.t.stop(); expect(vi.getTimerCount()).toBe(0);
  });
  it('dịch lỗi hay rỗng: câu gốc ở lại, câu sau vẫn được dịch', async () => {
    const q = setup(); const [a, b, c] = ['A', 'B', 'C'].map(x => line(x)); q.add(a!); q.sent[0]!.fail(); await tick(); expect(lineTr(a)).toMatchObject({ tr: '', wait: false });
    q.add(b!); q.sent[1]!.done(''); await tick(); expect(lineTr(b)).toMatchObject({ tr: '', wait: false }); q.add(c!); q.sent[2]!.done('c'); await tick(); expect(lineTr(c)!.tr).toBe('c');
  });
  it('dừng: huỷ request, mọi câu thôi chờ, không gửi thêm, không còn hẹn giờ', async () => {
    const q = setup(); const a = line('A'); const b = line('B'); q.add(a); q.add(b); q.t.stop();
    expect(q.aborted).toHaveLength(1); expect([lineTr(a)!.wait, lineTr(b)!.wait]).toEqual([false, false]);
    q.sent[0]!.done('a'); q.add(line('C')); q.t.hold(false); await tick(); expect(q.texts()).toEqual(['A']); expect(lineTr(a)!.tr).toBe(''); expect(vi.getTimerCount()).toBe(0);
  });
  it('người dùng sửa dòng: bản dịch của chữ cũ không còn dùng', async () => {
    const q = setup(); const a = line('A'); q.add(a); q.sent[0]!.done('a'); await tick(); a[1] = 'A sửa'; expect(lineTr(a)).toBeNull(); expect(lineTr(line('x'))).toBeNull(); expect(lineTr(null)).toBeNull();
  });
});

describe('bối cảnh và tên', () => {
  it('chỉ các câu ngay trước của người khác, cũ trước, tối đa BEFORE câu', () => {
    const all = Array.from({ length: 8 }, (_, i) => [i % 4 === 3 ? 'me' : 'spk2', `c${i}`, i, i + 1] as TranscriptLine);
    expect(linesBefore(all, all[6]!, l => l[0] !== 'me')).toEqual(['c1', 'c2', 'c4', 'c5']); expect(BEFORE).toBe(4); expect(linesBefore(all, all[0]!, () => true)).toEqual([]);
  });
  it('chỉ tên có trong câu, đúng cả từ', () => {
    expect(namesIn('Ask Lan about Contour-X.', ['Lan', 'Contour', ' Contour-X ', 'An', 'Minh', '', 'Lan'])).toEqual(['Lan', 'Contour', 'Contour-X']); expect(namesIn('Landing page', ['Lan'])).toEqual([]);
  });
});
