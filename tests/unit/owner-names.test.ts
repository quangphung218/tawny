import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { packContext, rankNotes } from '../../src/ai/ask';
import { localSummary } from '../../src/ai/local-summary';
import { toEnhanced } from '../../src/ai/summary';
import { replaceState, state } from '../../src/core/state';
import { moveTasks, personKey, personPage, tasksLeft } from '../../src/data/people';
import { allActions, blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { ActionItem, Note } from '../../src/data/types';
import { noteMarkdown, summaryHtml } from '../../src/export';
import { AUDIO, sharePage, type ShareOptions } from '../../src/export/share-page';
import { setLocale } from '../../src/i18n';
import { carryReminders } from '../../src/reminders/link';

/* #355 (người trùng một phần tên), #356 (việc của nhiều người), #357 (ẩn tên người dự, người nói, người dùng). Dữ liệu giả. */
beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'An Vũ' }); state.notes = []; });
afterEach(() => { setLocale('en'); });

const note = (attendees: string[], over: Record<string, unknown> = {}): Note => { const n: any = blankNote('Họp'); Object.assign(n, { date: '2026-10-01', start: '09:00', calendar: false, attendees: ['me', ...attendees] }, over); state.notes = [n]; return n; };
const act = (text: string, owner: string, over: Partial<ActionItem> = {}): ActionItem => ({ text, owner, done: false, ...over });
const sum = (actions: ActionItem[], over: Record<string, unknown> = {}) => ({ summary: 'x', points: [], decisions: [], questions: [], actions, ...over });
/** Người làm lưu lại từ chữ model trả: id, hoặc '? chữ' khi giữ ở otherOwner */
const stored = (name: unknown, people: string[], me = 'An Vũ') => {
  state.settings.name = me; const a = toEnhanced({ viec_can_lam: [{ viec: 'A', nguoi: name }] }, note(people)).actions[0];
  if (a.otherOwner !== undefined) expect(a.owner).toBe('me');
  return a.otherOwner === undefined ? a.owner : `? ${a.otherOwner}`;
};
const LAN = ['Nguyễn Lan', 'John Smith'];

