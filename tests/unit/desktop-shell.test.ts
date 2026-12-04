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

const hash = () => location.hash;
const wav = (name = 'hop.m4a') => new File([new Uint8Array([1, 2, 3])], name, { type: name.endsWith('.txt') ? 'text/plain' : 'audio/mp4' });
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
    for (const [a, r] of [['go-home', 'home'], ['go-notes', 'notes'], ['go-recordings', 'recordings'], ['go-tasks', 'tasks'], ['go-ai', 'ai']] as const) { menuAction(a); expect(hash()).toBe('#/' + r); }
    menuAction('shortcuts'); expect(modalTitle()).toBe('Keyboard shortcuts');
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
    await importFiles([wav('ghi-chu.txt')]);
    expect(state.notes).toHaveLength(before);
    expect(toasts().join()).toContain('This isn’t an audio file');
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
    await importFiles([wav('a.m4a'), wav('b.mp3'), wav('c.txt')]);
    expect(state.notes).toHaveLength(before + 2);
    expect(toasts().join()).toContain('Skipped 1 file that isn’t audio');
    expect(toasts().join()).toContain('Imported 2 files, one note each.');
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
  it('chạy không nền (hộp tiến trình đang mở trước mặt): không báo', async () => {
    aiCfg().stt.provider = 'local-stt';
    const n: any = blankNote('Họp'); state.notes.unshift(n);
    n.audio = { id: 'a-missing', mime: 'audio/wav', size: 1, duration: 3, createdAt: 1 };
    await whisperTranscribe(n.id, { confirmed: true });
    expect(shown).toEqual([]);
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
