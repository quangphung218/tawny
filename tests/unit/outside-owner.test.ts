import { mem, mountApp } from './helpers/env';
import { pageSummary, pageTasks } from './helpers/share';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentPrompt } from '../../src/agents/prompt';
import { packContext, rankNotes } from '../../src/ai/ask';
import { toEnhanced } from '../../src/ai/summary';
import { replaceState, state } from '../../src/core/state';
import { addFromLast } from '../../src/data/last-time';
import { moveTasks, personKey, personPage } from '../../src/data/people';
import { fresh } from '../../src/data/store';
import type { ActionItem, Note } from '../../src/data/types';
import { onClick } from '../../src/events/click';
import { onContentClick } from '../../src/events/content';
import { onChange } from '../../src/events/forms';
import { noteFileContent } from '../../src/export/md-folder';
import { AUDIO, sharePage, type ShareOptions } from '../../src/export/share-page';
import { setLocale } from '../../src/i18n';
import { closeModal } from '../../src/overlays/modal';

/* #349: model giao việc cho người không có trong danh sách người dự (owner 'me', tên ở otherOwner). Mọi nơi hiện, xuất hay gửi tên
   người làm phải ghi đúng tên đó, không ghi tên người dùng app. Dữ liệu giả. */
vi.mock('../../src/data/media-db', () => ({ MediaDB: { get: async (id: string) => ({ id, blob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), mime: 'image/png' }) } }));

const act = (text: string, owner: string, over: Partial<ActionItem> = {}): ActionItem => ({ text, owner, done: false, ...over });
const CARLOS = () => act('Send the contract', 'me', { otherOwner: 'Carlos Vega' });
const actions = () => [CARLOS(), act('Test the installer', 'Bella Stone'), act('Write the release notes', 'me')];
const enhanced = (over: Record<string, unknown> = {}) => ({ summary: 'Scope agreed.', points: [], decisions: [], actions: actions(), questions: [], ...over });
const note = (over: Record<string, unknown> = {}) => ({ id: 'n-1', title: 'Launch plan', date: '2026-09-25', start: '09:00', end: '', calendar: false, attendees: ['me', 'Bella Stone'], folder: '', tags: [], template: 'general', duration: 0,
  raw: 'Agenda\n![board](media:m-1)', transcript: [['me', 'Hello', 1]], enhanced: enhanced(), ...over }) as unknown as Note;

const text = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(b); });
/** Bấm một mục của menu Xuất file (hay nút ở Cài đặt), trả nội dung file tải về */
async function downloaded(action: string): Promise<string> {
  const blobs: Blob[] = []; vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { blobs.push(b as Blob); return 'blob:x'; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  press(action); await vi.waitFor(() => expect(blobs.length).toBe(1)); return text(blobs[0]);
}
/** Hai bộ lắng nghe click như app thật (events/index.ts) */
function press(action: string) { const b = document.createElement('button'); Object.assign(b.dataset, { action, note: 'n-1' }); document.body.append(b); const e = { target: b, preventDefault() {}, stopPropagation() {} } as any; onClick(e); onContentClick(e); }
/** Bấm một mục Sao chép, trả các dạng trong clipboard */
async function copied(action: string): Promise<Record<string, string>> {
  const got: Record<string, string> = {};
  vi.stubGlobal('ClipboardItem', class { constructor(public items: Record<string, Blob>) {} });
  const write = vi.fn(async (l: any[]) => { for (const [k, b] of Object.entries(l[0].items)) got[k] = await text(b as Blob); });
  Object.defineProperty(navigator, 'clipboard', { value: { write, writeText: async (s: string) => { got['text/plain'] = s; } }, configurable: true });
  press(action); await vi.waitFor(() => expect(got['text/plain']).toBeTruthy()); return got;
}
const ALL: ShareOptions = { summary: true, transcript: true, notes: true, images: true, audio: true, filed: true, redact: false };
const share = (n: Note, o: Partial<ShareOptions> = {}, kind: 'html' | 'pdf' = 'html') => sharePage(n, { ...ALL, ...o }, { [AUDIO]: { type: 'audio/webm', size: 1 } }, kind).filter(p => typeof p === 'string').join('');
/** Dòng việc của bản HTML để dán (summaryHtml) */
const pasted = (html: string) => [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('li')].map(l => l.textContent || '').filter(x => /^[☐☑]/.test(x));

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'Alex Reed' }); state.notes = [note()]; });
afterEach(() => { closeModal(true); setLocale('en'); vi.restoreAllMocks(); delete (navigator as any).clipboard; });

