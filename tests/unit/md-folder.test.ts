import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as yaml from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MdFolder } from '../../electron/md-folder-core';
import { replaceState, state } from '../../src/core/state';
import { makeBackup, readBackup, restoreBackup } from '../../src/data/backup';
import { migrate } from '../../src/data/migrate';
import { blankNote } from '../../src/data/query';
import { save } from '../../src/data/save';
import { blank, fresh, storeIssue } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { onClick, wipeAll } from '../../src/events/click';
import { cancelMdSync, cloudFolder, frontMatter, mdStatus, noteFileContent, pickMdFolder, syncMdFolder, scheduleMdSync, SYNC_DELAY_MS, turnOffMdFolder } from '../../src/export/md-folder';
import { MediaDB } from '../../src/data/media-db';
import { closeModal } from '../../src/overlays/modal';
import { overlayState } from '../../src/overlays/focus';
import { render } from '../../src/router';

/* Bản Markdown trong thư mục (#165), phía renderer: front matter, khi nào đồng bộ, không đồng bộ dữ liệu dự phòng, Cài đặt,
   Xoá toàn bộ, khôi phục. window.tawny.mdFolder giả gọi thẳng MdFolder (electron/md-folder-core.ts) trên thư mục tạm thật. */

vi.mock('../../src/data/media-db', () => ({ MediaDB: { get: async () => undefined, put: async () => {}, del: async () => {}, clear: async () => {}, forget: () => {}, all: async () => [], keys: async () => [] } }));

let tmp = '', dir = '', core: MdFolder;
const api = {
  pick: vi.fn(async () => ({ dir: core.pick(dir) })),
  state: vi.fn(async () => core.state()),
  sync: vi.fn(async (d: string, notes: any[], allowTrash?: boolean) => core.sync(d, JSON.parse(JSON.stringify(notes)), allowTrash === true)),
  wipe: vi.fn(async (del: boolean) => core.wipe(del)),
  stop: vi.fn(async () => { core.stop(); return null; }),
};
const files = () => readdirSync(dir).filter(n => n.endsWith('.md')).sort();
/** Chờ mọi lần gọi sync tới tiến trình chính (giả) xong: sync chạy async từ #216, file đã đổi tên nhưng lần gửi nội dung có thể chưa xong */
const settled = () => Promise.all(api.sync.mock.results.map(r => r.value));
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
/** Ghi chú của người dùng (không phải ghi chú mẫu) */
const own = (title: string, extra: Partial<Note> = {}): Note => ({ ...(blankNote(title) as Note), ...extra });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-mdr-')));
  dir = path.join(tmp, 'Obsidian'); mkdirSync(dir);
  core = new MdFolder(path.join(tmp, 'ud', 'md-folder.json'));
  (window as any).tawny = { platform: 'darwin', mdFolder: api };
  replaceState(migrate(blank())); state.settings.onboarded = true;
  storeIssue.kind = ''; mdStatus.kind = '';
  Object.values(api).forEach(f => f.mockClear());
});
afterEach(() => { cancelMdSync(); closeModal(); delete (window as any).tawny; rmSync(tmp, { recursive: true, force: true }); vi.clearAllTimers(); vi.useRealTimers(); });

async function turnOn() {
  history.replaceState(null, '', '#/settings'); render();
  click(document.querySelector('[data-action="md-folder-pick"]'));
  await vi.waitFor(() => expect(state.settings.mdFolder).toEqual({ dir }));
  await syncMdFolder();
}

