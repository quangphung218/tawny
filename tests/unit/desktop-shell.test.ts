import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { installEvents } from '../../src/events';
import { render } from '../../src/router';

/* Phía renderer của vỏ desktop: lệnh menu ứng dụng (src/desktop/app-menu.ts, #73), thả file ghi âm (src/recording/drop.ts, #75),
   thông báo xử lý xong (src/desktop/notify.ts, #76). window.tawny giả. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async () => {},
    clear: async () => { db.clear(); },
    forget: () => {},
  },
}));
// jsdom không đọc được metadata âm thanh: Audio giả báo 30 giây
class FakeAudio { duration = 30; preload = ''; onloadedmetadata: any = null; onerror: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } }
vi.stubGlobal('Audio', FakeAudio);
(Element.prototype as any).scrollIntoView ||= function () {};
if (!URL.createObjectURL) (URL as any).createObjectURL = () => 'blob:x';
if (!URL.revokeObjectURL) (URL as any).revokeObjectURL = () => {};

const { menuAction } = await import('../../src/desktop/app-menu');
const { importFiles, openedToFiles } = await import('../../src/recording/drop');
const { notifyDone, initNotify } = await import('../../src/desktop/notify');
const { whisperTranscribe } = await import('../../src/transcript/whisper');
const { templateForm } = await import('../../src/screens/templates');
const { importAudio } = await import('../../src/transcript/import');
const { MENU_ACTIONS } = await import('../../electron/app-menu');

const hash = () => location.hash;
const wav = (name = 'hop.m4a') => new File([new Uint8Array([1, 2, 3])], name, { type: name.endsWith('.txt') ? 'text/plain' : name.endsWith('.pdf') ? 'application/pdf' : 'audio/mp4' });
let shown: { noteId: string; title: string; body: string }[] = [];
let openCb: ((id: string) => void) | null = null;

let installed = false;
beforeEach(() => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  if (!installed) { installEvents(); installed = true; }
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  shown = []; openCb = null;
  (window as any).tawny = { platform: 'darwin', notify: { show: async (n: any) => { shown.push(n); return true; }, onOpen: (cb: any) => { openCb = cb; } } };
  history.replaceState(null, '', '#/home'); render();
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('menu ứng dụng → renderer (#73)', () => {
  it('Ghi chú mới, Cài đặt, Đi tới, Phím tắt', () => {
    menuAction('new-note'); expect(hash()).toBe('#/new');
    menuAction('settings'); expect(hash()).toBe('#/settings');
    for (const [a, r] of [['go-home', 'home'], ['go-notes', 'notes'], ['go-tasks', 'tasks'], ['go-ai', 'settings#ai']] as const) { menuAction(a); expect(hash()).toBe('#/' + r); }
    menuAction('shortcuts'); expect(modalTitle()).toBe('Keyboard shortcuts');
  });
  it('Xem › Đổi giao diện sáng/tối (#189: nút ở chân thanh bên đã bỏ)', () => {
    state.settings.theme = 'light';
    menuAction('toggle-theme'); expect(state.settings.theme).toBe('dark');
    menuAction('toggle-theme'); expect(state.settings.theme).toBe('light');
  });
  it('⌘K từ menu mở bảng lệnh qua cùng bộ phím tắt của trang; lần nữa thì đóng', () => {
    menuAction('palette'); expect(document.querySelector('#palette-root')!.firstElementChild).not.toBeNull();
    menuAction('palette'); expect(document.querySelector('#palette-root')!.firstElementChild).toBeNull();
  });
  it('Tìm: ở màn Ghi chú thì focus ô tìm; màn khác mở bảng lệnh', () => {
    history.replaceState(null, '', '#/notes'); render();
    menuAction('find'); expect(document.activeElement?.id).toBe('notes-search');
    history.replaceState(null, '', '#/tasks'); render();
    menuAction('find'); expect(document.activeElement?.id).toBe('palette-input');
  });
  it('Tìm ở màn ghi chú có lời thoại: mở thanh tìm và thay của lời thoại (#153)', () => {
    const n = state.notes.find(x => x.transcript.length)!;
    history.replaceState(null, '', '#/note/' + n.id); render();
    menuAction('find'); expect(document.activeElement?.id).toBe('t-find-q');
  });
  it('Xuất ghi chú khi chưa mở ghi chú: nhắc mở ghi chú, không tải gì', () => {
    menuAction('export-md');
    expect(toasts().join()).toContain('Open a note first.');
  });
  it('chưa qua làm quen: không làm gì ngoài nhắc', () => {
    state.settings.onboarded = false;
    menuAction('new-note');
    expect(hash()).toBe('#/home');
  });
});

describe('menu theo luật chặn của phím tắt (vòng sửa 1)', () => {
  it('hộp Tạo mẫu đang có chữ: mọi lệnh menu không đóng hộp, chữ còn nguyên, chỉ nhắc đóng hộp', () => {
    history.replaceState(null, '', '#/settings#templates'); render();
    templateForm(null);
    (document.getElementById('tpl-name') as HTMLInputElement).value = 'Mẫu đang gõ';
    for (const a of MENU_ACTIONS) {
      menuAction(a);
      expect(modalTitle(), a).not.toBeNull();
      expect((document.getElementById('tpl-name') as HTMLInputElement | null)?.value, a).toBe('Mẫu đang gõ');
      expect(hash(), a).toBe('#/settings#templates');
    }
    expect(toasts().join()).toContain('Close the open dialog first.');
  });
  it('bảng lệnh đang mở: chỉ ⌘K (đóng bảng) chạy, lệnh khác không chuyển màn', () => {
    menuAction('palette');
    menuAction('go-notes'); expect(hash()).toBe('#/home');
    expect(document.querySelector('#palette-root')!.firstElementChild).not.toBeNull();
    menuAction('palette'); expect(document.querySelector('#palette-root')!.firstElementChild).toBeNull();
    menuAction('go-notes'); expect(hash()).toBe('#/notes');
  });
});

describe('nhập file theo luật chặn của nút Tải file lên (vòng sửa 1)', () => {
  const recording = () => {
    const n: any = blankNote('Đang họp'); state.notes.unshift(n);
    Object.assign(n, { tsource: 'whisper-pending', transcript: [], marks: [[10, 'Ý 1'], [20, 'Ý 2']] });
    Object.assign(rec, { active: true, paused: false, noteId: n.id, seconds: 30, mode: 'real' });
    history.replaceState(null, '', '#/note/' + n.id);
    return n;
  };
  it('thả file vào ghi chú đang ghi: từ chối, giữ mốc, không lưu file, báo dừng ghi trước', async () => {
    const n = recording();
    await importFiles([wav('khac.m4a')], n.id);
    expect(n.marks).toHaveLength(2);
    expect(n.audio).toBeUndefined();
    expect(db.size).toBe(0);
    expect(toasts().join()).toContain('Stop recording before attaching a file to this note.');
  });
  it('đang ghi ghi chú khác mà thả vào trình soạn của ghi chú này: cũng từ chối (nút trong trình soạn ẩn khi đang ghi)', async () => {
    recording();
    const other: any = blankNote('Ghi chú khác'); state.notes.push(other);
    history.replaceState(null, '', '#/note/' + other.id);
    await importFiles([wav('khac.m4a')], other.id);
    expect(other.audio).toBeUndefined();
    expect(db.size).toBe(0);
    expect(toasts().join()).toContain('Stop recording before attaching a file to this note.');
  });
  it('importAudio nhắm vào ghi chú đang ghi (file chọn trước lúc bắt đầu ghi): cũng từ chối', async () => {
    const n = recording();
    expect(await importAudio(wav('khac.m4a'), { target: n.id })).toBeNull();
    expect(n.marks).toHaveLength(2);
    expect(db.size).toBe(0);
  });
  it('đang ghi mà thả ở màn khác (Dock, Trang chủ): vẫn tạo ghi chú mới như nút ở màn Ghi âm', async () => {
    const n = recording(); history.replaceState(null, '', '#/home');
    const before = state.notes.length;
    await importFiles([wav('khac.m4a')]);
    expect(state.notes).toHaveLength(before + 1);
    expect(n.marks).toHaveLength(2);
  });
  it('đang mở hộp thoại: thả file hay file từ Dock không mở hộp chồng lên, không tạo ghi chú', async () => {
    history.replaceState(null, '', '#/templates'); render();
    templateForm(null);
    (document.getElementById('tpl-name') as HTMLInputElement).value = 'Mẫu đang gõ';
    const before = state.notes.length;
    await importFiles([wav('a.m4a')]);
    expect(state.notes).toHaveLength(before);
    expect((document.getElementById('tpl-name') as HTMLInputElement).value).toBe('Mẫu đang gõ');
  });
});

describe('thả file ghi âm (#75)', () => {
  it('một file .m4a ở Trang chủ: ghi chú mới có file đó, mở ghi chú', async () => {
    const before = state.notes.length;
    await importFiles([wav('Họp tuần.m4a')]);
    expect(state.notes).toHaveLength(before + 1);
    const n: any = state.notes[0];
    expect(n.title).toBe('Họp tuần');
    expect(n.audio).toMatchObject({ name: 'Họp tuần.m4a', imported: true });
    expect(hash()).toBe('#/note/' + n.id);
  });
  it('file không phải âm thanh: báo rõ, không tạo ghi chú', async () => {
    const before = state.notes.length;
    await importFiles([wav('ghi-chu.pdf')]);
    expect(state.notes).toHaveLength(before);
    expect(toasts().join()).toContain('Tawny can’t import this file');
  });
  it('trong ghi chú đang có lời thoại: hỏi ghi đè, đồng ý thì gắn file vào đúng ghi chú đó', async () => {
    const n: any = state.notes.find(x => x.transcript.length)!;
    history.replaceState(null, '', '#/note/' + n.id); render();
    const before = state.notes.length;
    await importFiles([wav('moi.wav')], n.id);
    expect(modalTitle()).toBe('Replace with the uploaded file?');
    (document.querySelector('#modal-root .btn-primary, #modal-root [data-action="confirm-ok"]') as HTMLElement).click();
    await vi.waitFor(() => expect(n.audio?.name).toBe('moi.wav'));
    expect(state.notes).toHaveLength(before);
  });
  it('nhiều file: mỗi file một ghi chú, bỏ qua file lạ và báo số file đã bỏ', async () => {
    const before = state.notes.length;
    await importFiles([wav('a.m4a'), wav('b.mp3'), wav('c.pdf')]);
    expect(state.notes).toHaveLength(before + 2);
    expect(toasts().join()).toContain('Skipped 1 file Tawny can’t import');
    expect(toasts().join()).toContain('Imported 2 files, one note each.');
  });
  /** File không có quyền đọc, đã bị xoá hay ổ đã ngắt: trình duyệt chỉ báo khi đọc byte */
  const locked = (name: string) => { const f = new File([new Uint8Array(64)], name, { type: 'audio/mp4' }); const deny = async () => { throw new DOMException('denied', 'NotReadableError'); }; Object.assign(f, { arrayBuffer: deny, slice: () => ({ arrayBuffer: deny }) }); return f; };
  it.each(['a.m4a', 'a.mp4'])('file không đọc được (%s): báo tên file, không tạo ghi chú', async name => {
    const before = state.notes.length; await importFiles([locked(name)]);
    expect(state.notes).toHaveLength(before); expect(toasts().join()).toContain(name);
  });
  it('ba file, file giữa không đọc được: vẫn nhập hai file kia và báo file lỗi', async () => {
    const before = state.notes.length; await importFiles([wav('a.m4a'), locked('b.m4a'), wav('c.m4a')]);
    expect(state.notes.slice(0, state.notes.length - before).map(n => n.title).sort()).toEqual(['a', 'c']); expect(toasts().join()).toContain('b.m4a');
  });
  it('nhiều file, đang gõ ở chỗ khác lúc đọc xong và whisper lỗi: không đổi màn, không mở hộp', async () => {
    const net = globalThis.fetch; aiCfg().stt.provider = 'local-stt'; vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    const box = document.body.appendChild(document.createElement('textarea')); const at = hash();
    try {
      const run = importFiles([wav('a.m4a'), wav('b.m4a')]); box.focus(); box.dispatchEvent(new InputEvent('input', { bubbles: true })); await run;
      expect(hash()).toBe(at); expect(modalTitle()).toBeFalsy(); expect(document.activeElement).toBe(box); expect(toasts().join()).toContain('Imported 2 files');
    } finally { box.remove(); vi.stubGlobal('fetch', net); }
  });
  it('file từ Finder/Dock: có byte thì thành File; quá lớn thì báo, không phải âm thanh thì đi đường báo lỗi chung', () => {
    const files = openedToFiles([{ name: 'a.m4a', size: 3, data: new Uint8Array([1, 2, 3]) }, { name: 'b.pdf', size: 10 }, { name: 'c.wav', size: 600 * 1024 * 1024 }]);
    expect(files.map(f => [f.name, f.type, f.size])).toEqual([['a.m4a', 'audio/mp4', 3], ['b.pdf', '', 0]]);
    expect(toasts().join()).toContain('larger than 500 MB');
  });
});

