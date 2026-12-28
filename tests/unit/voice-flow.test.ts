import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceStore } from '../../electron/voice-store';
import { normalize, type Voice } from '../../electron/voice-embed';
import { recCfg } from '../../src/config/recording';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { DiarizeResult } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { speakersModal, speakersSave } from '../../src/recording/review';
import { diarizeNote } from '../../src/transcript/diarize';
import { newSpeakerModal, newSpeakerSubmit, setSpeaker } from '../../src/transcript/edit';
import { LISTEN_MS } from '../../src/transcript/voices';

/* Nhận giọng (#154), renderer thật nối với VoiceStore thật trên file tạm: sửa lời thoại thì mẫu giọng nào được tạo, giữ, chuyển hay bỏ.
   Chỉ bộ tách và phần tính embedding là giả. Vector là số tự đặt, không phải giọng của ai. */
vi.mock('../../src/transcript/whisper', async orig => ({ ...await orig<any>(), systemTrack: async () => ({ wav: new Uint8Array([1]), seconds: 60 }) }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async () => {}, get: async () => new Blob(['x']), del: async () => {} } }));

const LAN = 0, HUNG = 2, MAI = 4;
const voice = (axis: number, mix = 0): Voice => ({ embedding: normalize(Array.from({ length: 8 }, (_, i) => (i === axis ? 1 : i === axis + 1 ? mix : 0))), seconds: 20 });
let dir: string; let file: string; let s: VoiceStore; let result: DiarizeResult; let clusters: Voice[]; let onRun: () => void;
/** Giọng nghe lại được của từng người; thiếu là có dưới 6 giây lời nói */
let heard: Record<string, Voice>; let listenOk: boolean; let onListen: () => Promise<void>;

/** Bản rút gọn của electron/voices.ts: cùng các lời gọi vào kho */
const voices = {
  state: () => s.state(), enable: async (on: boolean) => { await (on ? s.enable() : s.erase()); return s.state(); },
  remove: async (id: string) => { await s.remove(id); return s.state(); }, clear: async () => { await s.clear(); return s.state(); },
  bind: (run: number, note: string, who: Record<string, number>, taken: string[]) => { s.hear(`1:${run}`, new Map(clusters.map((v, k) => [k, v])), s.gen); return s.bind(`1:${run}`, note, who, taken); },
  set: (note: string, c: any[]) => s.set(note, c),
  listen: vi.fn(async (note: string, _w: Uint8Array, _s: number, people: Record<string, unknown>) => {
    const gen = s.gen; await onListen(); if (!listenOk) return false;
    s.add(note, new Map(Object.keys(people).filter(k => heard[k]).map(k => [k, heard[k]])), gen); return true;
  }),
};
/** Chờ kho ghi xong: hàng đợi dùng đĩa thật, đồng hồ giả không đẩy được */
const settle = async () => { for (let i = 0; i < 6; i++) { await s.state(); await vi.advanceTimersByTimeAsync(0); } };
const later = async () => { await settle(); for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(LISTEN_MS + 10); await settle(); } };
const people = async () => Object.fromEntries((await s.state()).profiles.map(p => [p.name, p.count]));
const profile = (name: string) => JSON.parse(readFileSync(file, 'utf8')).profiles.find((p: any) => p.name === name);
const idOf = async (name: string) => (await s.state()).profiles.find(p => p.name === name)!.id;