describe('front matter và nội dung', () => {
  it('YAML đọc được: tawny_id, ngày, giờ, người dự, nhãn, thư mục, nguồn; có dòng báo sửa ở đây bị ghi đè', () => {
    state.folders.push({ id: 'f1', name: 'Sản phẩm: "Q1"', color: '#fff' });
    const n = own('Họp: "kế hoạch" #1', { start: '09:30', tags: ['1:1', 'kế hoạch'], folder: 'f1', attendees: ['me', 'Lena'], calendar: true });
    const text = noteFileContent(n, {});
    const m = /^---\n([\s\S]*?)\n---\n/.exec(text)!;
    expect(yaml.load(m[1], { schema: yaml.YAML11_SCHEMA })).toEqual({ tawny_id: n.id, title: 'Họp: "kế hoạch" #1', date: n.date, start: '09:30', attendees: [state.settings.name, 'Lena'], tags: ['1:1', 'kế hoạch'], folder: 'Sản phẩm: "Q1"', source: 'calendar' });
    expect(text).toContain('<!-- Tawny keeps this file up to date from the app. Edits made here are overwritten');
    expect(text).toContain('# Họp: "kế hoạch" #1');
    expect(frontMatter(own('x'))).not.toContain('folder:');
  });

  it('thư mục trong iCloud Drive, Dropbox…: nhận ra để cảnh báo', () => {
    expect(cloudFolder('/Users/a/Library/Mobile Documents/iCloud~md~obsidian/Documents/Vault')).toBe(true);
    expect(cloudFolder('/Users/a/Library/CloudStorage/Dropbox/Notes')).toBe(true);
    expect(cloudFolder('/Users/a/Dropbox/Notes')).toBe(true);
    expect(cloudFolder('/Users/a/Documents/Vault')).toBe(false);
  });
});