describe('gán người làm (#355)', () => {
  it.each<[string, string[], string]>([
    // Bảng của issue
    ['Phạm Lan', LAN, '? Phạm Lan'], ['Anna Smith', LAN, '? Anna Smith'], ['Nguyễn Lan', LAN, 'Nguyễn Lan'],
    // Cùng tên gọi hay cùng họ, khác người
    ['Chị Phạm Lan', LAN, '? Chị Phạm Lan'], ['Trần Văn Minh', ['Lê Văn Minh'], '? Trần Văn Minh'], ['Nguyễn Hoa', LAN, '? Nguyễn Hoa'], ['John Carter', LAN, '? John Carter'], ['Lan Anh', LAN, '? Lan Anh'], ['Bình Vũ', LAN, '? Bình Vũ'],
    // Tên ngắn nằm trọn trong tên dài
    ['Trần Minh', ['Trần Văn Minh'], 'Trần Văn Minh'], ['Trần Văn Minh', ['Trần Minh'], 'Trần Minh'], ['Văn Minh', ['Trần Văn Minh'], 'Trần Văn Minh'], ['Phạm Lan', ['Lan'], 'Lan'],
    // Đảo thứ tự
    ['Lan Nguyễn', LAN, 'Nguyễn Lan'], ['Smith, John', ['John Smith'], 'John Smith'], ['Lan Phạm', LAN, '? Lan Phạm'],
    // Không dấu, hoa thường, kiểu đặt dấu
    ['Nguyen Lan', LAN, 'Nguyễn Lan'], ['Pham Lan', LAN, '? Pham Lan'], ['Nguyễn Lan', ['Nguyen Lan'], 'Nguyen Lan'], ['NGUYỄN LAN', LAN, 'Nguyễn Lan'], ['nguyễn lan', LAN, 'Nguyễn Lan'], ['Phạm Thuý', ['Phạm Thúy'], 'Phạm Thúy'], ['Nguyễn Lân', LAN, '? Nguyễn Lân'],
    ['Pham Lan', ['Phạm Lan', 'Phạm Lân'], '? Pham Lan'], ['Dana O’Brien', ["Dana O'Brien"], "Dana O'Brien"],
    // Tên gọi một từ, xưng hô, nơi làm, phần tả
    ['Minh', ['Trần Minh'], 'Trần Minh'], ['anh Minh', ['Trần Minh'], 'Trần Minh'], ['minh', ['Trần Minh'], 'Trần Minh'], ['Mr. Smith', LAN, 'John Smith'], ['John', LAN, 'John Smith'], ['Anh Minh bên kế toán', ['Trần Minh'], 'Trần Minh'],
    ['Nguyễn Lan (Acme)', LAN, 'Nguyễn Lan'], ['Nguyễn Lan phụ trách', LAN, 'Nguyễn Lan'], ['Nguyễn Lan (trưởng nhóm)', LAN, 'Nguyễn Lan'], ['Anh', ['Đỗ Anh'], 'Đỗ Anh'], ['chị Anh', ['Đỗ Anh'], 'Đỗ Anh'],
    ['anh Văn', ['Trần Văn Minh'], '? anh Văn'], ['anh Trần', ['Trần Minh'], '? anh Trần'], ['Lân', LAN, '? Lân'],
    // Hai người dự cùng hợp thì không đoán; đủ tên thì chọn đúng người
    ['Lan', ['Nguyễn Lan', 'Phạm Lan'], '? Lan'], ['chị Lan', ['Nguyễn Lan', 'Phạm Lan'], '? chị Lan'], ['Phạm Lan', ['Nguyễn Lan', 'Phạm Lan'], 'Phạm Lan'], ['Lan', ['Phạm Lan', 'Lan'], 'Lan'], ['Smith', ['John Smith', 'Anna Smith'], '? Smith'],
    ['Minh', ['Anh Minh', 'Chị Minh'], '? Minh'], ['chị Minh', ['Anh Minh', 'Chị Minh'], 'Chị Minh'], ['chị Minh', ['Anh Minh'], '? chị Minh'],
    // Tên app tự đặt, nhãn chung, email
    ['Người nói 2', ['Người nói 1'], '? Người nói 2'], ['Người nói 1', ['Người nói 1'], 'Người nói 1'], ['khách hàng', LAN, '? khách hàng'], ['John Smith', ['john.smith@acme.com'], 'john.smith@acme.com'],
    // Tên trong lịch kèm nơi làm, họ viết trước: vẫn là một người
    ['John Smith', ['Smith, John'], 'Smith, John'], ['Anna Smith', ['Smith, John'], '? Anna Smith'], ['Nguyễn Lan', ['Nguyễn Lan - Acme'], 'Nguyễn Lan - Acme'], ['chị Lan', ['[NTQ] Nguyễn Lan'], '[NTQ] Nguyễn Lan'], ['Nguyễn Lan', ['Nguyễn Lan/Acme'], 'Nguyễn Lan/Acme'], ['Phạm Lan', ['Nguyễn Lan - Acme'], '? Phạm Lan'],
    // Người dùng
    ['An Vũ', LAN, 'me'], ['An', LAN, 'me'], ['anh An', LAN, 'me'], ['Tôi', LAN, 'me'], ['me', LAN, 'me'], ['I', LAN, 'me'], ['', LAN, 'me'], ['?', LAN, 'me'], ['An Trần', LAN, '? An Trần'], ['An', ['Lê An'], '? An'], ['bạn Minh', LAN, '? bạn Minh'],
  ])('"%s", người dự %j: %s', (name, people, want) => { expect(stored(name, people)).toBe(want); });
});

