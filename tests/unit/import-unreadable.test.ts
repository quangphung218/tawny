import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #403: file âm thanh rỗng, bị cụt hay sai nội dung không tạo ghi chú và không đụng bản ghi đang có. File chỉ tawny-helper đọc được
   (m4a Lossless) vẫn nhập được. Audio giả đóng vai Chromium, cầu nối decode giả đóng vai tawny-helper. */
const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); } } }));

import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { closeModal, openModal } from '../../src/overlays/modal';
import { openedToFiles } from '../../src/recording/drop';
import { importAudio, pickAudioFile } from '../../src/transcript/import';

const CUT = 'Tawny can’t read this file. It is empty or not complete. Copy it from your phone again.';
type Decode = 'ok' | 'silent' | 'unsupported' | 'error' | 'no-audio' | 'cancel' | 'crash' | 'throw' | 'none';
let ended = 0; let begun = 0; let ran: () => Promise<void>;
function setup(chromium: number | null, helper: Decode) {
  vi.stubGlobal('Audio', class { duration = chromium; onloadedmetadata: any; onerror: any; set src(_: string) { queueMicrotask(() => (chromium === null ? this.onerror() : this.onloadedmetadata())); } });
  (window as any).tawny = helper === 'none' ? undefined : { platform: 'darwin', decode: {
    available: true, begin: async () => { begun++; if (helper === 'throw') throw new Error('ENOSPC'); return 'j'; }, write: async () => true, end: async () => { ended++; return true; }, read: async (_i: string, a: number, b: number) => new Uint8Array((b - a) * 2),
    run: async () => { await ran(); return helper === 'ok' || helper === 'silent' ? { ok: true, samples: helper === 'ok' ? 16000 * 42 : 0, channels: 1 } : { ok: false, kind: helper }; },
  } };
}
const file = (name = 'New Recording 12.m4a', type = 'audio/mp4', bytes = 64) => new File([new Uint8Array(bytes)], name, { type });
const own = () => { const n: any = blankNote('Họp tuần'); n.audio = { id: 'a-cu', mime: 'audio/webm', size: 9, duration: 60, createdAt: 1 }; n.transcript = [['me', 'Xin chào', 0]]; db.set('a-cu', new Blob(['cu'])); state.notes = [n]; return n; };

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.notes = []; db.clear(); begun = ended = 0; ran = async () => {}; vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.reject(new Error('EncodingError')); } close() { return Promise.resolve(); } }); });
afterEach(() => { delete (window as any).tawny; vi.useRealTimers(); });

describe('file hỏng', () => {
  it.each<[string, number | null, Decode, number]>([
    ['bị cụt', null, 'unsupported', 64], ['bị cụt, helper báo lỗi', null, 'error', 64], ['byte ngẫu nhiên, bản web', null, 'none', 64], ['0 byte', 0, 'ok', 0],
  ])('%s: một câu, không tạo ghi chú, không lưu file', async (_n, chromium, helper, bytes) => {
    setup(chromium, helper);
    expect(await importAudio(file(undefined, undefined, bytes), { target: null })).toBeNull();
    expect(toasts()).toEqual([CUT]); expect(state.notes).toEqual([]); expect(db.size).toBe(0); expect(modalTitle()).toBeNull();
  });
  it('nhập nhiều file: câu báo có tên file', async () => {
    setup(null, 'unsupported'); await importAudio(file('<b>a.m4a'), { target: null, batch: true });
    expect(toasts()).toEqual(['Tawny can’t read “<b>a.m4a”. It is empty or not complete. Copy it from your phone again.']); expect(state.notes).toEqual([]);
  });
  it('vào ghi chú đã có bản ghi: không hỏi Ghi đè, bản ghi và lời thoại giữ nguyên', async () => {
    setup(null, 'unsupported'); const n = own(); const was = JSON.stringify(n);
    expect(await importAudio(file(), { target: n.id })).toBeNull();
    expect(modalTitle()).toBeNull(); expect(JSON.stringify(n)).toBe(was); expect(db.has('a-cu')).toBe(true);
  });
  it('video hỏng: cùng câu, không báo "không có tiếng"', async () => {
    setup(null, 'unsupported'); expect(await importAudio(file('hop.mp4', 'video/mp4'), { target: null })).toBeNull();
    expect(toasts()).toEqual([CUT]); expect(state.notes).toEqual([]);
  });
  it.each<[Decode, string]>([['crash', 'Could not read the sound from hop.mp4.'], ['none', '“hop.mp4” has no audio track']])('video, helper %s: không nói file hỏng', async (kind, text) => {
    setup(null, kind); expect(await importAudio(file('hop.mp4', 'video/mp4'), { target: null })).toBeNull(); expect(toasts()).toHaveLength(1); expect(toasts()[0]).toContain(text); expect(state.notes).toEqual([]);
  });
  it('mở từ Finder: file âm thanh 0 byte báo cùng lý do', () => {
    expect(openedToFiles([{ name: 'a.m4a', size: 0 } as any])).toEqual([]);
    expect(toasts()).toEqual(['Tawny can’t read “a.m4a”. It is empty or not complete. Copy it from your phone again.']);
  });
});