describe('đồng bộ', () => {
  it('bật ở Cài đặt › Dữ liệu: ghi mọi ghi chú của người dùng, bỏ ghi chú mẫu; hàng Cài đặt hiện thư mục', async () => {
    replaceState(migrate(fresh())); state.settings.onboarded = true;
    const n = own('Họp tuần'); state.notes.unshift(n);
    await turnOn();
    expect(files()).toEqual([`${n.date} Họp tuần.md`]);
    render();
    expect(document.querySelector('[data-md-folder]')?.textContent).toContain(dir);
  });

  it('lưu xong thì hẹn đồng bộ sau 5 giây; sửa, đổi tên, xoá ghi chú đều theo kịp', async () => {
    const a = own('A'), b = own('B'); state.notes.unshift(a, b);
    await turnOn();
    const { onSaved } = await import('../../src/data/save');
    onSaved(() => scheduleMdSync());
    expect(SYNC_DELAY_MS).toBe(5000); // docs/user-guide.md hứa khoảng 5 giây; e2e chạy đồng hồ giả nên không kiểm được
    a.title = 'A mới'; save();
    expect(files()).toEqual([`${a.date} A.md`, `${b.date} B.md`]);
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS);
    await vi.waitFor(() => expect(files()).toEqual([`${a.date} A mới.md`, `${b.date} B.md`]));
    await settled();
    state.notes = state.notes.filter(x => x.id !== b.id); save();
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS);
    await vi.waitFor(() => expect(files()).toEqual([`${a.date} A mới.md`]));
    expect(readdirSync(path.join(dir, '.trash'))).toEqual([`${b.date} B.md`]);
  });

  it('chỉ gửi nội dung của ghi chú cần ghi (lần đầu chỉ có hash)', async () => {
    const a = own('A'), b = own('B'); state.notes.unshift(a, b);
    await turnOn();
    api.sync.mockClear();
    a.raw = 'sửa'; await syncMdFolder();
    expect(api.sync).toHaveBeenCalledTimes(2);
    expect(api.sync.mock.calls[0][1].every((x: any) => x.content === undefined)).toBe(true);
    expect(api.sync.mock.calls[1][1].filter((x: any) => x.content !== undefined).map((x: any) => x.id)).toEqual([a.id]);
  });

  it('kho có sự cố (dữ liệu hỏng mở bằng dữ liệu mẫu): không đồng bộ, file của người dùng giữ nguyên', async () => {
    const a = own('A'), b = own('B'), c = own('C'); state.notes.unshift(a, b, c);
    await turnOn();
    expect(files()).toHaveLength(3);
    // Như load() khi tawny-v1 hỏng: dữ liệu mẫu, storeIssue 'backup'; thư mục Markdown vẫn bật ở tiến trình chính
    replaceState(migrate(fresh())); state.settings.mdFolder = { dir }; storeIssue.kind = 'backup';
    api.sync.mockClear();
    await syncMdFolder();
    expect(api.sync).not.toHaveBeenCalled();
    expect(files()).toHaveLength(3);
    expect(existsSync(path.join(dir, '.trash'))).toBe(false);
  });

  it('nhiều ghi chú biến mất cùng lúc (khôi phục bản cũ): hỏi trước khi chuyển vào .trash; Giữ thì không chuyển', async () => {
    const list = ['A', 'B', 'C', 'D'].map(x => own(x)); state.notes.unshift(...list);
    await turnOn();
    state.notes = [own('E')];
    await syncMdFolder();
    expect(document.querySelector('#modal-title')?.textContent).toBe('Move Markdown copies to .trash?');
    closeModal();
    expect(files()).toHaveLength(5);
    // Đã chọn giữ: không hỏi lại trong phiên này, file vẫn giữ
    await syncMdFolder();
    expect(overlayState().modal).toBe(false);
    expect(files()).toHaveLength(5);
  });

  it('đồng ý chuyển vào .trash thì chuyển', async () => {
    const list = ['A', 'B', 'C'].map(x => own(x)); state.notes.unshift(...list);
    await turnOn();
    state.notes = [];
    await syncMdFolder();
    (document.querySelector('#modal-root [data-action="confirm-ok"]') as HTMLElement).click();
    await vi.waitFor(() => expect(files()).toEqual([]));
    expect(readdirSync(path.join(dir, '.trash'))).toHaveLength(3);
  });

  it('thư mục không còn: báo một lần, Cài đặt hiện "chọn lại"', async () => {
    state.notes.unshift(own('A'));
    await turnOn();
    rmSync(dir, { recursive: true });
    await syncMdFolder(); await syncMdFolder();
    expect(toasts().filter(x => x.includes('Can’t find the Markdown folder'))).toHaveLength(1);
    expect(mdStatus.kind).toBe('missing');
    history.replaceState(null, '', '#/settings'); render();
    expect(document.querySelector('[data-md-folder]')?.textContent).toContain('Folder not found');
  });

  it('tắt: không ghi nữa, file đã có giữ nguyên; bật lại không sinh bản trùng', async () => {
    const a = own('A'); state.notes.unshift(a);
    await turnOn();
    click(document.querySelector('[data-action="md-folder-off"]'));
    expect(state.settings.mdFolder).toBeUndefined();
    a.raw = 'sửa khi tắt'; save(); await syncMdFolder();
    expect(readFileSync(path.join(dir, files()[0]), 'utf8')).not.toContain('sửa khi tắt');
    await turnOn();
    expect(files()).toEqual([`${a.date} A.md`]);
    expect(readFileSync(path.join(dir, files()[0]), 'utf8')).toContain('sửa khi tắt');
  });

  it('bản web (không có cầu nối): không có hàng Cài đặt, không gọi gì', async () => {
    delete (window as any).tawny;
    history.replaceState(null, '', '#/settings'); render();
    expect(document.querySelector('[data-action="md-folder-pick"]')).toBeNull();
    state.settings.mdFolder = { dir }; await syncMdFolder();
    expect(api.sync).not.toHaveBeenCalled();
  });
});

/** Promise mở bằng tay */
function deferred<T = void>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