const MD = ['- [ ] Send the contract (Carlos Vega)', '- [ ] Test the installer (Bella Stone)', '- [ ] Write the release notes (Alex Reed)'];
const BOX = ['☐ Send the contract (Carlos Vega)', '☐ Test the installer (Bella Stone)', '☐ Write the release notes (Alex Reed)'];

describe('mỗi kiểu xuất ghi đúng người làm', () => {
  it.each(['export-summary-md', 'export-md', 'export-all', 'export-zip'])('%s', async action => {
    const lines = (await downloaded(action)).split('\n').filter(l => l.startsWith('- [ ]'));
    expect(lines).toEqual(MD);
  });
  it('copy-summary-md', async () => { expect((await copied('copy-summary-md'))['text/plain'].split('\n').filter(l => l.startsWith('- [ ]'))).toEqual(MD); });
  it('copy-slack: cả HTML và chữ thường', async () => {
    const got = await copied('copy-slack');
    expect(got['text/plain'].split('\n').filter(l => l.startsWith('☐'))).toEqual(BOX);
    expect(pasted(got['text/html'])).toEqual(BOX);
  });
  it.each(['html', 'pdf'] as const)('trang chia sẻ: %s', kind => { expect(pageTasks(share(note(), {}, kind))).toEqual(BOX); });
  it('bản Markdown trong thư mục', () => { expect(noteFileContent(note(), {}).split('\n').filter(l => l.startsWith('- [ ]'))).toEqual(MD); });
  it('ghi chú gửi cho agent', () => { expect(agentPrompt(note(), 'tasks').split('\n').filter(l => l.startsWith('- [ ]'))).toEqual(MD); });
  it('từ câu trả lời của model tới file: người không có trong danh sách người dự', () => {
    const n = note({ enhanced: null });
    n.enhanced = toEnhanced({ tong_quan: 'x', viec_can_lam: [{ viec: 'Send the contract', nguoi: 'Carlos Vega' }, { viec: 'Test the installer', nguoi: 'Bella' }, { viec: 'Write the release notes', nguoi: 'Alex Reed' }] }, n);
    expect(pageTasks(share(n))).toEqual(BOX);
  });
  it('việc không gán ai: không ghi tên; tên trùng id của người mẫu vẫn là chữ model trả', () => {
    const n = note({ enhanced: enhanced({ actions: [act('A', ''), act('B', 'me', { otherOwner: 'minh' })] }) });
    expect(pageTasks(share(n))).toEqual(['☐ B (minh)', '☐ A']);
  });
});

