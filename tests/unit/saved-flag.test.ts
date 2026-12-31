import { mem, mountApp } from './helpers/env';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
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
import { PENDING_KEY } from '../../src/recording/capture';
import { purgeOldAudio } from '../../src/recording/files';
import { recoverSave, recovery } from '../../src/recording/recovery';
import { dropSampleAudio } from '../../src/screens/first-run';
import { importAudio, importTranscriptFile } from '../../src/transcript/import';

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
function click(action: string, note: string) {
  const b = document.createElement('button'); Object.assign(b.dataset, { action, note }); document.body.append(b);
  onClick({ target: b, preventDefault() {} }); b.remove();
}
/** Vào thùng rác rồi Xoá ngay (#316) */
function deleteNote(id: string) {
  click('delete-note', id); click('trash-delete', id);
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

describe('xoá hẳn ghi chú', () => {
  it.each([['localStorage đầy', false], ['kho file, lô hỏng', true]])('%s: file ghi âm và ảnh còn; lần lưu sau ghi được thì xoá cả hai', async (_n, files) => {
    const n = add('A'); const au = n.audio.id; const im = n.shots[0].id; save(); if (files) { onFiles(); disk = [true, false]; } else full = true;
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

describe('thay hay tự xoá file ghi âm', () => {
  const confirm = () => document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click();
  beforeEach(() => {
    vi.spyOn(AudioDB, 'put').mockImplementation(async (id: string) => { audio.add(id); });
    vi.spyOn(AudioDB, 'putDurable').mockImplementation(async (id: string) => { audio.add(id); });
    vi.stubGlobal('Audio', class { onloadedmetadata: any; duration = 60; set src(_: string) { setTimeout(() => this.onloadedmetadata()); } });
  });
  const cases: [string, (n: any) => unknown][] = [
    ['nhập file ghi âm đè', async n => { void importAudio(new File(['x'], 'm.m4a', { type: 'audio/mp4' }), { target: n.id } as any); await vi.waitFor(confirm); }],
    ['nhập lời thoại đè', async n => { void importTranscriptFile(new File(['Minh: chốt phương án hai'], 'a.txt'), { target: n.id }); await vi.waitFor(confirm); }],
    ['tự xoá file quá hạn', n => { n.transcript = [['me', 'a', 0, 1]]; save(); state.settings.recording = { ...state.settings.recording, keepDays: 1 } as any; purgeOldAudio(); }],
    ['khôi phục bản ghi dở vào ghi chú đã có file', async n => { Object.assign(recovery, { blob: new Blob(['x']), meta: { noteId: n.id, title: 'A', mime: 'audio/webm', seconds: 5 }, keys: ['pending-0'] }); await recoverSave(); }],
    ['hết hạn hoàn tác xoá ghi chú mẫu', n => { state.notes = state.notes.filter(x => x.id !== n.id); save(); dropSampleAudio([{ index: 0, note: n }]); }],
  ];
  it.each(cases)('%s: lưu hỏng thì file cũ còn, lưu lại được thì xoá', async (_n, act) => {
    const n = add('A'); const old = n.audio.id; save(); full = true;
    await act(n); await tick(); await tick();
    expect(audio.has(old)).toBe(true);
    full = false; save(); await tick();
    expect(audio.has(old)).toBe(false);
  });
  it('nhập file ghi âm đè mà kho âm thanh đầy: ghi chú giữ bản ghi cũ', async () => {
    const n = add('A'); const old = n.audio.id; save(); vi.spyOn(AudioDB, 'put').mockRejectedValue(new Error('full'));
    await cases[0][1](n); await tick(); await tick();
    expect(n.audio?.id).toBe(old); expect(audio.has(old)).toBe(true);
  });
  it('khôi phục bản ghi dở: lưu hỏng thì còn bản ghi dở để hỏi lại lần mở app sau; lưu được thì xoá', async () => {
    const go = async () => { mem.set(PENDING_KEY, '{}'); Object.assign(recovery, { blob: new Blob(['x']), meta: { noteId: '', title: 'A', mime: 'audio/webm', seconds: 5 }, keys: ['pending-0'] }); audio.add('pending-0'); await recoverSave(); await tick(); };
    full = true; await go(); expect(mem.has(PENDING_KEY)).toBe(true); expect(audio.has('pending-0')).toBe(true);
    full = false; await go(); expect(mem.has(PENDING_KEY)).toBe(false); expect(audio.has('pending-0')).toBe(false);
  });
});

/* Xoá file nguồn phải chờ lưu. Chỗ gọi mới: dùng detachAudio() hay whenSaved(), hoặc thêm vào đây kèm lý do. */
it('mọi chỗ xoá thẳng file ghi âm đều đã được soát', () => {
  const ALLOWED: Record<string, number> = {
    'recording/files.ts': 2,       // định nghĩa dropAudio, và dropGoneAudio gọi nó
    'recording/review.ts': 1,      // sau noteWritten
    'transcript/whisper.ts': 1,    // sau noteWritten
    'events/click.ts': 1,          // người dùng bấm xoá đúng file ghi âm này
  };
  const root = path.join(import.meta.dirname, '../../src'); const found: Record<string, number> = {};
  for (const f of readdirSync(root, { recursive: true }) as string[]) if (f.endsWith('.ts')) { const k = readFileSync(path.join(root, f), 'utf8').split(/\bdropAudio\(/).length - 1; if (k) found[f.replaceAll('\\', '/')] = k; }
  expect(found).toEqual(ALLOWED);
});

/* Ghi chú có file ghi âm mới thì phải có cờ chờ chép lời trong cùng lần lưu (#358), không thì app tắt lúc này là không chép tiếp.
   Chỗ gán mới: ghi n.whisperQueue trước lần lưu kế tiếp, rồi thêm vào đây. */
it('mọi chỗ gán file ghi âm cho ghi chú đều ghi cờ chờ trước lần lưu kế tiếp', () => {
  const PLACES: Record<string, number> = {
    'recording/capture.ts': 1,    // dừng ghi
    'recording/held.ts': 1,       // file chưa lưu được lúc dừng, giờ đã lưu (#405)
    'recording/recovery.ts': 1,   // khôi phục bản ghi dở
    'transcript/import.ts': 2,    // nhập file; thư mục nhập tự động
  };
  const root = path.join(import.meta.dirname, '../../src'); const found: Record<string, number> = {}; const missing: string[] = [];
  for (const f of readdirSync(root, { recursive: true }) as string[]) {
    // replaceContent chỉ gán giúp: các chỗ gọi nó đưa `audio` khác null và được đếm ở đây
    if (!f.endsWith('.ts') || f.endsWith('voice-names.ts')) continue;
    const src = readFileSync(path.join(root, f), 'utf8'); const k = f.replaceAll('\\', '/');
    for (const m of src.matchAll(/\.audio\s*=(?!=)|\breplaceContent\(\w+, \{ audio\b(?!: null)|\baudio:\s*\{\s*id\b/g)) {
      found[k] = (found[k] || 0) + 1;
      if (!/whisperQueue(:| =)/.test(src.slice(m.index).split(/\b(?:save|saveResult|stored|finish)\(/)[0])) missing.push(`${k}:${src.slice(0, m.index).split('\n').length}`);
    }
  }
  expect(found).toEqual(PLACES); expect(missing).toEqual([]);
});
