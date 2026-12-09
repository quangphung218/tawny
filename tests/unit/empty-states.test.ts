import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayISO } from '../../src/core/clock';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';

function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const text = (s: string) => $(s)?.textContent ?? '';
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', transcript: [], enhanced: null, raw: 'vài dòng', calendar: false, ...extra });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'open' });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('Trang chủ khi không có ghi chú nào', () => {
  beforeEach(() => { state.notes = []; open('#/home'); });

  it('Gần đây hiện trạng thái rỗng gọn: không mascot, nút nhỏ Ghi chú mới, ẩn nút Tất cả', () => {
    const empty = $('.home-grid .empty.empty-sm');
    expect(empty).not.toBeNull();
    expect(empty!.querySelector('.mascot')).toBeNull();
    expect(empty!.querySelector('h3')?.textContent).toBe('No notes yet');
    expect(empty!.querySelector('p')?.textContent).toBe('Notes from past meetings appear here.');
    const btn = empty!.querySelector('a.btn.btn-sm[href="#/new"]');
    expect(btn?.textContent).toBe('New note');
    expect(empty!.querySelector('[data-action="new-rec"]')).toBeNull();
    expect($('.home-grid a[href="#/notes"]')).toBeNull();
    expect($('.home-grid [data-action="go-raw"]')).toBeNull();
  });

  it('Việc cần làm nói là chưa có việc, không nói "Xong hết việc!"', () => {
    const side = text('.home-side');
    expect(side).toContain('No tasks yet');
    expect(side).toContain('Action items appear here after you summarize a meeting.');
    expect(side).not.toContain('All done');
    expect($('.home-side a[href="#/tasks"]')).toBeNull();
    // Không có ghi chú nào để hỏi: không có dòng gợi ý hỏi qua ⌘K
    expect($('.home-ask-hint')).toBeNull();
  });

  it('Hôm nay báo lịch trống, không có dải Cuộc họp tiếp theo; nút Ghi âm ngay vẫn là nút chính duy nhất', () => {
    expect(text('section[aria-labelledby="today-title"] .empty')).toContain('Nothing on your calendar today');
    expect($('.next-strip')).toBeNull();
    expect(document.querySelectorAll('#view .btn-primary')).toHaveLength(1);
  });
});

describe('Trang chủ khi chỉ có ghi chú hôm nay', () => {
  it('Gần đây không nói "Chưa có ghi chú nào" vì đã có ghi chú', () => {
    state.notes = [own('n-mine', { date: todayISO() })] as any;
    open('#/home');
    expect($('.empty-sm h3')?.textContent).toBe('No notes before today');
  });
});

describe('Trang chủ khi đã tick hết việc', () => {
  it('vẫn giữ "Xong hết việc!"', () => {
    for (const n of state.notes) n.enhanced?.actions.forEach(a => { a.done = true; });
    open('#/home');
    expect(text('.home-side')).toContain('All done');
    expect($('.home-side a[href="#/tasks"]')).not.toBeNull();
  });
});

describe('Ghi chú', () => {
  it('không có ghi chú nào: mascot, câu mời, nút Ghi chú mới và Ghi âm ngay; ẩn ô tìm, chip và thư mục', () => {
    state.notes = []; open('#/notes');
    const empty = $('.empty');
    expect(empty?.querySelector('.mascot')).not.toBeNull();
    expect(empty?.querySelector('h2')?.textContent).toBe('No notes yet');
    expect(empty?.textContent).toContain('Every meeting you record or take notes in is saved here, grouped by date.');
    expect(empty?.querySelector('a[href="#/new"]')?.textContent).toContain('New note');
    expect(empty?.querySelector('[data-action="new-rec"]')?.textContent).toContain('Record now');
    expect(text('.screen')).not.toContain('No notes found');
    expect($('#notes-search')).toBeNull();
    expect($('.filters')).toBeNull();
    expect($('.folder-nav')).toBeNull();
  });

  it('tìm không ra: giữ nguyên câu cũ và nút Xoá bộ lọc', () => {
    ui.searchQuery = 'không-khớp-gì-cả'; open('#/notes');
    expect($('.empty h2')?.textContent).toBe('No notes found');
    expect(text('.empty p')).toBe('No notes match “không-khớp-gì-cả”. Try different keywords or clear the filters.');
    expect($('.empty [data-action="notes-clear"]')?.textContent).toContain('Clear filters');
    expect($('#notes-search')).not.toBeNull();
  });

  it('bộ lọc không khớp: giữ nguyên câu cũ', () => {
    state.notes = [own('n-raw')] as any;
    ui.notesFilter = 'enhanced'; open('#/notes');
    expect($('.empty h2')?.textContent).toBe('No notes found');
    expect(text('.empty p')).toBe('No notes in the current filter. Try different keywords or clear the filters.');
    expect($('.filters')).not.toBeNull();
  });
});

describe('Việc cần làm', () => {
  it('không có ghi chú nào: câu mời và nút Ghi âm ngay, ẩn chip trạng thái', () => {
    state.notes = []; open('#/tasks');
    expect($('.empty h2')?.textContent).toBe('No action items yet');
    expect(text('.empty p')).toBe('Each time you summarize a meeting, Tawny pulls out the action items and collects them here so you can check them off.');
    expect($('.empty [data-action="new-rec"]')?.textContent).toContain('Record now');
    expect($('.empty .mascot')).not.toBeNull();
    expect($('.task-toolbar')).toBeNull();
    expect(text('.screen')).not.toContain('No open tasks');
  });

  it('có ghi chú nhưng chưa có việc: nút Mở ghi chú', () => {
    state.notes = [own('n-raw')] as any; open('#/tasks');
    expect($('.empty h2')?.textContent).toBe('No action items yet');
    expect($('.empty a[href="#/notes"]')?.textContent).toContain('Open notes');
    expect($('.empty [data-action="new-rec"]')).toBeNull();
  });

  it('có việc nhưng bộ lọc không khớp: giữ nguyên câu cũ theo bộ lọc', () => {
    for (const n of state.notes) n.enhanced?.actions.forEach(a => { a.done = true; });
    ui.tasksStatus = 'open'; open('#/tasks');
    expect($('.empty h2')?.textContent).toBe('No open tasks');
    expect(text('.empty p')).toBe('Everything in this filter is done.');
    expect($('.task-toolbar')).not.toBeNull();
  });
});
