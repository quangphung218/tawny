import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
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
import { cancelMdSync, cloudFolder, frontMatter, mdStatus, noteFileContent, syncMdFolder, scheduleMdSync, SYNC_DELAY_MS } from '../../src/export/md-folder';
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
};
const files = () => readdirSync(dir).filter(n => n.endsWith('.md')).sort();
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
    expect(yaml.load(m[1])).toEqual({ tawny_id: n.id, title: 'Họp: "kế hoạch" #1', date: n.date, start: '09:30', attendees: [state.settings.name, 'Lena'], tags: ['1:1', 'kế hoạch'], folder: 'Sản phẩm: "Q1"', source: 'calendar' });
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
    a.title = 'A mới'; save();
    expect(files()).toEqual([`${a.date} A.md`, `${b.date} B.md`]);
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS);
    await vi.waitFor(() => expect(files()).toEqual([`${a.date} A mới.md`, `${b.date} B.md`]));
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
