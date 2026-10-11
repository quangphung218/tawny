import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { removeTag } from '../../src/data/tags';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';

/* Lọc theo nhãn ở cột trái màn Ghi chú (P9): mục Nhãn dưới các thư mục, bấm lại là bỏ lọc, kết hợp với thư mục / chip / từ khoá. */
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const rows = () => document.querySelectorAll('#view .note-row').length;
const tagBtn = (t: string) => $(`.folder-nav [data-action="notes-tag"][data-value="${t}"]`);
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
  it('liệt kê mọi nhãn đang dùng kèm số đếm, dưới các thư mục', () => {
    const nav = $('.folder-nav')!;
    expect(nav.querySelector('.tag-nav .side-label')!.textContent).toBe('Nhãn');
    expect(tagBtn('sales')!.querySelector('.small')!.textContent).toBe('2');
    expect(tagBtn('standup')!.getAttribute('aria-pressed')).toBe('false');
    const order = [...nav.querySelectorAll('[data-action]')].map(b => b.getAttribute('data-action'));
    expect(order.lastIndexOf('notes-folder')).toBeLessThan(order.indexOf('notes-tag'));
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

  it('kết hợp với thư mục; không còn ghi chú nào thì empty state nêu nhãn, Xoá bộ lọc bỏ cả nhãn', () => {
    click(tagBtn('ý tưởng'));
    expect(rows()).toBe(2);
    click($('.folder-nav [data-action="notes-folder"][data-value="ca-nhan"]'));
    expect(rows()).toBe(1);
    click($('.folder-nav [data-action="notes-folder"][data-value="khach-hang"]'));
    expect(rows()).toBe(0);
    expect($('#view .empty')!.textContent).toContain('có nhãn “ý tưởng”');
    click($('#view [data-action="notes-clear"]'));
    expect(ui.notesTag).toBe('');
    expect(ui.notesFolder).toBe('all');
    expect(rows()).toBe(state.notes.length);
  });

  it('kết hợp với từ khoá', () => {
    click(tagBtn('sales'));
    ui.searchQuery = 'không có chữ này'; render();
    expect($('#view .empty')!.textContent).toContain('có nhãn “sales” khớp với “không có chữ này”');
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
    expect($('.folder-nav .tag-nav')).toBeNull();
  });
});
