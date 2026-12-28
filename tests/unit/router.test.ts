import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia } from './helpers/media';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { onShortcutKey } from '../../src/events/keys';
import { renderHome } from '../../src/screens/home';
import { focusKey, go, render, route } from '../../src/router';

/** Đặt hash như khi người dùng mở link, rồi vẽ màn (thay cho sự kiện hashchange). */
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const view = () => document.querySelector('#view')!;
/** HTML trang chủ sau khi trình duyệt phân tích (để so với #view). */
/* Đường chấm của ngày vẽ sau render() (screens/home-day.ts), nên bỏ nội dung của nó khi so với HTML của màn */
const homeInView = () => { const d = view().cloneNode(true) as HTMLElement; const box = d.querySelector('#day-box')!; expect(box.childElementCount).toBe(2); box.innerHTML = ''; return d.innerHTML; };
const homeHtml = () => { const d = document.createElement('div'); d.innerHTML = renderHome(); return d.innerHTML; };

describe('router: route() đọc hash dạng #/<tên>/<tham số> (ban-giao-dev mục 3)', () => {
  it('hash trống hoặc chỉ có # thì về home', () => {
    history.replaceState(null, '', location.pathname);
    expect(route()).toEqual({ name: 'home', arg: '' });
    history.replaceState(null, '', '#/');
    expect(route()).toEqual({ name: 'home', arg: '' });
  });

  it('tách tên màn và tham số; tham số giữ nguyên các dấu / sau đó', () => {
    history.replaceState(null, '', '#/notes');
    expect(route()).toEqual({ name: 'notes', arg: '' });
    history.replaceState(null, '', '#/note/n-retro');
    expect(route()).toEqual({ name: 'note', arg: 'n-retro' });
    history.replaceState(null, '', '#/note/a/b/c');
    expect(route()).toEqual({ name: 'note', arg: 'a/b/c' });
  });

  it('#/note/<id>?rec=1 giữ query trong tham số để màn soạn đọc', () => {
    history.replaceState(null, '', '#/note/n-retro?rec=1');
    expect(route()).toEqual({ name: 'note', arg: 'n-retro?rec=1' });
  });

  it('#/settings#<mục> bỏ phần neo sau dấu # thứ hai', () => {
    history.replaceState(null, '', '#/settings#recording');
    expect(route()).toEqual({ name: 'settings', arg: '' });
  });

  it('go() đặt hash dạng #/<đường dẫn>', () => {
    go('tasks');
    expect(location.hash).toBe('#/tasks');
    go('note/n-retro');
    expect(location.hash).toBe('#/note/n-retro');
  });
});

describe('router: render() chọn màn theo route', () => {
  beforeEach(() => {
    freezeTime(); mem.clear(); mountApp();
    replaceState(fresh()); state.settings.onboarded = true;
    Object.assign(rec, { active: false, noteId: null, fromCard: false });
    ui.current = null; ui.scroll = {};
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

  it('chưa onboarded thì vẽ onboarding, ẩn app', () => {
    state.settings.onboarded = false;
    open('#/notes');
    expect(document.querySelector('#onboard-root')!.innerHTML).not.toBe('');
    expect(document.querySelector('#app')!.classList.contains('hidden')).toBe(true);
  });

  it('mỗi route chính vẽ đúng màn vào #view', () => {
    open('#/home');
    expect(homeInView()).toBe(homeHtml());
    open('#/note/n-retro');
    expect((document.querySelector('#note-title-input') as HTMLInputElement).value).toBe(state.notes.find(n => n.id === 'n-retro')!.title);
    open('#/note/khong-co');
    expect(view().textContent).toContain('Note not found');
  });

  it('route lạ vẽ trang chủ, không báo lỗi', () => {
    open('#/khong-ton-tai/123');
    expect(homeInView()).toBe(homeHtml());
    expect(ui.current).toBe('#/khong-ton-tai/123');
  });

  it('#/new tạo ghi chú mới theo mẫu mặc định rồi chuyển sang #/note/<id>', () => {
    const before = state.notes.length;
    open('#/new');
    expect(state.notes.length).toBe(before + 1);
    const n = state.notes[0];
    expect(n).toMatchObject({ title: 'New note', date: '2026-10-02', start: '13:45', fresh: true, template: state.settings.defaultTemplate });
    expect(location.hash).toBe('#/note/' + n.id);
    // #/new không vẽ màn nào, chờ hashchange của trang mới
    expect(ui.current).not.toBe('#/new');
    render();
    expect(document.activeElement && document.activeElement.id).toBe('note-title-input');
    expect(n.fresh).toBeUndefined();
    // Quay lại #/new không mở lại ghi chú cũ mà tạo thêm cái mới
    open('#/new');
    expect(state.notes.length).toBe(before + 2);
    expect(location.hash).toBe('#/note/' + state.notes[0].id);
  });

  it('#/note/<id>?rec=1 bỏ ?rec=1 khỏi địa chỉ rồi bắt đầu ghi sau 250 ms', async () => {
    const media = installMedia(); media.permission = 'prompt';
    rec.fromCard = true;
    open('#/note/n-retro?rec=1');
    expect(location.hash).toBe('#/note/n-retro');
    expect(rec.fromCard).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(modalTitle()).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    // n-retro đã có lời thoại: recStart hỏi ghi đè trước
    expect(modalTitle()).toBe('Record again?');
  });

  it('#/note/<id>?rec=1 khi đang ghi cuộc họp khác thì chỉ mở ghi chú, không ghi', async () => {
    Object.assign(rec, { active: true, noteId: 'n-kickoff', mode: 'sample' });
    open('#/note/n-retro?rec=1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(modalTitle()).toBeNull();
    expect(rec.noteId).toBe('n-kickoff');
    expect(document.querySelector('#note-title-input')).not.toBeNull();
    Object.assign(rec, { active: false, noteId: null, mode: null });
  });

  it('phím G rồi chữ: bấm G lần nữa thì chord mới vẫn đủ 800 ms, hẹn giờ cũ không tắt sớm', async () => {
    open('#/home');
    const press = (key: string) => onShortcutKey({ key, target: document.body, preventDefault() {}, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false });
    press('g'); await vi.advanceTimersByTimeAsync(500);
    press('x'); // bỏ chord
    press('g'); await vi.advanceTimersByTimeAsync(500);
    // hẹn giờ của lần G đầu đã tới hạn (1000 ms) nhưng chord mới mới được 500 ms
    press('n');
    expect(location.hash).toBe('#/notes');
  });
});

it('khoá focus phân biệt các ô của biên bản có cùng số thứ tự: chữ gõ tiếp không vào mục khác (#351)', () => {
  const box = document.createElement('div'); view().append(box); box.innerHTML = ['decisions', 'actions', 'points'].map(k => `<span data-enh="${k}" data-index="1" data-note="n"></span>`).join('');
  for (const el of box.children) expect([...box.querySelectorAll(focusKey(el)!)]).toEqual([el]); box.remove();
});
