import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEETINGS } from './fixtures/quotes-meetings';
import { toEnhanced } from '../../src/ai/summary';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';
import { clip, exactSaid, findSources, hasSources, indexSaid, keepSources, locate, quoteOf, QUOTE_MAX, sourcesOf, sourceTimes } from '../../src/transcript/quotes';
import { unheard, wordsOf } from '../../src/transcript/words';

/* #394: tìm câu gốc trong lời thoại (transcript/quotes.ts), và số trong câu (transcript/words.ts) */
const n = (...lines: any[]): any => ({ transcript: lines });
const e = (decisions: string[], times?: (number | null)[], over = {}): any => ({ summary: '', points: [], decisions, actions: [], questions: [], ...(times ? { times: { decisions: times } } : {}), ...over });

describe('bộ dữ liệu cố định: câu sai tệ hơn không có câu', () => {
  /** Giờ AI ghi lệch bao nhiêu giây so với giờ in của câu đúng; null là AI không ghi giờ. Quyết định không có câu nào thì giờ trỏ vào một dòng bất kỳ */
  const SHIFTS: (number | null)[] = [0, -5, 5, -10, 10, -20, 20, 34, null];
  const run = (m: typeof MEETINGS[number], shift: number | null) => {
    const x = indexSaid(n(...m.lines)); const out = { right: 0, wrong: 0, missed: 0, none: 0 };
    m.cases.forEach((c, k) => {
      const at = m.lines[c.right.length ? c.right[0]! : (k * 5) % m.lines.length]![2]; const q = x.find(c.text, shift === null || at === undefined ? null : Math.max(0, Math.floor(at) + shift));
      if (!q) out[c.right.length ? 'missed' : 'none']++; else if (c.right.some(i => q.i <= i && q.j >= i)) out.right++; else out.wrong++;
    }); return out;
  };
  it.each(SHIFTS)('giờ lệch %s giây: mỗi cuộc họp sai nhiều nhất 1 câu trên 10', shift => {
    const sum = { right: 0, wrong: 0, missed: 0, none: 0 };
    for (const m of MEETINGS) { const r = run(m, shift); expect(r.wrong, m.name).toBeLessThanOrEqual(1); for (const k of ['right', 'wrong', 'missed', 'none'] as const) sum[k] += r[k]; }
    console.info(`[#394] giờ lệch ${shift === null ? 'không có' : shift + ' s'}: đúng ${sum.right}, sai ${sum.wrong}, có câu mà không thấy ${sum.missed}, không có câu và báo không thấy ${sum.none}, tổng ${MEETINGS.reduce((a, m) => a + m.cases.length, 0)}`);
    expect(sum.right).toBeGreaterThanOrEqual(30); expect(sum.none).toBe(MEETINGS.length);
  });
});