describe('ẩn tên', () => {
  const redacted = (over: Record<string, unknown> = {}, kind: 'html' | 'pdf' = 'html') => share(note(over), { redact: true }, kind);
  it.each(['html', 'pdf'] as const)('%s: tên người làm ngoài danh sách không còn ở đâu; mỗi người một số', kind => {
    state.folders.push({ id: 'f-1', name: 'Carlos Vega deals', color: 'red' });
    const html = redacted({
      title: 'Contract for Carlos Vega', folder: 'f-1', tags: ['carlos vega'], raw: 'Call carlos  vega\n![Carlos Vega](media:m-1)\nCarlos\nVega again',
      transcript: [['me', 'CARLOS VEGA signs, then Carlos Vega’s team pays', 1], ['Bella Stone', 'Ok', 2]],
      enhanced: enhanced({ summary: 'Carlos Vega gets the contract.', points: ['Carlos Vega is new'], decisions: ['Pay Carlos Vega'], questions: ['Where is Carlos Vega?'], actions: [act('Send Carlos Vega the contract', 'me', { otherOwner: 'Carlos Vega' }), ...actions().slice(1)] }),
    }, kind);
    expect(html).not.toMatch(/carlos\s+vega/i); expect(html).not.toMatch(/carlos|vega/i);
    expect(pageTasks(html)).toEqual(['☐ Send Person 3 the contract (Person 3)', '☐ Test the installer (Person 2)', '☐ Write the release notes (Person 1)']);
    expect(html).toContain('<h1>Contract for Person 3</h1>'); expect(html).toContain('Person 3 signs, then Person 3’s team pays');
  });
  it('cùng một người thì cùng một số: người nói cùng tên, khác hoa thường, viết không dấu, kiểu đặt dấu khác', () => {
    const html = redacted({ transcript: [['me', 'a', 1], ['spk2', 'b', 2], ['spk3', 'c', 3]], speakers: { spk2: 'Carlos Vega', spk3: 'Phạm Thúy' },
      enhanced: enhanced({ actions: ['Carlos Vega', 'carlos  vega', 'Phạm Thuý', 'Dana Cole', 'Dana Cole'].map((x, i) => act('T' + i, 'me', { otherOwner: x })) }) });
    expect(pageTasks(html)).toEqual(['☐ T0 (Person 2)', '☐ T1 (Person 2)', '☐ T2 (Person 3)', '☐ T3 (Person 5)', '☐ T4 (Person 5)']);
    const n = note({ attendees: ['me', 'Phạm Lan'], enhanced: enhanced({ actions: [act('T', 'me', { otherOwner: 'Pham Lan' })] }) }); state.notes = [n];
    expect(pageTasks(share(n, { redact: true }))).toEqual(['☐ T (Person 2)']);
  });
  it('câu chữ: tên một từ chỉ thay khi viết hoa; tên chung app tự đặt giữ nguyên; tên người dự trong câu chữ cũng được thay (#357)', () => {
    const html = redacted({ raw: '', enhanced: enhanced({ summary: 'Họp sáng mai với Mai và Bella Stone. Speaker 9 nói.', actions: [act('A', 'me', { otherOwner: 'Mai' }), act('B', 'me', { otherOwner: 'Speaker 9' })] }) });
    expect(pageSummary(html)).toBe('Họp sáng mai với Person 3 và Person 2. Speaker 9 nói.');
  });
  const both = (owners: string | string[], s: string) => { // cùng câu ở tiêu đề và ở tóm tắt
    const html = redacted({ title: s, raw: '', enhanced: enhanced({ summary: s, actions: [owners].flat().map(x => act('T', 'me', { otherOwner: x })) }) }); const d = new DOMParser().parseFromString(html, 'text/html');
    return { title: d.querySelector('h1')!.textContent, summary: pageSummary(html), tasks: pageTasks(html) };
  };
  it.each([['khách hàng', 'Chốt hàng tồn với khách'], ['khách hàng', 'Khách hàng chốt giá'], ['cả nhóm', 'Họp nhóm'], ['Cả nhóm', 'Cả nhóm chốt. Cả hai'], ['the sales team', 'Sales team sync'], ['client', 'Client call'], ['N/A', 'Plan A, N ngày']])(
    'nhãn chung "%s" không phải tên riêng: "%s" giữ nguyên, ô người làm vẫn là Person N', (owner, s) => { expect(both(owner, s)).toEqual({ title: s, summary: s, tasks: ['☐ T (Person 3)'] }); });
  it.each(['Carlos Vega and Dana Cole', 'Carlos Vega, Dana Cole', 'Carlos Vega và Dana Cole', 'anh Carlos Vega / chị Dana Cole', 'Carlos Vega & Dana Cole', 'Carlos Vega - Dana Cole'])(
    'nhiều tên trong một chuỗi "%s": mỗi người một số (#356)', owner => { expect(both(owner, 'Carlos Vega signs, dana cole pays')).toEqual({ title: 'Person 3 signs, Person 4 pays', summary: 'Person 3 signs, Person 4 pays', tasks: ['☐ T (Person 3, Person 4)'] }); });
  it('cùng người ở hai việc chung thì cùng số', () => { expect(both(['Carlos Vega và Dana Cole', 'Carlos Vega và Bella Stone', 'Dana Cole'], 'x').tasks).toEqual(['☐ T (Person 4, Person 3)', '☐ T (Person 4, Person 2)', '☐ T (Person 3)']); });
  it('tên thứ hai trong ngoặc có thể là nơi làm: một số cho cả chuỗi, tên nào cũng bị thay', () => { expect(both('Carlos Vega (Dana Cole)', 'Carlos Vega signs, dana cole pays')).toEqual({ title: 'Person 3 signs, Person 3 pays', summary: 'Person 3 signs, Person 3 pays', tasks: ['☐ T (Person 3)'] }); });
  it('tên kèm công ty, tên có từ nối viết thường', () => {
    expect(both('Carlos Vega (Acme)', 'Carlos Vega signs.').summary).toBe('Person 3 signs.');
    expect(both('Ludwig van Dyke', 'The van of Ludwig van Dyke')).toMatchObject({ title: 'The van of Person 3', summary: 'The van of Person 3' });
  });
  it.each([['Anh Nguyễn Văn Minh', 'Nguyễn Văn Minh'], ['Chị Phạm Lan', 'Phạm Lan'], ['Mr. Carlos Vega', 'Carlos Vega'], ['Dr Carlos Vega', 'Carlos Vega'], ['Carlos Vega bên Acme', 'Carlos Vega'], ['Carlos Vega from Acme', 'Carlos Vega'],
    ['Carlos Vega team', 'Carlos Vega'], ["Carlos Vega's team", 'Carlos Vega'], ['Carlos Vega’s team', 'Carlos Vega'], ['Carlos Vega cùng Dana Cole', 'Carlos Vega'], ['Acme | Carlos Vega', 'Carlos Vega'], ['Acme: Carlos Vega', 'Carlos Vega'], ['Acme\nCarlos Vega', 'Carlos Vega'],
    ['anh Minh', 'Minh'], ['Anh Minh bên kế toán', 'Minh'], ['Minh bên Acme', 'Minh'], ['Phạm Thúy', 'Phạm Thuý'], ['Phạm Lan', 'Pham Lan'], ['Pham Lan', 'Phạm Lan'], ['Đặng Đức', 'Dang Duc'],
    ['PM Carlos Vega', 'Carlos Vega'], ['Team Minh', 'Minh'], ['Minh team', 'Minh'], ['Sếp Minh', 'Minh'], ['BS. Minh', 'Minh'], ['Giám Đốc Minh', 'Minh'], ['Carlos Vega Acme', 'Carlos Vega'], ['Minh phụ trách', 'Minh'], ['Team của Minh', 'Minh'],
    ['Carlos Vega.', 'Carlos Vega'], ['"Carlos Vega"', 'Carlos Vega'], ['Carlos Vega–Dana Cole', 'Carlos Vega'], ['@Carlos Vega', 'Carlos Vega'], ['carlos vega', 'Carlos Vega'], ['anh minh', 'Minh'], ['İbrahim Kaya', 'İbrahim Kaya'],
    ['Phạm Lan Anh', 'Phạm Lan Anh'], ['Nguyễn Văn Toàn', 'Nguyễn Văn Toàn'], ['Jean-Pierre Dubois', 'Jean-Pierre Dubois'], ['Dana O’Brien', 'Dana O’Brien'], ['J. Smith', 'J. Smith'], ['Anh Toàn', 'Toàn'], ['Anh Công', 'Công'], ['Chị Nhân', 'Nhân'], ['Toàn', 'Toàn'], ['Nhân', 'Nhân'], ['Giám đốc Toàn', 'Toàn'], ['Anh Toàn phụ trách', 'Toàn'], ['Công Phượng', 'Công Phượng'],
    ['PM Carlos Vega phụ trách', 'Carlos Vega'], ['Kế toán Phạm Lan phụ trách', 'Phạm Lan'], ['Team Minh phụ trách', 'Minh'],  ['Carlos Vega (Acme)', 'Carlos Vega']])(
    'người làm "%s": "%s" trong câu chữ bị thay', (owner, name) => { const s = `Gặp ${name}, ${name.toUpperCase()} ký`; const want = 'Gặp Person 3, Person 3 ký'; expect(both(owner, s)).toMatchObject({ title: want, summary: want }); });
  // Tiêu đề còn thay từng từ của tên (luật có từ #158), nên ca này chỉ kiểm tóm tắt
  it('một phần của tên: không thay trong tên người khác hay trong từ thường; đứng riêng thì thay', () => {
    expect(both('Nguyễn Văn Minh', 'Nguyễn Văn Nam ký').summary).toBe('Nguyễn Văn Nam ký'); expect(both('Nguyễn Thành Công', 'Triển khai thành công').summary).toBe('Triển khai thành công');
    expect(both('Nguyễn Văn Minh', 'gặp Văn Minh nhé').summary).toBe('gặp Person 3 nhé'); expect(both('Phạm Lan', 'gọi pham lan nhé').summary).toBe('gọi Person 3 nhé');
  });
  it('khác dấu là người khác', () => { expect(both('Phạm Lan', 'Phạm Lân ký').summary).toBe('Phạm Lân ký'); });
  it.each([['Hải', 'Hai bên ký'], ['Marketing', 'Marketing plan'], ['Sales Team', 'Sales Team sync'], ['Khách Hàng', 'Khách Hàng chốt'], ['Nhóm dự án', 'Nhóm họp'], ['Carlos Vega bên Acme', 'Acme pays'],
    ['Nhóm Dự Án', 'Dự án mới'], ['Project Team', 'Project team sync'], ['Backend team', 'Backend API'], ['Đội Vận hành', 'Vận hành ổn'], ['Nhóm Kiểm thử', 'Kiểm thử xong'], ['đội triển khai', 'Kế hoạch triển khai'],  ['Minh (PM)', 'PM duyệt'], ['Anh bên kế toán', 'Anh gửi file'], ['Thanh Toan', 'thanh toán'], ['Anh Minh', 'Họp với Anh Tuấn'], ['Anh Minh', 'Gửi ảnh chụp']])(
    'người làm "%s": "%s" giữ nguyên', (owner, s) => { expect(both(owner, s)).toMatchObject({ title: s, summary: s }); });
  it.each([['Cô Hà', 'Cuộc họp có Hà tham gia', 'Cuộc họp có Person 3 tham gia'], ['Chị Hà', 'chỉ Hà biết', 'chỉ Person 3 biết'], ['Cô Phạm Lan', 'có Phạm Lan dự', 'có Person 3 dự'], ['Anh Minh', 'Gửi ảnh Minh chụp', 'Gửi ảnh Person 3 chụp']])(
    'người làm "%s": chữ thường giống xưng hô đứng trước tên không che mất tên', (owner, s, want) => { expect(both(owner, s)).toMatchObject({ title: want, summary: want }); });
  it('cụm dài khớp chữ nhưng khác dấu: vẫn thử tên ngắn hơn ở cùng chỗ', () => { expect(both(['Minh Hà', 'Minh'], 'Minh hạ giá').summary).toBe('Person 4 hạ giá'); });
  it('người làm trùng người dự, có hay không có xưng hô: dùng số của người dự; nhiều người dự trong một việc thì ghi đủ', () => {
    const n = note({ attendees: ['me', 'Anh Minh', 'Chị Hà'], enhanced: enhanced({ actions: ['Anh Minh', 'Minh', 'Hà', 'Minh, Hà'].map(x => act('T', 'me', { otherOwner: x })) }) }); state.notes = [n];
    expect(pageTasks(share(n, { redact: true }))).toEqual(['☐ T (Person 2)', '☐ T (Person 2)', '☐ T (Person 3)', '☐ T (Person 2, Person 3)']);
  });
  it('Anh Minh và Chị Minh là hai người', () => {
    const n = note({ attendees: ['me', 'Anh Minh'], enhanced: enhanced({ actions: ['Anh Minh', 'Chị Minh', 'Ông Tú', 'Bà Tú'].map(x => act('T', 'me', { otherOwner: x })) }) }); state.notes = [n];
    expect(pageTasks(share(n, { redact: true }))).toEqual([2, 3, 4, 5].map(k => `☐ T (Person ${k})`));
  });
  it('có và không có xưng hô, nơi làm: cùng một số', () => {
    expect(both(['Mr. Carlos Vega', 'Carlos Vega', 'Carlos Vega from Acme', 'Carlos Vega (Acme)', 'Anh Minh', 'Minh'], 'x').tasks).toEqual([3, 3, 3, 3, 4, 4].map(k => `☐ T (Person ${k})`));
  });
  it('người làm viết không dấu là người dự có dấu: câu chữ dùng số của người dự', () => {
    const n = note({ title: 'x', attendees: ['me', 'Phạm Lan'], raw: '', enhanced: enhanced({ summary: 'Phạm Lan ký, Pham Lan trả', actions: [act('T', 'me', { otherOwner: 'Pham Lan' })] }) }); state.notes = [n];
    expect(pageSummary(share(n, { redact: true }))).toBe('Person 2 ký, Person 2 trả');
  });
  it('tên trong chuỗi nhiều tên đã là một người khác trong file: giữ số của người đó', () => {
    expect(both(['Carlos Vega and Bella Stone', 'Carlos Vega'], 'Carlos Vega, Bella Stone')).toEqual({ title: 'Person 3, Person 2', summary: 'Person 3, Person 2', tasks: ['☐ T (Person 3, Person 2)', '☐ T (Person 3)'] });
  });
  it('không ẩn tên thì câu chữ giữ nguyên', () => { expect(share(note({ raw: 'Call carlos  vega' }))).toContain('Call carlos  vega'); });
});