describe('việc của nhiều người (#356)', () => {
  const PEOPLE = ['Nguyễn Lan', 'Trần Văn Minh'];
  it.each([
    'Carlos Vega và Nguyễn Lan', 'Nguyễn Lan và Trần Văn Minh', 'An Vũ và Carlos Vega', // bảng của issue
    'Nguyễn Lan, Trần Văn Minh', 'Nguyễn Lan/Trần Văn Minh', 'Nguyễn Lan and Trần Văn Minh', 'Nguyễn Lan & Trần Văn Minh', 'Nguyễn Lan; Trần Văn Minh', 'Nguyễn Lan hoặc Trần Văn Minh', 'Nguyễn Lan cùng Trần Văn Minh', 'Nguyễn Lan - Trần Văn Minh', 'Nguyễn Lan-Carlos Vega', 'Nguyễn Lan\nTrần Văn Minh', 'NGUYỄN LAN VÀ CARLOS VEGA',
    'anh Minh và chị Lan', 'Lan, Minh', 'lan và minh', 'Tôi và Lan', 'Me and Carlos', 'An, Lan', 'An Vũ, Nguyễn Lan, Carlos Vega', 'Nguyễn Lan (Carlos Vega)', 'Nguyễn Lan (Minh)', 'Nguyễn Lan và carlos', 'anh Minh và chị Minh', 'Anh Lan, chị Lan', 'Minh, anh Minh và chị Minh',
  ])('"%s": giữ nguyên chữ model trả', raw => { expect(stored(raw, PEOPLE)).toBe(`? ${raw}`); });
  it.each([['Nguyễn Lan, Lan', 'Nguyễn Lan'], ['Lan (Nguyễn Lan)', 'Nguyễn Lan'], ['An Vũ (tôi)', 'me'], ['Tôi (An)', 'me']])('một người ghi hai lần "%s": %s', (raw, want) => { expect(stored(raw, PEOPLE)).toBe(want); });
  it('mảng tên cũng là nhiều người', () => { expect(stored(['Nguyễn Lan', 'Carlos Vega'], PEOPLE)).toBe('? Nguyễn Lan,Carlos Vega'); });

  const shared = (...raws: string[]) => note(PEOPLE, { enhanced: sum(raws.map((x, i) => act('Việc ' + i, 'me', { otherOwner: x }))) });
  const tasks = (name: string) => personPage(personKey(name))?.tasks.map(x => x.action.text);
  it('mọi kiểu xuất và Hỏi đáp ghi đủ các tên', () => {
    const n = shared('Carlos Vega và Nguyễn Lan'); const want = '(Carlos Vega và Nguyễn Lan)';
    for (const s of [noteMarkdown(n), summaryHtml(n), sharePage(n, ALL, {}).join(''), packContext(rankNotes([n], 'việc', '2026-10-02'), 'việc', 4000, 'vi').ctx]) expect(s).toContain(want);
  });
  it('trang của từng người có việc chung; việc có người dùng vẫn ở màn Việc cần làm', () => {
    shared('Carlos Vega và Nguyễn Lan', 'anh Minh, chị Lan', 'An Vũ và Carlos Vega');
    expect(tasks('Nguyễn Lan')).toEqual(['Việc 0', 'Việc 1']); expect(tasks('Trần Văn Minh')).toEqual(['Việc 1']); expect(tasks('Carlos Vega')).toEqual(['Việc 0', 'Việc 2']); expect(personPage(personKey('An Vũ'))).toBeNull();
    expect(allActions()).toHaveLength(3);
  });
  it('tên trong lịch viết không dấu: trang của người đó có cả việc chung ở ghi chú khác', () => {
    const b = shared('Phạm Lan và Carlos Vega'); state.notes = [{ ...note(['Pham Lan']), id: 'n-a' }, b]; expect(tasks('Pham Lan')).toEqual(['Việc 0']);
  });
  it('việc chung ghi tên gọi ngắn: đổi tên, gộp, gộp vào người dùng, hoàn tác', () => {
    const n = note([], { speakers: { spk2: 'Nguyễn Lan', spk3: 'Hoa' }, transcript: [['spk2', 'a', 1], ['spk3', 'b', 2]], enhanced: sum([act('Việc 0', 'me', { otherOwner: 'chị Lan và Hoa' })]) });
    const a = n.enhanced!.actions[0]!; const lan = { id: 'spk2', name: 'Nguyễn Lan' }; expect(tasks('Nguyễn Lan')).toEqual(['Việc 0']); expect(tasksLeft(n, lan)).toBe(1);
    n.speakers!.spk2 = 'Trần Mai'; let undo = moveTasks(n, [{ from: lan, to: { id: 'spk2', name: 'Trần Mai' } }]); expect(a.otherOwner).toBe('chị Trần Mai và Hoa'); expect(tasks('Trần Mai')).toEqual(['Việc 0']);
    undo(); expect(a.otherOwner).toBe('chị Lan và Hoa'); n.speakers!.spk2 = 'Nguyễn Lan';
    undo = moveTasks(n, [{ from: lan, to: { id: 'spk3', name: 'Hoa' } }], true); expect(a.otherOwner).toBe('Hoa'); undo();
    undo = moveTasks(n, [{ from: lan, to: { id: 'me', name: 'An Vũ' } }], true); expect(a).toMatchObject({ owner: 'me', otherOwner: 'chị An Vũ và Hoa' }); undo(); expect(a.otherOwner).toBe('chị Lan và Hoa');
  });
  it.each([
    ['John', 'John Smith', 'John Carter and Anna'], ['Lan', 'Nguyễn Lan', 'Phạm Lan và Hoa'], ['Trần Minh', 'Lê Tú', 'Trần Văn Minh và Hoa'], ['Lan', 'Hoa', 'Phạm Lan, Nguyễn Lan, Hoa'],
  ])('người nói "%s" đổi thành "%s": "%s" là người khác, giữ nguyên chữ; gộp cũng vậy', (was, now, raw) => {
    const n = note([], { speakers: { spk2: was, spk3: 'Tú' }, transcript: [['spk2', 'a', 1], ['spk3', 'b', 2]], enhanced: sum([act('Việc 0', 'me', { otherOwner: raw }), act('Việc 1', 'me', { otherOwner: `${was} và Bình` })]) });
    const owners = () => n.enhanced!.actions.map(a => a.otherOwner || a.owner); const from = { id: 'spk2', name: was }; expect(tasksLeft(n, from)).toBe(1);
    n.speakers!.spk2 = now; moveTasks(n, [{ from, to: { id: 'spk2', name: now } }]); expect(owners()).toEqual([raw, `${now} và Bình`]);
    n.speakers!.spk2 = was; moveTasks(n, [{ from: { id: 'spk2', name: now }, to: from }]); expect(owners()[1]).toBe(`${was} và Bình`);
    if (raw.includes(now)) return; expect(owners()[0]).toBe(raw);
    const undo = moveTasks(n, [{ from, to: { id: 'spk3', name: 'Tú' } }], true); expect(owners()).toEqual([raw, 'Tú và Bình']); undo(); expect(owners()).toEqual([raw, `${was} và Bình`]);
  });
  // Gộp hay đặt trùng tên: bỏ đúng tên bị trùng, nhãn chung và chữ khác ở lại
  it.each([
    ['Lan', 'Hoa', 'Lan, Hoa và khách hàng', 'Hoa và khách hàng'], ['Lan', 'Hoa', 'Lan, Hoa và team Marketing', 'Hoa và team Marketing'], ['Lan', 'Hoa', 'Lan và Hoa (trước thứ Sáu)', 'Hoa (trước thứ Sáu)'],
    ['Lan', 'Hoa', 'khách hàng, Hoa và chị Lan', 'khách hàng, Hoa'], ['Lan', 'Hoa', 'Hoa (Lan)', 'Hoa'], ['Lan', 'Hoa', 'Lan\nHoa\nBình', 'Hoa\nBình'], ['Lan', 'Hoa', 'Lan, Bình, và Hoa', 'Hoa, Bình'], ['Lan', 'Hoa', 'Lan và Hoa', 'Hoa'], ['Lan', 'Hoa', 'Lan cùng với Hoa', 'Hoa'], ['Lan', 'Hoa', 'Lan and/or Hoa', 'Hoa'], ['Lan', 'Hoa', 'Lan và/hoặc Hoa', 'Hoa'], ['Lan', 'Hoa', 'Hoa cùng với Lan, Bình', 'Hoa, Bình'],
    ['Minh', 'Tú', 'anh Minh và chị Minh', 'anh Tú và chị Tú'], ['Smith', 'Jones', 'Mr. Smith and Mrs. Smith', 'Mr. Jones and Mrs. Jones'],
  ])('"%s" thành "%s" trong "%s": "%s"', (was, now, raw, want) => {
    const n = note([], { speakers: { spk2: was, spk3: 'Hoa' }, transcript: [['spk2', 'a', 1], ['spk3', 'b', 2]], enhanced: sum([act('Việc 0', 'me', { otherOwner: raw })]) });
    const a = n.enhanced!.actions[0]!; const from = { id: 'spk2', name: was }; n.speakers!.spk2 = now; const undo = moveTasks(n, [{ from, to: { id: 'spk2', name: now } }]); expect(a.otherOwner).toBe(want); undo(); expect(a.otherOwner).toBe(raw);
    n.speakers!.spk2 = was; if (now === 'Hoa') { moveTasks(n, [{ from, to: { id: 'spk3', name: 'Hoa' } }], true); expect(a.otherOwner).toBe(want); }
  });
  it('gộp xong còn một người và nhãn chung: việc vẫn ở trang người đó và theo lần đổi tên sau', () => {
    const n = note([], { speakers: { spk2: 'Lan', spk3: 'Hoa' }, transcript: [['spk3', 'b', 2]], enhanced: sum([act('Việc 0', 'me', { otherOwner: 'Lan, Hoa và khách hàng' })]) }); const a = n.enhanced!.actions[0]!;
    moveTasks(n, [{ from: { id: 'spk2', name: 'Lan' }, to: { id: 'spk3', name: 'Hoa' } }], true); delete n.speakers!.spk2; expect(a.otherOwner).toBe('Hoa và khách hàng'); expect(tasks('Hoa')).toEqual(['Việc 0']);
    n.speakers!.spk3 = 'Mai'; moveTasks(n, [{ from: { id: 'spk3', name: 'Hoa' }, to: { id: 'spk3', name: 'Mai' } }]); expect(a.otherOwner).toBe('Mai và khách hàng'); expect(tasks('Mai')).toEqual(['Việc 0']);
  });
  it('tóm tắt lại: lời nhắc của người dùng không sang việc gần giống của riêng người khác; sang việc chung có người dùng', () => {
    const key = 'r' + 'a'.repeat(32); const mine = () => act('Gửi báo giá mới cho khách hàng', 'me', { reminderId: key }); const n = note(PEOPLE);
    const carry = (otherOwner?: string) => { const a = act('Gửi báo giá cho khách hàng', 'me', otherOwner ? { otherOwner } : {}); carryReminders(n, [mine()], [a]); return a.reminderId; };
    expect(carry()).toBe(key); expect(carry('An Vũ và Carlos Vega')).toBe(key); expect(carry('Phạm Lan')).toBeUndefined(); expect(carry('Carlos Vega và Nguyễn Lan')).toBeUndefined();
  });
  it('đổi tên, gộp người nói: chỉ tên đó trong việc chung đổi; hoàn tác trả đủ; đếm cả việc chung', () => {
    const n = shared('Carlos Vega và chị Lan', 'Bình và Lan', 'Lan và Bình', 'Lan, Bình, Hoa', 'Hoa'); n.speakers = { spk2: 'Lan', spk3: 'Bình' }; n.transcript = [['spk2', 'a', 1], ['spk3', 'b', 2]];
    const owners = () => n.enhanced!.actions.map(a => a.otherOwner || a.owner); const was = owners(); const lan = { id: 'spk2', name: 'Lan' }; const binh = { id: 'spk3', name: 'Bình' };
    expect(tasksLeft(n, lan)).toBe(4); expect(tasksLeft(n, { id: 'spk9', name: 'Tú' })).toBe(0);
    let undo = moveTasks(n, [{ from: lan, to: { id: 'spk2', name: 'Mai' } }]); expect(owners()).toEqual(['Carlos Vega và chị Mai', 'Bình và Mai', 'Mai và Bình', 'Mai, Bình, Hoa', 'Hoa']); undo(); expect(owners()).toEqual(was);
    undo = moveTasks(n, [{ from: lan, to: { ...binh, id: 'spk2' } }, { from: binh, to: { ...lan, id: 'spk3' } }]); expect(owners().slice(1, 4)).toEqual(['Lan và Bình', 'Bình và Lan', 'Bình, Lan, Hoa']); undo();
    undo = moveTasks(n, [{ from: binh, to: lan }], true); expect(owners()).toEqual(['Carlos Vega và chị Lan', 'Lan', 'Lan', 'Lan, Hoa', 'Hoa']); undo(); expect(owners()).toEqual(was);
  });
});