/** spk2 nói dòng 1, 2; spk3 dòng 4; spk4 dòng 5 */
function note(speakers: Record<string, string> = { spk2: 'Other side' }): any {
  const n: any = blankNote('Họp nhóm'); n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: 60, createdAt: 0, channels: 'mic+system' };
  n.transcript = [['me', 'Chào.', 0], ['spk2', 'Chào anh.', 4], ['spk2', 'Em là Lan.', 10], ['me', 'Bắt đầu.', 20], ['spk2', 'Em là Minh.', 30], ['spk2', 'Em là Mai.', 45]]; n.tsource = 'whisper-local'; n.speakers = speakers;
  state.notes.unshift(n); return n;
}
const split = (n: any) => diarizeNote(n.id, async () => ({ wav: new Uint8Array([1, 2, 3]), seconds: 60 }));
const field = (id: string) => document.querySelector(`#modal-root [data-spk="${id}"]`) as HTMLInputElement;
async function name(n: any, names: Record<string, string>) { speakersModal(n); for (const [id, v] of Object.entries(names)) field(id).value = v; speakersSave(n); await settle(); }
const undo = async () => { ([...document.querySelectorAll('#toast-root button')].filter(b => /Undo/.test(b.textContent!)).pop() as HTMLElement).click(); await settle(); };

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-voice-flow-')); file = path.join(dir, 'voices.json'); s = new VoiceStore(file, 'm.onnx');
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.notes = []; state.settings.onboarded = true; recCfg().diarizeLocal = true;
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null });
  result = { ok: true, segments: [[4, 15, 0], [28, 40, 1], [44, 60, 2]] }; clusters = [voice(LAN), voice(HUNG), voice(MAI)]; onRun = () => {};
  heard = { spk2: voice(LAN, 0.2), spk3: voice(HUNG, 0.2), spk4: voice(MAI, 0.2) }; listenOk = true; onListen = async () => {}; vi.clearAllMocks();
  (window as any).tawny = { platform: 'darwin', diarize: { run: async () => { onRun(); return result; }, abort() {} }, voices };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

describe('mẫu giọng chỉ sinh ra khi người dùng đặt tên lúc công tắc bật', () => {
  it('xoá mẫu của Lan rồi chuyển một dòng của Lan: không tạo lại', async () => {
    await s.enable(); const n = note(); await split(n); await name(n, { spk2: 'Lan', spk3: 'Hùng' }); await s.remove(await idOf('Lan'));
    setSpeaker(n.id, 1, 'spk3'); await later(); expect(await people()).toEqual({ 'Hùng': 1 }); expect(voices.listen).not.toHaveBeenCalled();
  });
  it.each([['xoá mọi mẫu', () => s.clear()], ['xoá mẫu của Lan', async () => s.remove(await idOf('Lan'))], ['tắt rồi bật lại', async () => { await s.erase(); await s.enable(); }]])('%s trong lúc chờ nghe lại, và trong lúc đang nghe: không tạo lại', async (_t, wipe) => {
    await s.enable(); const n = note(); await split(n); await name(n, { spk2: 'Lan' });
    setSpeaker(n.id, 1, 'spk3'); await settle(); await wipe(); await later(); expect(await people()).toEqual({});
    await name(n, { spk2: 'Lan Anh' }); await later(); expect(await people()).toEqual({ 'Lan Anh': 1 }); // đặt tên lại là người dùng muốn có mẫu
    const lan = async () => s.remove(await idOf('Lan Anh')); onListen = async () => { onListen = async () => {}; await (_t === 'xoá mẫu của Lan' ? lan() : wipe()); };
    setSpeaker(n.id, 2, 'spk3'); setSpeaker(n.id, 1, 'spk2'); await later(); expect(await people()).toEqual({});
  });
  it('tên đặt lúc công tắc tắt: bật lên rồi chuyển một dòng hay gộp người khác vào đều không thành mẫu', async () => {
    const n = note(); await split(n); await name(n, { spk2: 'Lan', spk3: 'Hùng' }); await s.enable();
    setSpeaker(n.id, 1, 'spk3'); await later(); setSpeaker(n.id, 4, 'spk2'); setSpeaker(n.id, 1, 'spk2'); await later(); expect(await people()).toEqual({});
    const m = note(); await split(m); await name(m, { spk3: 'Hoa' }); expect(await people()).toEqual({ Hoa: 1 }); await s.remove(await idOf('Hoa'));
    setSpeaker(m.id, 5, 'spk3'); await later(); expect(await people()).toEqual({}); // giọng chưa tên gộp vào Hoa, người không còn mẫu
    await name(m, { spk3: 'Hoa Lê' }); await later(); expect(Object.keys(await people())).toEqual(['Hoa Lê']);
  });
  it('thêm người mới ở lời thoại là đặt tên: có mẫu; Hoàn tác thì bỏ mẫu', async () => {
    await s.enable(); const n = note(); await split(n); newSpeakerModal(n.id, 1); const f = document.querySelector('#t-spk-form') as HTMLFormElement; (f.elements.namedItem('name') as HTMLInputElement).value = 'Vy'; newSpeakerSubmit(f);
    const id = n.transcript[1][0]; expect(id).toMatch(/^u/); heard[id] = voice(6); await later(); expect(await people()).toEqual({ Vy: 1 });
    const m = note(); await split(m); newSpeakerModal(m.id, 1); const g = document.querySelector('#t-spk-form') as HTMLFormElement; (g.elements.namedItem('name') as HTMLInputElement).value = 'Thu'; newSpeakerSubmit(g);
    heard[m.transcript[1][0]] = voice(1); await settle(); await undo(); expect(m.transcript[1][0]).toBe('spk2'); await later(); expect(await people()).toEqual({ Vy: 1 });
  });
});

