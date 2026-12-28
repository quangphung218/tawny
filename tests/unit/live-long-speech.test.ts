import './helpers/env';
import { describe, expect, it } from 'vitest';
import type { TranscriptLine } from '../../src/data/types';
import { CONTEXT_S, JOIN_MAX_S, type LiveDeps, LiveSession, mergeTurns } from '../../src/transcript/live';
import { HOP, joinSegments, MAX_HOPS, type Segment, Segmenter, SEG_RATE, SOFT_HOPS } from '../../src/transcript/segmenter';
import { dropClipped, dropKnown, dropOverlap, whisperLines } from '../../src/transcript/whisper-lines';
import { liveChunks, liveLines } from '../../src/transcript/whisper-chunks';

/* #330: nói liền mạch thì cắt ở khoảng nghỉ ngắn, không có khoảng nghỉ thì cắt ở chỗ nhỏ tiếng nhất; không mất chữ, không lặp chữ. */
const at = (sec: number) => Math.round(sec * SEG_RATE);
/** Tiếng nói giả: mỗi phần [giây, biên độ]; biên độ 0 là im */
function speech(...parts: [number, number][]) {
  const out = new Float32Array(parts.reduce((s, [d]) => s + at(d), 0)); let o = 0;
  for (const [d, amp] of parts) { for (let i = 0; i < at(d); i++) out[o + i] = amp * Math.sin(2 * Math.PI * 220 * (o + i) / SEG_RATE); o += at(d); }
  return out;
}
function segments(a: Float32Array, flush = true) {
  const s = new Segmenter(); const out: Segment[] = [];
  for (let i = 0; i < a.length; i += 1600) out.push(...s.push(a.slice(i, i + 1600)));
  const last = flush ? s.flush() : null; return last ? [...out, last] : out;
}
const end = (g: Segment) => g.start + g.pcm.length / SEG_RATE;
/** Mỗi mẫu của đoạn đúng là mẫu của bản ghi ở mốc của nó; phần không đoạn nào chứa thì phải im */
function expectAllHeard(a: Float32Array, segs: Segment[]) {
  const heard = new Uint8Array(a.length); let wrong = 0; let lost = 0;
  for (const g of segs) { const o = at(g.start); for (let i = 0; i < g.pcm.length; i++) { if (g.pcm[i] !== a[o + i]) wrong++; heard[o + i] = 1; } }
  for (let i = 0; i < a.length; i++) if (!heard[i] && Math.abs(a[i]) > 0.02) lost++;
  expect({ wrong, lost }).toEqual({ wrong: 0, lost: 0 });
}

describe('Segmenter: nói liền mạch', () => {
  it('câu cách nhau 0,45 giây: cắt giữa khoảng nghỉ, không lặp âm thanh, không đợi 25 giây', () => {
    const a = speech([0.5, 0], [3, 0.2], [0.45, 0], [3.2, 0.2], [0.45, 0], [3, 0.2], [0.45, 0], [3.4, 0.2], [1.5, 0]);
    const segs = segments(a);
    expect(segs.length).toBeGreaterThanOrEqual(3);
    expect(segs.slice(1).every(g => g.joined && !g.overlap && !g.clipped)).toBe(true);
    // Hai đầu mỗi chỗ cắt nằm trong khoảng nghỉ
    for (const g of segs.slice(0, -1)) expect(Math.abs(a[at(end(g))])).toBeLessThan(0.001);
    expectAllHeard(a, segs);
  });
  it('chọn khoảng nghỉ dài nhất trong đoạn, không phải khoảng nghỉ đầu tiên', () => {
    const a = speech([0.5, 0], [2.5, 0.2], [0.42, 0], [1.2, 0.2], [0.7, 0], [4, 0.2], [1.5, 0]);
    const cut = end(segments(a)[0]);
    expect(cut).toBeGreaterThan(0.5 + 2.5 + 0.42 + 1.2); expect(cut).toBeLessThan(0.5 + 2.5 + 0.42 + 1.2 + 0.7);
  });
  /** Giây đã nghe khi đoạn đầu tiên đóng */
  function firstCut(a: Float32Array) { const s = new Segmenter(); for (let i = 0; i < a.length; i += HOP) if (s.push(a.slice(i, i + HOP)).length) return (i + HOP) / SEG_RATE; return Infinity; }
  it('câu xong rồi nghỉ 0,45 giây: cắt ngay trong lúc nghỉ, không chờ câu sau (#330)', () => {
    const a = speech([0.5, 0], [3, 0.2], [0.45, 0], [3, 0.2], [0.45, 0], [3, 0.2], [1.5, 0]);
    expect(firstCut(a)).toBeGreaterThan(3.5 + 0.38); expect(firstCut(a)).toBeLessThan(3.5 + 0.45);
    const segs = segments(a); expect(segs).toHaveLength(3); expect(segs.map(g => !!g.joined)).toEqual([false, true, true]); expectAllHeard(a, segs);
  });
  it('câu ngắn ("Vâng.") rồi nghỉ 0,45 giây: chờ câu sau, không thành đoạn riêng', () => {
    const a = speech([0.5, 0], [1.2, 0.2], [0.45, 0], [2, 0.2], [1.5, 0]); expect(segments(a)).toHaveLength(1);
  });
  it('nghỉ 1,2 giây: cùng âm thanh trong đoạn như khi đóng vì im 800 ms, câu sau không nối vào câu trước (#330 check 5)', () => {
    const a = speech([0.5, 0], [3, 0.2], [1.2, 0], [3, 0.2], [1.5, 0]); const segs = segments(a);
    expect(segs).toHaveLength(2); expect(segs.some(g => g.joined)).toBe(false);
    // 8 bước lùi lại, tiếng nói, 8 bước im ở cuối; đoạn đủ dài hay chưa đều như nhau
    const short = segments(speech([0.5, 0], [1.5, 0.2], [1.2, 0]))[0];
    for (const g of segs) expect(g.pcm.length - short.pcm.length).toBeGreaterThanOrEqual(at(1.5) - HOP), expect(g.pcm.length - short.pcm.length).toBeLessThanOrEqual(at(1.5) + HOP);
  });
  it('khoảng nghỉ ngắn 0,25 giây chỉ cắt khi đoạn đã dài hơn 6 giây', () => {
    const s = new Segmenter(); const a = speech([0.5, 0], [4, 0.2], [0.25, 0], [6, 0.2]); let first = 0;
    for (let i = 0; i < a.length && !first; i += HOP) if (s.push(a.slice(i, i + HOP)).length) first = i / SEG_RATE - 0.25;
    expect(first).toBeGreaterThan(SOFT_HOPS * HOP / SEG_RATE + 0.5); expect(first).toBeLessThan(MAX_HOPS * HOP / SEG_RATE + 0.1);
  });
  it('không có khoảng nghỉ: cắt ở chỗ nhỏ tiếng nhất và đoạn sau lặp lại khoảng 1 giây', () => {
    const a = speech([0.5, 0], [5.2, 0.3], [0.12, 0.05], [6, 0.3], [1.5, 0]);
    const [x, y] = segments(a);
    expect(x.clipped).toBe(true); expect(y.overlap).toBeCloseTo(1, 1);
    expect(end(x)).toBeGreaterThan(5.65); expect(end(x)).toBeLessThan(5.9);
    expect(y.start + y.overlap!).toBeCloseTo(end(x), 3);
    expectAllHeard(a, segments(a));
  });
  it('phần nối tiếp rất ngắn sau chỗ cắt vẫn được chép; tiếng ngắn đứng riêng thì bỏ như cũ', () => {
    const a = speech([0.5, 0], [6, 0.2], [0.45, 0], [0.12, 0.2], [1.5, 0]);
    expectAllHeard(a, segments(a)); expect(segments(a).at(-1)!.joined).toBe(true);
    expect(segments(speech([0.5, 0], [0.12, 0.2], [1.5, 0]))).toHaveLength(0);
  });
  it('dừng ngay sau chỗ cắt: phần chỉ gồm âm thanh lặp lại không thành đoạn riêng', () => {
    const s = new Segmenter(); const a = speech([0.5, 0], [6.9, 0.2], [0.6, 0]); const out: Segment[] = [];
    for (let i = 0; i < a.length; i += HOP) out.push(...s.push(a.slice(i, i + HOP)));
    expect(out).toHaveLength(1); expect(s.flush()).toBeNull();
  });
  it('câu dài tới gần 7 giây rồi nghỉ thường: một đoạn; tiếng động ngắn sau khoảng nghỉ 0,9 giây vẫn bị bỏ như cũ', () => {
    const [g, ...more] = segments(speech([0.5, 0], [6.5, 0.2], [1.2, 0]));
    expect(more).toHaveLength(0); expect(g.clipped || g.joined).toBeFalsy(); expect(end(g)).toBeGreaterThan(7.2); expect(end(g)).toBeLessThan(7.4);
    expect(segments(speech([0.5, 0], [7, 0.2], [0.9, 0], [0.1, 0.2], [1.5, 0]))).toHaveLength(1);
  });
  it('tạm dừng ngay sau chỗ cắt: lời nói sau khi ghi tiếp là đoạn mới, không nối vào đoạn trước', () => {
    const s = new Segmenter(); const a = speech([0.5, 0], [6.9, 0.2], [0.6, 0]); for (let i = 0; i < a.length; i += HOP) s.push(a.slice(i, i + HOP));
    s.flush(); const out: Segment[] = []; const b = speech([1, 0.2], [1.2, 0]); for (let i = 0; i < b.length; i += HOP) out.push(...s.push(b.slice(i, i + HOP)));
    expect(out).toHaveLength(1); expect(out[0].joined).toBeUndefined();
  });
});

