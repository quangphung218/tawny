import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { createFolder, deleteFolder, FOLDER_COLORS, folderNameError, folders, moveNote, undeleteFolder } from '../../src/data/folders';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { folderOf } from '../../src/data/query';
import { makeNotes, SAMPLE_FOLDERS } from '../../src/data/sample';
import { blank, fresh, load, STORE_KEY } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';
import { clearSample, clearSampleFolders, restoreFolders, staleSampleFolders } from '../../src/screens/first-run';

/* Thư mục do người dùng tự quản (T112): dữ liệu, migration, dọn thư mục mẫu và các thao tác ở thanh bên, hộp Chuyển vào thư mục. */
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', transcript: [], enhanced: null, raw: 'vài dòng', calendar: false, folder: '', ...extra });
/** Người dùng không còn dữ liệu mẫu: một ghi chú tự tạo, chưa có thư mục. */
function userWithoutSample() { replaceState(migrate(blank())); state.settings.onboarded = true; state.notes = [own('n-mine') as any]; }
/** Điền tên vào hộp thư mục rồi bấm nút lưu (Enter đi qua onSubmit → bấm cùng nút đó, e2e kiểm). */
function submitName(name: string) { const f = $('[data-form="folder"]') as HTMLFormElement; (f.querySelector('#folder-name') as HTMLInputElement).value = name; click($('[data-action="folder-save"]')); }
/** Hộp thoại đóng có hiệu ứng 150ms: chờ nó rời DOM */
function modalGone() { vi.advanceTimersByTime(200); return modalTitle(); }
const sidebarFolders = () => $$('#sidebar [data-action="go-folder"]').map(b => b.querySelector('.od-truncate')!.textContent);

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'open' });
});
afterEach(() => { closeModal(true); vi.clearAllTimers(); vi.useRealTimers(); });

describe('dữ liệu thư mục', () => {
  it('dữ liệu mẫu có bốn thư mục của prototype; dữ liệu trống không có thư mục nào', () => {
    expect(fresh().folders.map(f => f.id)).toEqual(['san-pham', 'tuyen-dung', 'khach-hang', 'ca-nhan']);
    expect(blank().folders).toEqual([]);
    expect(fresh().notes.every(n => SAMPLE_FOLDERS.some(f => f.id === n.folder))).toBe(true);
  });

  it('tên rỗng hoặc trùng (không phân biệt hoa thường) bị từ chối, trùng chính mình khi đổi tên thì không', () => {
    expect(folderNameError('')).toBe('Nhập tên thư mục.');
    expect(folderNameError('   ')).toBe('Nhập tên thư mục.');
    expect(folderNameError('sản PHẨM')).toBe('Đã có thư mục “Sản phẩm”. Chọn tên khác.');
    expect(folderNameError('Sản phẩm', 'san-pham')).toBe('');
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
    expect(s.folders.map(f => f.name)).toEqual(['Tuyển dụng']);
    expect(JSON.parse(localStorage.getItem(STORE_KEY)!).folders).toHaveLength(1);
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
    expect($('#modal-root .modal-body')?.textContent).toContain('Thư mục mẫu không còn ghi chú nào (Sản phẩm, Tuyển dụng, Khách hàng, Cá nhân) cũng được bỏ.');
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(folders()).toEqual([]);
    expect(sidebarFolders()).toEqual([]);
    expect($('#sidebar .folder-hint')?.textContent).toBe('Gom ghi chú theo dự án, khách hàng hay chủ đề.');
    expect($('#sidebar [data-action="folder-new"]')?.textContent).toContain('Thư mục mới');
    expect(JSON.parse(mem.get(STORE_KEY)!).folders).toEqual([]);
    $('#toast-root [data-toast-undo]')!.click();
    expect(sidebarFolders()).toEqual(['Sản phẩm', 'Tuyển dụng', 'Khách hàng', 'Cá nhân']);
  });
});