describe('luật tìm câu', () => {
  it('giờ in là giây nguyên: "02:54" là câu ở 174,7, không phải câu của người trước', () => {
    const x = n(['spk2', 'Chốt ngày ra mắt chưa anh?', 171, 174.6], ['me', 'Chốt ngày ra mắt là thứ Sáu.', 174.7, 178]);
    expect(indexSaid(x).find('Ngày ra mắt', 174)!.i).toBe(1); expect(indexSaid(x).find('Ngày ra mắt', 171)!.i).toBe(0);
  });
  it('nối các dòng của một lượt: câu nằm ở hai dòng vẫn khớp, giờ là của dòng đầu', () => {
    const x = n(['spk2', 'Sao anh?', 1, 2], ['me', 'Mình chốt gửi hợp đồng', 3.4, 5], ['me', 'vào thứ Sáu tuần này.', 5, 7], ['spk2', 'Vâng', 8, 9]);
    expect(indexSaid(x).find('Gửi hợp đồng vào thứ Sáu', 3)).toMatchObject({ i: 1, j: 2, at: 3.4, end: 7, text: 'Mình chốt gửi hợp đồng vào thứ Sáu tuần này.' });
  });
  it('số tính gấp đôi, "bảy" là "7"', () => {
    const x = n(['me', 'Lịch chỉ hiện ngày tới thôi nhé.', 10, 12], ['spk2', 'Hiện bảy ngày.', 14, 16]);
    expect(indexSaid(x).find('Lịch hiện 7 ngày', 12)!.i).toBe(1);
  });
  it('gần giờ của AI không có câu nào khớp: so cả lời thoại; không câu nào đủ khớp: null', () => {
    const x = n(['me', 'Thời tiết hôm nay đẹp quá.', 1, 3], ['spk2', 'Đi ăn trưa thôi.', 5, 7], ['me', 'Chốt thuê văn phòng ở quận Ba.', 200, 204]);
    expect(indexSaid(x).find('Thuê văn phòng ở quận 3', 5)!.i).toBe(2); expect(indexSaid(x).find('Mua xe tải mới', 5)).toBeNull(); expect(indexSaid(x).find('Mua xe tải mới', null)).toBeNull();
  });
  it('chỉ chung từ đệm thì không phải câu gốc', () => expect(indexSaid(n(['me', 'Chúng ta sẽ làm như vậy cho các anh chị nhé.', 10, 14])).find('Chúng ta sẽ làm kho hàng cho khách', 10)).toBeNull());
  it('hai câu giống nhau: có giờ thì lấy câu gần giờ hơn, không có giờ thì không chọn bừa', () => {
    const x = n(['me', 'Chốt tăng giá phòng họp.', 10, 12], ['spk2', 'Khoan đã.', 13, 14], ['me', 'Chốt tăng giá phòng họp.', 30, 32]);
    expect(indexSaid(x).find('Tăng giá phòng họp', 31)!.i).toBe(2); expect(indexSaid(x).find('Tăng giá phòng họp', 9)!.i).toBe(0); expect(indexSaid(x).find('Tăng giá phòng họp', null)).toBeNull();
  });
  it('câu khác về cùng quyết định thì có, câu đáp ngắn thì không', () => {
    const x = n(['me', 'Chạy hai mẫu quảng cáo trước nhé.', 10, 13], ['spk2', 'Great.', 14, 15], ['me', 'Mình chốt hai mẫu quảng cáo, tổng cộng 10 triệu.', 16, 20]); const ix = indexSaid(x); const d = 'Hai mẫu quảng cáo, tổng cộng 10 triệu'; const q = ix.find(d, 16)!;
    expect(q.i).toBe(2); expect(ix.more(d, q).map(s => s.i)).toEqual([0]);
  });
  it('nhiều nhất 160 ký tự quanh phần khớp, cắt ở giữa hai chữ', () => {
    const long = `${'mở đầu dài dòng '.repeat(20)}CHỐT Ở ĐÂY ${'kết thúc dài dòng '.repeat(20)}`.trim(); const c = clip({ text: long, c: long.indexOf('CHỐT') });
    expect(c.text.length).toBeLessThanOrEqual(QUOTE_MAX); expect(c.text).toContain('CHỐT Ở ĐÂY'); expect(c.text).toMatch(/^….*…$/); expect(long).toContain(c.text.slice(1, -1)); expect(clip({ text: 'Ngắn.', c: 0 })).toEqual({ text: 'Ngắn.', cut: false });
  });
});