describe('joinSegments', () => {
  it('brief: ghép tiếng ngắn với đoạn có lời thì không còn là tiếng ngắn; hai tiếng ngắn thì vẫn ngắn', () => {
    const g = (start: number, brief: boolean): Segment => ({ start, pcm: new Float32Array(1600), ...(brief ? { brief } : {}) });
    expect(!!joinSegments(g(0, true), g(0.1, false)).brief).toBe(false); expect(!!joinSegments(g(0, false), g(0.1, true)).brief).toBe(false); expect(joinSegments(g(0, true), g(0.1, true)).brief).toBe(true);
  });
  it('ghép lại đúng âm thanh gốc, cả khi đoạn sau lặp lại phần cuối và khi phần im ở giữa đã bỏ', () => {
    for (const a of [speech([0.5, 0], [14, 0.3], [1.5, 0]), speech([0.5, 0], [6, 0.2], [0.7, 0], [3, 0.2], [1.5, 0])]) {
      const [x, y] = segments(a); const j = joinSegments(x, y);
      expect(j.start).toBe(x.start); expect(j.pcm.length).toBe(at(end(y)) - at(x.start));
      let far = 0; for (let i = 0; i < j.pcm.length; i++) far = Math.max(far, Math.abs(j.pcm[i] - a[at(x.start) + i]));
      expect(far).toBeLessThan(0.001); expect(j.clipped).toBe(y.clipped);
    }
  });
});

