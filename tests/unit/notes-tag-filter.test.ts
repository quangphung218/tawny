import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { removeTag } from '../../src/data/tags';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';

/* Lọc theo nhãn ở màn Ghi chú (P9; #191: dải chip .tag-rail ở mọi khổ, thư mục chọn ở thanh bên): bấm lại là bỏ lọc,
   kết hợp với thư mục / chip / từ khoá. */
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const rows = () => document.querySelectorAll('#view .note-row').length;
const tagBtn = (t: string) => $(`.tag-rail [data-action="notes-tag"][data-value="${t}"]`);
const sideFolder = (id: string) => $(`#sidebar [data-action="go-folder"][data-folder="${id}"]`);
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function open(hash: string) { history.replaceState(null, '', hash); render(); }

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes = makeNotes();
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '', tasksStatus: 'open' });
  open('#/notes');
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('Mục Nhãn ở màn Ghi chú', () => {
  it('liệt kê mọi nhãn đang dùng kèm số đếm; màn không lặp danh sách thư mục (#191)', () => {
    expect($('.tag-rail')!.getAttribute('aria-label')).toBe('Tags');
    expect(tagBtn('sales')!.querySelector('.chip-count')!.textContent).toBe('2');
    expect(tagBtn('standup')!.getAttribute('aria-pressed')).toBe('false');
    expect($('#view .folder-nav')).toBeNull();
    expect($('#view [data-action="notes-folder"]')).toBeNull();
    expect($('#view .folder-chip')).toBeNull();
  });

  it('bấm nhãn thì chỉ còn ghi chú có nhãn đó, bấm lại thì về đủ', () => {
    const total = rows();
    click(tagBtn('sales'));
    expect(ui.notesTag).toBe('sales');
    expect(rows()).toBe(2);
    expect(tagBtn('sales')!.getAttribute('aria-pressed')).toBe('true');
    expect($('#view .screen')!.dataset.view).toContain('|sales|');
    click(tagBtn('sales'));
    expect(ui.notesTag).toBe('');
    expect(rows()).toBe(total);
  });

  it('#208 bấm chip thư mục để bỏ lọc: focus về chip lọc đang chọn, không sang chip nhãn', () => {
    click(sideFolder('ca-nhan'));
    const chip = $('#view .folder-chip') as HTMLElement; chip.focus();
    click(chip);
    expect(ui.notesFolder).toBe('all');
    expect(document.activeElement?.getAttribute('data-action')).toBe('notes-filter');
    expect(document.activeElement?.classList.contains('is-active')).toBe(true);
  });

  it('kết hợp với thư mục; không còn ghi chú nào thì empty state nêu nhãn, Xoá bộ lọc bỏ cả nhãn', () => {
    click(tagBtn('ideas'));
    expect(rows()).toBe(2);
    click(sideFolder('ca-nhan'));
    expect(rows()).toBe(1);
    click(sideFolder('khach-hang'));
    expect(rows()).toBe(0);
    expect($('#view .empty')!.textContent).toContain('tagged “ideas”');
    click($('#view [data-action="notes-clear"]'));
    expect(ui.notesTag).toBe('');
    expect(ui.notesFolder).toBe('all');
    expect(rows()).toBe(state.notes.length);
  });

  it('kết hợp với từ khoá', () => {
    click(tagBtn('sales'));
    ui.searchQuery = 'no such words'; render();
    expect($('#view .empty')!.textContent).toContain('No notes tagged “sales” match “no such words”.');
  });

  it('nhãn đang lọc bị bỏ khỏi mọi ghi chú thì tự thôi lọc', () => {
    click(tagBtn('standup'));
    expect(rows()).toBe(1);
    state.notes.forEach(n => removeTag(n, 'standup'));
    render();
    expect(ui.notesTag).toBe('');
    expect(tagBtn('standup')).toBeNull();
    expect(rows()).toBe(state.notes.length);
  });

  it('chưa có nhãn nào thì không hiện mục Nhãn', () => {
    state.notes.forEach(n => { n.tags = []; });
    render();
    expect($('.tag-rail')).toBeNull();
  });
});

/* #191: thư mục chọn ở thanh bên. Đang lọc thì màn có đúng một chip thư mục; bấm chip là bỏ lọc. */
describe('Thư mục đang lọc ở màn Ghi chú', () => {
  it('bấm thư mục ở thanh bên: thanh bên đánh dấu, màn hiện chip kèm số đếm; bấm chip thì về Tất cả', () => {
    click(sideFolder('khach-hang'));
    expect(ui.notesFolder).toBe('khach-hang');
    expect(sideFolder('khach-hang')!.getAttribute('aria-current')).toBe('true');
    const chip = $('#view .folder-chip')!;
    expect(chip.dataset.folder).toBe('khach-hang');
    expect(chip.getAttribute('aria-label')).toBe('Stop filtering by folder Customers');
    expect(chip.querySelector('.chip-count')!.textContent).toBe(String(rows()));
    click(chip);
    expect(ui.notesFolder).toBe('all');
    expect($('#view .folder-chip')).toBeNull();
    expect(sideFolder('khach-hang')!.hasAttribute('aria-current')).toBe(false);
    expect(rows()).toBe(state.notes.length);
  });

  it('thư mục đang lọc không còn (đã xoá ở nơi khác): không vẽ chip', () => {
    ui.notesFolder = 'khong-co'; render();
    expect($('#view .folder-chip')).toBeNull();
  });
});