describe('số viết bằng chữ và bằng số', () => {
  const nums = (s: string) => wordsOf(s).filter(w => w.num).map(w => w.keys[w.keys.length - 1]);
  it.each([['hai mươi bốn tháng hai', ['24', '2']], ['24/02', ['24', '2']], ['ba trăm linh năm', ['305']], ['hai trăm năm mươi nghìn', ['250']], ['mười lăm', ['15']], ['twenty-four', ['24']], ['the 24th of February', ['24', '2']], ['9h30', ['9', '30']], ['2.0', ['2']], ['20-14 tháng 2', ['20', '14', '2']], ['２５日', ['25']]] as const)('%s', (s, want) => { expect(nums(s)).toEqual(want); });
  it('"300.000" là 300 nghìn, "10.000.000" là 10 triệu; "năm", "không", "ba" chưa chắc là số', () => {
    expect(wordsOf('300.000')[0]!.keys).toContain('300'); expect(wordsOf('10.000.000')[0]!.keys).toContain('10'); expect(wordsOf('năm không ba').every(w => !w.num)).toBe(true); expect(wordsOf('ba')[0]!.keys).toEqual(['ba', '3']);
  });
  it('vị trí của từ trỏ đúng vào chuỗi gốc', () => { const s = 'Ra mắt ngày 24/02, sau Tết'; expect(wordsOf(s).filter(w => w.digits).map(w => s.slice(w.from, w.to))).toEqual(['24', '02']); });
});

describe('dòng dưới quyết định theo trạng thái', () => {
  beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; ui.viewVer = {}; vi.stubGlobal('CSS', { escape: (x: string) => x }); }); afterEach(() => { vi.unstubAllGlobals(); });
  const SAID = 'Vậy mình chốt ra mắt ngày 20-14 tháng 2, không ra mắt trước Tết nữa.'; const D = 'Ra mắt ngày 24/02, không ra mắt trước Tết'; const q = { t: 174.7, to: 174.7, end: 183, who: 'me', c: 0 };
  const shown = (source: object, text = D) => {
    state.notes = [{ id: 'n-odd', title: 'Họp', date: '2026-12-30', start: '', end: '', attendees: ['me'], folder: '', tags: [], raw: '', transcript: [['me', 'Chào.', 2, 5], ['me', SAID, 174.7, 183]], enhanced: e([text], undefined, { sources: [source] }) } as any];
    history.replaceState(null, '', '#/note/n-odd'); render(); return document.querySelector('.decided .dec-note')?.textContent ?? '';
  };
  it.each([['chưa làm gì', { q }, D, /24\/02/], ['số khớp', { q }, 'Ra mắt ngày 20, không ra mắt trước Tết', /^$/], ['đã sửa, số vẫn khác câu gốc', { q, edited: true }, D, /^You edited this decision$/], ['đã bấm Đúng rồi', { q, ok: D }, D, /^$/],
    ['bấm Đúng rồi cho câu chữ khác', { q, ok: 'Ra mắt ngày 23/02' }, D, /24\/02/], ['bấm Đúng rồi, sau đó sửa', { q, ok: D, edited: true }, 'Ra mắt ngày 26/02', /^You edited this decision$/], ['không có câu gốc', { q: null, seen: 2 }, 'Thuê kho ở quận 7', /^$/]] as const)('%s', (_w, source, text, note) => expect(shown(source, text)).toMatch(note));
});