describe('không phải file hỏng', () => {
  it('m4a Lossless: Chromium không mở được, helper đọc được thì nhập, giữ file gốc và độ dài', async () => {
    setup(null, 'ok'); const id = await importAudio(file(), { target: null, batch: true }); const n: any = state.notes[0];
    expect(n.id).toBe(id); expect(n.audio).toMatchObject({ mime: 'audio/mp4', size: 64, duration: 42, name: 'New Recording 12.m4a' }); expect(db.get(n.audio.id)!.size).toBe(64); expect(ended).toBe(1);
    expect(toasts().join()).not.toContain('can’t read');
  });
  it('helper đang đọc: có thông báo, đọc xong thì hết', async () => {
    let go!: () => void; const wait = new Promise<void>(r => { go = r; }); ran = () => wait; setup(null, 'ok');
    const p = importAudio(file(), { target: null, batch: true }); await vi.waitFor(() => expect(toasts()).toEqual(['Reading the audio from “New Recording 12.m4a”…']));
    go(); await p; expect(toasts()).toEqual([]);
  });
  it('Chromium mở được: không gọi helper', async () => { setup(30, 'ok'); await importAudio(file(), { target: null, batch: true }); expect(begun).toBe(0); expect((state.notes[0] as any).audio.duration).toBe(30); });
  it.each<[Decode, string]>([['crash', 'Could not read the sound from New Recording 12.m4a.'], ['cancel', 'Could not read the sound from New Recording 12.m4a.'], ['throw', 'Could not read the sound from New Recording 12.m4a.'], ['no-audio', '“New Recording 12.m4a” has no audio track'], ['silent', '“New Recording 12.m4a” has no audio track']])('helper trả %s: không nói file hỏng, không tạo ghi chú', async (kind, text) => {
    setup(null, kind); expect(await importAudio(file(), { target: null })).toBeNull(); expect(toasts()).toHaveLength(1); expect(toasts()[0]).toContain(text); expect(state.notes).toEqual([]);
  });
  it('quá 30 giây Chromium chưa trả lời: bản web không có helper thì nhập như cũ, có helper thì hỏi helper', async () => {
    for (const helper of ['none', 'unsupported'] as const) {
      setup(1, helper); vi.stubGlobal('Audio', class { set src(_: string) {} }); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const p = importAudio(file(), { target: null, batch: true }); await vi.advanceTimersByTimeAsync(30_000); const id = await p; vi.useRealTimers();
      expect(!!id).toBe(helper === 'none'); expect(state.notes).toHaveLength(1); // lượt hai không thêm ghi chú
    }
  });
  it('đang gõ ở hộp khác lúc helper đọc xong: hộp giữ nguyên, đóng hộp rồi mới hỏi Thay file', async () => {
    let go!: () => void; const wait = new Promise<void>(r => { go = r; }); ran = () => wait; setup(null, 'ok'); const n = own();
    const p = importAudio(file(), { target: n.id }); await vi.waitFor(() => expect(begun).toBe(1));
    openModal({ title: 'New template', body: '<input id="x">' }); (document.querySelector('#x') as HTMLInputElement).value = 'Họp khách'; go(); await new Promise(r => setTimeout(r, 20));
    expect(modalTitle()).toBe('New template'); expect((document.querySelector('#x') as HTMLInputElement).value).toBe('Họp khách');
    closeModal(); await p; expect(modalTitle()).toBe('Replace with the uploaded file?');
  });
  it.each(['vào thùng rác', 'đang được ghi'])('ghi chú đích %s lúc helper đang đọc: không đụng, không tạo ghi chú khác', async how => {
    let go!: () => void; const wait = new Promise<void>(r => { go = r; }); ran = () => wait; setup(null, 'ok'); const n = own(); const was = JSON.stringify(n);
    const p = importAudio(file(), { target: n.id }); await vi.waitFor(() => expect(begun).toBe(1));
    if (how === 'vào thùng rác') state.notes = []; else Object.assign(rec, { active: true, noteId: n.id });
    go(); expect(await p).toBeNull(); Object.assign(rec, { active: false, noteId: null });
    expect(JSON.stringify(n)).toBe(was); expect(state.notes).toHaveLength(how === 'vào thùng rác' ? 0 : 1); expect(modalTitle()).toBeNull(); expect(db.size).toBe(1);
  });
  it('chọn file cho ghi chú khác trong lúc đang đọc: file vào đúng ghi chú đã chọn', async () => {
    let go!: () => void; const wait = new Promise<void>(r => { go = r; }); ran = () => wait; setup(null, 'ok');
    const a: any = blankNote('A'); const b: any = blankNote('B'); state.notes = [a, b]; pickAudioFile(a.id);
    const p = importAudio(file(), { batch: true }); pickAudioFile(b.id); go(); await p;
    expect(a.audio?.name).toBe('New Recording 12.m4a'); expect(b.audio).toBeUndefined();
  });
});