describe('bỏ chữ lặp ở chỗ cắt', () => {
  const line = (text: string, a = 0, b = 5): TranscriptLine => ['me', text, a, b];
  const text = (l: TranscriptLine[]) => l.map(x => x[1]).join(' ');
  it.each([
    ['lặp đúng chữ', 'mình cùng xem lại phần đó', 'lại phần đó cuộc họp sau', 'cuộc họp sau'],
    ['chữ đầu nghe sai vì bắt đầu giữa chữ', 'chốt giao diện rồi mới làm báo', 'Hồi mới làm báo cáo phần sau', 'cáo phần sau'],
    ['lệch dấu thanh và dấu câu', 'xong phần đăng nhập', 'Phần đang nhập, khách hàng muốn', 'khách hàng muốn'],
    ['chữ lặp nằm ở hai dòng', 'we will not move the release', 'the release date. Then', 'date. Then'],
    ['một chữ khác dấu không phải chữ lặp', 'gửi danh sách trong chiều nay', 'Chủ tháng này tăng', 'Chủ tháng này tăng'],
    ['không có gì lặp: giữ nguyên', 'một hai ba', 'bốn năm sáu', 'bốn năm sáu'],
    ['đoạn trước không ra chữ', '', 'bốn năm sáu', 'bốn năm sáu'],
  ])('%s', (_n, prev, next, want) => { expect(text(dropOverlap([line(next)], prev, 1).lines)).toBe(want); });
  it('mốc dòng không lùi vào phần lặp; dòng chỉ gồm chữ lặp thì bỏ', () => {
    expect(dropOverlap([line('phần đó', 0, 0.9), line('Cuộc họp sau', 0.9, 3)], 'xem lại phần đó', 1).lines).toEqual([line('Cuộc họp sau', 1, 3)]);
  });
  it('nghe lại được chữ bị bỏ: dòng sau bắt đầu từ mốc của chữ đó; không nghe lại được thì từ chỗ cắt', () => {
    expect(dropOverlap([line('phần đó cuộc họp', 0, 3)], 'xem lại phần đó', 1, 'cuộc', 0.6)).toEqual({ back: false, lines: [line('cuộc họp', 0.6, 3)] });
    expect(dropOverlap([line('Helen will', 0, 3)], 'two open', 1, 'bugs.', 0.6)).toEqual({ back: true, lines: [line('Helen will', 1, 3)] });
  });
  it('dropClipped: dòng kết thúc ở chỗ chữ bị bỏ bắt đầu', () => {
    expect(dropClipped([line('aaa bbb ccc', 1, 4)])).toEqual({ lines: [line('aaa bbb', 1, 1 + 3 * 7 / 10)], held: ['me', 'ccc', 1 + 3 * 7 / 10, 4] });
    expect(dropClipped([line('Xong.', 0, 2), line('Vậy', 2, 3)]).held).toEqual(['me', 'Vậy', 2, 3]);
  });
  it('dropClipped bỏ chữ cuối bị cụt, giữ khi đoạn chỉ có một chữ', () => {
    const cut = (...l: string[]) => { const r = dropClipped(l.map(x => line(x))); return [text(r.lines), r.held?.[1]]; };
    expect(cut('mới làm báo cơ.')).toEqual(['mới làm báo', 'cơ.']); expect(cut('Xong.', 'Vậy')).toEqual(['Xong.', 'Vậy']);
    expect(cut('Vâng.')).toEqual(['Vâng.', undefined]); expect(cut()).toEqual(['', undefined]);
  });
});

describe('dropKnown: bỏ chữ của các câu gửi kèm (#330)', () => {
  const line = (text: string, a = 0, b = 7): TranscriptLine => ['me', text, a, b];
  const cut = (heard: string | TranscriptLine[], known: string) => dropKnown(typeof heard === 'string' ? [line(heard)] : heard, known, 4, 3)?.lines.map(l => l[1]).join(' ') ?? null;
  it.each([
    ['nghe lại y hệt', 'Mình đồng ý. Anh Nam gọi đối tác.', 'Mình đồng ý.', 'Anh Nam gọi đối tác.'],
    ['nghe lại khác dấu và dấu câu', 'chi phí máy chủ tháng này tăng khá nhiều, chúng ta cần tìm hiểu', 'Chị phí mái chủ thắng này tăng há nhiều.', 'chúng ta cần tìm hiểu'],
    ['chữ cuối câu trước nghe ra số', 'xem bản thử vào thứ sáu. Mình nghĩ nên chốt', 'xem bản thử vào thứ 6.', 'Mình nghĩ nên chốt'],
    ['câu trước có thêm một chữ bịa ở cuối: chữ đầu câu mới không mất', 'gửi danh sách lỗi chiều nay, chi phí tăng', 'gửi danh sách lỗi chiều nay ạ.', 'chi phí tăng'],
    ['câu trước thiếu một chữ ở cuối: chữ đó chưa hiện ở đâu nên giữ lại', 'làm xong báo cáo rồi. Phần thanh toán', 'làm xong báo cáo', 'rồi. Phần thanh toán'],
    ['câu mới lặp lại câu trước: còn một lần', 'đúng rồi anh, đúng rồi anh', 'đúng rồi anh', 'đúng rồi anh'],
    ['chữ bịa ở cuối câu trước giống chữ đầu câu mới: chỗ có dấu câu là chỗ chia', 'mới làm báo cáo. Anh Nam gọi đối tác', 'mới làm báo cáo à', 'Anh Nam gọi đối tác'],
    ['số đọc thành chữ, không có dấu câu', 'xem bản thử vào thứ sáu mình nghĩ nên chốt', 'xem bản thử vào thứ 6', 'mình nghĩ nên chốt'],
    ['tiếng Nhật, không có dấu cách', '来週の会議は月曜日です。資料を送ります。', '来週の会議は月曜日です。', '資料を送ります。'],
    ['nghe ra chữ khác hẳn: không tin', 'một câu hoàn toàn không liên quan gì cả', 'gửi danh sách lỗi chiều nay', null],
    ['không còn chữ nào cho câu mới', 'Mình đồng ý.', 'Mình đồng ý.', ''],
    ['whisper không nghe ra gì: không tin', '', 'Mình đồng ý.', null],
  ])('%s', (_n, heard, known, want) => { expect(cut(heard, known)).toBe(want); });
  it('mốc tính từ đầu đoạn mới; dòng có cả câu cũ và câu mới bắt đầu ở đầu đoạn mới', () => {
    expect(dropKnown([line('Mình đồng ý.', 0, 3.5), line('Anh Nam gọi', 4.5, 6), line('đối tác.', 6, 7)], 'Mình đồng ý.', 4, 3)?.lines).toEqual([line('Anh Nam gọi', 0.5, 2), line('đối tác.', 2, 3)]);
    expect(dropKnown([line('Mình đồng ý, anh Nam gọi', 0, 6.5)], 'Mình đồng ý.', 4, 3)?.lines).toEqual([line('anh Nam gọi', 0, 2.5)]);
    expect(dropKnown([line('Mình đồng ý, anh Nam gọi', 0, 3.8)], 'Mình đồng ý.', 4, 3)?.lines).toEqual([line('anh Nam gọi', 0, 3)]);
  });
  const split = (heard: string, known: string) => { const k = dropKnown([line(heard)], known, 4, 3); return k && [k.before, k.lines.map(l => l[1]).join(' '), k.redo, k.mark]; };
  it.each([
    ['100 | 20 triệu', 'Ngân sách là 120 triệu đồng.', 'Ngân sách là 100.', ['Ngân sách là', '120 triệu đồng.', 1, null]],
    ['25 | phần trăm', 'went up by 25%, compared to last month.', 'went up by 25.', ['went up by', '25%, compared to last month.', 1, null]],
    ['three | hundred', 'paid us $300,000 last week.', 'paid us three.', ['paid us', '$300,000 last week.', 1, null]],
    ['one hundred and | twenty', 'costs us $120,000 now.', 'costs us 100 and.', null],
    ['một triệu | hai trăm nghìn', 'giá là 1.200.000 đồng.', 'giá là 1 triệu.', ['giá là', '1.200.000 đồng.', 2, null]],
    ['lần nghe liền viết số bằng chữ', 'là một trăm hai mươi triệu đồng.', 'là 100.', ['là', 'một trăm hai mươi triệu đồng.', 1, null]],
    ['cùng một số, câu đã hết', 'vào thứ sáu. Mình chốt.', 'vào thứ 6.', ['vào thứ sáu.', 'Mình chốt.', 0, null]],
    ['số có dấu ngăn khác nhau', 'là 3,000 đồng 5 hộp', 'là 3.000 đồng.', ['là 3,000 đồng', '5 hộp', 0, '']],
    ['nghe con số ra chữ khác: không bỏ con số', 'vào thứ sao. Mình chốt.', 'vào thứ 6.', null],
    ['chữ trước chỗ chia thành số mà dòng trước không có số', 'gặp nhau 9 giờ sáng', 'gặp nhau sau.', null],
    ['dòng trước chỉ có con số', '120 triệu đồng.', '100.', null],
    ['câu chưa hết', 'gặp khách hàng vào 9 giờ sáng.', 'gặp khách hàng vào.', ['gặp khách hàng vào', '9 giờ sáng.', 0, '']],
    ['hai câu đã hết mà whisper đặt dấu phẩy ở giữa: dấu chấm ở lại', 'vào thứ 6, mình nghĩ nên chốt.', 'vào thứ 6.', ['vào thứ 6,', 'mình nghĩ nên chốt.', 0, null]],
    ['dấu phẩy giữa con số và đơn vị', 'đã tăng 25, phần trăm.', 'đã tăng 25.', ['đã tăng 25,', 'phần trăm.', 0, ',']],
    ['dấu phẩy giữa đơn vị và con số', 'lúc 9 giờ, 30 phút.', 'lúc 9 giờ.', ['lúc 9 giờ,', '30 phút.', 0, ',']],
    ['hết câu ở đơn vị, câu sau mở đầu bằng số', 'lúc 9 giờ. 30 người tới.', 'lúc 9 giờ.', ['lúc 9 giờ.', '30 người tới.', 0, null]],
    ['dấu phẩy sau chữ thường, trước con số', 'xong rồi, 9 giờ gặp.', 'xong rồi.', ['xong rồi,', '9 giờ gặp.', 0, null]],
    ['câu đã hết', 'Mình đồng ý. Anh Nam gọi.', 'Mình đồng ý.', ['Mình đồng ý.', 'Anh Nam gọi.', 0, null]],
    ['câu hỏi giữ dấu hỏi', 'Xong chưa anh Nam', 'Xong chưa?', ['Xong chưa', 'anh Nam', 0, null]],
  ])('con số và câu nằm hai bên chỗ cắt: %s', (_n, heard, known, want) => { expect(split(heard as string, known as string)).toEqual(want); });
  it('whisper chia dòng ngay sau chữ đầu của câu mới: chữ đó không thành một dòng riêng', () => {
    expect(dropKnown([line('vào thứ sáu. mình', 0, 4.4), line('nghĩ nên chốt.', 4.4, 7)], 'vào thứ sáu.', 4, 3)?.lines).toEqual([line('mình nghĩ nên chốt.', 0, 3)]);
    expect(dropKnown([line('vào thứ sáu. Vâng.', 0, 4.4), line('Mình chốt.', 4.4, 7)], 'vào thứ sáu.', 4, 3)?.lines.map(l => l[1])).toEqual(['Vâng.', 'Mình chốt.']);
  });
});

