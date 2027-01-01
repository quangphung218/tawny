import { mem, mountApp } from './helpers/env';
import { pageTasks } from './helpers/share';
import { beforeEach, describe, expect, it } from 'vitest';
import { packContext, rankNotes } from '../../src/ai/ask';
import { localSummary } from '../../src/ai/local-summary';
import { toEnhanced } from '../../src/ai/summary';
import { replaceState, state } from '../../src/core/state';
import { ownerName, personKey, personPage } from '../../src/data/people';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { noteMarkdown, summaryHtml, summaryMarkdown } from '../../src/export/index';
import { sendDoc } from '../../src/export/send-doc';
import { type ShareKind, type ShareOptions, sharePage } from '../../src/export/share-page';

/* #364: một bảng tên người đi qua mọi cách xuất, Hỏi Tawny và trang của một người. Tên do AI trả đi qua toEnhanced (ownerFor) như thật.
   Thêm một cách xuất: thêm một dòng ở EXITS. Thêm một kiểu tên: thêm một dòng ở ROWS. */

const ME = 'An Vũ';
const OPT: ShareOptions = { summary: true, quotes: true, transcript: true, notes: true, images: false, audio: false, filed: true, redact: false };
/** Chữ người đọc thấy, mỗi khối một dòng */
const page = (n: any, kind: ShareKind = 'html', o: Partial<ShareOptions> = {}) => text(raw(n, kind, o));
const raw = (n: any, kind: ShareKind, o: Partial<ShareOptions> = {}) => sharePage(n, { ...OPT, ...o }, {}, kind).map(x => (typeof x === 'string' ? x : '')).join('');
/** Trang gom việc theo người (#350): mỗi việc thành một dòng kèm tên nhóm */
const tasksOf = (n: any, kind: ShareKind) => pageTasks(raw(n, kind)).join('\n');
const text = (html: string) => html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<\/(li|p|h\d|div)>/g, '\n').replace(/<[^>]+>/g, '');
const EXITS: Record<string, (n: any) => string> = {
  'summary Markdown': n => summaryMarkdown(n), 'note Markdown': n => noteMarkdown(n), 'copy to paste (HTML)': n => text(summaryHtml(n)), 'web page': n => tasksOf(n, 'html'), PDF: n => tasksOf(n, 'pdf'),
  Ask: n => packContext(rankNotes([n], 'TASK1', n.date), 'TASK1', 8000).ctx,
};
function mk(people: string[], j: any) {
  const n: any = blankNote('Họp'); n.attendees = ['me', ...people]; n.transcript = [['me', 'xin chào', 0]]; n.enhanced = toEnhanced(j, n); state.notes.unshift(n); return n;
}
const task = (people: string[], who: string) => mk(people, { tong_quan: 'x', viec_can_lam: [{ viec: 'TASK1', nguoi: who }] });

/** [tên AI trả, người dự, tên phải hiện, tên không được hiện] */
const ROWS: [ai: string, people: string[], show: string[], hide: string[]][] = [
  // Đúng một người dự hay người dùng
  ['Nguyễn Lan', ['Nguyễn Lan'], ['Nguyễn Lan'], [ME]],
  ['anh Minh', ['Trần Minh'], ['Trần Minh'], [ME]],
  ['Ms. Stone', ['Bella Stone'], ['Bella Stone'], [ME]],
  [ME, ['Nguyễn Lan'], [ME], ['Nguyễn Lan']],
  // Người ngoài danh sách (#349), và người khác trùng tên gọi hay họ với người dự (#355)
  ['Carlos Vega', ['Bella Stone'], ['Carlos Vega'], [ME, 'Bella Stone']],
  ['Phạm Lan', ['Nguyễn Lan'], ['Phạm Lan'], ['Nguyễn Lan', ME]],
  ['Anna Smith', ['John Smith'], ['Anna Smith'], ['John Smith', ME]],
  // Hai người (#356): việc hiện ở trang của cả hai
  ['Carlos Vega và Nguyễn Lan', ['Nguyễn Lan'], ['Carlos Vega', 'Nguyễn Lan'], [ME]],
  ['Nguyễn Lan và Trần Văn Minh', ['Nguyễn Lan', 'Trần Văn Minh'], ['Nguyễn Lan', 'Trần Văn Minh'], [ME]],
  ['An Vũ và Carlos Vega', ['Nguyễn Lan'], [ME, 'Carlos Vega'], ['Nguyễn Lan']],
];

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.name = ME; state.notes = []; });