describe('lưu câu gốc với biên bản', () => {
  const lines: any[] = [['spk2', 'Anh chốt ngày chưa?', 60, 62], ['me', 'Mình chốt phát hành bản mới vào thứ Sáu.', 70.6, 74], ['spk2', 'Còn PDF thì sao?', 80, 82], ['me', 'Bản này có xuất PDF trước.', 90, 93]];
  it('toEnhanced lưu giờ của câu, không lưu giờ AI ghi; giờ AI lệch 20 giây vẫn đúng câu', () => {
    const out = toEnhanced({ tong_quan: 'x', quyet_dinh: ['[01:30] Phát hành bản mới vào thứ Sáu', '[01:12] Bản này có xuất PDF', 'Tuyển thêm người'] }, { ...n(...lines), date: '2026-12-24', attendees: ['me', 'spk2'], title: 'Họp', raw: '' });
    expect(out.decisions[0]).toBe('Phát hành bản mới vào thứ Sáu'); expect(out.sources.map((s: any) => s.q && s.q.t)).toEqual([70.6, 90, null]); expect(sourceTimes(n(...lines), out)).toEqual([70.6, 90, null]);
  });
  it('mở lại không tính lại: đổi chữ của quyết định hay của dòng, câu vẫn là dòng đó với chữ mới', () => {
    const x = n(...lines.map(l => [...l])); const m = e(['Phát hành bản mới vào thứ Sáu'], [70]); expect(keepSources(x, m)).toBe(true); expect(keepSources(x, m)).toBe(false);
    m.decisions[0] = 'Bản này có xuất PDF'; x.transcript[1][1] = 'Mình chốt phát hành bản mới vào thứ Bảy.'; expect(quoteOf(x, m, 0).q).toMatchObject({ i: 1, text: 'Mình chốt phát hành bản mới vào thứ Bảy.' });
  });
  it('mốc app tự đoán ở ghi chú cũ không được coi là giờ của AI', () => {
    // guessTime đoán dòng 0 vì hai chữ chung lặp lại nhiều lần. Coi 10 là giờ của AI thì sẽ chọn nhầm dòng 0; giờ khác, do AI ghi thật, thì vẫn dùng
    const x = n(['spk2', 'Phát hành, phát hành, phát hành, phát hành!', 10, 12], ['me', 'Khoan.', 20, 22], ['me', 'Phát hành bản mới vào thứ Sáu.', 300, 304]); const d = 'Phát hành bản mới';
    expect(sourcesOf(x, e([d], [10]))[0]!.q!.t).toBe(300); expect(sourcesOf(x, e([d], [11]))[0]!.q!.t).toBe(10);
  });
  it('sourcesOf không ghi vào biên bản; dữ liệu sai dạng thì tìm lại', () => {
    const x = n(...lines); const m = e(['Phát hành bản mới vào thứ Sáu'], [70]); sourcesOf(x, m); expect(m.sources).toBeUndefined();
    for (const bad of [[], [null], [{ q: { t: 'x' } }], [{ q: null, more: 3 }], 'x']) { m.sources = bad; expect(hasSources(m), JSON.stringify(bad)).toBe(false); expect(quoteOf(x, m, 0).q!.i).toBe(1); }
  });
  it('quyết định trống giữ chỗ: câu gốc không lệch hàng', () => { const x = n(...lines); const m = e(['', 'Bản này có xuất PDF'], [null, 90]); expect(findSources(x, m.decisions, [null, 90]).map(s => s.q && s.q.t)).toEqual([null, 90]); });
});