describe('sửa dòng không làm mất mẫu đã có', () => {
  it('chuyển một dòng: mẫu cũ còn tới khi có mẫu mới, rồi được thay', async () => {
    await s.enable(); const n = note(); await split(n); await name(n, { spk2: 'Lan', spk3: 'Hùng' }); const old = profile('Lan').samples[0].embedding;
    setSpeaker(n.id, 1, 'spk3'); await settle(); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 }); expect(profile('Lan').samples[0].embedding).toEqual(old); // app thoát lúc này thì mẫu còn
    await later(); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 }); expect(profile('Lan').samples[0].embedding).not.toEqual(old);
  });
  it.each([['nghe lại lỗi', () => { listenOk = false; }], ['các dòng còn lại dưới 6 giây', () => { delete heard.spk2; }]])('%s: giữ mẫu cũ', async (_t, set) => {
    await s.enable(); const n = note(); await split(n); await name(n, { spk2: 'Lan' }); set();
    setSpeaker(n.id, 1, 'spk3'); await later(); expect(voices.listen).toHaveBeenCalled(); expect(await people()).toEqual({ Lan: 1 });
  });
  it('gộp hai lần rồi Hoàn tác một lần: giọng của Lan không ở lại hồ sơ của Hùng', async () => {
    await s.enable(); clusters = [voice(LAN), voice(LAN, 0.1), voice(HUNG)]; const n = note(); n.transcript.splice(3, 1); await split(n); await name(n, { spk3: 'Lan', spk4: 'Hùng' });
    setSpeaker(n.id, 1, 'spk3', true); await settle(); expect(await people()).toEqual({ Lan: 2, 'Hùng': 1 });
    setSpeaker(n.id, 1, 'spk4', true); await settle(); expect(await people()).toEqual({ 'Hùng': 3 }); await undo(); expect(n.transcript.map((l: any) => l[0])).toEqual(['me', 'spk3', 'spk3', 'spk3', 'spk4']); expect(await people()).toEqual({ Lan: 2, 'Hùng': 1 });
    expect(profile('Hùng').samples.map((x: any) => x.embedding[HUNG] > 0.9)).toEqual(profile('Hùng').samples.map(() => true));
    clusters = [voice(LAN, 0.1)]; const m = note(); result = { ok: true, segments: [[4, 60, 0]] }; await split(m); expect(m.speakers.spk2).toBe('Lan');
  });
});

describe('tên người dùng gõ trước khi tách xong', () => {
  it('gõ và Lưu trong lúc đang tách, giọng khớp tên khác: giữ tên đã gõ, là gợi ý', async () => {
    await s.enable(); const a = note(); await split(a); await name(a, { spk2: 'Lan', spk3: 'Hùng' });
    const n = note(); onRun = () => { speakersModal(n); field('spk2').value = 'Phạm Lan'; speakersSave(n); }; await split(n);
    expect(n.speakers).toMatchObject({ spk2: 'Phạm Lan', spk3: 'Hùng' }); expect(n.guessed).toMatchObject({ spk2: 'Phạm Lan', spk3: 'Hùng' }); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
  });
  it('tên đã gõ là của người khác theo giọng: tên về đúng người đó, không có hai người cùng tên', async () => {
    await s.enable(); const a = note(); await split(a); await name(a, { spk2: 'Lan', spk3: 'Hùng' });
    const n = note({ spk2: 'hùng' }); await split(n); expect(n.speakers).toMatchObject({ spk2: 'Lan', spk3: 'Hùng' });
  });
  it('công tắc tắt: giữ tên đã gõ', async () => { const n = note({ spk2: 'Mai' }); await split(n); expect(n.speakers.spk2).toBe('Mai'); expect(existsSync(file)).toBe(false); });
});
