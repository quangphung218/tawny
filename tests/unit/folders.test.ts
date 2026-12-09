import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { acceptFolderSuggest, createFolder, deleteFolder, FOLDER_COLORS, folderNameError, folders, moveNote, resolveFolderSuggest, undeleteFolder, undoAcceptFolderSuggest } from '../../src/data/folders';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { folderOf } from '../../src/data/query';
import { makeNotes, SAMPLE_FOLDERS } from '../../src/data/sample';
import { blank, fresh, load, STORE_KEY } from '../../src/data/store';
import { onClick, onDblClick } from '../../src/events/click';
import { onFocusOut, onInput } from '../../src/events/forms';
import { onFolderEditKey } from '../../src/events/keys';
import { closeMenu, menuOpen } from '../../src/overlays/menu';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';
import { clearSample, clearSampleFolders, restoreFolders, staleSampleFolders } from '../../src/screens/first-run';

/* Thư mục do người dùng tự quản (T112): dữ liệu, migration, dọn thư mục mẫu.
   T113: menu sổ cạnh nút …, đổi tên / tạo tại chỗ ở thanh bên, xoá ngay có Hoàn tác, menu con Chuyển vào thư mục. */
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
/** Bấm một mục trong menu sổ: menu tự đóng ở bộ lắng nghe của nó, rồi bộ lắng nghe chung chạy hành động (như trình duyệt thật). */
function pick(el: Element | null) { expect(el).not.toBeNull(); (el as HTMLElement).click(); onClick({ target: el, preventDefault() {} }); }
function key(el: Element | null, k: string) { expect(el).not.toBeNull(); const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); el!.dispatchEvent(e); return e; }
/** Enter/Esc trong ô tên thư mục đi qua onFolderEditKey (document) */
function editKey(el: Element | null, k: string) { expect(el).not.toBeNull(); let stopped = false; onFolderEditKey({ target: el, key: k, preventDefault() {}, stopImmediatePropagation() { stopped = true; } }); return stopped; }
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', transcript: [], enhanced: null, raw: 'vài dòng', calendar: false, folder: '', ...extra });
/** Người dùng không còn dữ liệu mẫu: một ghi chú tự tạo, chưa có thư mục. */
function userWithoutSample() { replaceState(migrate(blank())); state.settings.onboarded = true; state.notes = [own('n-mine') as any]; }
const sidebarFolders = () => $$('#sidebar [data-action="go-folder"]').map(b => b.querySelector('.od-truncate')!.textContent);
const menu = (level = 0) => $(`[role="menu"][data-level="${level}"]`);
const editInput = () => $('#sidebar [data-folder-edit]') as HTMLInputElement | null;
/** Gõ tên vào ô sửa tại chỗ rồi Enter */
function typeName(name: string) { const i = editInput()!; i.value = name; onInput({ target: i }); editKey(i, 'Enter'); }

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'open', folderEdit: null, enterInstant: false });
});
afterEach(() => { closeMenu(false); closeModal(true); vi.clearAllTimers(); vi.useRealTimers(); });

