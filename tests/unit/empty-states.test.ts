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

describe('Trang chủ khi không có ghi chú nào (#352)', () => {
  beforeEach(() => { state.settings.name = 'Tuấn Anh'; state.notes = []; open('#/home'); });

  it('màn lần đầu: lời chào không có ngày, tên lớn, Ghi âm và Mở file ghi âm, cú, các dòng kẻ trống', () => {
    expect(text('#home-hello')).toBe('Hello Tuấn Anh!'); expect(text('#home-title')).toBe('Record your first meeting');
    expect(document.querySelectorAll('#view .btn-primary')).toHaveLength(1);
    expect($('#view .btn-primary')!.dataset.action).toBe('new-rec'); expect(text('#view .btn-primary')).toBe('Record');
    expect(text('.hero-acts [data-action="import-audio"]')).toBe('Open an audio file');
    expect($('.hero-owl .mascot')).not.toBeNull(); expect($('.home-paper')!.getAttribute('aria-hidden')).toBe('true');
  });
  it('không có đường chấm, kết quả, danh sách việc', () => { for (const s of ['#day-box', '.home-results', '.home-side']) expect($(s), s).toBeNull(); });
  it('có ghi chú đầu tiên thì về màn thường', () => {
    state.notes = [own('n-mine', { date: todayISO() })] as any; render();
    expect($('.home.is-first')).toBeNull(); expect($('#day-box a[href="#/note/n-mine"]')).not.toBeNull();
    // Chưa có việc nào: không nói "Xong hết việc!"
    expect(text('.home-side')).toContain('No tasks yet'); expect(text('.home-side')).not.toContain('All done'); expect($('.home-side a[href="#/tasks"]')).toBeNull();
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