describe('lời thoại đổi sau khi lưu', () => {
  const place = (x: any, i: number, j = i) => ({ t: x.transcript[i][2], to: x.transcript[j][2], end: x.transcript[j][3], who: x.transcript[i][0], c: 0 });
  it('đổi người nói của dòng: vẫn là câu đó, tên mới', () => { const x = n(['me', 'Chốt thứ Sáu.', 10, 12], ['me', 'Vâng.', 13, 14]); const p = place(x, 0); x.transcript[0][0] = 'spk2'; expect(locate(x, p, 'Chốt thứ Sáu')).toMatchObject({ i: 0, j: 0, who: 'spk2' }); });
  it('hai người cùng giờ bắt đầu: lấy người đã lưu', () => { const x = n(['me', 'Vâng.', 10, 11], ['spk2', 'Chốt thứ Sáu.', 10, 12]); expect(locate(x, place(x, 1), 'Chốt thứ Sáu')!.i).toBe(1); });
  it('tách người nói cắt dòng làm hai: lấy phần có chữ của quyết định', () => {
    const x = n(['them', 'Sao chưa xong vậy? Mình chốt gửi hợp đồng thứ Sáu.', 10, 20]); const p = place(x, 0); x.transcript = [['spk2', 'Sao chưa xong vậy?', 10, 13], ['spk3', 'Mình chốt gửi hợp đồng thứ Sáu.', 13, 20]];
    expect(locate(x, p, 'Gửi hợp đồng thứ Sáu')).toMatchObject({ i: 1, who: 'spk3', at: 13 });
  });
  it('xoá dòng thì tìm lại nhưng không ghi đè; Hoàn tác là về câu cũ', () => {
    const x = n(['me', 'Chốt gửi hợp đồng thứ Sáu.', 10, 12], ['spk2', 'Ok.', 13, 14], ['me', 'Ừ gửi hợp đồng thứ Sáu nhé.', 20, 22]); const m = e(['Gửi hợp đồng thứ Sáu']); m.sources = findSources(x, m.decisions, [10]); const kept = JSON.stringify(m.sources);
    const [gone] = x.transcript.splice(0, 1); expect(quoteOf(x, m, 0).q!.at).toBe(20); expect(JSON.stringify(m.sources)).toBe(kept); expect(keepSources(x, m)).toBe(false);
    x.transcript.unshift(gone); expect(quoteOf(x, m, 0).q!.at).toBe(10);
  });
  it('trước đó không thấy câu nào, chép lại lời thoại có câu đó: tìm lại', () => {
    const x = n(['me', 'Vâng ạ.', 1, 2]); const m = e(['Phát hành bản 2.0 vào thứ Sáu']); expect(keepSources(x, m)).toBe(true); expect(quoteOf(x, m, 0).q).toBeNull();
    x.transcript = [['me', 'Vâng ạ.', 1, 2], ['spk2', 'Vậy chốt phát hành bản 2.0 vào thứ Sáu nhé.', 5, 9]]; expect(quoteOf(x, m, 0).q).toMatchObject({ i: 1, at: 5 });
  });
  it('chưa có lời thoại thì chưa lưu: có lời thoại sau sẽ tìm', () => {
    const x = n(); const m = e(['Phát hành bản 2.0 vào thứ Sáu']); expect(keepSources(x, m)).toBe(false); expect(m.sources).toBeUndefined();
    const y = n(['me', 'Chào cả nhà.', 1, 2]); const none = e([]); expect(keepSources(y, none)).toBe(false); expect(none).not.toHaveProperty('sources'); // mở xem biên bản không có quyết định: không đổi ghi chú
  });
  it('đang ghi: câu mới chèn vào chính mảng lời thoại, kết quả cũ trong bộ nhớ không dùng lại', () => {
    const x = n(['me', 'Vâng ạ.', 1, 2]); const m = e(['Phát hành bản 2.0 vào thứ Sáu']); expect(sourcesOf(x, m)[0]!.q).toBeNull();
    x.transcript.push(['spk2', 'Vậy chốt phát hành bản 2.0 vào thứ Sáu nhé.', 5, 9]); expect(sourcesOf(x, m)[0]!.q).toMatchObject({ t: 5 });
  });
  it('file chữ không có giờ: xoá dòng phía trên, câu vẫn đúng; không có giờ cho cờ', () => {
    const x = n(['me', 'Chào cả nhà.'], ['spk2', 'Chào anh.'], ['me', 'Chốt đổi nhà in Minh Khai.'], ['spk2', 'Vâng.']); const m = e(['Đổi nhà in Minh Khai']); keepSources(x, m); expect(m.sources[0].q).toMatchObject({ t: -1, i: 2 });
    x.transcript.splice(0, 1); expect(quoteOf(x, m, 0).q!.i).toBe(1); x.transcript[1][1] = 'Chốt đổi nhà in Minh Hà.'; m.sources[0].q.size = 3; m.sources[0].q.i = 1; expect(quoteOf(x, m, 0).q!.text).toBe('Chốt đổi nhà in Minh Hà.'); expect(sourceTimes(x, m)).toEqual([null]);
  });
});

