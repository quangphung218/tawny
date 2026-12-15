import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { makeBackup, readBackup, restoreBackup, restoreMedia } from '../../src/data/backup';
import { MediaDB } from '../../src/data/media-db';
import { noteWritten, stopNoteFiles, useNoteFiles } from '../../src/data/notes-store';
import { blankNote } from '../../src/data/query';
import { flushSave, save, saved, saveResult, saveSoon } from '../../src/data/save';
import { fresh, STORE_KEY } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { removeShots } from '../../src/media/store';

/* Dữ liệu nguồn (file ghi âm, ảnh) chỉ bị xoá khi thay đổi của ghi chú đã nằm trên đĩa. Mọi chỗ cùng chờ một lô nhận cùng kết quả;
   kho localStorage đầy cũng là chưa lưu. */
const audio = new Set<string>(); const images = new Set<string>();
let full = false;                       // localStorage đầy
let disk: boolean[] = []; let writes: any[] = [];   // kết quả các lô sắp tới (hết thì true), các lô đã gửi
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); };
const onFiles = () => useNoteFiles(JSON.parse(JSON.stringify(state.notes)));
function add(title: string): any {
  const n: any = blankNote(title); n.audio = { id: `a-${n.id}`, mime: 'audio/webm', size: 1, duration: 1, createdAt: 1 }; n.shots = [{ id: `m-${n.id}`, t: 1 }];
  audio.add(n.audio.id); images.add(n.shots[0].id); state.notes.unshift(n); return n;
}
function deleteNote(id: string) {
  const b = document.createElement('button'); Object.assign(b.dataset, { action: 'delete-note', note: id }); document.body.append(b);
  onClick({ target: b, preventDefault() {} }); b.remove();
  document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click();
}

beforeEach(() => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(),
    setItem: (k: string, v: string) => { if (full && k === STORE_KEY) throw new DOMException('full', 'QuotaExceededError'); mem.set(k, String(v)); },
    get length() { return mem.size; }, key: (i: number) => [...mem.keys()][i] ?? null,
  });
  full = false; disk = []; writes = []; audio.clear(); images.clear(); mem.clear(); mountApp();
  vi.spyOn(AudioDB, 'del').mockImplementation(async (id: string) => { audio.delete(id); });
  vi.spyOn(MediaDB, 'del').mockImplementation(async (id: string) => { images.delete(id); });
  vi.spyOn(MediaDB, 'all').mockImplementation(async () => [...images].map(id => ({ id })) as any);
  (window as any).tawny = { platform: 'darwin', notes: { write: async (b: any) => { writes.push(b); return disk.shift() ?? true; }, writeSync: () => true } };
  replaceState(fresh()); state.settings.onboarded = true; save();
});
afterEach(async () => { full = false; disk = []; save(); await tick(); stopNoteFiles(); delete (window as any).tawny; vi.restoreAllMocks(); });