describe('dữ liệu thư mục', () => {
  it('dữ liệu mẫu có bốn thư mục của prototype; dữ liệu trống không có thư mục nào', () => {
    expect(fresh().folders.map(f => f.id)).toEqual(['san-pham', 'tuyen-dung', 'khach-hang', 'ca-nhan']);
    expect(blank().folders).toEqual([]);
    expect(fresh().notes.every(n => SAMPLE_FOLDERS.some(f => f.id === n.folder))).toBe(true);
  });

  it('tên rỗng hoặc trùng (không phân biệt hoa thường) bị từ chối, trùng chính mình khi đổi tên thì không', () => {
    expect(folderNameError('')).toBe('Enter a folder name.');
    expect(folderNameError('   ')).toBe('Enter a folder name.');
    expect(folderNameError('pRODUCT')).toBe('There’s already a folder named “Product”. Choose another name.');
    expect(folderNameError('Product', 'san-pham')).toBe('');
    expect(folderNameError('Dự án mới')).toBe('');
  });

  it('tạo thư mục: id ổn định, thứ tự theo lúc tạo, tám thư mục đầu khác màu nhau', () => {
    replaceState(migrate(blank()));
    const made = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(createFolder);
    expect(folders().map(f => f.name)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(new Set(made.map(f => f.color)).size).toBe(8);
    expect(made.every(f => /^f-[a-z0-9]{6}$/.test(f.id) && FOLDER_COLORS.includes(f.color))).toBe(true);
    expect(createFolder('I').color).toBe(FOLDER_COLORS[0]);
  });

  it('xoá thư mục: ghi chú không mất, chỉ về không thư mục; hoàn tác gắn lại ghi chú chưa bị chuyển đi nơi khác', () => {
    const before = state.notes.length; const inside = state.notes.filter(n => n.folder === 'san-pham').map(n => n.id);
    expect(inside.length).toBeGreaterThan(0);
    const removed = deleteFolder('san-pham')!;
    expect(state.notes.length).toBe(before);
    expect(state.notes.filter(n => n.folder === 'san-pham')).toEqual([]);
    expect(folderOf('san-pham')).toBeUndefined();
    expect(removed.noteIds).toEqual(inside);
    // Một ghi chú đã được chuyển sang thư mục khác trước khi hoàn tác thì giữ chỗ mới
    moveNote(state.notes.find(n => n.id === inside[0])!, 'khach-hang');
    undeleteFolder(removed);
    expect(folders().map(f => f.id)).toEqual(['san-pham', 'tuyen-dung', 'khach-hang', 'ca-nhan']);
    expect(state.notes.find(n => n.id === inside[0])!.folder).toBe('khach-hang');
    expect(inside.slice(1).every(id => state.notes.find(n => n.id === id)!.folder === 'san-pham')).toBe(true);
    expect(deleteFolder('khong-co')).toBeNull();
  });

  it('moveNote: id không tồn tại coi như không thư mục', () => {
    const n = state.notes[0]; moveNote(n, 'khong-co'); expect(n.folder).toBe('');
    moveNote(n, 'khach-hang'); expect(n.folder).toBe('khach-hang');
    moveNote(n, ''); expect(n.folder).toBe('');
  });
});

describe('migration v3 → v4', () => {
  function v3(notes: any[]) { const s: any = clone(fresh()); delete s.folders; s.notes = notes; s.schemaVersion = 3; return s; }

  it('chỉ tạo lại thư mục cố định cũ có ghi chú đang dùng, giữ nguyên gán; id lạ về không thư mục', () => {
    const s = migrate(v3([own('a', { folder: 'ca-nhan' }), own('b', { folder: 'ca-nhan' }), own('c', { folder: 'khach-hang' }), own('d', { folder: 'thu-muc-la' }), own('e', { folder: undefined })]));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.folders).toEqual([SAMPLE_FOLDERS[2], SAMPLE_FOLDERS[3]]);
    expect(s.notes.map(n => n.folder)).toEqual(['ca-nhan', 'ca-nhan', 'khach-hang', '', '']);
  });

  it('không ghi chú nào dùng thư mục cố định thì không có thư mục nào', () => {
    expect(migrate(v3([own('a', { folder: '' })])).folders).toEqual([]);
    expect(migrate(v3([])).folders).toEqual([]);
  });

  it('dữ liệu v0 của prototype (ghi chú mẫu) lên v4 có đủ bốn thư mục, chạy lại không đổi', () => {
    const s: any = clone(fresh()); delete s.folders; delete s.schemaVersion;
    const up = migrate(s);
    expect(up.folders.map(f => f.id)).toEqual(['san-pham', 'tuyen-dung', 'khach-hang', 'ca-nhan']);
    expect(migrate(clone(up))).toEqual(up);
  });

  it('load(): dữ liệu đã lưu không có folders vẫn mở được và lưu lại kèm thư mục', () => {
    const old: any = clone(fresh()); delete old.folders; old.schemaVersion = 3; old.notes = [own('a', { folder: 'tuyen-dung' })];
    localStorage.setItem(STORE_KEY, JSON.stringify(old));
    const s = load();
    // Dữ liệu v3 có trước bộ mẫu English: migrate tạo lại thư mục mẫu tiếng Việt (SAMPLE_FOLDERS)
    expect(s.folders.map(f => f.name)).toEqual(['Tuyển dụng']);
    expect(JSON.parse(localStorage.getItem(STORE_KEY)!).folders).toHaveLength(1);
  });
});

