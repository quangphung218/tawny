import { sourcesAt } from './helpers/sources';
import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { footerTemplate } from '../../electron/share-pdf-footer';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { ActionItem, Note, TranscriptLine } from '../../src/data/types';
import { dueDate, meetingTime, pageLang } from '../../src/export/page-text';
import { AUDIO, sharePage, type ShareOptions } from '../../src/export/share-page';
import { setLocale } from '../../src/i18n';

/* Trang biên bản (#350): bảng "Cases" của issue, nhãn theo ngôn ngữ biên bản, sóng và cờ, nhóm việc theo người. Dữ liệu giả. */
const DEFAULTS: ShareOptions = { summary: true, quotes: false, transcript: false, notes: false, images: false, audio: false, filed: false, redact: false };
const SUMMARY = 'VinaTech đồng ý lịch phát hành bản 2.0 và nhận dùng thử với một phòng ban.';
const act = (text: string, owner = 'me', over: Partial<ActionItem> = {}): ActionItem => ({ text, owner, done: false, ...over });
const LINES: TranscriptLine[] = Array.from({ length: 60 }, (_, i) => [['me', 'Trần Quốc Dũng'][Math.floor(i / 9) % 2]!, 'phần này bàn về kế hoạch phát hành và dùng thử', i * 20, i * 20 + 12]);
const enhanced = (over: Record<string, unknown> = {}) => ({ summary: SUMMARY, points: ['Còn hai ngày kiểm thử'], decisions: ['Phát hành vào thứ Sáu', 'Slack để tháng 1'], sources: sourcesAt(LINES, [300, 900]), questions: ['Có cần bản tiếng Nhật không?'],
  actions: [act('Chọn người đầu mối', 'Trần Quốc Dũng'), act('Gửi báo giá', 'me', { due: '2026-12-29' }), act('Gửi danh sách lỗi', 'Minh Thu', { due: '2026-12-24' })], ...over });
const note = (over: Record<string, unknown> = {}, e: Record<string, unknown> = {}): Note => ({ id: 'n', title: 'Sprint review với VinaTech', date: '2026-12-24', start: '15:00', end: '15:45', calendar: false, attendees: ['me', 'Trần Quốc Dũng', 'Minh Thu'], folder: '', tags: [], template: 'general', duration: 20, raw: '', speakers: {},
  transcript: LINES, audio: { id: 'a', mime: 'audio/wav', size: 1, duration: 1200, createdAt: 1 }, enhanced: enhanced(e), ...over }) as unknown as Note;
const html = (n: Note, o: Partial<ShareOptions> = {}, kind: 'html' | 'pdf' = 'html') => sharePage(n, { ...DEFAULTS, ...o }, {}, kind).filter(p => typeof p === 'string').join('');
const page = (n: Note, o: Partial<ShareOptions> = {}, kind: 'html' | 'pdf' = 'html') => new DOMParser().parseFromString(html(n, o, kind), 'text/html');
const texts = (d: ParentNode, sel: string) => [...d.querySelectorAll(sel)].map(x => x.textContent);
/** Sóng ở bản rộng: chiều cao từng cột (0 là chấm) và nhãn các cờ */
const wave = (d: Document, cls = 'wide') => ({ tall: [...d.querySelector(`.wave .${cls} .bars`)!.getAttribute('d')!.matchAll(/v([\d.]+)/g)].map(m => +m[1]!).filter(h => h > 1).length, flags: texts(d, `.wave .${cls} .flag text`) });
const groups = (d: Document) => [...d.querySelectorAll('.group')].map(g => [g.querySelector('h3')!.textContent, ...[...g.querySelectorAll('li')].map(l => texts(l, 'span').join(' | '))]);

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.name = 'Tuấn Anh'; state.notes = []; });
afterEach(() => { setLocale('en'); });