describe('kho file: lô hỏng', () => {
  it('hai chỗ cùng chờ một lô hỏng: cả hai nhận false, đọc lại vẫn false; ghi lại được thì cả hai true', async () => {
    const n = add('A'); onFiles(); n.raw = 'mới'; disk = [false]; save();
    expect(await Promise.all([saved(), saved(), noteWritten(n.id)])).toEqual([false, false, false]);
    expect(await saved()).toBe(false);
    save();
    expect(await Promise.all([saved(), saved(), noteWritten(n.id)])).toEqual([true, true, true]);
  });
  it('lô hỏng rồi lô gửi trước đó của ghi chú khác ghi được: vẫn false, vì nội dung lô hỏng chưa được gửi lại', async () => {
    const a = add('A'); const b = add('B'); onFiles(); disk = [false, true];
    a.raw = 'a'; save(); b.raw = 'b'; save();
    expect(await saved()).toBe(false);
    expect([await noteWritten(a.id), await noteWritten(b.id)]).toEqual([false, true]);
  });
  it('lần ghi cập nhật của ghi chú đã có trên đĩa bị hỏng: noteWritten false, lần sau gửi lại đủ meta và lời thoại', async () => {
    const n = add('A'); onFiles(); n.transcript = [['me', 'x', 0]]; save(); expect(await noteWritten(n.id)).toBe(true);
    n.raw = 'sửa'; disk = [false]; save(); expect(await noteWritten(n.id)).toBe(false);
    save(); expect(await noteWritten(n.id)).toBe(true);
    expect(writes.at(-1).put).toMatchObject([{ id: n.id, meta: { raw: 'sửa' }, transcript: [['me', 'x', 0]] }]);
  });
  it('bỏ ảnh chụp của hai ghi chú cùng lúc, lô hỏng: ảnh của cả hai còn; ghi được thì ảnh bị xoá', async () => {
    const n = add('A'); const o = add('O'); const ids = [n.shots[0].id, o.shots[0].id]; onFiles(); disk = [false, false];
    removeShots(n, () => true); removeShots(o, () => true); await tick();
    expect(ids.map(id => images.has(id))).toEqual([true, true]);
    const m = add('B'); const gone = m.shots[0].id; removeShots(m, () => true); await tick();
    expect(images.has(gone)).toBe(false);
  });
  it('khôi phục: lô hỏng thì ảnh của ghi chú cũ còn, kể cả khi chỗ khác hỏi trước', async () => {
    const r = readBackup(makeBackup()); const n = add('Ghi chú cũ'); save(); onFiles(); if (!r.ok) throw new Error('backup');
    disk = [false]; expect(restoreBackup(r.data)).toBe('saved'); void saved();
    await restoreMedia(r.data, 'saved');
    expect(images.has(n.shots[0].id)).toBe(true); expect(await saved()).toBe(false);
  });
});

describe('localStorage đầy', () => {
  it.each([['localStorage', false], ['kho file', true]])('%s: saved() false cho tới khi lưu lại được', async (_n, files) => {
    const n = add('A'); if (files) onFiles();
    n.raw = 'x'; full = true; expect(save()).toBe(false);
    expect(await Promise.all([saved(), saved()])).toEqual([false, false]);
    full = false; expect(saveResult()).toBe(true); expect(await saved()).toBe(true);
  });
  it('kho file: lưu hỏng ở ghi chú B rồi lưu gộp khi gõ ghi chú A: lô có cả B', async () => {
    const a = add('A'); const b = add('B'); onFiles();
    b.raw = 'kết quả'; full = true; save(); full = false;
    a.raw = 'gõ'; saveSoon({ id: a.id, field: 'raw', value: 'gõ' }); flushSave();
    expect(await saved()).toBe(true);
    expect(writes.at(-1).put.map((p: any) => p.id).sort()).toEqual([a.id, b.id].sort());
  });
});

describe('xoá ghi chú', () => {
  it.each([['localStorage đầy', false], ['kho file, lô hỏng', true]])('%s: file ghi âm và ảnh còn; lần lưu sau ghi được thì xoá cả hai', async (_n, files) => {
    const n = add('A'); const au = n.audio.id; const im = n.shots[0].id; save(); if (files) { onFiles(); disk = [false]; } else full = true;
    deleteNote(n.id); void saved(); await tick();
    expect(state.notes.includes(n)).toBe(false); expect([audio.has(au), images.has(im)]).toEqual([true, true]);
    full = false; save(); await tick();
    expect([audio.has(au), images.has(im)]).toEqual([false, false]);
  });
  it('lưu được: xoá ngay', async () => {
    const n = add('A'); const au = n.audio.id; const im = n.shots[0].id; save();
    deleteNote(n.id); await tick();
    expect([audio.has(au), images.has(im)]).toEqual([false, false]);
  });
  it('chờ lưu thì ghi chú được khôi phục, vẫn dùng file đó: không xoá file ghi âm', async () => {
    const n = add('A'); const au = n.audio.id; save(); full = true;
    deleteNote(n.id); await tick(); state.notes.unshift(JSON.parse(JSON.stringify(n))); full = false; save(); await tick();
    expect(audio.has(au)).toBe(true);
  });
});