describe('thanh bên: tạo, đổi tên, xoá thư mục', () => {
  beforeEach(() => { userWithoutSample(); open('#/home'); });

  it('người dùng mới: mục Thư mục trống có gợi ý và nút Thư mục mới; ghi chú mới không thuộc thư mục nào', () => {
    expect(sidebarFolders()).toEqual([]);
    expect($('#sidebar .side-section')?.textContent).toContain('Gom ghi chú theo dự án, khách hàng hay chủ đề.');
    expect($('#sidebar [data-action="folder-new"]')).not.toBeNull();
    open('#/new'); open('#/note/' + state.notes[0].id);
    expect(state.notes[0].folder).toBe('');
    expect(($('#folder-select') as HTMLSelectElement).value).toBe('');
    expect($('#folder-select')?.textContent).toContain('Không thư mục');
  });

  it('tạo thư mục: tên rỗng báo lỗi, tên hợp lệ thì có ở thanh bên với số 0 và được lưu', () => {
    click($('#sidebar [data-action="folder-new"]'));
    expect(modalTitle()).toBe('Thư mục mới');
    expect(document.activeElement?.id).toBe('folder-name');
    submitName('  ');
    expect($('[data-form="folder"] [data-field="name"]')?.classList.contains('has-error')).toBe(true);
    expect($('[data-folder-error]')?.textContent).toBe('Nhập tên thư mục.');
    expect($('#folder-name')?.getAttribute('aria-invalid')).toBe('true');
    expect(modalTitle()).toBe('Thư mục mới');
    submitName(' Dự án Sao Mai ');
    expect(modalGone()).toBeNull();
    expect(sidebarFolders()).toEqual(['Dự án Sao Mai']);
    expect($('#sidebar [data-action="go-folder"] .small')?.textContent).toBe('0');
    expect(toasts().join()).toContain('Đã tạo thư mục “Dự án Sao Mai”.');
    expect(JSON.parse(mem.get(STORE_KEY)!).folders[0].name).toBe('Dự án Sao Mai');
  });

  it('tên trùng không phân biệt hoa thường thì báo lỗi tiếng Việt, không tạo thêm', () => {
    createFolder('Khách hàng');
    click($('#sidebar [data-action="folder-new"]'));
    submitName('khách HÀNG');
    expect($('[data-folder-error]')?.textContent).toBe('Đã có thư mục “Khách hàng”. Chọn tên khác.');
    expect(folders()).toHaveLength(1);
  });

  it('menu …: Đổi tên mở hộp điền sẵn tên, lưu thì thanh bên đổi theo', () => {
    const f = createFolder('Cũ'); render();
    click($(`#sidebar [data-action="folder-menu"][data-folder="${f.id}"]`));
    expect(modalTitle()).toBe('Thư mục “Cũ”');
    click($('#modal-root [data-action="folder-rename"]'));
    expect(modalTitle()).toBe('Đổi tên thư mục');
    expect(($('#folder-name') as HTMLInputElement).value).toBe('Cũ');
    submitName('Mới');
    expect(f.name).toBe('Mới');
    expect(sidebarFolders()).toEqual(['Mới']);
    expect(toasts().join()).toContain('Đã đổi tên thư mục thành “Mới”.');
  });

  it('xoá thư mục: hộp nêu số ghi chú, focus ở Huỷ; đồng ý thì ghi chú còn nguyên và về không thư mục, đang lọc thì về Tất cả', () => {
    const f = createFolder('Dự án'); moveNote(state.notes[0], f.id);
    open('#/notes'); click($(`#sidebar [data-action="go-folder"][data-folder="${f.id}"]`));
    expect(ui.notesFolder).toBe(f.id);
    click($(`#sidebar [data-action="folder-menu"][data-folder="${f.id}"]`));
    click($('#modal-root [data-action="folder-delete"]'));
    expect(modalTitle()).toBe('Xoá thư mục?');
    expect($('#modal-root .modal-body')?.textContent).toContain('Thư mục “Dự án” có 1 ghi chú. Ghi chú không bị xoá, chỉ không còn nằm trong thư mục nào.');
    expect(document.activeElement?.textContent).toBe('Huỷ');
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(folders()).toEqual([]);
    expect(state.notes).toHaveLength(1);
    expect(state.notes[0].folder).toBe('');
    expect(ui.notesFolder).toBe('all');
    expect($('.folder-nav [data-value="all"]')?.getAttribute('aria-pressed')).toBe('true');
    expect($$('#view .note-row')).toHaveLength(1);
    expect(toasts().join()).toContain('Đã xoá thư mục “Dự án”. 1 ghi chú về không thư mục.');
    $('#toast-root [data-toast-undo]')!.click();
    expect(sidebarFolders()).toEqual(['Dự án']);
    expect(state.notes[0].folder).toBe(f.id);
  });

  it('thư mục trống thì hộp xoá nói chưa có ghi chú nào', () => {
    const f = createFolder('Trống'); render();
    click($(`#sidebar [data-action="folder-menu"][data-folder="${f.id}"]`));
    click($('#modal-root [data-action="folder-delete"]'));
    expect($('#modal-root .modal-body')?.textContent).toContain('Thư mục “Trống” chưa có ghi chú nào.');
  });
});