describe('bảng Cases', () => {
  it('đủ mục: đã chốt đứng đầu, rồi ai làm gì, tóm tắt, chi tiết, còn để ngỏ; mỗi quyết định có câu gốc một cờ', () => {
    const d = page(note()); expect(texts(d, 'h2')).toEqual(['Đã chốt', 'Ai làm gì', 'Tóm tắt', 'Chi tiết', 'Còn để ngỏ']);
    expect(texts(d, '.decided li > span')).toEqual(['Phát hành vào thứ Sáu', 'Slack để tháng 1']); expect(texts(d, '.decided .flag text')).toEqual(['1', '2']);
    expect(wave(d).flags).toEqual(['1', '2']); expect(wave(d).tall).toBeGreaterThan(40); expect(wave(d, 'narrow').flags).toEqual(['1', '2']);
  });
  it('không có quyết định: tóm tắt lên đầu, chữ to, không lặp lại ở dưới; không cờ, sóng vẫn còn', () => {
    const d = page(note({}, { decisions: [] })); expect(texts(d, 'h2')).toEqual(['Tóm tắt', 'Ai làm gì', 'Chi tiết', 'Còn để ngỏ']);
    expect(d.querySelector('.band .lead.big')!.textContent).toBe(SUMMARY); expect(wave(d).flags).toEqual([]); expect(wave(d).tall).toBeGreaterThan(40);
  });
  it('quyết định không có câu gốc: vẫn có số, sóng không có cờ đó', () => {
    const d = page(note({}, { sources: sourcesAt(LINES, [null, 900]) })); expect(texts(d, '.decided .flag text')).toEqual(['1', '2']); expect(wave(d).flags).toEqual(['2']);
  });
  it('quyết định trống bị bỏ, số và giờ của quyết định sau vẫn khớp', () => {
    const d = page(note({}, { decisions: ['A', '  ', 'C'], sources: sourcesAt(LINES, [100, 500, 1100]) })); expect(texts(d, '.decided li > span')).toEqual(['A', 'C']); expect(wave(d).flags).toEqual(['1', '2']);
    const x = [...d.querySelectorAll('.wave .wide .flag')].map(f => +/translate\(([\d.]+)/.exec(f.getAttribute('transform')!)![1]!); expect(x[1]! - x[0]!).toBeCloseTo((1100 - 100) / 1200 * 770, 0);
  });
  it('không có hạn: "Chưa có hạn", chữ nhạt', () => { const due = page(note({}, { actions: [act('A')] })).querySelector('.due')!; expect([due.textContent, due.className]).toEqual(['Chưa có hạn', 'due none']); });
  it('chỉ có tóm tắt: hàng chấm phẳng và tóm tắt', () => {
    const d = page(note({}, { decisions: [], actions: [], points: [], questions: [] })); expect(wave(d)).toEqual({ tall: 0, flags: [] }); expect(texts(d, 'h2')).toEqual(['Tóm tắt']);
  });
  it('lời thoại không có mốc giờ: hàng chấm phẳng, không cờ, kể cả khi app đã đoán giờ theo số dòng', () => {
    const d = page(note({ transcript: LINES.map(l => [l[0], l[1]]), audio: undefined })); expect(wave(d)).toEqual({ tall: 0, flags: [] }); expect(texts(d, '.decided .flag text')).toEqual(['1', '2']);
  });
  it('ẩn tên: Người 1, Người 2 ở mọi chỗ, chân trang PDF cũng vậy; sóng giữ nguyên', () => {
    const n = note({ title: 'Họp với Minh Thu' }, { decisions: ['Minh Thu duyệt', 'Slack để tháng 1'] }); const plain = page(n); const d = page(n, { redact: true });
    expect(d.querySelector('.people')!.textContent).toBe('Người 1, Người 2, Người 3'); expect(groups(d).map(g => g[0])).toEqual(['Người 3', 'Người 1', 'Người 2']);
    expect(d.querySelector('.wave')!.innerHTML).toBe(plain.querySelector('.wave')!.innerHTML);
    const pdf = html(n, { redact: true }, 'pdf'); for (const s of ['Minh Thu', 'Tuấn Anh', 'Quốc Dũng']) { expect(pdf).not.toContain(s); expect(footerTemplate(pdf)).not.toContain(s); }
    expect(footerTemplate(pdf)).toContain('Họp với Người 3');
  });
});

describe('ai làm gì', () => {
  it('gom theo người, hạn sớm nhất đứng đầu, không hạn sau, "Chưa giao" cuối; trong nhóm cũng theo hạn, việc xong đứng cuối', () => {
    const d = page(note({}, { actions: [act('Tìm phòng', 'me', { noOwner: true, due: '2026-12-01' }), act('B', 'Trần Quốc Dũng'), act('A2', 'Minh Thu'), act('C', 'me', { due: '2026-12-29' }), act('A0', 'Minh Thu', { done: true, due: '2026-12-20' }), act('A1', 'Minh Thu', { due: '2027-01-08' })] }));
    expect(groups(d)).toEqual([['Tuấn Anh', 'C | 29/12'], ['Minh Thu', 'A1 | 08/01', 'A2 | Chưa có hạn', 'A0 | Đã xong'], ['Trần Quốc Dũng', 'B | Chưa có hạn'], ['Chưa giao', 'Tìm phòng | 01/12/2026']]);
  });
  it('người ngoài danh sách người dự (#349): đúng tên đó; việc của nhiều người là nhóm riêng, đúng chữ đã lưu', () => {
    const d = page(note({}, { actions: [act('A', 'me', { otherOwner: 'Carlos Vega' }), act('B', 'me', { otherOwner: 'Carlos Vega và Minh Thu' }), act('C', 'Minh Thu')] })); expect(groups(d).map(g => g[0])).toEqual(['Carlos Vega', 'Carlos Vega và Minh Thu', 'Minh Thu']);
  });
  it('cùng một người viết khác hoa thường là một nhóm', () => { expect(groups(page(note({}, { actions: [act('A', 'Minh Thu'), act('B', 'me', { otherOwner: 'minh  thu' })] })))).toHaveLength(1); });
  it('noOwner còn sót sau khi đã giao cho người khác: theo người được giao', () => {
    const d = page(note({}, { actions: [act('A', 'Minh Thu', { noOwner: true }), act('B', 'me', { noOwner: true, otherOwner: 'Carlos Vega' })] })); expect(groups(d).map(g => g[0])).toEqual(['Minh Thu', 'Carlos Vega']);
  });
  it('thiếu cờ noOwner (ghi chú cũ): việc của người dùng như trước', () => { expect(groups(page(note({}, { actions: [act('A')] })))[0]![0]).toBe('Tuấn Anh'); });
  it('hạn nằm trong chữ của việc: có ngày thì cột ghi ngày, chưa có ngày thì cột ghi chữ đó; chữ của việc không lặp lại hạn', () => {
    const d = page(note({}, { actions: [act('A (hạn: thứ Sáu)', 'me', { due: '2026-12-25' }), act('B (hạn: tuần sau)'), act('C (due: next week)'), act('D'), act('E', 'me', { due: '2026-12-26' }), act('F (hạn: <b>x</b>)'), act('(hạn: mai)'), act('G (hạn: tuần sau)', 'me', { done: true })] }));
    expect(groups(d)[0]!.slice(1)).toEqual(['A | 25/12', 'E | 26/12', 'B | tuần sau', 'C | next week', 'D | Chưa có hạn', 'F | <b>x</b>', '(hạn: mai) | mai', 'G (hạn: tuần sau) | Đã xong']);
    const named = page(note({}, { actions: [act('A (hạn: khi Minh Thu về)')] }), { redact: true }); expect(named.querySelector('.due')!.textContent).toBe('khi Người 3 về');
  });
  it('không có người làm nào (owner rỗng) cũng là "Chưa giao"', () => { expect(groups(page(note({}, { actions: [act('A', '')] })))[0]![0]).toBe('Chưa giao'); });
  it('hạn sai dạng coi như không có hạn', () => { expect(groups(page(note({}, { actions: [act('A', 'me', { due: '"><b>' })] })))[0]![1]).toBe('A | Chưa có hạn'); });
});

describe('cỡ chữ', () => {
  const big = (over: Record<string, unknown>) => page(note({}, over)).querySelector('.big')!.className.includes('small');
  it('quyết định: từ 5 cái, hoặc có câu dài hơn 70 chữ, thì nhỏ lại', () => {
    expect(big({ decisions: Array(4).fill('x') })).toBe(false); expect(big({ decisions: Array(5).fill('x') })).toBe(true); expect(big({ decisions: ['x'.repeat(70)] })).toBe(false); expect(big({ decisions: ['x'.repeat(71)] })).toBe(true);
  });
  it('tên dài hơn 44 chữ thì nhỏ lại', () => { const long = (k: number) => page(note({ title: 'x'.repeat(k) })).querySelector('h1')!.className; expect([long(44), long(45)]).toEqual(['', 'long']); });
});

describe('sóng', () => {
  it('trình đọc màn hình bỏ qua sóng; sóng không có tên, không có thuộc tính style (CSP chặn)', () => {
    const d = page(note()); expect(d.querySelector('.wave')!.getAttribute('aria-hidden')).toBe('true'); expect(d.querySelector('.wave')!.innerHTML).not.toMatch(/Dũng|Minh|Tuấn|style=/); expect(d.querySelectorAll('[style]').length).toBe(0);
  });
  it('mỗi cuộc họp một sóng khác', () => { const bars = (n: Note) => page(n).querySelector('.bars')!.getAttribute('d'); expect(bars(note())).not.toBe(bars(note({ transcript: LINES.slice(0, 20) }))); });
  it('cờ gần nhau thành một cờ; bản cho điện thoại gộp nhiều hơn', () => {
    const d = page(note({}, { decisions: ['a', 'b', 'c'], sources: sourcesAt(LINES, [300, 330, 400]) })); expect(wave(d).flags).toEqual(['1–2', '3']); expect(wave(d, 'narrow').flags).toEqual(['1–3']);
  });
  it('bản tóm tắt chưa lưu câu gốc: tìm như màn ghi chú, không ghi vào ghi chú', () => {
    const n = note({ transcript: [...LINES, ['me', 'Chốt phát hành phiên bản mới vào thứ Sáu nhé', 1190, 1195]] }, { sources: undefined, decisions: ['Chốt phát hành phiên bản mới vào thứ Sáu'] }); const before = JSON.stringify(n);
    expect(wave(page(n)).flags).toEqual(['1']); expect(JSON.stringify(n)).toBe(before);
  });
  it('tắt bản tóm tắt: còn sóng, không có chữ hay cờ nào của bản tóm tắt', () => { const d = page(note(), { summary: false, transcript: true }); expect(wave(d).flags).toEqual([]); expect(texts(d, 'h2')).toEqual(['Lời thoại']); expect(d.body.textContent).not.toContain('Slack để tháng 1'); });
});

describe('ngôn ngữ của trang', () => {
  const JA = { summary: 'VinaTech様はリリース日程に合意し、一部署で試用を始めます。', points: ['出力機能は完成済み'], decisions: ['12月25日にリリースする'], questions: ['日本語版が必要かどうか'], actions: [act('不具合一覧を送る', 'Minh Thu', { due: '2026-12-24' }), act('窓口担当者を決める', 'me', { noOwner: true })] };
  const EN = { summary: 'VinaTech agrees to the release date and starts a trial with one department.', points: ['Two days of tests remain'], decisions: ['Release on Friday'], questions: ['Do we need a Japanese version?'], actions: [act('Send the list of open bugs', 'Minh Thu', { due: '2026-12-24' })] };
  it.each(['en', 'vi'] as const)('nhãn, ngày theo biên bản, không theo giao diện (%s)', ui => {
    setLocale(ui); const show = (e: Record<string, unknown>) => { const d = page(note({}, e)); return [d.documentElement.lang, texts(d, 'h2').join(' '), d.querySelector('.when')!.textContent, d.querySelector('.due')!.textContent, d.querySelector('meta[name="footer"]')!.getAttribute('content')]; };
    expect(show({})).toEqual(['vi', 'Đã chốt Ai làm gì Tóm tắt Chi tiết Còn để ngỏ', 'Thứ Năm, 24/12/2026, 15:00 đến 15:45', '24/12', ', 24/12/2026']);
    expect(show(EN)).toEqual(['en', 'Decided Who does what Summary Details Still open', 'Thursday, 24 December 2026, 15:00 to 15:45', '24 Dec', ', 24 Dec 2026']);
    expect(show(JA)).toEqual(['ja', '決定事項 担当と期限 概要 詳細 未決事項', '2026年12月24日（木）15:00〜15:45', '12月24日', ' 2026/12/24']);
  });
  it('tiếng Nhật: chưa giao, không hạn, ẩn tên, lời thoại đều có nhãn tiếng Nhật', () => {
    const d = page(note({}, JA), { redact: true, transcript: true }); expect(groups(d)[1]).toEqual(['担当未定', '窓口担当者を決める | 期限なし']); expect(d.querySelector('.people')!.textContent).toBe('参加者1、参加者2、参加者3'); expect(texts(d, 'h2').at(-1)).toBe('文字起こし');
  });
  it('người dùng để trống tên: "Tôi" theo ngôn ngữ biên bản, không theo giao diện', () => {
    state.settings.name = ''; const who = (e: Record<string, unknown>) => { const d = page(note({ attendees: ['me'] }, { ...e, actions: [act('A')] })); return [d.querySelector('.people')!.textContent, d.querySelector('.group h3')!.textContent]; };
    expect([who({}), who(EN), who(JA)]).toEqual([['Tôi', 'Tôi'], ['Me', 'Me'], ['自分', '自分']]);
  });
  it('tên app tự đặt cho người nói: theo ngôn ngữ biên bản ở người dự, người làm và lời thoại, giữ số; tên người thật giữ nguyên', () => {
    const show = (e: Record<string, unknown>, other: string, second: string) => {
      const d = page(note({ attendees: ['me', 'spk2', 'spk3', 'spk4'], speakers: { spk2: other, spk3: second, spk4: 'Speaker Lan' }, transcript: [['spk2', 'a', 1], ['spk3', 'b', 2]] }, { ...e, actions: [act('A', 'spk2'), act('B', 'me', { otherOwner: second }), act('C', 'me', { otherOwner: `${other} và Lan` })] }), { transcript: true });
      return [d.querySelector('.people')!.textContent, groups(d).map(g => g[0]), texts(d, '#lines b')];
    };
    for (const [a, b] of [['Người bên kia', 'Người bên kia 12'], ['Other side', 'Other side 12']] as const) {
      expect(show({}, a, b)).toEqual(['Tuấn Anh, Người bên kia, Người bên kia 12, Speaker Lan', ['Người bên kia', 'Người bên kia 12', `${a} và Lan`], ['Người bên kia:', 'Người bên kia 12:']]);
      expect(show(EN, a, b)).toEqual(['Tuấn Anh, Other side, Other side 12, Speaker Lan', ['Other side', 'Other side 12', `${a} và Lan`], ['Other side:', 'Other side 12:']]);
      expect(show(JA, a, b)).toEqual(['Tuấn Anh、相手側、相手側12、Speaker Lan', ['相手側', '相手側12', `${a} và Lan`], ['相手側:', '相手側12:']]);
    }
    for (const [a, b] of [['Người nói', 'Người nói 3'], ['Speaker', 'Speaker 3']] as const) {
      expect([show({}, a, b)[0], show(EN, a, b)[0], show(JA, a, b)[0]]).toEqual(['Tuấn Anh, Người nói, Người nói 3, Speaker Lan', 'Tuấn Anh, Speaker, Speaker 3, Speaker Lan', 'Tuấn Anh、話者、話者3、Speaker Lan']);
    }
  });
  it('một tên Nhật trong câu tiếng Việt không đổi ngôn ngữ', () => { expect(pageLang(note({}, { summary: `${SUMMARY} Khách là さくら.` }))).toBe('vi'); });
  it('chưa tóm tắt: theo lời thoại', () => { expect(pageLang(note({ enhanced: null }))).toBe('vi'); expect(pageLang(note({ enhanced: null, title: '', transcript: [['me', 'リリース日程について話します', 1]] }))).toBe('ja'); });
  it('ngày giờ: không có giờ kết thúc, qua ngày khác, không có giờ, không có ngày', () => {
    const at = (o: object) => meetingTime('vi', { date: '2026-12-24', start: '23:00', end: '', ...o }); expect(at({})).toBe('Thứ Năm, 24/12/2026, 23:00'); expect(at({ end: '01:00', endDate: '2026-12-25' })).toBe('Thứ Năm, 24/12/2026, 23:00 đến 01:00, 25/12/2026');
    expect(at({ start: '' })).toBe('Thứ Năm, 24/12/2026'); expect(at({ date: '' })).toBe('23:00');
  });
  it('hạn: kèm năm khi trước ngày họp hay cách từ một năm', () => { expect(['2027-01-06', '2026-12-01', '2027-12-23', '2027-12-24'].map(x => dueDate('vi', x, '2026-12-24'))).toEqual(['06/01', '01/12/2026', '23/12', '24/12/2027']); });
});

describe('chân trang PDF', () => {
  it('tên, ngày, số trang; chữ độc vẫn là chữ; HTML khác thì không có chân trang', () => {
    const evil = `"><img src=x onerror=alert(1)></title><script>1</script>`; const f = footerTemplate(html(note({ title: evil }), {}, 'pdf'))!; const d = new DOMParser().parseFromString(f, 'text/html');
    expect(d.querySelector('.t')!.textContent).toBe(evil); expect(d.querySelectorAll('img, script').length).toBe(0); expect(d.querySelector('.f')!.textContent).toBe(`${evil}, 24/12/2026/`); expect([...d.querySelectorAll('.n span')].map(x => x.className)).toEqual(['pageNumber', 'totalPages']);
    expect(f.match(/@font-face/g)).toHaveLength(9); expect(footerTemplate('<p>x</p>')).toBeNull(); expect(footerTemplate('<title>x</title><style></style>')).toBeNull();
  });
});

it('không gọi mạng: mọi nguồn trong style là data:, CSP có font-src data:', () => {
  const s = html(note(), { transcript: true }); expect([...s.matchAll(/url\(["']?([^)"']{0,12})/g)].every(m => m[1]!.startsWith('data:font/wo'))).toBe(true); expect(s).toContain('font-src data:;'); expect(s).not.toMatch(/https?:\/\//);
});
it('có file ghi âm: khung phát nằm ngay dưới khối đầu trang', () => {
  const d = new DOMParser().parseFromString(sharePage(note(), { ...DEFAULTS, audio: true }, { [AUDIO]: { type: 'audio/wav', size: 1 } }).filter(p => typeof p === 'string').join(''), 'text/html'); expect(d.querySelector('.band')!.nextElementSibling!.className).toBe('player in');
});