describe('người làm ở mọi cách xuất', () => {
  for (const [ai, people, show, hide] of ROWS) for (const [k, exit] of Object.entries(EXITS)) it(`"${ai}", người dự ${people.join(', ')}: ${k}`, () => {
    const line = exit(task(people, ai)).split('\n').find(x => x.includes('TASK1')) || ''; expect(line).not.toBe('');
    for (const w of show) expect(line).toContain(w);
    for (const w of hide) expect(line).not.toContain(w);
  });
  for (const [ai, people, show, hide] of ROWS) it(`"${ai}", người dự ${people.join(', ')}: trang của từng người`, () => {
    task(people, ai); const tasks = (name: string) => personPage(personKey(name))?.tasks.length || 0;
    // Người dùng không có trang riêng
    for (const w of show) if (w !== ME) expect(tasks(w), w).toBe(1);
    for (const w of hide) expect(tasks(w), w).toBe(0);
  });
  it('tóm tắt nhanh: "Phạm Lan" không phải người dự "Nguyễn Lan"', () => {
    const n: any = blankNote('Họp'); n.attendees = ['me', 'Nguyễn Lan'];
    n.transcript = [['me', 'Phạm Lan cần gửi báo giá cho khách hàng trước thứ Sáu.', 0, 4], ['me', 'Chúng ta đã chốt ngân sách quảng cáo cho tháng này.', 5, 9]];
    const owners = localSummary(n).actions.map(a => ownerName(n, a)); expect(owners).toEqual(['Phạm Lan']);
  });
});

describe('Ẩn tên: không còn họ tên nào app biết trong trang', () => {
  const NAMES = { 'người dự': 'Nguyễn Lan', 'người dùng': ME, 'người nói': 'Trần Văn Minh', 'người ngoài danh sách': 'Carlos Vega' };
  for (const kind of ['html', 'pdf'] as const) for (const [k, name] of Object.entries(NAMES)) it(`${kind}: ${k}`, () => {
    const n = mk(['Nguyễn Lan'], { tong_quan: `${name} trình bày.`, diem_chinh: [`${name} cần hai ngày`], quyet_dinh: [`${name} duyệt`], viec_can_lam: [{ viec: `Nhắc ${name}`, nguoi: 'Carlos Vega' }] });
    n.speakers = { spk2: 'Trần Văn Minh' }; n.transcript.push(['spk2', 'ok', 3]);
    expect(page(n, kind)).toContain(name); expect(page(n, kind, { redact: true })).not.toContain(name);
  });
});