describe('gợi ý thư mục sau khi tóm tắt (P9)', () => {
  it('resolveFolderSuggest: khớp thư mục có sẵn không phân biệt hoa thường, tên mới hợp lệ, còn lại null', () => {
    const list = folders();
    expect(resolveFolderSuggest('  CUSTOMERS ', list)).toEqual({ folderId: 'khach-hang', name: 'Customers' });
    expect(resolveFolderSuggest(' Dự án Alpha ', list)).toEqual({ name: 'Dự án Alpha' });
    expect(resolveFolderSuggest('a'.repeat(30), list)).toEqual({ name: 'a'.repeat(30) });
    expect(resolveFolderSuggest('a'.repeat(31), list)).toBeNull();
    expect(resolveFolderSuggest('', list)).toBeNull();
    expect(resolveFolderSuggest('   ', list)).toBeNull();
    for (const bad of [undefined, null, 42, ['Product'], { name: 'Product' }]) expect(resolveFolderSuggest(bad, list)).toBeNull();
  });

  it('nhận gợi ý thư mục có sẵn: chuyển ghi chú, xoá gợi ý; Hoàn tác trả về thư mục cũ và hiện lại gợi ý', () => {
    const n = state.notes[0]; const prev = n.folder; const before = folders().length;
    n.folderSuggest = { folderId: 'khach-hang', name: 'Customers', at: 1 };
    const r = acceptFolderSuggest(n)!;
    expect(r).toMatchObject({ created: null, prevFolder: prev });
    expect(n.folder).toBe('khach-hang'); expect('folderSuggest' in n).toBe(false);
    expect(folders().length).toBe(before);
    undoAcceptFolderSuggest(n, r);
    expect(n.folder).toBe(prev); expect(n.folderSuggest).toEqual({ folderId: 'khach-hang', name: 'Customers', at: 1 });
    expect(folders().length).toBe(before);
  });

  it('nhận gợi ý tên mới: tạo thư mục rồi chuyển vào; Hoàn tác bỏ thư mục vừa tạo', () => {
    const n = own('n-a') as any; state.notes = [n];
    n.folderSuggest = { name: ' Dự án Alpha ', by: { provider: 'ollama', model: 'qwen' }, at: 1 };
    const r = acceptFolderSuggest(n)!;
    expect(r.created!.name).toBe('Dự án Alpha');
    expect(n.folder).toBe(r.created!.id); expect(n.folderSuggest).toBeUndefined();
    expect(folders().at(-1)).toBe(r.created);
    undoAcceptFolderSuggest(n, r);
    expect(folders().some(f => f.name === 'Dự án Alpha')).toBe(false);
    expect(n.folder).toBe(''); expect(n.folderSuggest!.name).toBe(' Dự án Alpha ');
  });

  it('lúc nhận đã có thư mục trùng tên thì dùng luôn; thư mục gợi ý đã bị xoá thì tìm theo tên', () => {
    const n = own('n-a') as any; state.notes = [n];
    n.folderSuggest = { name: 'dự án alpha', at: 1 };
    const f = createFolder('Dự Án Alpha'); const before = folders().length;
    expect(acceptFolderSuggest(n)).toMatchObject({ created: null });
    expect(n.folder).toBe(f.id); expect(folders().length).toBe(before);
    n.folder = ''; n.folderSuggest = { folderId: 'f-da-xoa', name: 'Product', at: 1 };
    acceptFolderSuggest(n); expect(n.folder).toBe('san-pham');
  });

  it('thư mục gợi ý đã bị xoá và không còn thư mục trùng tên: tạo thư mục mới cùng tên rồi chuyển vào; Hoàn tác trả lại như cũ', () => {
    const n = own('n-a') as any; state.notes = [n];
    n.folderSuggest = { folderId: 'khach-hang', name: 'Customers', at: 1 };
    deleteFolder('khach-hang');
    const list = clone(folders()); const suggest = clone(n.folderSuggest);
    const r = acceptFolderSuggest(n)!;
    expect(r.created).not.toBeNull();
    expect(r.created!.id).not.toBe('khach-hang'); expect(r.created!.name).toBe('Customers');
    expect(n.folder).toBe(r.created!.id); expect(n.folderSuggest).toBeUndefined();
    expect(folders()).toHaveLength(list.length + 1);
    undoAcceptFolderSuggest(n, r);
    expect(folders()).toEqual(list);
    expect(n.folder).toBe(''); expect(n.folderSuggest).toEqual(suggest);
  });

  it('Hoàn tác giữ thư mục vừa tạo nếu đã có ghi chú khác chuyển vào; không có gợi ý thì không làm gì', () => {
    const n = own('n-a') as any; const m = own('n-b') as any; state.notes = [n, m];
    n.folderSuggest = { name: 'Dự án Beta', at: 1 };
    const r = acceptFolderSuggest(n)!;
    moveNote(m, r.created!.id);
    undoAcceptFolderSuggest(n, r);
    expect(folders()).toContain(r.created); expect(m.folder).toBe(r.created!.id); expect(n.folder).toBe('');
    m.folderSuggest = null; expect(acceptFolderSuggest(m)).toBeNull();
    expect(m.folder).toBe(r.created!.id);
  });
});

