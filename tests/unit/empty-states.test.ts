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

  it('Gần đây hiện trạng thái rỗng có mascot và nút Ghi âm ngay, ẩn nút Tất cả', () => {
    const empty = $('.home-grid .empty-sm');
    expect(empty).not.toBeNull();
    expect(empty!.querySelector('.mascot')).not.toBeNull();
    expect(empty!.querySelector('h3')?.textContent).toBe('Chưa có ghi chú nào');
    expect(empty!.textContent).toContain('Ghi chú của các cuộc họp đã qua sẽ hiện ở đây.');
    expect(empty!.querySelector('[data-action="new-rec"]')?.textContent).toContain('Ghi âm ngay');
    expect($('.home-grid a[href="#/notes"]')).toBeNull();
  });

  it('Việc cần làm nói là chưa có việc, không nói "Xong hết việc!"', () => {
    const side = text('.side-stack');
    expect(side).toContain('Chưa có việc nào');
    expect(side).toContain('Việc cần làm sẽ hiện ở đây sau khi bạn tóm tắt một cuộc họp.');
    expect(side).not.toContain('Xong hết việc!');
    expect($('.side-stack a[href="#/tasks"]')).toBeNull();
  });

  it('số liệu về 0 và Hôm nay báo lịch trống', () => {
    expect(text('.stats')).toContain('0ghi chú trong 7 ngày qua');
    expect(text('.stats')).toContain('0việc cần làm còn mở');
    expect(text('.timeline')).toContain('Hôm nay lịch trống');
  });

  it('đang ghi thì nút Ghi âm ngay trong ô rỗng bị vô hiệu như ở hero', () => {
    rec.active = true; open('#/home');
    expect($('.empty-sm [data-action="new-rec"]')?.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('Trang chủ khi chỉ có ghi chú hôm nay', () => {
  it('Gần đây không nói "Chưa có ghi chú nào" vì đã có ghi chú', () => {
    state.notes = [own('n-mine', { date: todayISO() })] as any;
    open('#/home');
    expect($('.empty-sm h3')?.textContent).toBe('Chưa có ghi chú nào trước hôm nay');
  });
});

describe('Trang chủ khi đã tick hết việc', () => {
  it('vẫn giữ "Xong hết việc!"', () => {
    for (const n of state.notes) n.enhanced?.actions.forEach(a => { a.done = true; });
    open('#/home');
    expect(text('.side-stack')).toContain('Xong hết việc!');
    expect($('.side-stack a[href="#/tasks"]')).not.toBeNull();
  });
});

describe('Ghi chú', () => {
  it('không có ghi chú nào: mascot, câu mời, nút Ghi chú mới và Ghi âm ngay; ẩn ô tìm, chip và thư mục', () => {
    state.notes = []; open('#/notes');
    const empty = $('.empty');
    expect(empty?.querySelector('.mascot')).not.toBeNull();
    expect(empty?.querySelector('h3')?.textContent).toBe('Chưa có ghi chú nào');
    expect(empty?.textContent).toContain('Mỗi cuộc họp bạn ghi âm hoặc gõ ghi chú sẽ được lưu ở đây, nhóm theo ngày.');
    expect(empty?.querySelector('a[href="#/new"]')?.textContent).toContain('Ghi chú mới');
    expect(empty?.querySelector('[data-action="new-rec"]')?.textContent).toContain('Ghi âm ngay');
    expect(text('.screen')).not.toContain('Không tìm thấy');
    expect($('#notes-search')).toBeNull();
    expect($('.filters')).toBeNull();
    expect($('.folder-nav')).toBeNull();
  });

  it('tìm không ra: giữ nguyên câu cũ và nút Xoá bộ lọc', () => {
    ui.searchQuery = 'không-khớp-gì-cả'; open('#/notes');
    expect($('.empty h3')?.textContent).toBe('Không tìm thấy ghi chú nào');
    expect(text('.empty p')).toBe('Không có ghi chú nào khớp với “không-khớp-gì-cả”. Thử từ khoá khác hoặc xoá bộ lọc.');
    expect($('.empty [data-action="notes-clear"]')?.textContent).toContain('Xoá bộ lọc');
    expect($('#notes-search')).not.toBeNull();
  });

  it('bộ lọc không khớp: giữ nguyên câu cũ', () => {
    state.notes = [own('n-raw')] as any;
    ui.notesFilter = 'enhanced'; open('#/notes');
    expect($('.empty h3')?.textContent).toBe('Không tìm thấy ghi chú nào');
    expect(text('.empty p')).toBe('Bộ lọc hiện tại không có ghi chú nào. Thử từ khoá khác hoặc xoá bộ lọc.');
    expect($('.filters')).not.toBeNull();
  });
});

describe('Việc cần làm', () => {
  it('không có ghi chú nào: câu mời và nút Ghi âm ngay, ẩn chip trạng thái', () => {
    state.notes = []; open('#/tasks');
    expect($('.empty h3')?.textContent).toBe('Chưa có việc cần làm');
    expect(text('.empty p')).toBe('Mỗi lần tóm tắt một cuộc họp, Cú Nốt rút ra việc cần làm và gom về đây để bạn tick khi xong.');
    expect($('.empty [data-action="new-rec"]')?.textContent).toContain('Ghi âm ngay');
    expect($('.empty .mascot')).not.toBeNull();
    expect($('.task-toolbar')).toBeNull();
    expect(text('.screen')).not.toContain('Không còn việc nào đang mở');
  });

  it('có ghi chú nhưng chưa có việc: nút Mở ghi chú', () => {
    state.notes = [own('n-raw')] as any; open('#/tasks');
    expect($('.empty h3')?.textContent).toBe('Chưa có việc cần làm');
    expect($('.empty a[href="#/notes"]')?.textContent).toContain('Mở ghi chú');
    expect($('.empty [data-action="new-rec"]')).toBeNull();
  });

  it('có việc nhưng bộ lọc không khớp: giữ nguyên câu cũ theo bộ lọc', () => {
    for (const n of state.notes) n.enhanced?.actions.forEach(a => { a.done = true; });
    ui.tasksStatus = 'open'; open('#/tasks');
    expect($('.empty h3')?.textContent).toBe('Không còn việc nào đang mở');
    expect(text('.empty p')).toBe('Mọi việc trong bộ lọc này đã xong.');
    expect($('.task-toolbar')).not.toBeNull();
  });
});