describe('ghi chú có trước #394', () => {
  beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; ui.viewVer = {}; });
  it('mở một lần thì lưu câu gốc; thùng rác không lưu', () => {
    const make = (id: string): any => ({ id, title: 'Họp', date: '2026-12-24', start: '', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', raw: '', speakers: {}, transcript: [['me', 'Chốt gửi hợp đồng thứ Sáu.', 10, 12]], enhanced: e(['Gửi hợp đồng thứ Sáu'], [10]) });
    vi.stubGlobal('CSS', { escape: (s: string) => s }); state.notes = [make('n-old')]; state.trash = [{ ...make('n-bin'), deletedAt: Date.now() }] as any;
    history.replaceState(null, '', '#/note/n-old'); render(); expect((state.notes[0] as any).enhanced.sources[0].q.t).toBe(10);
    history.replaceState(null, '', '#/trash/n-bin'); render(); expect(document.querySelector('.quote-said')!.textContent).toBe('Chốt gửi hợp đồng thứ Sáu.'); expect(document.querySelector('.quote-play')).toBeNull(); expect((state.trash![0] as any).enhanced.sources).toBeUndefined(); vi.unstubAllGlobals();
  });
});

describe('câu chép nguyên của tóm tắt nhanh', () => {
  it('nối từ nhiều dòng của một người: từ đầu dòng đầu tới hết dòng cuối', () => {
    const note = n(['spk2', 'Chào.', 1, 2], ['me', 'Vâng ạ. Mình chốt', 3, 5], ['me', 'gửi hợp đồng', 5, 7], ['me', 'vào thứ Sáu. Hết.', 7, 10], ['spk2', 'Ok', 11, 12]);
    expect(exactSaid(note, 'Mình chốt gửi hợp đồng vào thứ Sáu.')).toMatchObject({ i: 1, j: 3, who: 'me', at: 3, end: 10 });
  });
  it('câu lặp lại: lấy chỗ gần giờ của câu; không có giờ thì chỗ đầu', () => {
    const note = n(['me', 'Chốt nhé.', 10, 11], ['spk2', 'Khoan.', 12, 13], ['me', 'Chốt nhé.', 90, 91]);
    expect(exactSaid(note, 'Chốt nhé.', 88)!.i).toBe(2); expect(exactSaid(note, 'Chốt nhé.')!.i).toBe(0);
  });
  it('không nối câu của hai người; câu từ ghi chú tay không có trong lời thoại', () => {
    const note = n(['me', 'Mình chốt', 1, 2], ['spk2', 'thứ Sáu', 3, 4]); expect(exactSaid(note, 'Mình chốt thứ Sáu')).toBeNull(); expect(exactSaid(note, '  ')).toBeNull();
  });
  it('lời thoại cũ không có mốc kết thúc: tới dòng sau, lâu nhất 30 giây', () => {
    const note = n(['me', 'Một.', 10], ['spk2', 'Hai.', 14], ['me', 'Ba.', 100]); expect([exactSaid(note, 'Một.')!.end, exactSaid(note, 'Hai.')!.end, exactSaid(note, 'Ba.')!.end]).toEqual([14, 44, 130]);
  });
});
it('tìm 10 câu trong lời thoại 1.800 dòng: dưới 1 giây', () => {
  const base = MEETINGS[0]!.lines; const x = n(...Array.from({ length: 1800 }, (_, i) => { const l = base[i % base.length]!; return [l[0], l[1], i * 4, i * 4 + 3]; })); const t0 = performance.now(); findSources(x, MEETINGS[0]!.cases.map(c => c.text), MEETINGS[0]!.cases.map((_, k) => (k % 2 ? k * 100 : null))); const ms = performance.now() - t0;
  console.info(`[#394] 1.800 dòng, ${MEETINGS[0]!.cases.length} quyết định: ${Math.round(ms)} ms`); expect(ms).toBeLessThan(1000);
});