describe('thông báo xử lý xong (#76)', () => {
  it('whisper chạy nền lỗi: một thông báo "Couldn’t create the transcript" kèm tên ghi chú; hộp lỗi có Thử lại', async () => {
    aiCfg().stt.provider = 'local-stt';
    const n: any = blankNote('Họp khách hàng'); state.notes.unshift(n);
    n.audio = { id: 'a-missing', mime: 'audio/wav', size: 1, duration: 3, createdAt: 1 };
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(shown).toEqual([{ noteId: n.id, title: 'Couldn’t create the transcript', body: 'Họp khách hàng' }]);
    expect(document.querySelector('#modal-root [data-action="whisper-run"]')).not.toBeNull();
  });
  it('chạy không nền (bấm tay, hộp tiến trình) cũng gửi (#173): tiến trình chính chỉ hiện khi cửa sổ ẩn, thu nhỏ hay không focus', async () => {
    aiCfg().stt.provider = 'local-stt';
    const n: any = blankNote('Họp'); state.notes.unshift(n);
    n.audio = { id: 'a-missing', mime: 'audio/wav', size: 1, duration: 3, createdAt: 1 };
    await whisperTranscribe(n.id, { confirmed: true });
    expect(shown).toEqual([{ noteId: n.id, title: 'Couldn’t create the transcript', body: 'Họp' }]);
  });
  it('tắt ở Cài đặt thì không báo; bản web không có cầu nối thì không lỗi', () => {
    const n: any = state.notes[0];
    state.settings.notifyDone = false; notifyDone(n, 'summary'); expect(shown).toEqual([]);
    state.settings.notifyDone = true; notifyDone(n, 'summary'); expect(shown).toHaveLength(1);
    delete (window as any).tawny; expect(() => notifyDone(n, 'summary')).not.toThrow();
  });
  it('bấm thông báo tóm tắt xong: mở ghi chú ở tab Bản tóm tắt', () => {
    initNotify();
    const n: any = state.notes[0]; ui.noteTab = 'mine';
    notifyDone(n, 'summary');
    openCb!(n.id);
    expect(hash()).toBe('#/note/' + n.id);
    expect(ui.noteTab).toBe('enhanced');
  });
});