describe('LiveSession: gửi kèm câu trước (#330)', () => {
  const S = ['Mình đồng ý với phương án này.', 'Anh Nam liên hệ bên đối tác.', 'Tài liệu phải viết lại hết.', 'Cảm ơn mọi người đã tham gia.'];
  /** Các câu dài `say` giây, cách nhau `gap` giây. Whisper giả trả mọi câu có trong âm thanh nó nhận; `hear` sửa chữ của request thứ k */
  async function run(gap: number, opts: { hear?: (text: string, k: number) => string; deps?: Partial<LiveDeps> } = {}) {
    const say = 2.5; const sent: { seg: Segment; prev: TranscriptLine | null }[] = []; const out: TranscriptLine[] = [];
    const s = new LiveSession({
      async transcribe(seg, prev) {
        const k = sent.push({ seg, prev }) - 1;
        const inside = S.filter((_, i) => { const mid = 0.5 + i * (say + gap) + say / 2; return mid > seg.start && mid < end(seg); }).join(' '); const text = opts.hear ? opts.hear(inside, k) : inside;
        return text ? [['me', text, 0, seg.pcm.length / SEG_RATE]] : [];
      },
      onLine: l => { out.push(l); }, ...opts.deps,
    });
    const a = speech([0.5, 0], ...S.flatMap((): [number, number][] => [[say, 0.2], [gap, 0]]), [1, 0]);
    for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    const r = await s.finish(); expect(r.ok).toBe(true);
    return { a, sent, out, text: out.map(l => l[1]) };
  }
  it('câu cách nhau 0,45 giây: request có cả câu trước, không quá 8 giây; mỗi câu hiện đúng một lần, đúng mốc', async () => {
    const { a, sent, out, text } = await run(0.45); expect(text).toEqual(S); expect(sent).toHaveLength(4);
    expect(sent.map(x => Math.round((x.seg.overlap || 0) / 2.95))).toEqual([0, 1, 1, 1]);
    for (const { seg, prev } of sent) { expect(seg.pcm.length / SEG_RATE).toBeLessThanOrEqual(CONTEXT_S); if (seg.overlap) expect(prev).toBeNull(); }
    // Âm thanh gửi đi đúng là âm thanh của bản ghi ở mốc đó (phần im đã bỏ là mẫu 0)
    for (const { seg } of sent) { let far = 0; for (let i = 0; i < seg.pcm.length; i++) far = Math.max(far, Math.abs(seg.pcm[i] - a[at(seg.start) + i])); expect(far).toBeLessThan(0.001); }
    out.forEach((l, i) => { expect(l[2]!).toBeGreaterThan(0.5 + i * 2.95 - 0.3); expect(l[2]!).toBeLessThanOrEqual(0.5 + i * 2.95); expect(l[3]!).toBeLessThan(0.5 + i * 2.95 + 2.5 + 0.4); });
  });
  /** Gửi `a` vào LiveSession; whisper giả trả mỗi đoạn một câu khác nhau. onSend chạy khi có request */
  async function sentOf(a: Float32Array, onSend?: (s: LiveSession, k: number) => void) {
    const sent: Segment[] = []; const s: LiveSession = new LiveSession({ transcribe: async g => { const k = sent.push(g); onSend?.(s, k); return [['me', `alpha${k} bravo${k} charlie${k}`, 0, g.pcm.length / SEG_RATE]]; }, onLine: () => {} });
    for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); } await s.finish(); return sent;
  }
  it('tiếng gõ 0,1 giây ngay sau câu: lượt gửi kèm không ra chữ mới thì không gửi riêng tiếng đó', async () => {
    const say = async (heard: (k: number) => string) => {
      const sent: Segment[] = []; const out: string[] = []; const s = new LiveSession({ transcribe: async g => { const x = heard(sent.push(g)); return x ? [['me', x, 0, g.pcm.length / SEG_RATE]] : []; }, onLine: l => { out.push(l[1]); } });
      const a = speech([0.5, 0], [3, 0.2], [0.5, 0], [0.1, 0.2], [1.5, 0]); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); } await s.finish(); return { sent, out };
    };
    const { sent, out } = await say(k => (k < 3 ? S[0] : 'Hẹn gặp lại.')); expect(sent).toHaveLength(2); expect(sent[1].overlap).toBeGreaterThan(0); expect(out).toEqual([S[0]]);
    // Tiếng ngắn mà là lời thật ("ạ") thì vẫn hiện
    expect((await say(k => (k < 2 ? S[0] : `${S[0]} Ạ.`))).out).toEqual([S[0], 'Ạ.']);
  });
  it('nói liền không nghỉ: đoạn đã lặp lại 1 giây thì không gửi kèm thêm', async () => {
    const sent = await sentOf(speech([0.5, 0], [30, 0.3], [1, 0])); expect(sent.length).toBeGreaterThan(4);
    for (const g of sent.slice(1)) expect(g.overlap).toBeCloseTo(1, 1);
    // Dừng ngay sau chỗ cắt: phần cuối rất ngắn, cả hai đoạn chưa tới 8 giây
    const end2 = await sentOf(speech([0.5, 0], [7.45, 0.3])); expect(end2).toHaveLength(2); expect(end2[1].overlap).toBeCloseTo(1, 1);
  });
  it('sau khoảng nghỉ thường là lời mới: không gửi kèm câu trước khoảng nghỉ đó', async () => {
    const sent = await sentOf(speech([0.5, 0], [2, 0.2], [1, 0], [2, 0.2], [0.45, 0], [2, 0.2], [1.5, 0]));
    expect(sent[2].overlap).toBeGreaterThan(0); expect(sent[2].start).toBeGreaterThan(3); expect(sent[2].start).toBeLessThan(3.5);
  });
  it('xoá ghi chú trong lúc gửi kèm: không gửi lại nữa', async () => {
    const sent = await sentOf(speech([0.5, 0], [2.5, 0.2], [0.45, 0], [2.5, 0.2], [1.5, 0]), (s, k) => { if (k === 2) s.abort(); }); expect(sent).toHaveLength(2); expect(sent[1].overlap).toBeGreaterThan(0);
  });
  it('nghỉ 1,2 giây: mỗi câu một request riêng như trước', async () => {
    const { sent, text } = await run(1.2); expect(text).toEqual(S); expect(sent.every(x => !x.seg.overlap)).toBe(true); expect(sent.slice(1).every(x => x.prev)).toBe(true);
  });
  it('nghe lại câu trước ra chữ khác hẳn, hay bỏ mất câu mới: gửi lại riêng câu mới, không mất và không lặp chữ', async () => {
    for (const bad of ['một câu hoàn toàn không liên quan gì tới cuộc họp', S[0]]) {
      const { sent, text } = await run(0.45, { hear: (x, k) => (k === 1 ? bad : x) }); expect(text).toEqual(S); expect(sent).toHaveLength(5); expect(sent[2].seg.overlap).toBeUndefined(); expect(sent.map(x => !!x.seg.again)).toEqual([false, false, true, false, false]); expect(sent[2].seg.start).toBeGreaterThan(sent[1].seg.start);
    }
  });
  /** Hai đoạn cách nhau 0,45 giây: chữ của đoạn đầu, của request gửi kèm, của đoạn sau đứng riêng */
  async function pair(texts: [string, string, string], fix: boolean) {
    const sent: Segment[] = []; const out: TranscriptLine[] = [];
    const s = new LiveSession({ transcribe: async g => { sent.push(g); return [['me', texts[g.overlap ? 1 : g.again ? 2 : 0], 0, g.pcm.length / SEG_RATE]]; }, onLine: l => { out.push(l); }, onFix: (l, text, to) => { if (fix) { l[1] = text; l[3] = to; } return fix; } });
    const a = speech([0.5, 0], [2.5, 0.2], [0.45, 0], [2.5, 0.2], [1, 0]); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    await s.finish(); return { sent, out, text: out.map(l => l[1]) };
  }
  it('nghỉ giữa con số: con số đúng nằm ở dòng sau, dòng trước lấy chữ của lần nghe cả câu; mốc hai dòng nối nhau', async () => {
    const { sent, out, text } = await pair(['Ngân xét là 100.', 'Ngân sách là 120 triệu đồng.', '20 triệu đồng.'], true);
    expect(text).toEqual(['Ngân sách là', '120 triệu đồng.']); expect(sent).toHaveLength(2); expect(out[1][2]).toBe(out[0][3]); expect(out[0][3]!).toBeGreaterThan(out[0][2]!); expect(out[0][3]!).toBeLessThan(3);
  });
  it('nghỉ giữa con số mà dòng trước không sửa được (người dùng đã sửa): dòng trước giữ nguyên, gửi lại riêng đoạn sau', async () => {
    const { sent, text } = await pair(['Ngân sách là 100.', 'Ngân sách là 120 triệu đồng.', '20 triệu đồng.'], false); expect(text).toEqual(['Ngân sách là 100.', '20 triệu đồng.']); expect(sent).toHaveLength(3);
  });
  it('nghỉ giữa câu: bỏ dấu chấm thừa ở dòng trước, gộp dòng ra một câu; dòng người dùng đã sửa thì giữ nguyên', async () => {
    const texts: [string, string, string] = ['Gặp khác hàng vào.', 'Gặp khách hàng vào 9 giờ sáng.', '9 giờ sáng.'];
    const a = await pair(texts, true); expect(a.text).toEqual(['Gặp khách hàng vào', '9 giờ sáng.']); expect(mergeTurns(a.out).map(l => l[1])).toEqual(['Gặp khách hàng vào 9 giờ sáng.']); expect(a.sent).toHaveLength(2);
    const b = await pair(texts, false); expect(b.text).toEqual(['Gặp khác hàng vào.', '9 giờ sáng.']); expect(b.sent).toHaveLength(2);
  });
  it('câu dài ba phần: gửi kèm hai đoạn thì chỉ sửa cuối dòng ngay trước, không chép chữ của dòng cũ hơn vào đó', async () => {
    const P = ['nhóm thiết kế.', 'gửi bản vẽ.', 'cho khách xem.']; const out: TranscriptLine[] = []; const fixed: string[] = [];
    const s = new LiveSession({ transcribe: async g => { const i = Math.round((g.start - 0.25) / 2.45); const k = Math.round(g.pcm.length / SEG_RATE / 2.5); return [['me', P.slice(i, i + k).join(' ').replace(/\.(?= )/g, ''), 0, g.pcm.length / SEG_RATE]]; }, onLine: l => { out.push(l); }, onFix: (l, text, to) => { fixed.push(text); l[1] = text; l[3] = to; return true; } });
    const a = speech([0.5, 0], [2, 0.2], [0.45, 0], [2, 0.2], [0.45, 0], [2, 0.2], [1, 0]); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    await s.finish(); expect(out.map(l => l[1])).toEqual(['nhóm thiết kế', 'gửi bản vẽ', 'cho khách xem.']); expect(fixed).toEqual(['nhóm thiết kế', 'gửi bản vẽ']);
  });
  it('đoạn trước ra hai dòng: chỉ sửa cuối dòng ngay trước, không chép câu của dòng trên xuống', async () => {
    const out: TranscriptLine[] = []; const s = new LiveSession({
      transcribe: async g => { const d = g.pcm.length / SEG_RATE; return g.overlap ? [['me', 'Vâng em chào anh. Ngân sách là 120 triệu đồng.', 0, d]] : [['me', 'Vâng em chào anh.', 0, 1.2], ['me', 'Ngân sách là 100.', 1.2, d]]; },
      onLine: l => { out.push(l); }, onFix: (l, text, to) => { l[1] = text; l[3] = to; return true; } });
    const a = speech([0.5, 0], [2.5, 0.2], [0.45, 0], [2.5, 0.2], [1, 0]); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    await s.finish(); expect(out.map(l => l[1])).toEqual(['Vâng em chào anh.', 'Ngân sách là', '120 triệu đồng.']);
  });
  it('đoạn trước nối từ một chỗ cắt giữa lời nói: không chép lại chữ của đoạn trước nữa vào dòng đó', async () => {
    const out: TranscriptLine[] = []; const sent: Segment[] = []; const texts = ['một hai ba bốn', 'bốn năm. sáu bảy tám vào.', 'bốn năm. sáu bảy tám vào chiều nay nhé.', 'chiều nay nhé.'];
    const s = new LiveSession({ transcribe: async g => { sent.push(g); return [['me', texts[g.again ? 3 : sent.length - 1], 0, g.pcm.length / SEG_RATE]]; }, onLine: l => { out.push(l); }, onFix: (l, text, to) => { l[1] = text; l[3] = to; return true; } });
    const a = speech([0.5, 0], [7.8, 0.3], [0.45, 0], [2.5, 0.3], [1, 0]); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    await s.finish(); expect(sent[1].overlap).toBeCloseTo(1, 1); expect(sent[2].overlap).toBeGreaterThan(1.5);
    expect(out.map(l => l[1]).join(' ')).toBe('một hai ba bốn năm. sáu bảy tám vào chiều nay nhé.');
  });
  it('đoạn trước không ra chữ: không gửi kèm nó', async () => {
    const { sent, text } = await run(0.45, { hear: (x, k) => (k === 0 ? '' : x) }); expect(text).toEqual(S.slice(1)); expect(sent[1].seg.overlap).toBeUndefined();
  });
  it('hai câu khác ngôn ngữ: không gửi kèm', async () => {
    const { sent, text } = await run(0.45, { deps: { sameLang: () => false } }); expect(text).toEqual(S); expect(sent.every(x => !x.seg.overlap)).toBe(true);
  });
});