describe('thư mục mẫu đi cùng dữ liệu mẫu', () => {
  it('xoá dữ liệu mẫu thì bỏ thư mục mẫu không còn ghi chú; thư mục có ghi chú tự tạo và thư mục tự tạo giữ nguyên', () => {
    state.notes.push(own('n-mine', { folder: 'khach-hang' }) as any);
    const mine = createFolder('Của tôi');
    const going = new Set(makeNotes().map(n => n.id));
    expect(staleSampleFolders(going).map(x => x.folder.id)).toEqual(['san-pham', 'tuyen-dung', 'ca-nhan']);
    clearSample();
    const removed = clearSampleFolders();
    expect(removed.map(x => x.folder.id)).toEqual(['san-pham', 'tuyen-dung', 'ca-nhan']);
    expect(folders().map(f => f.id)).toEqual(['khach-hang', mine.id]);
    restoreFolders(removed); restoreFolders(removed);
    expect(folders().map(f => f.id)).toEqual(['san-pham', 'tuyen-dung', 'khach-hang', 'ca-nhan', mine.id]);
  });

  it('Xoá dữ liệu mẫu ở Trang chủ: hộp nói thư mục mẫu cũng được bỏ, xong thì mục Thư mục trống; Hoàn tác đưa thư mục về', () => {
    state.settings.firstRun = { dismissed: false, done: {} }; open('#/home');
    click($('[data-action="sample-clear"]'));
    expect($('#modal-root .modal-body')?.textContent).toContain('Sample folders left with no notes (Product, Hiring, Customers, Personal) will also be removed.');
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(folders()).toEqual([]);
    expect(sidebarFolders()).toEqual([]);
    expect($('#sidebar .folder-hint')?.textContent).toBe('Group notes by project, client or topic.');
    expect($('#sidebar [data-action="folder-new"]')?.textContent).toContain('New folder');
    expect(JSON.parse(mem.get(STORE_KEY)!).folders).toEqual([]);
    $('#toast-root [data-toast-undo]')!.click();
    expect(sidebarFolders()).toEqual(['Product', 'Hiring', 'Customers', 'Personal']);
  });
});

describe('menu sổ (overlays/menu.ts) ở nút … của thư mục', () => {
  beforeEach(() => { userWithoutSample(); createFolder('Dự án'); createFolder('Khách'); open('#/home'); });
  const more = (name: string) => $(`#sidebar [data-action="folder-menu"][data-folder="${folders().find(f => f.name === name)!.id}"]`);

  it('mở menu neo ở nút: role=menu, hai mục Đổi tên / Xoá thư mục, focus ở mục đầu, nút mở có aria-expanded; không có hộp thoại', () => {
    const btn = more('Dự án')!;
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
    click(btn);
    expect($('#modal-root')!.children).toHaveLength(0);
    const m = menu()!;
    expect(m.getAttribute('aria-label')).toBe('Folder Dự án');
    expect($$('[role="menu"] [role="menuitem"]').map(b => b.textContent!.trim())).toEqual(['Rename', 'Delete folder']);
    expect(document.activeElement?.textContent?.trim()).toBe('Rename');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(btn.getAttribute('aria-controls')).toBe(m.id);
  });

  it('mũi tên lên/xuống đi vòng, Home/End, Esc đóng và trả focus về nút …; không còn menu nào', () => {
    const btn = more('Dự án')!; click(btn);
    const items = $$('[role="menu"] [role="menuitem"]');
    key(items[0], 'ArrowDown'); expect(document.activeElement).toBe(items[1]);
    key(items[1], 'ArrowDown'); expect(document.activeElement).toBe(items[0]);
    key(items[0], 'ArrowUp'); expect(document.activeElement).toBe(items[1]);
    key(items[1], 'Home'); expect(document.activeElement).toBe(items[0]);
    key(items[0], 'End'); expect(document.activeElement).toBe(items[1]);
    const e = key(items[1], 'Escape');
    expect(e.defaultPrevented).toBe(true);
    expect(menuOpen()).toBe(false);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(btn);
    expect(btn.hasAttribute('aria-expanded')).toBe(false);
    vi.advanceTimersByTime(100);
    expect($$('.menu')).toHaveLength(0);
  });

  it('bấm ra ngoài đóng menu; mở menu thứ hai thì menu đầu đóng (chỉ một menu mở)', () => {
    click(more('Dự án'));
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menuOpen()).toBe(false);
    click(more('Dự án')); const first = menu()!;
    click(more('Khách'));
    expect($$('[role="menu"]')).toHaveLength(1);
    expect(menu()).not.toBe(first);
    expect(menu()!.getAttribute('aria-label')).toBe('Folder Khách');
  });

  it('chữ gõ trong menu không rơi xuống phím tắt của app', () => {
    click(more('Dự án'));
    const e = key($('[role="menu"] [role="menuitem"]'), 'n');
    expect(e.defaultPrevented).toBe(true);
    expect(location.hash).toBe('#/home');
  });
});

