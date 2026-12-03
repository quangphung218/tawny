import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayISO } from '../../src/core/clock';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';
import { noteRow, sampleBadge, statusBadge } from '../../src/shell/widgets';

// Nhãn "Mẫu" (design/first-run.md mục 1, 3): chỉ trên ghi chú mẫu và chỉ khi có settings.firstRun.
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', ...extra });
const ownRow = () => $$('.note-row').find(r => r.getAttribute('href') === '#/note/n-mine')!;

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'all' });
  // Ghi chú tự tạo có lịch hôm nay và có việc, để có mặt ở mọi chỗ gắn nhãn
  const base = makeNotes().find(n => n.enhanced && n.enhanced.actions.length)!;
  state.notes.push(own('n-mine', { date: todayISO(), calendar: true, start: '23:00', end: '23:30', enhanced: JSON.parse(JSON.stringify(base.enhanced)) }) as any);
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('có firstRun (vừa qua ob-finish)', () => {
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; });

  it('hàng ghi chú mẫu có nhãn chữ "Mẫu" đứng trước nhãn trạng thái; ghi chú tự tạo thì không', () => {
    open('#/notes');
    const sampleRow = $$('.note-row').find(r => r !== ownRow())!;
    const badges = sampleRow.querySelectorAll('.row-badges > .badge');
    expect(badges[0].classList.contains('badge-sample')).toBe(true);
    expect(badges[0].textContent).toBe('Sample');
    expect(badges).toHaveLength(2);
    expect(ownRow().querySelector('.badge-sample')).toBeNull();
    expect(ownRow().querySelector('.row-badges')).toBeNull();
  });

  it('thẻ họp ở Trang chủ: thẻ mẫu có nhãn, thẻ tự tạo không', () => {
    open('#/home');
    const cards = $$('.meeting-card');
    const mine = cards.find(c => c.textContent!.includes('Họp của tôi'))!;
    const samples = cards.filter(c => c !== mine);
    expect(samples.length).toBeGreaterThan(0);
    for (const c of samples) expect(c.querySelector('.badge-sample')?.textContent).toBe('Sample');
    expect(mine.querySelector('.badge-sample')).toBeNull();
  });

  it('tiêu đề nhóm ở Việc cần làm: nhóm của ghi chú mẫu có nhãn, nhóm tự tạo không', () => {
    open('#/tasks');
    const groups = $$('.task-group-title');
    const mine = groups.find(g => g.querySelector('a[href="#/note/n-mine"]'))!;
    const samples = groups.filter(g => g !== mine);
    expect(samples.length).toBeGreaterThan(0);
    for (const g of samples) expect(g.querySelector('.badge-sample')?.textContent).toBe('Sample');
    expect(mine.querySelector('.badge-sample')).toBeNull();
  });

  it('sampleBadge chỉ trả nhãn cho ghi chú mẫu', () => {
    expect(sampleBadge(makeNotes()[0])).toBe('<span class="badge badge-sample">Sample</span>');
    expect(sampleBadge({ id: 'n-mine' })).toBe('');
  });
});

describe('không có firstRun (dữ liệu cũ, fixture parity)', () => {
  it('không màn nào có nhãn Mẫu', () => {
    for (const hash of ['#/home', '#/notes', '#/tasks']) {
      open(hash);
      expect($('.badge-sample'), hash).toBeNull();
      expect($('.row-badges'), hash).toBeNull();
    }
  });

  it('noteRow giữ nguyên markup cũ: chỉ một nhãn trạng thái trong .od-fixed', () => {
    const n = makeNotes()[0];
    expect(sampleBadge(n)).toBe('');
    expect(noteRow(n)).toContain(`<span class="od-fixed">${statusBadge(n)}</span>`);
  });
});