describe('chữ cuối của đoạn bị cắt', () => {
  /** Hai đoạn liền nhau, đoạn đầu bị cắt khi đang nói: chữ whisper trả cho từng đoạn */
  async function seam(first: string, second: string) {
    const out: TranscriptLine[] = []; const texts = [first, second];
    const s = new LiveSession({ transcribe: async g => { const x = texts.shift() || ''; return x ? [['me', x, 0, g.pcm.length / SEG_RATE]] : []; }, onLine: l => { out.push(l); } });
    const a = speech([0.5, 0], [10, 0.3], [1, 0]); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); for (let k = 0; k < 5; k++) await Promise.resolve(); }
    await s.finish(); expect(texts).toHaveLength(0);
    const from = out.map(l => l[2]!); expect([...from].sort((a, b) => a - b)).toEqual(from);
    return out.map(l => l[1]).join(' ');
  }
  it.each([
    ['đoạn sau nghe lại từ đầu chữ đó', 'chốt phương án ha', 'phương án hai trong tuần này', 'chốt phương án hai trong tuần này'],
    ['đoạn sau chỉ nghe lại đúng chữ đó', 'still has two open bugs.', 'bugs. Helen will send', 'still has two open bugs. Helen will send'],
    ['đoạn sau không nghe lại chữ nào: chữ đó không mất', 'still has two open bugs.', 'Helen will send the list', 'still has two open bugs. Helen will send the list'],
    ['đoạn sau không ra chữ nào', 'still has two open bugs.', '', 'still has two open bugs.'],
    ['chữ bịa ở cuối đoạn trước thì bỏ', 'wants to see a demo on Facebook.', 'see a demo on Friday.', 'wants to see a demo on Friday.'],
  ])('%s', async (_n, a, b, want) => { expect(await seam(a, b)).toBe(want); });
});