/* #397: tên viết liền trong link, email, tên tài khoản. Mỗi ca đi qua mọi phần của ghi chú và mọi nơi nhận (trang web, PDF, Slack và Notion). */
describe('Ẩn tên: tên viết liền', () => {
  /** Người thứ i có số i + 2 */
  const PEOPLE = ['Carlos Vega', 'Phạm Thuý', "Sean O'Brien", 'Sam Patel', 'Phạm Thị Lan', 'Hai', 'Lê An', 'Đỗ An', 'Jean-Pierre Dubois', 'Nguyễn Văn Nam', 'Trần Dũng', 'Ngô An', 'Lan Anh', 'Trần Minh', 'Minh Thu', 'Lê Ý', 'Lê Vy'];
  /** Chữ trong ghi chú → đúng cả câu trong file gửi đi; P2 là "Người 2". So cả câu mới thấy tên bị thay hai lần, thay sai người hay còn sót họ. */
  const HIDE: [text: string, sent: string][] = [
    ['Repo: github.com/carlosvega/app', 'Repo: github.com/P2/app'], ['Gửi carlosvega@acme.com nhé', 'Gửi P2@acme.com nhé'], ['hỏi @carlosvega', 'hỏi @P2'], ['Carlosvega đã duyệt', 'P2 đã duyệt'], ['tài khoản CarlosVega', 'tài khoản P2'], ['file drive/thuypham', 'file drive/P3'], ['nick phamthuy nhé', 'nick P3 nhé'],
    ['nick phạmthuý', 'nick P3'], ['nick PhạmThúy', 'nick P3'], ['https://github.com/sampatel/app, sampatel@acme.com', 'https://github.com/P5/app, P5@acme.com'], ['seanobrien@acme.com', 'P4@acme.com'], ['trang carlosvega.com', 'trang P2.com'], ['nick jeanpierredubois', 'nick P10'],
    // Có số, có chữ thêm, có dấu nối
    ['carlosvega92@acme.com', 'P2@acme.com'], ['github.com/carlosvegadev', 'github.com/P2dev'], ['x.com/the_carlosvega_1', 'x.com/the_P2'], ['carlos_vega và carlos-vega@acme.com', 'P2 và P2@acme.com'], ['thuy.pham@acme.com', 'P3@acme.com'], ['lan.pham@acme.com, lanpham@acme.com', 'P6@acme.com, P6@acme.com'], ['phamthilan@acme.com', 'P6@acme.com'], ['nguyenvannam@acme.com', 'P11@acme.com'], ['phamlan@acme.com', 'P6@acme.com'], ['trandungdev@acme.com', 'P12dev@acme.com'],
    // Link mã hoá
    ['https://wiki.vn/Carlos%20Vega?x=1', 'https://wiki.vn/P2?x=1'], ['https://wiki.vn/Ph%E1%BA%A1m%20Thu%C3%BD', 'https://wiki.vn/P3'], ['https://wiki.vn/Thu%C3%BD%20Ph%E1%BA%A1m', 'https://wiki.vn/P3'], ['https://wiki.vn/?q=Carlos+Vega', 'https://wiki.vn/?q=P2'],
    // Tên ngắn: chỉ khi chắc là tên tài khoản
    ['github.com/lean/app', 'github.com/P8/app'], ['hai@acme.com', 'P7@acme.com'], ['nhắn @hai', 'nhắn @P7'],
    // @ kèm họ tên viết rời: tên nhiều từ trước, tên một từ sau
    ['@Thuý Phạm đã duyệt', '@P3 đã duyệt'], ['@Lan Anh xem giúp', '@P14 xem giúp'], ['@lan anh xem giúp', '@P14 xem giúp'], ['@Minh Thu gửi báo giá', '@P16 gửi báo giá'], ['@Carlos Vega đã duyệt', '@P2 đã duyệt'], ['nhờ @Thuý Phạm và @Lan Anh duyệt', 'nhờ @P3 và @P14 duyệt'], ['@Sean O’Brien, @Carlos', '@P4, @P2'], ['@Nam Đã xem, @Nam xem', '@P11 Đã xem, @P11 xem'],
    // Tên chưa có họ, tài khoản kèm một họ
    ['lananhpham@acme.com', 'P14@acme.com'], ['phamlananh@acme.com', 'P14@acme.com'], ['lananh.pham@acme.com', 'P14@acme.com'], ['lananh92@acme.com', 'P14@acme.com'],
  ];
  /** Không phải tên, hay là người khác: phải giữ nguyên. Hai tài khoản cuối là giới hạn đã ghi ở lời dặn của Ẩn tên (share.redactHint). */
  const KEEP = ['nguyenvanminh@acme.com, nguyenvan@acme.com', 'trandungkhanh@acme.com', 'phamthi@acme.com', 'ley@acme.com', 'Lean/Agile, lean/agile, doan/nhom, Levy/thuế, nữ/nam', 'Kế hoạch: plan, lean, bandhai', 'hai bên thống nhất', 'bé ngoan', 'đoạn này, doan nay, toàn bộ', 'https://acme.com/plan/hai-ben?ok=100%25', 'info@acme.com', 'https://acme.com/a%20b', 'carnival và patella',
    'trandungit@acme.com', 'nguyenvannamhanoi@acme.com'];
  /** Người khác có chung một từ của tên. Không tính tiêu đề: ở đó mỗi từ của tên được thay riêng từ trước (#364). */
  const OTHERS = ['@Nam Trần', '@Minh Hoàng ký'];
  const WHO = 'Carlos Vega';
  const PARTS: Record<string, (s: string) => Record<string, unknown>> = {
    'tiêu đề': s => ({ title: s }), 'tóm tắt': s => ({ enhanced: { ...EMPTY, summary: s } }), 'quyết định': s => ({ enhanced: { ...EMPTY, decisions: [s] } }), 'chi tiết': s => ({ enhanced: { ...EMPTY, points: [s] } }), 'câu hỏi': s => ({ enhanced: { ...EMPTY, questions: [s] } }),
    'việc': s => ({ enhanced: { ...EMPTY, actions: [{ text: s, owner: WHO, done: false }] } }), 'ghi chú của tôi': s => ({ raw: s }), 'lời thoại': s => ({ transcript: [['me', s, 0]] }),
  };
  const EMPTY = { summary: 'x', points: [], decisions: [], questions: [], actions: [] };
  const OUT: Record<string, (n: any) => string> = { 'trang web': n => page(n, 'html', { redact: true }), PDF: n => page(n, 'pdf', { redact: true }), 'Slack, Notion': n => { const d = sendDoc(n, { ...OPT, redact: true }); return JSON.stringify({ ...d, zone: '', when: null }); } };
  const build = (part: string, s: string): any => ({ ...blankNote('Họp'), id: 'n-x', attendees: ['me', ...PEOPLE], transcript: [['me', 'xin chào', 0]], enhanced: EMPTY, ...PARTS[part](s) });
  const plain = (s: string) => s.replace(/&#39;/g, "'").replace(/&amp;/g, '&').normalize('NFC').replace(/(?:Person|Người) (\d+)/g, 'P$1');

  for (const [to, out] of Object.entries(OUT)) for (const part of Object.keys(PARTS)) it(`${to}, ${part}`, () => {
    for (const [s, sent] of [...HIDE, ...[...KEEP, ...(part === 'tiêu đề' ? [] : OTHERS)].map(s => [s, s])]) expect(plain(out(build(part, `mở ${s} đóng`))), s).toContain(`mở ${sent} đóng`);
  });
  it('người nói và người làm ngoài danh sách người dự; cùng số với tên đầy đủ', () => {
    const n = build('ghi chú của tôi', 'Dana Cole: github.com/danacole, coledana@acme.com. Vũ Minh Hoa: hoavu@acme.com, @vuminhhoa'); n.attendees = ['me']; n.speakers = { spk2: 'Vũ Minh Hoa' }; n.transcript.push(['spk2', 'ok', 3]);
    n.enhanced = { ...EMPTY, actions: [{ text: 'Ký', owner: 'me', otherOwner: 'Dana Cole', done: false }] };
    expect(page(n, 'html', { redact: true }).replace(/Người/g, 'Person')).toContain('Person 3: github.com/Person 3, Person 3@acme.com. Person 2: Person 2@acme.com, @Person 2');
  });
  it('không bật Ẩn tên: chữ giữ nguyên', () => { expect(page(build('ghi chú của tôi', 'github.com/carlosvega/app'))).toContain('github.com/carlosvega/app'); });
  // Mốc thời gian rộng: cả bảy đoạn mất vài trăm ms; cách làm quét lại cả đoạn ở mỗi từ mất hơn 15 giây cho một đoạn
  it('đoạn 60.000 ký tự không có khoảng trắng: thời gian tăng theo độ dài', () => {
    const t0 = performance.now(); const long = (s: string) => plain(page(build('ghi chú của tôi', s.repeat(Math.ceil(60_000 / s.length))), 'html', { redact: true }));
    for (const s of ['ten,12,carlosvega,ok;', 'ten,12%2C,carlosvega;', '/lan', 'carlosvega', 'phamthuyan']) expect(long(s), s).not.toMatch(/carlosvega/);
    long(','); long('a'); expect(performance.now() - t0).toBeLessThan(8000);
  });
  it('ghi chú rất dài: không chậm theo bình phương độ dài', () => {
    const s = 'Bên khách hàng muốn đồng bộ lịch họp github.com/carlosvega/app '.repeat(3000); const t0 = performance.now(); const got = page(build('ghi chú của tôi', s), 'html', { redact: true }); expect(performance.now() - t0).toBeLessThan(4000); expect(got).not.toContain('carlosvega');
  });
});