describe('tóm tắt nhanh gán người theo tên trong câu', () => {
  const owner = (text: string, people = ['Trần Văn Minh', 'Nguyễn Lan'], speaker = 'me') => { const a = localSummary(note(people, { transcript: [[speaker, text, 1]] })).actions[0]!; return a.otherOwner === undefined ? a.owner : `? ${a.otherOwner}`; };
  it.each([
    ['Phạm Lan sẽ gửi báo giá trước thứ sáu.', '? Phạm Lan'], ['Nhờ Lan gửi báo giá trước thứ sáu.', 'Nguyễn Lan'], ['Lan sẽ gửi báo giá cho Minh.', 'Nguyễn Lan'], ['Chị Lan sẽ gửi báo giá.', 'Nguyễn Lan'],
    ['Nguyễn Lan và Trần Văn Minh sẽ gửi báo giá.', '? Nguyễn Lan và Trần Văn Minh'], ['Carlos Vega và Lan sẽ gửi báo giá.', '? Carlos Vega và Lan'], ['lan sẽ gửi báo giá trước thứ sáu.', 'Nguyễn Lan'], ['Lan, Minh sẽ gửi báo giá.', '? Lan, Minh'], ['Thứ Hai, Lan sẽ gửi báo giá.', 'Nguyễn Lan'], ['Giao Phạm Lan gửi báo giá.', '? Phạm Lan'], ['Lan Anh sẽ gửi báo giá mới.', '? Lan Anh'], ['Cần gửi báo giá trước thứ sáu.', 'me'], ['An toàn lao động cần kiểm tra lại.', 'me'],
  ])('"%s": %s', (text, want) => { expect(owner(text)).toBe(want); });
  // Từ đầu câu và thứ, tháng viết hoa không thuộc tên
  it.each(['Cần Lan', 'Vậy Lan', 'Nhưng Lan', 'Nhưng Nguyễn Lan', 'Nhưng Chị Lan', 'Chắc Lan', 'Còn Lan', 'Rồi Lan', 'Thứ Hai Lan', 'Sáng thứ Hai Lan', 'Sáng Thứ Hai Lan', 'Chủ Nhật Lan', 'Tháng Ba Lan', 'Monday Lan', 'Cần Nguyễn Lan', 'Cần Chị Lan', 'Đề nghị Lan', 'Tuần này Lan', 'Đến Thứ Hai Lan', 'Lan Thứ Hai'])('"%s sẽ gửi báo giá": Nguyễn Lan', s => { expect(owner(`${s} sẽ gửi báo giá mới cho khách.`)).toBe('Nguyễn Lan'); });
  it.each([
    ['Kiều Lan', LAN], ['Thu Lan', LAN], ['Hoàng Lan', LAN], ['Anna Smith', LAN], ['José Smith', LAN], ['June Smith', LAN], ['Phạm Lan', LAN], ['Kiều Thị Lan', ['Nguyễn Thị Lan']], ['Quỳnh Lan', LAN], ['Thảo Lan', LAN], ['Nhật Minh', ['Trần Minh']], ['Quốc Minh', ['Trần Minh']],
  ])('"%s sẽ gửi báo giá", người dự %j: người khác, giữ chữ', (s, people) => { expect(owner(`${s} sẽ gửi báo giá mới cho khách.`, people)).toBe(`? ${s}`); });
  it.each<[string, string[], string]>([['Nhưng Phạm Lan sẽ gửi báo giá mới.', LAN, '? Phạm Lan'], ['Perhaps John will send the new quote.', LAN, 'John Smith'], ['Cần Lan và Minh gửi báo giá mới.', ['Nguyễn Lan', 'Trần Minh'], '? Lan và Minh'], ['Thứ Hai Lan sẽ gửi báo giá mới.', ['Lê Hai', 'Nguyễn Lan'], 'Nguyễn Lan']])('"%s", người dự %j: %s', (s, people, want) => { expect(owner(s, people)).toBe(want); });
  it('câu có tên người dùng, người khác nói: việc của người dùng, không ghi tên người nói', () => { expect(owner('An sẽ gửi báo giá trước thứ sáu.', ['Nguyễn Lan'], 'Nguyễn Lan')).toBe('me'); });
});