describe('chuyển ghi chú vào/ra thư mục', () => {
  beforeEach(() => { userWithoutSample(); });

  it('menu ghi chú có Chuyển vào thư mục…; chọn thư mục thì số đếm ở thanh bên lên 1, chọn Không thư mục thì về 0', () => {
    const f = createFolder('Khách hàng');
    open('#/note/n-mine');
    click($('[data-action="open-note-menu"]'));
    click($('#modal-root [data-action="move-note"]'));
    expect(modalTitle()).toBe('Chuyển vào thư mục');
    const picks = $$('#modal-root [data-action="note-folder-pick"]');
    expect(picks.map(b => b.dataset.folder)).toEqual(['', f.id]);
    expect(picks[0].getAttribute('aria-pressed')).toBe('true');
    click(picks[1]);
    expect(state.notes[0].folder).toBe(f.id);
    expect(modalGone()).toBeNull();
    expect($(`#sidebar [data-action="go-folder"][data-folder="${f.id}"] .small`)?.textContent).toBe('1');
    expect($('.editor-head .small')?.textContent).toContain('Khách hàng');
    expect(toasts().join()).toContain('Đã chuyển vào thư mục “Khách hàng”.');
    click($('[data-action="open-note-menu"]')); click($('#modal-root [data-action="move-note"]'));
    click($('#modal-root [data-action="note-folder-pick"][data-folder=""]'));
    expect(state.notes[0].folder).toBe('');
    expect($(`#sidebar [data-action="go-folder"][data-folder="${f.id}"] .small`)?.textContent).toBe('0');
    expect(toasts().join()).toContain('Đã bỏ ghi chú khỏi thư mục.');
  });

  it('chưa có thư mục: hộp có nút Thư mục mới, tạo xong thì ghi chú vào luôn thư mục đó', () => {
    open('#/note/n-mine');
    click($('[data-action="open-note-menu"]'));
    click($('#modal-root [data-action="move-note"]'));
    expect($('#modal-root .folder-pick-hint')?.textContent).toBe('Bạn chưa có thư mục nào.');
    click($('#modal-root [data-action="folder-new"]'));
    submitName('Dự án A');
    expect(folders()).toHaveLength(1);
    expect(state.notes[0].folder).toBe(folders()[0].id);
    expect(toasts().join()).toContain('Đã tạo thư mục “Dự án A” và chuyển ghi chú vào.');
  });

  it('ô chọn thư mục ở đầu ghi chú dùng thư mục của người dùng và có Không thư mục', () => {
    const f = createFolder('Nội bộ');
    open('#/note/n-mine');
    const sel = $('#folder-select') as HTMLSelectElement;
    expect([...sel.options].map(o => [o.value, o.textContent])).toEqual([['', 'Không thư mục'], [f.id, 'Nội bộ']]);
  });
});