/** Đồng hồ ảo: mỗi request tốn `ms`, một lúc một request như whisper-server */
function clock(ms: number) {
  let now = 0; const due: { at: number; go: () => void }[] = [];
  return {
    get now() { return now; },
    work: () => new Promise<void>(go => { due.push({ at: now + ms, go }); }),
    async to(t: number) {
      for (;;) { for (let i = 0; i < 12; i++) await Promise.resolve(); if (!due.length || due[0].at > t) break; const d = due.shift()!; now = d.at; d.go(); }
      now = Math.max(now, t);
    },
    next: () => (due.length ? due[0].at : now),
  };
}

describe('LiveSession: nói liền mạch', () => {
  /** Mỗi chữ dài 0,3 giây, giữa hai chữ tiếng nhỏ đi 32 ms (dip: biên độ lúc đó); cứ `every` chữ có một khoảng nghỉ `gap` giây (0: không nghỉ) */
  function talk(count: number, every: number, gap: number, dip = 0.06) {
    const parts: [number, number][] = [[0.5, 0]]; const words: { w: string; a: number; b: number }[] = []; let t = 0.5;
    for (let i = 0; i < count; i++) {
      const w = `chữ${String.fromCharCode(97 + i % 26)}${String.fromCharCode(97 + Math.floor(i / 26))}`;
      words.push({ w, a: t, b: t + 0.3 }); parts.push([0.268, 0.3], [0.032, dip]); t += 0.3;
      if (gap && i % every === every - 1) { parts.push([gap, 0]); t += gap; }
    }
    return { audio: speech(...parts, [0.5, 0]), words };
  }
  async function run(t: ReturnType<typeof talk>, ms: number) {
    const c = clock(ms); const lines: TranscriptLine[] = []; const sent: number[] = []; const shown = new Map<string, number>();
    const s: LiveSession = new LiveSession({
      async transcribe(seg, prev) {
        sent.push(seg.pcm.length / SEG_RATE); await c.work();
        // Chữ nằm trọn trong đoạn thì nghe đúng, chữ bị cắt thì nghe ra chữ khác
        const hit = t.words.filter(w => w.b > seg.start + 0.1 && w.a < end(seg) - 0.1).map(w => (w.a >= seg.start - 0.05 && w.b <= end(seg) + 0.05 ? w.w : 'sai'));
        return whisperLines({ segments: hit.length ? [{ start: 0, end: seg.pcm.length / SEG_RATE, text: hit.join(' ') }] : [] }, undefined, prev);
      },
           onLine(l) { lines.push(l); for (const w of l[1].split(' ')) shown.set(w, c.now / 1000); },
    });
    for (let i = 0; i < t.audio.length; i += 1600) { await c.to((i + 1600) / SEG_RATE * 1000); s.feed(t.audio.slice(i, i + 1600)); }
    const stop = c.now; let done = false; const fin = s.finish(1e9).then(r => { done = true; return r; });
    while (!done) await c.to(c.next());
    return { lines, sent, tail: c.now - stop, ok: (await fin).ok, late: t.words.map(w => (shown.get(w.w) ?? Infinity) - w.b) };
  }
  it.each([['không nghỉ', 9, 0], ['nghỉ 0,45 giây', 9, 0.45], ['nghỉ 0,22 giây', 11, 0.22]])('%s: đủ mọi chữ, mỗi chữ một lần, mốc tăng dần', async (_n, every, gap) => {
    const t = talk(200, every, gap); const r = await run(t, 900);
    expect(r.ok).toBe(true);
    expect(r.lines.map(l => l[1]).join(' ')).toBe(t.words.map(w => w.w).join(' '));
    const from = r.lines.map(l => l[2]!); expect([...from].sort((a, b) => a - b)).toEqual(from);
    expect(Math.max(...r.late)).toBeLessThan(10);
    // Mốc của dòng khớp âm thanh: chữ đầu dòng bắt đầu cách mốc dòng không quá 1 giây (#330 check 6)
    for (const l of r.lines) { const w = t.words.find(x => x.w === l[1].split(' ')[0])!; expect(Math.abs(w.a - l[2]!)).toBeLessThan(0.6); }
  });
  it('không có cả chỗ nhỏ tiếng, chữ bị cắt đôi: chữ cụt bị bỏ, đoạn sau chép lại đủ chữ đó', async () => {
    const t = talk(200, 9, 0, 0.3); const r = await run(t, 900); expect(r.lines.map(l => l[1]).join(' ')).toBe(t.words.map(w => w.w).join(' '));
  });
  it('request lâu hơn 25 giây: mỗi request vẫn không quá 25 giây âm thanh', async () => {
    const t = talk(400, 9, 0.3); const r = await run(t, 45_000); expect(Math.max(...r.sent)).toBeGreaterThan(18); expect(Math.max(...r.sent)).toBeLessThanOrEqual(JOIN_MAX_S + 0.01);
    expect(r.lines.map(l => l[1]).join(' ')).toBe(t.words.map(w => w.w).join(' '));
  });
  it('câu dài có khoảng nghỉ ngắn bên trong rồi nghỉ thường: sau khi gộp dòng vẫn là một dòng đủ chữ như trước (#330 check 5)', async () => {
    const t = talk(28, 14, 0.45); const r = await run(t, 900); expect(r.sent.length).toBe(2);
    expect(mergeTurns(r.lines).map(l => l[1])).toEqual([t.words.map(w => w.w).join(' ')]);
  });
  it('model chậm: các đoạn đang chờ ghép lại tới 25 giây, hàng đợi không dài thêm và vẫn đủ chữ', async () => {
    const t = talk(300, 9, 0.3); const r = await run(t, 9000);
    expect(r.lines.map(l => l[1]).join(' ')).toBe(t.words.map(w => w.w).join(' '));
    expect(Math.max(...r.sent)).toBeGreaterThan(10); expect(Math.max(...r.sent)).toBeLessThanOrEqual(JOIN_MAX_S + 0.01);
    expect(r.tail).toBeLessThan(30_000);
  });
  it('bản ghi 30 phút: không mất âm thanh, hàng đợi rỗng trong 10 giây sau khi dừng (#330 check 4)', async () => {
    let x = 7; const rnd = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
    const parts: [number, number][] = []; let t = 0;
    while (t < 1800) { const say = 0.3 + rnd() * 5; const rest = rnd() < 0.15 ? 1 + rnd() * 3 : rnd() * 0.6; parts.push([say, 0.1 + rnd() * 0.3], [rest, 0]); t += say + rest; }
    const a = speech(...parts); const segs: Segment[] = []; const c = clock(1200);
    const s = new LiveSession({ async transcribe(g) { segs.push(g); await c.work(); return []; }, onLine() {} });
    for (let i = 0; i < a.length; i += 1600) { await c.to((i + 1600) / SEG_RATE * 1000); s.feed(a.slice(i, i + 1600)); }
    const stop = c.now; let done = false; void s.finish(1e9).then(() => { done = true; }); while (!done) await c.to(c.next());
    expect(c.now - stop).toBeLessThan(10_000);
    // Tiếng ngắn hơn 192 ms đứng riêng thì bỏ như cũ; ở đây câu nào cũng từ 300 ms. Đoạn đã ghép có mẫu 0 ở phần im
    const heard = new Uint8Array(a.length); for (const g of segs) heard.fill(1, at(g.start), at(g.start) + g.pcm.length);
    let lost = 0; for (let i = 0; i < a.length; i++) if (!heard[i] && Math.abs(a[i]) > 0.02) lost++;
    expect(lost).toBe(0);
  }, 60_000);
});