describe('Hỏi đáp và Từ lần trước', () => {
  it('ngữ cảnh gửi model ghi đúng người làm', () => {
    const { ctx } = packContext(rankNotes([note()], 'contract', '2026-10-02'), 'contract', 4000, 'en');
    expect(ctx).toContain('- Send the contract (Carlos Vega)'); expect(ctx).toContain('- Test the installer (Bella Stone)'); expect(ctx).toContain('- Write the release notes (Alex Reed)');
  });
  it('Từ lần trước: việc của người khác có tên, việc của người dùng thì không', () => {
    const n = note({ id: 'n-2', date: '2026-10-02', raw: '', transcript: [], enhanced: null });
    expect(addFromLast(n, [note()])).toBe('From last time\n- Send the contract (Carlos Vega)\n- Test the installer (Bella Stone)\n- Write the release notes\n');
  });
});

describe('người dùng đổi người làm', () => {
  const pick = (value: string) => { const el = document.createElement('select'); Object.assign(el.dataset, { action: 'set-owner', note: 'n-1', index: '0' }); el.add(new Option(value, value, true, true)); onChange({ target: el }); return state.notes[0]; };
  it.each([['me', '☐ Send the contract (Alex Reed)'], ['Bella Stone', '☐ Send the contract (Bella Stone)']])('chọn %s: tên cũ không đè lên', (value, want) => {
    const n = pick(value);
    expect(pageTasks(share(n))[0]).toBe(want); expect(n.enhanced!.actions[0]).not.toHaveProperty('otherOwner');
    expect(personPage(personKey('Carlos Vega'))).toBeNull();
  });
  it('chuyển việc của người dự sang người dùng: otherOwner còn sót không thành người làm; hoàn tác trả đủ', () => {
    const a = act('T', 'Bella Stone', { otherOwner: 'Carlos Vega' }); const n = note({ enhanced: enhanced({ actions: [a] }) }); const before = { ...a };
    const undo = moveTasks(n, [{ from: { id: 'Bella Stone', name: 'Bella Stone' }, to: { id: 'me', name: 'Alex Reed' } }], true);
    expect(pageTasks(share(n))).toEqual(['☐ T (Alex Reed)']); undo(); expect(a).toEqual(before);
  });
});