describe('thanh bên: đổi tên, tạo, xoá thư mục tại chỗ', () => {
  beforeEach(() => { userWithoutSample(); open('#/home'); });
  const more = (f: { id: string }) => $(`#sidebar [data-action="folder-menu"][data-folder="${f.id}"]`);

  it('Đổi tên trong menu …: tên thành ô nhập có sẵn tên, Enter lưu, thanh bên và dữ liệu đổi theo, focus về nút …', () => {
    const f = createFolder('Cũ'); render();
    click(more(f)); pick($('[role="menu"] [data-action="folder-rename"]'));
    expect(menuOpen()).toBe(false);
    const i = editInput()!;
    expect(document.activeElement).toBe(i);
    expect(i.value).toBe('Cũ');
    expect(i.dataset.folderEdit).toBe(f.id);
    expect(sidebarFolders()).toEqual([]); // hàng đang sửa không còn là nút
    typeName(' Mới ');
    expect(f.name).toBe('Mới');
    expect(sidebarFolders()).toEqual(['Mới']);
    expect(editInput()).toBeNull();
    expect(toasts().join()).toContain('Renamed folder to “Mới”.');
    expect(JSON.parse(mem.get(STORE_KEY)!).folders[0].name).toBe('Mới');
    expect(document.activeElement).toBe(more(f));
  });

  it('nhấp đúp tên thư mục cũng vào chế độ đổi tên; Esc huỷ, tên giữ nguyên, không có thông báo', () => {
    const f = createFolder('Giữ'); render();
    onDblClick({ target: $(`#sidebar [data-action="go-folder"][data-folder="${f.id}"]`), preventDefault() {} });
    const i = editInput()!; expect(i.value).toBe('Giữ');
    i.value = 'Đổi dở';
    expect(editKey(i, 'Escape')).toBe(true); // chặn hẳn để Esc không đóng menu kéo
    expect(editInput()).toBeNull();
    expect(f.name).toBe('Giữ');
    expect(sidebarFolders()).toEqual(['Giữ']);
    expect(toasts()).toEqual([]);
    expect(document.activeElement).toBe(more(f));
  });

  it('tên rỗng hoặc trùng: lỗi nhỏ ngay dưới ô, ô vẫn mở, không hộp thoại; gõ tiếp thì lỗi tắt', () => {
    createFolder('Khách hàng'); const f = createFolder('Dự án'); render();
    click(more(f)); pick($('[role="menu"] [data-action="folder-rename"]'));
    typeName('  ');
    expect(editInput()!.getAttribute('aria-invalid')).toBe('true');
    expect($('#sidebar [data-folder-error]')?.textContent).toBe('Enter a folder name.');
    expect($('#sidebar [data-folder-error]')?.getAttribute('role')).toBe('alert');
    expect($('#modal-root')!.children).toHaveLength(0);
    typeName('khách HÀNG');
    expect($('#sidebar [data-folder-error]')?.textContent).toBe('There’s already a folder named “Khách hàng”. Choose another name.');
    expect(f.name).toBe('Dự án');
    // Vẽ lại (ví dụ thông báo khác) vẫn giữ ô và lỗi
    render();
    expect(editInput()!.value).toBe('khách HÀNG');
    expect($('#sidebar [data-folder-error]')?.textContent).toBe('There’s already a folder named “Khách hàng”. Choose another name.');
    const i = editInput()!; i.value = 'Khách mới'; onInput({ target: i });
    expect(i.hasAttribute('aria-invalid')).toBe(false);
    expect($('#sidebar [data-folder-error]')?.textContent).toBe('');
  });

  it('rời ô (blur): tên hợp lệ thì lưu, không giật focus; tên rỗng thì huỷ im lặng; tên trùng thì huỷ và báo bằng thông báo', () => {
    createFolder('Khách hàng'); const f = createFolder('Dự án'); render();
    click(more(f)); pick($('[role="menu"] [data-action="folder-rename"]'));
    let i = editInput()!; i.value = 'Dự án 2026'; onFocusOut({ target: i });
    expect(f.name).toBe('Dự án 2026');
    expect(editInput()).toBeNull();
    expect(toasts().join()).toContain('Renamed folder to “Dự án 2026”.');

    click(more(f)); pick($('[role="menu"] [data-action="folder-rename"]'));
    i = editInput()!; i.value = ''; onFocusOut({ target: i });
    expect(f.name).toBe('Dự án 2026');
    expect(editInput()).toBeNull();
    expect(toasts()).toHaveLength(1);

    click(more(f)); pick($('[role="menu"] [data-action="folder-rename"]'));
    i = editInput()!; i.value = 'khách hàng'; onFocusOut({ target: i });
    expect(f.name).toBe('Dự án 2026');
    expect(toasts().pop()).toContain('There’s already a folder named “Khách hàng”. Choose another name.');
  });

  it('Thư mục mới: dòng ô nhập tại chỗ thay nút, Enter tạo (thứ tự theo lúc tạo, số 0, được lưu), focus về nút … của thư mục mới', () => {
    expect($('#sidebar .folder-hint')).not.toBeNull();
    click($('#sidebar [data-action="folder-new"]'));
    expect($('#modal-root')!.children).toHaveLength(0);
    expect($('#sidebar [data-action="folder-new"]')).toBeNull();
    expect($('#sidebar .folder-hint')).toBeNull();
    const i = editInput()!;
    expect(document.activeElement).toBe(i);
    expect(i.dataset.folderEdit).toBe('');
    expect(i.value).toBe('');
    typeName('  ');
    expect($('#sidebar [data-folder-error]')?.textContent).toBe('Enter a folder name.');
    typeName(' Dự án Sao Mai ');
    expect(sidebarFolders()).toEqual(['Dự án Sao Mai']);
    expect($('#sidebar [data-action="go-folder"] .small')?.textContent).toBe('0');
    expect($('#sidebar [data-action="folder-new"]')).not.toBeNull();
    expect(toasts().join()).toContain('Created folder “Dự án Sao Mai”.');
    expect(JSON.parse(mem.get(STORE_KEY)!).folders[0].name).toBe('Dự án Sao Mai');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Options for folder Dự án Sao Mai');

    // Esc khi đang tạo: bỏ dòng, focus về nút Thư mục mới
    click($('#sidebar [data-action="folder-new"]'));
    editKey(editInput(), 'Escape');
    expect(editInput()).toBeNull();
    expect(folders()).toHaveLength(1);
    expect(document.activeElement).toBe($('#sidebar [data-action="folder-new"]'));
  });

  it('Xoá thư mục trong menu …: xoá ngay không hỏi; ghi chú còn nguyên và về không thư mục, đang lọc thì về Tất cả; Hoàn tác trả đúng vị trí và gán', () => {
    const a = createFolder('A'); const f = createFolder('Dự án'); const c = createFolder('C'); moveNote(state.notes[0], f.id);
    open('#/notes'); click($(`#sidebar [data-action="go-folder"][data-folder="${f.id}"]`));
    expect(ui.notesFolder).toBe(f.id);
    click(more(f)); pick($('[role="menu"] [data-action="folder-delete"]'));
    expect($('#modal-root')!.children).toHaveLength(0);
    expect(folders().map(x => x.id)).toEqual([a.id, c.id]);
    expect(state.notes).toHaveLength(1);
    expect(state.notes[0].folder).toBe('');
    expect(ui.notesFolder).toBe('all');
    // #191: về Tất cả thì màn không còn chip thư mục, thanh bên không đánh dấu thư mục nào
    expect($('#view .folder-chip')).toBeNull();
    expect($('#sidebar [data-action="go-folder"][aria-current]')).toBeNull();
    expect($$('#view .note-row')).toHaveLength(1);
    expect(document.activeElement).toBe($('#sidebar [data-action="folder-new"]'));
    const t = $('#toast-root .toast')!;
    expect(t.textContent).toContain('Deleted folder “Dự án”. 1 note is now in no folder.');
    t.querySelector<HTMLElement>('[data-toast-undo]')!.click();
    expect(folders().map(x => x.id)).toEqual([a.id, f.id, c.id]);
    expect(state.notes[0].folder).toBe(f.id);
    expect(document.activeElement).toBe(more(f));
  });

  it('thư mục trống: thông báo xoá không nêu số ghi chú', () => {
    const f = createFolder('Trống'); render();
    click(more(f)); pick($('[role="menu"] [data-action="folder-delete"]'));
    expect(toasts().join()).toBe('Deleted folder “Trống”.Undo');
  });
});