describe('#216: tắt hay đổi thư mục trong lúc lần ghi đầu đang chạy', () => {
  const start = () => { state.settings.mdFolder = { dir }; core.pick(dir); };
  const errorToasts = () => toasts().filter(x => /Markdown/.test(x) && !x.startsWith('Stopped writing') && !x.startsWith('Keeping a Markdown copy'));

  it('tắt khi lần gọi đầu đang chờ tiến trình chính: không gửi lần hai, không ghi file, không báo lỗi; tiến trình chính được báo dừng', async () => {
    state.notes.unshift(own('A'), own('B')); start();
    const gate = deferred();
    api.sync.mockImplementationOnce(async (d: string, notes: any[], allowTrash?: boolean) => { await gate.promise; return core.sync(d, JSON.parse(JSON.stringify(notes)), allowTrash === true); });
    const p = syncMdFolder();
    await vi.waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
    turnOffMdFolder();
    expect(api.stop).toHaveBeenCalledTimes(1);
    gate.resolve(); await p;
    expect(api.sync).toHaveBeenCalledTimes(1);
    expect(files()).toEqual([]);
    expect(errorToasts()).toEqual([]);
    expect(mdStatus.kind).toBe('');
  });

  it('tắt khi đang đọc ảnh cho lần gọi thứ hai: không gửi lần hai, không ghi file', async () => {
    const n = own('Có ảnh', { raw: 'xem ![ảnh](media:img1)' }); state.notes.unshift(n); start();
    const gate = deferred<ArrayBuffer>();
    const blob = { arrayBuffer: () => gate.promise };
    const get = MediaDB.get;
    (MediaDB as any).get = async (id: string) => (id === 'img1' ? { id, mime: 'image/png', blob } : undefined);
    try {
      const p = syncMdFolder();
      await vi.waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
      await api.sync.mock.results[0].value;
      turnOffMdFolder();
      gate.resolve(new Uint8Array([1, 2, 3]).buffer); await p;
    } finally { (MediaDB as any).get = get; }
    expect(api.sync).toHaveBeenCalledTimes(1);
    expect(files()).toEqual([]);
    expect(errorToasts()).toEqual([]);
  });

  it('tắt khi lần gọi thứ hai đang chờ (tiến trình chính dừng, trả not-picked): không báo lỗi, Cài đặt không hiện lỗi', async () => {
    state.notes.unshift(own('A')); start();
    const gate = deferred();
    api.sync.mockImplementationOnce(async (d: string, notes: any[]) => core.sync(d, JSON.parse(JSON.stringify(notes))))
      .mockImplementationOnce(async (d: string, notes: any[]) => { await gate.promise; return core.sync(d, JSON.parse(JSON.stringify(notes))); });
    const p = syncMdFolder();
    await vi.waitFor(() => expect(api.sync).toHaveBeenCalledTimes(2));
    turnOffMdFolder();
    gate.resolve(); await p;
    expect(await api.sync.mock.results[1].value).toEqual({ ok: false, kind: 'not-picked' });
    expect(files()).toEqual([]);
    expect(errorToasts()).toEqual([]);
    expect(mdStatus.kind).toBe('');
  });

  it('lần gọi lỗi (IPC hỏng) sau khi đã tắt: không báo lỗi', async () => {
    state.notes.unshift(own('A')); start();
    const gate = deferred();
    api.sync.mockImplementationOnce(async () => { await gate.promise; throw new Error('IPC'); });
    const p = syncMdFolder();
    await vi.waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
    turnOffMdFolder();
    gate.resolve(); await p;
    expect(errorToasts()).toEqual([]);
    expect(mdStatus.kind).toBe('');
  });

  it('tắt rồi bật lại đúng thư mục cũ khi lần gọi đầu đang chờ: không báo lỗi "chọn lại thư mục"', async () => {
    state.notes.unshift(own('A')); start();
    const gate = deferred();
    // Như IPC thật: tiến trình chính nhận lệnh ngay, renderer chờ kết quả
    api.sync.mockImplementationOnce(async (d: string, notes: any[]) => { const r = core.sync(d, JSON.parse(JSON.stringify(notes))); await gate.promise; return r; });
    const p = syncMdFolder();
    await vi.waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
    turnOffMdFolder();
    const picked = pickMdFolder();
    await vi.waitFor(() => expect(state.settings.mdFolder).toEqual({ dir }));
    gate.resolve(); await p; await picked;
    expect(await api.sync.mock.results[0].value).toEqual({ ok: false, kind: 'not-picked' });
    expect(errorToasts()).toEqual([]);
    expect(mdStatus.kind).toBe('');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS);
    await vi.waitFor(() => expect(files()).toEqual([`${state.notes[0].date} A.md`]));
    await settled();
  });

  it('chọn thư mục khác khi lần ghi đầu đang chạy: thư mục cũ không có file, thư mục mới cuối cùng đủ file, không báo lỗi', async () => {
    const a = own('A'), b = own('B'); state.notes.unshift(a, b); start();
    const d2 = path.join(tmp, 'Vault2'); mkdirSync(d2);
    const gate = deferred();
    api.sync.mockImplementationOnce(async (d: string, notes: any[], allowTrash?: boolean) => { await gate.promise; return core.sync(d, JSON.parse(JSON.stringify(notes)), allowTrash === true); });
    const p = syncMdFolder();
    await vi.waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
    api.pick.mockImplementationOnce(async () => ({ dir: core.pick(d2) }));
    const picked = pickMdFolder();
    await vi.waitFor(() => expect(state.settings.mdFolder).toEqual({ dir: d2 }));
    gate.resolve(); await p; await picked;
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS);
    await vi.waitFor(() => expect(readdirSync(d2).filter(x => x.endsWith('.md')).sort()).toEqual([`${a.date} A.md`, `${b.date} B.md`]));
    await settled();
    expect(files()).toEqual([]);
    expect(errorToasts()).toEqual([]);
  });
});