describe('chép lại cả file mà giữ chỗ người dùng đã sửa', () => {
  it('chữ cuối đoạn được giữ lại, whisper báo mốc dài hơn đoạn: xếp theo mốc vẫn đúng thứ tự', async () => {
    const out: TranscriptLine[] = []; let k = 0;
    const s = new LiveSession({ transcribe: async g => { const d = g.pcm.length / SEG_RATE; k++; return [['me', k === 1 ? 'một hai ba bốn năm sáu bảy' : `x${k} y${k} z${k}`, 0, d + (k === 1 ? 2 : 0)]]; }, onLine: l => { out.push(l); } });
    const a = speech([16, 0.2]); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); await new Promise(r => setTimeout(r, 0)); } await s.finish();
    expect(out.map(l => l[1]).join(' ')).toMatch(/^một hai ba bốn năm sáu bảy x2/);
    expect([...out].sort((x, y) => x[2]! - y[2]!).map(l => l[1])).toEqual(out.map(l => l[1]));
  });
  it('whisper báo mốc dài hơn đoạn âm thanh: dòng trực tiếp dừng ở cuối đoạn, không lấn sang câu sau', async () => {
    const out: TranscriptLine[] = []; const segs: Segment[] = [];
    const s = new LiveSession({ transcribe: async g => { segs.push(g); return [['me', 'a', 0, 2], ['me', 'b', 20, 30]]; }, onLine: l => { out.push(l); } });
    s.feed(speech([1.2, 0.3], [2, 0])); await s.finish();
    expect(out).toHaveLength(2); for (const l of out) for (const x of l.slice(2, 4)) expect(x).toBeLessThanOrEqual(end(segs[0]) + 0.01);
  });
  const c = (a: number, b: number, live?: true) => ({ from: at(a), to: at(b), ...(live ? { live } : {}) });
  const file = [c(0, 30), c(30, 58), c(58, 80)]; const line = (a: number, b: number): TranscriptLine => ['me', 'x', a, b];
  it('không sửa gì: các đoạn y nguyên', () => { expect(liveChunks(file, [line(0, 80)], [])).toBe(file); });
  it('giữ cả đoạn có dòng đã sửa, không cắt âm thanh theo mốc của dòng', () => {
    expect(liveChunks(file, [line(10, 14)], [[10, 14]])).toEqual([c(0, 30, true), c(30, 58), c(58, 80)]);
    expect(liveChunks(file, [], [[29.9, 40]])).toEqual([c(0, 30), c(30, 58, true), c(58, 80)]);
    expect(liveChunks(file, [], [[3, 3]])).toEqual([c(0, 30, true), c(30, 58), c(58, 80)]);
    expect(liveChunks(file, [], [[90, 92]])).toEqual([c(0, 30), c(30, 58), c(58, 80, true)]);
  });
  it('dòng nằm trên ranh giới kéo đoạn bên kia vào, nối tiếp nhau', () => {
    expect(liveChunks(file, [line(28, 32), line(56, 60)], [[5, 6]])).toEqual([c(0, 30, true), c(30, 58, true), c(58, 80, true)]);
    expect(liveChunks(file, [line(28, 30.2), line(56, 60)], [[5, 6]])).toEqual([c(0, 30, true), c(30, 58), c(58, 80)]);
  });
  it('lời thoại trực tiếp dừng giữa đoạn: phần sau của đoạn đó vẫn chép', () => {
    expect(liveChunks(file, [line(31, 40)], [[31, 40]], 40)).toEqual([c(0, 30), c(30, 40, true), c(40, 58), c(58, 80)]);
    expect(liveChunks(file, [line(31, 40)], [[31, 40]], 40, 1)).toEqual([c(0, 30), c(30, 40, true), c(39, 58), c(58, 80)]);
  });
  it('liveLines: mỗi dòng thuộc đoạn chứa điểm giữa của nó', () => {
    const ls = [line(10, 14), line(29, 30.2), line(29.9, 33), line(79, 82)]; expect(liveLines(liveChunks(file, [], [[3, 4]]), ls)).toEqual(ls.slice(0, 2));
  });
});
