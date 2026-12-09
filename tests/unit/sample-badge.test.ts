import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayISO } from '../../src/core/clock';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';
import { noteRow, statusBadge } from '../../src/shell/widgets';

// #191: ghi chú mẫu không có nhãn "Mẫu" trên từng dòng. Dải dữ liệu mẫu ở Trang chủ nói một lần là đủ.
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', ...extra });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'all' });
  // Ghi chú tự tạo có lịch hôm nay và có việc, để có mặt ở mọi chỗ từng gắn nhãn
  const base = makeNotes().find(n => n.enhanced && n.enhanced.actions.length)!;
  state.notes.push(own('n-mine', { date: todayISO(), calendar: true, start: '23:00', end: '23:30', enhanced: JSON.parse(JSON.stringify(base.enhanced)) }) as any);
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe.each([
  ['có firstRun (vừa qua ob-finish)', true],
  ['không có firstRun (dữ liệu cũ)', false],
])('%s', (_label, firstRun) => {
  beforeEach(() => { if (firstRun) state.settings.firstRun = { dismissed: false, done: {} }; });

  it('Trang chủ, Ghi chú, Việc cần làm: không dòng nào có nhãn Mẫu', () => {
    for (const hash of ['#/home', '#/notes', '#/tasks']) {
      open(hash);
      expect($$('.note-row, .today-row, .task-group-title').length, hash).toBeGreaterThan(0);
      expect(document.body.innerHTML, hash).not.toMatch(/badge-sample|row-badges/);
    }
    open('#/notes');
    for (const r of $$('.note-row')) expect(r.querySelector('.od-fixed')!.textContent).not.toContain('Sample');
    open('#/tasks');
    for (const g of $$('.task-group-title')) expect(g.textContent).not.toContain('Sample');
  });

  it('noteRow của ghi chú mẫu: chỉ một nhãn trạng thái trong .od-fixed', () => {
    const n = makeNotes()[0];
    expect(noteRow(n)).toContain(`<span class="od-fixed">${statusBadge(n)}</span>`);
  });
});

it('dải dữ liệu mẫu vẫn ở Trang chủ khi có firstRun', () => {
  state.settings.firstRun = { dismissed: false, done: {} };
  open('#/home');
  expect(document.querySelector('.sample-bar')).not.toBeNull();
});