describe('Xoá toàn bộ dữ liệu, khôi phục', () => {
  it('hộp Xoá toàn bộ có ô "Xoá cả bản Markdown"; chọn thì xoá file app đã ghi, không chọn thì giữ; chỉ mục luôn bị bỏ', async () => {
    (window as any).tawny.wipe = vi.fn(async () => true);
    state.notes.unshift(own('A'));
    await turnOn();
    history.replaceState(null, '', '#/settings'); render();
    click(document.querySelector('[data-action="wipe-all"]'));
    const box = document.querySelector<HTMLInputElement>('#wipe-md-files');
    expect(box).not.toBeNull(); expect(box!.checked).toBe(false);
    expect(document.querySelector('#modal-root')?.textContent).toContain(dir);
    box!.checked = true;
    (document.querySelector('#modal-root [data-action="confirm-ok"]') as HTMLElement).click();
    await vi.waitFor(() => expect(api.wipe).toHaveBeenCalledWith(true));
    await vi.waitFor(() => expect(files()).toEqual([]));
    expect(core.state()).toBeNull();
    expect(state.settings.mdFolder).toBeUndefined();
  });

  it('không chọn: file giữ nguyên; lần đồng bộ đang hẹn bị huỷ', async () => {
    (window as any).tawny.wipe = vi.fn(async () => true);
    const a = own('A'); state.notes.unshift(a);
    await turnOn();
    a.raw = 'chưa ghi'; scheduleMdSync();
    await wipeAll({ mdFiles: false });
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS * 2);
    expect(files()).toEqual([`${a.date} A.md`]);
    expect(readFileSync(path.join(dir, files()[0]), 'utf8')).not.toContain('chưa ghi');
    expect(api.wipe).toHaveBeenCalledWith(false);
  });

  it('khôi phục bản sao lưu: giữ thư mục Markdown của máy này, không lấy từ file', async () => {
    state.settings.mdFolder = { dir: '/Users/khac/Vault' };
    const text = makeBackup();
    state.settings.mdFolder = { dir };
    const r = readBackup(text); expect(r.ok).toBe(true);
    restoreBackup((r as any).data);
    expect(state.settings.mdFolder).toEqual({ dir });
    delete state.settings.mdFolder;
    restoreBackup((r as any).data);
    expect(state.settings.mdFolder).toBeUndefined();
  });
});
