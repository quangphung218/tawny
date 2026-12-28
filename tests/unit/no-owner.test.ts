import { mem, mountApp } from './helpers/env';
import { pageTasks } from './helpers/share';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { packContext, rankNotes } from '../../src/ai/ask';
import { localSummary } from '../../src/ai/local-summary';
import { toEnhanced } from '../../src/ai/summary';
import { pushVersion, useVersion } from '../../src/ai/versions';
import { replaceState, state } from '../../src/core/state';
import { moveTasks, ownerName, personKey, personPage, tasksLeft } from '../../src/data/people';
import { fresh } from '../../src/data/store';
import type { ActionItem, Note } from '../../src/data/types';
import { onChange } from '../../src/events/forms';
import { noteMarkdown, summaryHtml, summaryMarkdown } from '../../src/export';
import { sharePage } from '../../src/export/share-page';
import { shareDefaults } from '../../src/export/share-parts';
import { setLocale } from '../../src/i18n';
import { sendable } from '../../src/reminders/link';

/* #350: model không trả tên người làm thì việc có noOwner và bản xuất ghi "Chưa giao". owner vẫn là 'me' nên việc ở lại Việc cần làm. */
const note = (over: Record<string, unknown> = {}) => ({ id: 'n-1', title: 'Kế hoạch', date: '2026-12-24', start: '', end: '', calendar: false, attendees: ['me', 'Bella Stone'], folder: '', tags: [], template: 'general', duration: 0, raw: '',
  transcript: [['me', 'Chào', 1], ['Bella Stone', 'Chào', 2]], enhanced: null, ...over }) as unknown as Note;
const answer = (nguoi: unknown): ActionItem => toEnhanced({ tong_quan: 'x', viec_can_lam: [{ viec: 'Đặt phòng', nguoi }] }, note()).actions[0];
const withTasks = (...actions: ActionItem[]) => note({ enhanced: { summary: 'x', points: [], decisions: [], actions, questions: [] } });
const OPEN: ActionItem = { text: 'Đặt phòng', owner: 'me', noOwner: true, done: false };
const page = (n: Note, redact = false) => sharePage(n, { ...shareDefaults(n), redact }, {}).join('');

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'Alex Reed' }); state.notes = []; });
afterEach(() => { setLocale('en'); });

describe('ghi cờ noOwner', () => {
  it.each([['rỗng', ''], ['khoảng trắng', '  '], ['không có chữ', '—'], ['null', null], ['thiếu', undefined]])('tên %s', (_w, who) => { expect(answer(who)).toMatchObject({ owner: 'me', noOwner: true }); });
  it('việc model trả dạng chuỗi, không có chỗ ghi tên', () => { expect(toEnhanced({ viec_can_lam: ['Đặt phòng'] }, note()).actions[0]).toMatchObject({ owner: 'me', noOwner: true }); });
  it.each(['Alex Reed', 'Bella Stone', 'Carlos Vega'])('có tên %s thì không', who => { expect(answer(who).noOwner).toBeUndefined(); });
  it('tóm tắt nhanh giữ luật cũ', () => {
    const e = localSummary(note({ raw: 'Cần gửi báo giá cho khách trước thứ Sáu.\nPhải đặt phòng họp ngày mai.', transcript: [] }));
    expect(e.actions.length).toBeGreaterThan(0); expect(e.actions.some(a => a.noOwner)).toBe(false);
  });
});