describe('menu … của ghi chú và menu con Chuyển vào thư mục', () => {
  beforeEach(() => { userWithoutSample(); });
  const noteMore = () => $('.toolbar [data-action="open-note-menu"]')!;

  it('menu ghi chú là menu sổ cạnh nút, không hộp thoại; mục Chuyển vào thư mục có menu con, mục xoá lời thoại khoá khi chưa có lời thoại', () => {
    open('#/note/n-mine');
    expect(noteMore().getAttribute('aria-haspopup')).toBe('menu');
    click(noteMore());
    expect($('#modal-root')!.children).toHaveLength(0);
    expect(menu()!.getAttribute('aria-label')).toBe('Note options');
    expect($$('[role="menu"] [role="menuitem"]').map(b => b.textContent!.trim())).toEqual(['Template', 'Move to folder', 'Duplicate note', 'Write document…', 'Insert image…', 'Draw diagram', 'Clear transcript (0 segments)', 'Delete note']); // #186: Mẫu rời thanh công cụ vào menu
    const mv = $('[role="menu"] [data-action="move-note"]')!;
    expect(mv.getAttribute('aria-haspopup')).toBe('menu');
    expect($('[role="menu"] [data-action="clear-transcript"]')!.getAttribute('aria-disabled')).toBe('true');
    expect($('[role="menu"] [data-action="delete-note"]')!.classList.contains('is-danger')).toBe(true);
  });

  it('mũi tên phải mở menu con (Không thư mục đang chọn, các thư mục, Thư mục mới), mũi tên trái về mục cha; chọn thư mục là chuyển ngay và đóng', () => {
    const f = createFolder('Khách hàng');
    open('#/note/n-mine'); click(noteMore());
    const mv = $('[role="menu"] [data-action="move-note"]')!;
    key(mv, 'ArrowRight');
    const sub = menu(1)!;
    expect(sub.getAttribute('aria-label')).toBe('Move to folder');
    expect(mv.getAttribute('aria-expanded')).toBe('true');
    const picks = $$('[role="menu"][data-level="1"] [data-action="note-folder-pick"]');
    expect(picks.map(b => [b.dataset.folder, b.getAttribute('role'), b.getAttribute('aria-checked')])).toEqual([['', 'menuitemradio', 'true'], [f.id, 'menuitemradio', 'false']]);
    expect(document.activeElement).toBe(picks[0]);
    expect($('[role="menu"][data-level="1"] [data-action="folder-new"]')?.textContent?.trim()).toBe('New folder');
    key(picks[0], 'ArrowLeft');
    expect(menu(1)).toBeNull();
    expect(document.activeElement).toBe(mv);
    key(mv, 'Enter');
    pick($$('[role="menu"][data-level="1"] [data-action="note-folder-pick"]')[1]);
    expect(state.notes[0].folder).toBe(f.id);
    expect(menuOpen()).toBe(false);
    expect($(`#sidebar [data-action="go-folder"][data-folder="${f.id}"] .small`)?.textContent).toBe('1');
    expect($('.editor-head .small')?.textContent).toContain('Khách hàng');
    expect(toasts().join()).toContain('Moved to folder “Khách hàng”.');
    expect(document.activeElement).toBe(noteMore());

    click(noteMore()); key($('[role="menu"] [data-action="move-note"]'), 'ArrowRight');
    expect($('[role="menu"][data-level="1"] [data-action="note-folder-pick"][data-folder=""]')!.getAttribute('aria-checked')).toBe('false');
    pick($('[role="menu"][data-level="1"] [data-action="note-folder-pick"][data-folder=""]'));
    expect(state.notes[0].folder).toBe('');
    expect(toasts().join()).toContain('Note removed from its folder.');
  });

  it('Thư mục mới trong menu con: ô nhập ngay trong menu, tên rỗng báo lỗi tại chỗ, Esc trả lại mục, Enter tạo rồi chuyển ghi chú vào luôn', () => {
    open('#/note/n-mine'); click(noteMore());
    key($('[role="menu"] [data-action="move-note"]'), 'ArrowRight');
    pick($('[role="menu"][data-level="1"] [data-action="folder-new"]'));
    expect(menuOpen()).toBe(true); // mục giữ menu mở
    let i = $('[role="menu"][data-level="1"] [data-folder-menu-new]') as HTMLInputElement;
    expect(document.activeElement).toBe(i);
    expect(i.dataset.folderMenuNew).toBe('n-mine');
    editKey(i, 'Enter');
    expect($('[role="menu"][data-level="1"] [data-folder-error]')?.textContent).toBe('Enter a folder name.');
    expect(folders()).toHaveLength(0);
    editKey(i, 'Escape');
    expect(menuOpen()).toBe(true);
    expect($('[role="menu"][data-level="1"] [data-folder-menu-new]')).toBeNull();
    expect(document.activeElement).toBe($('[role="menu"][data-level="1"] [data-action="folder-new"]'));
    pick($('[role="menu"][data-level="1"] [data-action="folder-new"]'));
    i = $('[role="menu"][data-level="1"] [data-folder-menu-new]') as HTMLInputElement;
    i.value = 'Dự án A'; editKey(i, 'Enter');
    expect(folders().map(f => f.name)).toEqual(['Dự án A']);
    expect(state.notes[0].folder).toBe(folders()[0].id);
    expect(menuOpen()).toBe(false);
    expect(toasts().join()).toContain('Created folder “Dự án A” and moved the note into it.');
    expect(document.activeElement).toBe(noteMore());
  });

  it('ô chọn thư mục ở đầu ghi chú dùng thư mục của người dùng và có Không thư mục', () => {
    const f = createFolder('Nội bộ');
    open('#/note/n-mine');
    const sel = $('#folder-select') as HTMLSelectElement;
    expect([...sel.options].map(o => [o.value, o.textContent])).toEqual([['', 'No folder'], [f.id, 'Nội bộ']]);
  });
});