const ALL: ShareOptions = { summary: true, transcript: true, notes: true, images: true, audio: true, filed: true, redact: false };
describe('ẩn tên trong mọi câu chữ (#357)', () => {
  const build = (n: Note, kind: 'html' | 'pdf' = 'html') => sharePage(n, { ...ALL, redact: true }, { [AUDIO]: { type: 'audio/webm', size: 1 } }, kind).filter(p => typeof p === 'string').join('');
  /** Tóm tắt sau khi ẩn tên; người dự: An Vũ (1) rồi `people` */
  const hide = (s: string, people: string[], over: Record<string, unknown> = {}) => new DOMParser().parseFromString(build(note(people, { enhanced: sum([], { summary: s }), ...over })), 'text/html').querySelector('h2 + p')!.textContent;
  it.each(['html', 'pdf'] as const)('%s: không còn tên của ai trong ghi chú; ví dụ của issue', kind => {
    state.folders.push({ id: 'f-1', name: 'Nguyễn Lan', color: 'red' });
    const all = 'Nguyễn Lan, John Smith, An Vũ, Phạm Thu Hoa, Carlos Vega';
    const n = note(['Nguyễn Lan', 'John Smith'], { title: `Họp ${all}`, folder: 'f-1', raw: `Ghi: ${all}`, speakers: { spk2: 'Phạm Thu Hoa' }, transcript: [['spk2', `Lời: ${all}`, 1], ['me', 'NGUYỄN LAN, nguyen lan, Lan Nguyễn, Smith John', 2]],
      enhanced: sum([act('Nhắc Nguyễn Lan', 'Nguyễn Lan'), act('Gọi John Smith', 'me', { otherOwner: 'Carlos Vega và Nguyễn Lan' }), act('Ký', 'me', { otherOwner: 'An Vũ và Carlos Vega' })],
        { summary: 'Nguyễn Lan trình bày tiến độ. John Smith đồng ý với kế hoạch.', points: ['Nguyễn Lan cần thêm hai ngày để kiểm thử', all], decisions: ['John Smith duyệt ngân sách', all], questions: [all] }) });
    const html = build(n, kind); const doc = new DOMParser().parseFromString(html, 'text/html'); const page = `${doc.title} ${doc.body.textContent}`;
    for (const x of ['Nguyễn Lan', 'nguyen lan', 'Lan Nguyễn', 'John Smith', 'Smith John', 'An Vũ', 'Phạm Thu Hoa', 'Carlos Vega']) expect(html.toLowerCase(), x).not.toContain(x.toLowerCase());
    expect(page).toContain('Attendees: Person 2, Person 3, Person 4'); expect(page).toContain('Person 3 trình bày tiến độ. Person 4 đồng ý với kế hoạch.'); expect(page).toContain('Person 4 duyệt ngân sách');
    expect(page).toContain('☐ Nhắc Person 3 (Person 3)'); expect(page).toContain('☐ Gọi Person 4 (Person 5, Person 3)'); expect(page).toContain('☐ Ký (Person 2, Person 5)');
    expect(page).toContain('Lời: Person 3, Person 4, Person 2, Person 1, Person 5'); expect(page).toContain('Ghi: Person 3, Person 4, Person 2, Person 1, Person 5');
  });
  it.each<[string, string[], string]>([
    // Tên gọi một từ
    ['Lan gửi báo giá, anh An ký. Gặp Lan sau.', ['Nguyễn Lan'], 'Person 2 gửi báo giá, anh Person 1 ký. Gặp Person 2 sau.'], ['Theo chị Lan thì ổn, Smith’s team ok', LAN, 'Theo chị Person 2 thì ổn, Person 3’s team ok'], ['Hỏi Chị Lan trước', ['Nguyễn Lan'], 'Hỏi Chị Person 2 trước'],
    ['Minh ký, Văn Minh ký, Trần Minh ký', ['Trần Văn Minh'], 'Person 2 ký, Person 2 ký, Person 2 ký'], ['Gọi Hà và chị Hà', ['Chị Hà'], 'Gọi Person 2 và Person 2'],
    // Người dự gõ chữ thường, hay chỉ có email
    ['Phạm Lan ký, hỏi Lan', ['phạm lan'], 'Person 2 ký, hỏi Person 2'], ['Gửi cho lan.pham@acme.com, Lan Pham nhận', ['lan.pham@acme.com'], 'Gửi cho Person 2, Person 2 nhận'],
    ['Dana O’Brien ký', ["Dana O'Brien"], 'Person 2 ký'], ['Nguyễn Lan'.normalize('NFD') + ' ký', ['Nguyễn Lan'], 'Person 2 ký'],
    // Tên trong lịch kèm nơi làm, họ viết trước
    ['John Smith ký, gửi Smith, John', ['Smith, John'], 'Person 2 ký, gửi Person 2'], ['Nguyễn Lan ký, Lan trả', ['Nguyễn Lan - Acme'], 'Person 2 ký, Person 2 trả'], ['Nguyễn Lan ký', ['[NTQ] Nguyễn Lan'], 'Person 2 ký'], ['Nguyễn Lan ký', ['Nguyễn Lan/Acme'], 'Person 2 ký'],
    // Bỏ tên đệm; đứng cạnh thứ, tháng, buổi
    ['Theo Phạm Thu Hoa thì ổn. Phạm Hoa ký', ['Phạm Thị Thu Hoa'], 'Theo Person 2 thì ổn. Person 2 ký'], ['Phạm Thu Hoa ký, nhờ Thị Hoa gửi', ['Phạm Thị Thu Hoa'], 'Person 2 ký, nhờ Person 2 gửi'],
    ['Đến Thứ Hai Lan gửi báo giá, hẹn Lan Thứ Ba', LAN, 'Đến Thứ Hai Person 2 gửi báo giá, hẹn Person 2 Thứ Ba'], ['On Monday Lan replies. In June Lan ships', LAN, 'On Monday Person 2 replies. In June Person 2 ships'], ['Hẹn Tháng Mười Hai Lan ký, đến Chiều Lan gửi', LAN, 'Hẹn Tháng Mười Hai Person 2 ký, đến Chiều Person 2 gửi'],
    ['Nhờ June Lan gửi, đến Thứ Hai ký', ['Nguyễn Lan', 'Lê Hai'], 'Nhờ June Person 2 gửi, đến Thứ Hai ký'],
    ['Feedback from April is good. Sent by June', ['April Jones', 'June Lee'], 'Feedback from Person 2 is good. Sent by Person 3'], ['Ở Hồ Chí Minh Lan ký, ở Thái Bình Lan gửi', ['Nguyễn Lan', 'Trần Minh'], 'Ở Hồ Chí Minh Person 2 ký, ở Thái Bình Person 2 gửi'],
    // Mỗi dòng một tên; đứng cạnh địa danh, tên sản phẩm
    ['Người dự:\nLan\nMinh\nHoa', ['Nguyễn Lan', 'Trần Minh', 'Lê Hoa'], 'Người dự:\nPerson 2\nPerson 3\nPerson 4'], ['Gửi Lan\nMinh ký', ['Nguyễn Lan', 'Trần Minh'], 'Gửi Person 2\nPerson 3 ký'],
    ['Ở Hà Nội Lan ký. Họp Zoom Lan trình bày. Gửi Lan Excel', LAN, 'Ở Hà Nội Person 2 ký. Họp Zoom Person 2 trình bày. Gửi Person 2 Excel'], ['Nhờ Phạm Lan ký, hỏi Thu Lan và Lan Anh', ['Nguyễn Lan'], 'Nhờ Phạm Lan ký, hỏi Thu Lan và Lan Anh'],
    ['HỌP VỚI LAN VÀ MINH', ['Nguyễn Lan', 'Trần Minh'], 'HỌP VỚI Person 2 VÀ Person 3'],
    // Từ thường giữ nguyên
    ['Hương thơm lan tỏa', ['Nguyễn Lan'], 'Hương thơm lan tỏa'], ['Lan tỏa thông điệp', ['Nguyễn Lan'], 'Lan tỏa thông điệp'], ['Hai bên thống nhất', ['Nguyễn Hải', 'Hai Nguyen'], 'Hai bên thống nhất'], ['Đã thanh toán. Thanh toán đủ', ['Lê Thanh'], 'Đã thanh toán. Thanh toán đủ'],
    ['Phương án hai. Thành công. An toàn là chính. Lý do: Công ty', ['Lê Phương', 'Trần Thành', 'Lý Công'], 'Phương án hai. Thành công. An toàn là chính. Lý do: Công ty'], ['Văn phòng mới, hẹn sáng mai', ['Trần Văn Minh', 'Lê Mai'], 'Văn phòng mới, hẹn sáng mai'], ['Will we ship? Will Reed ships.', ['Will Reed'], 'Will we ship? Person 2 ships.'],
    // Người khác cùng tên gọi hay cùng họ giữa câu; tên app tự đặt
    ['Nhờ anh Nguyễn Văn Nam ký', ['Nguyễn Văn Minh'], 'Nhờ anh Nguyễn Văn Nam ký'], ['Người dùng hỏi Người nói 1', ['Người nói 1'], 'Người dùng hỏi Người nói 1'],
  ])('"%s", người dự %j', (s, people, want) => { expect(hide(s, people)).toBe(want); });
  it('người dùng không nói, không có trong danh sách người dự: tên vẫn bị thay', () => { expect(hide('An Vũ ký với Nguyễn Lan', [], { attendees: ['Nguyễn Lan'] })).toBe('Person 2 ký với Person 1'); });
  it('người dự đã đổi tên trong ghi chú: tên gốc trong lịch cũng bị thay', () => { expect(hide('Nguyễn Lan ký, Mai trả', ['Nguyễn Lan'], { speakers: { 'Nguyễn Lan': 'Mai' } })).toBe('Person 2 ký, Person 2 trả'); });
  it('chưa đặt tên hiển thị: "Me", "Tôi" không phải tên', () => { state.settings.name = ''; expect(hide('Tôi gửi. Me too', ['Nguyễn Lan'])).toBe('Tôi gửi. Me too'); });
  it('tên gọi giao cho "anh Minh" cùng số với người dự Trần Minh', () => {
    const n = note(['Trần Minh'], { enhanced: sum([act('T', 'me', { otherOwner: 'anh Minh' }), act('U', 'me', { otherOwner: 'Người nói 1 và Trần Minh' })], { summary: 'Anh Minh ký' }) });
    const html = build(n); expect(html).toContain('☐ T (Person 2)'); expect(html).toContain('☐ U (Person 3, Person 2)');
  });
  it('tiêu đề: từ ghép giữ nguyên, tên vẫn bị thay', () => { expect(build(note(['Lê Thanh'], { title: 'Thanh toán với Thanh' }))).toContain('<h1>Thanh toán với Person 2</h1>'); });
});