describe('dùng cờ', () => {
  it.each([['en', 'Not assigned'], ['vi', 'Chưa giao']] as const)('mọi bản xuất (%s)', (lang, label) => {
    setLocale(lang); const n = withTasks(OPEN);
    for (const s of [noteMarkdown(n), summaryMarkdown(n), summaryHtml(n)]) expect(s).toContain(`Đặt phòng (${label})`);
    // Trang theo ngôn ngữ biên bản, không theo giao diện
    for (const s of [page(n), page(n, true)]) { expect(pageTasks(s)).toEqual(['☐ Đặt phòng']); expect(s).toMatch(/<h3>(Chưa giao|Not assigned)<\/h3>/); }
  });
  it('ghi chú cũ, không có cờ: giữ tên người dùng', () => {
    const n = withTasks({ text: 'Đặt phòng', owner: 'me', done: false });
    for (const s of [noteMarkdown(n), summaryMarkdown(n), summaryHtml(n), pageTasks(page(n)).join()]) expect(s).toContain('Đặt phòng (Alex Reed)');
  });
  it('cờ còn sót ở việc đã có người làm: vẫn ghi tên người đó', () => {
    const n = withTasks({ ...OPEN, owner: 'Bella Stone' }, { ...OPEN, text: 'Gửi hợp đồng', otherOwner: 'Carlos Vega' });
    for (const s of [noteMarkdown(n), summaryHtml(n), pageTasks(page(n)).join()]) { expect(s).toContain('Đặt phòng (Bella Stone)'); expect(s).toContain('Gửi hợp đồng (Carlos Vega)'); }
  });
  it('Hỏi đáp không nói việc đó của người dùng', () => { const n = withTasks(OPEN); expect(ownerName(n, OPEN)).toBe(''); expect(packContext(rankNotes([n], 'phòng', '2026-12-28'), 'phòng', 4000, 'vi').ctx).not.toContain('Đặt phòng (Alex Reed)'); });
  it('vẫn gửi được sang Lời nhắc như việc của người dùng', () => { expect(sendable(withTasks(OPEN), OPEN)).toBe(true); });
  it.each(['me', 'Bella Stone'])('người dùng chọn người làm (%s): hết cờ', who => {
    const n = withTasks({ ...OPEN }); state.notes = [n]; const el = document.createElement('select'); el.innerHTML = `<option value="${who}" selected></option>`; Object.assign(el.dataset, { action: 'set-owner', note: 'n-1', index: '0' });
    onChange({ target: el }); expect(n.enhanced!.actions[0]).toEqual({ text: 'Đặt phòng', owner: who, done: false });
  });
  it('chuyển việc của một người nói: việc chưa giao không đi theo', () => {
    const n = withTasks({ ...OPEN }, { text: 'Gửi báo giá', owner: 'me', done: false }); const me = { id: 'me', name: 'Alex Reed' };
    expect(tasksLeft(n, me)).toBe(1); moveTasks(n, [{ from: me, to: { id: 'Bella Stone', name: 'Bella Stone' } }], true);
    expect(n.enhanced!.actions.map(a => [a.owner, a.noOwner])).toEqual([['me', true], ['Bella Stone', undefined]]);
  });
  it('micro của ghi chú mang tên người khác: việc chưa giao không nằm ở trang của họ', () => {
    const mine: ActionItem = { text: 'Gửi báo giá', owner: 'me', done: false }; state.notes = [{ ...withTasks({ ...OPEN }, mine), speakers: { me: 'Lan Phạm' } } as Note];
    expect(JSON.stringify(personPage(personKey('Lan Phạm')))).toContain('Lan Phạm'); expect(personPage(personKey('Lan Phạm'))!.tasks.map((x: any) => (x.a || x.action || x).text)).toEqual(['Gửi báo giá']);
  });
  it('đổi qua lại giữa các bản tóm tắt: cờ còn nguyên', () => {
    const n = withTasks({ ...OPEN }); pushVersion(n, { summary: 'y', points: [], decisions: [], actions: [{ text: 'Đặt phòng', owner: 'Bella Stone', done: false }], questions: [] }, { provider: 'x', model: 'm' });
    expect(n.enhanced!.actions[0].noOwner).toBeUndefined(); useVersion(n, n.versions![0].id); expect(n.enhanced!.actions[0].noOwner).toBe(true);
  });
});