/* T115: bấm thư mục ở thanh bên khi đang ở màn khác thì màn Ghi chú vào với danh sách hiện đủ ngay (.stagger.is-settled),
   không chạy nhịp so le như lúc đổi màn; vào Ghi chú bằng cách khác vẫn so le như prototype. */
describe('bấm thư mục ở thanh bên từ màn khác', () => {
  const sidebarFolder = (id: string) => $(`#sidebar [data-action="go-folder"][data-folder="${id}"]`);
  it('từ Trang chủ: danh sách của thư mục vào đã ổn định, cờ enterInstant chỉ sống một lần vẽ', () => {
    open('#/home');
    const [a, b] = folders();
    click(sidebarFolder(a.id));
    expect(location.hash).toBe('#/notes');
    expect(ui.enterInstant).toBe(true);
    render(); // hashchange
    expect($('#view .folder-chip')?.dataset.folder).toBe(a.id);
    const lists = $$('#view .stagger');
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.every(l => l.classList.contains('is-settled'))).toBe(true);
    expect(ui.enterInstant).toBe(false);
    // Đang ở Ghi chú bấm thư mục khác: vẽ lại tại chỗ, không đặt cờ
    click(sidebarFolder(b.id));
    expect(ui.enterInstant).toBe(false);
    expect($('#view .folder-chip')?.dataset.folder).toBe(b.id);
  });
  it('vào Ghi chú qua mục Ghi chú (không phải thư mục) thì nhịp so le của prototype vẫn chạy', () => {
    open('#/home'); open('#/notes');
    const lists = $$('#view .stagger');
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.some(l => l.classList.contains('is-settled'))).toBe(false);
  });
});
