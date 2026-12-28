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
import { type ShareKind, type ShareOptions, sharePage } from '../../src/export/share-page';

/* #364: một bảng tên người đi qua mọi cách xuất, Hỏi Tawny và trang của một người. Tên do AI trả đi qua toEnhanced (ownerFor) như thật.
   Thêm một cách xuất: thêm một dòng ở EXITS. Thêm một kiểu tên: thêm một dòng ở ROWS. */

const ME = 'An Vũ';
const OPT: ShareOptions = { summary: true, transcript: true, notes: true, images: false, audio: false, filed: true, redact: false };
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