describe('số không có trong câu gốc', () => {
  const odd = (text: string, said: string) => unheard(text, said).map(x => x.text);
  it.each([
    ['Ra mắt ngày 24/02, sau Tết', 'Vậy mình chốt ra mắt ngày 20-14 tháng 2', ['24/02']],
    ['Ra mắt ngày 24/02, sau Tết', 'chốt ra mắt hai mươi bốn tháng hai nhé', []], ['Ra mắt ngày 24/02', 'ngày hai tư tháng hai', []], ['Launch on 24/02', 'the twenty-fourth of February', []],
    ['Ra mắt ngày 25/02', 'ngày hai mươi bốn tháng hai', ['25/02']], ['Hạn 24/02/2027', 'hạn là 24 tháng 2', []], ['Hạn 2027-02-24', 'February 24', []], ['Release on Tuesday, 3 March', 'the second of March then', ['3']],
    ['Họp lúc 15:00', 'ba giờ chiều nhé', []], ['Họp lúc 15:30', 'ba giờ rưỡi chiều', []], ['Họp lúc 9h45', 'mười giờ kém mười lăm', []], ['Họp lúc 15:00', 'bốn giờ chiều nhé', ['15:00']], ['Move the meeting to 9:30', 'half past nine', []],
    ['Ngân sách 10.000.000 đồng', 'mười triệu cho quảng cáo', []], ['Ngân sách 10 triệu', '10 million for the test', []], ['Tính phí 300.000 đồng', 'ba trăm nghìn một tháng', []], ['Chi 1.200.000 đồng', 'một triệu hai trăm', []], ['Chi 1,5 triệu', 'một triệu rưỡi', []],
    ['Giữ giá tới hết 2027', 'hết năm hai nghìn không trăm hai mươi bảy', []], ['Bản 2.0 xong trước Tết', 'bản hai chấm không', []], ['Giảm 20%', 'giảm mười hai phần trăm', ['20']],
    ['Lịch 7 ngày tới', 'bài ngày tới', ['7']], ['Lịch 7 ngày tới', 'bảy ngày tới', []], ['Làm trong 3-5 ngày', 'ba ngày', ['3-5']], ['Họp 10 giờ', 'mười giờ', []],
    // Số viết bằng chữ không xét: "hai mẫu" thường không có trong câu
    ['Chạy thử hai mẫu quảng cáo', 'the ads, both of them', []],
  ] as [string, string, string[]][])('%s | %s', (text, said, want) => { expect(odd(text, said)).toEqual(want); });
  it('vị trí trỏ đúng vào chữ của quyết định, cả khi chữ ở dạng NFD', () => { for (const s of ['Ra mắt ngày 24/02, 5 người', 'Ra mắt ngày 24/02, 5 người'.normalize('NFD')]) expect(unheard(s, 'hai người').map(x => s.slice(x.from, x.to))).toEqual(['24/02', '5']); });
  // Số khác đi thì phải bị đánh dấu; viết đúng như đã nghe thì không
  it('bộ dữ liệu cố định: không đánh dấu nhầm; đổi một số trong quyết định thì có dấu', () => {
    let seen = 0; const wrong: string[] = []; const missed: string[] = [];
    for (const m of MEETINGS) for (const c of m.cases) {
      if (!c.right.length || !/\d/.test(c.text)) continue; const at = m.lines[c.right[0]!]![2]; const x = n(...m.lines); const q = quoteOf(x, e([c.text], [at === undefined ? null : Math.floor(at)]), 0).q; if (!q) continue; seen++;
      if (odd(c.text, q.text).length) wrong.push(c.text); const other = c.text.replace(/\d+/, d => String(+d + 13)); if (!odd(other, q.text).length) missed.push(`${other} | ${q.text}`);
    }
    expect({ wrong, missed }).toEqual({ wrong: [], missed: [] }); expect(seen).toBeGreaterThan(10);
  });
});
