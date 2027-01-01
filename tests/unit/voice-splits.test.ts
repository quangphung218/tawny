import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceStore } from '../../electron/voice-store';
import { normalize, type Voice } from '../../electron/voice-embed';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import type { DiarizeResult } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { liveDone, recStart } from '../../src/recording/capture';
import { recoverSave, recovery } from '../../src/recording/recovery';
import { speakersModal, speakersSave } from '../../src/recording/review';
import { diarizeNote } from '../../src/transcript/diarize';
import { newSpeakerModal, newSpeakerSubmit, setSpeaker } from '../../src/transcript/edit';
import { importAudio } from '../../src/transcript/import';
import { forgetSplit, isGuess, profileName, replaceContent } from '../../src/transcript/voice-names';
import { LISTEN_MS } from '../../src/transcript/voices';
import { postLive } from '../../src/transcript/whisper';

/* Lượt tách người nói (#154): một tên hay một mẫu giọng chỉ đúng trong lượt mà nó được đặt. Renderer thật nối với VoiceStore thật trên file tạm;
   ghi đè, khôi phục, nhập file đi qua đúng hàm mà nút bấm gọi. Chỉ bộ tách và phần tính embedding là giả. Vector là số tự đặt, không phải giọng của ai. */
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async () => {}, putDurable: async () => {}, get: async () => new Blob(['x']), del: async () => {}, delPrefix: async () => {}, keys: async () => [] } }));

const LAN = 0, HUNG = 2, MAI = 4;
const voice = (axis: number, mix = 0): Voice => ({ embedding: normalize(Array.from({ length: 8 }, (_, i) => (i === axis ? 1 : i === axis + 1 ? mix : 0))), seconds: 20 });
type Seg = [number, number, number];
let dir: string; let file: string; let s: VoiceStore; let result: DiarizeResult; let clusters: Voice[]; let onRun: () => unknown; let onListen: () => unknown; let bindFails: boolean;
const voices = {
  state: () => s.state(), enable: async () => s.state(), remove: async (id: string) => { await s.remove(id); return s.state(); }, clear: async () => s.state(),
  bind: async (run: number, note: string, who: Record<string, number>, taken: string[], split?: string, named?: Record<string, string>) => { if (bindFails) throw new Error('ENOSPC'); s.hear(`1:${run}`, new Map(clusters.map((v, k) => [k, v])), s.gen); return s.bind(`1:${run}`, note, who, taken, split, named); },
  set: vi.fn((note: string, c: any[], split?: string) => s.set(note, c, split)),
  listen: vi.fn(async (note: string, _w: Uint8Array, _s: number, people: Record<string, unknown>, split?: string) => { const gen = s.gen; await onListen(); s.add(note, new Map(Object.keys(people).map(k => [k, voice(MAI)])), gen, split); return true; }),
};
const settle = async () => { for (let i = 0; i < 8; i++) { await s.state(); await vi.advanceTimersByTimeAsync(0); } };
const later = async () => { await settle(); for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(LISTEN_MS + 10); await settle(); } };
const people = async () => Object.fromEntries((await s.state()).profiles.map(p => [p.name, p.count]));
/** Mỗi hồ sơ có những giọng nào: một tên chỉ được có một giọng */
const axes = () => Object.fromEntries(JSON.parse(readFileSync(file, 'utf8')).profiles.map((p: any) => [p.name, [...new Set(p.samples.map((x: any) => x.embedding.indexOf(Math.max(...x.embedding))))]]));
const forget = async (name: string) => s.remove((await s.state()).profiles.find(p => p.name === name)!.id);
const field = (id: string) => document.querySelector(`#modal-root [data-spk="${id}"]`) as HTMLInputElement;
const press = (sel: string) => (document.querySelector(sel) as HTMLElement).click();
/** Mở hộp Đặt tên người nói và gõ, chưa Lưu */
const type = (n: any, names: Record<string, string>) => { speakersModal(n); for (const [id, v] of Object.entries(names)) field(id).value = v; };
const name = async (n: any, names: Record<string, string>) => { type(n, names); speakersSave(n); await settle(); };
/** Tên trong ghi chú theo thứ tự người nói: '?' là gợi ý, '-' là tên mặc định */
const shown = (n: any) => [...new Set(n.transcript.map((l: any) => l[0]))].filter((w: any) => /^spk/.test(w)).sort().map((w: any) => (/^Other side/.test(n.speakers[w]) ? '-' : n.speakers[w] + (isGuess(n, w) ? '?' : ''))).join(' | ');

const LINES = (at: number[]) => [['me', 'Chào.', 0], ...at.map(t => ['spk2', `Câu ở giây ${t}.`, t])];
const audio = (id: string) => ({ id, mime: 'audio/webm', size: 10, duration: 60, createdAt: 0, channels: 'mic+system' as const });
/** Lan nói 4–15 và 44–60, Hùng nói 28–40 */
const TALK: Seg[] = [[4, 15, 0], [28, 40, 1], [44, 60, 0]];
function note(): any { const n: any = blankNote('Họp nhóm'); n.audio = audio('a-1'); n.transcript = LINES([4, 10, 30, 45]); n.tsource = 'whisper-local'; n.speakers = { spk2: 'Other side' }; state.notes.unshift(n); return n; }
async function split(n: any, segments: Seg[], heard: Voice[]) { result = { ok: true, segments }; clusters = heard; const r = await diarizeNote(n.id, async () => ({ wav: new Uint8Array([1]), seconds: 60 })); await settle(); return r; }
const talk = (n: any) => split(n, TALK, [voice(LAN, 0.1), voice(HUNG, 0.1)]);
/** Chép lại cùng file: lần này không có câu ở giây 4 và 10, nên Hùng nói trước. whisper.ts thay lời thoại như vậy (replaceContent) */
const again = (n: any) => { forgetSplit(n); n.transcript = LINES([30, 45]); };
const talkAgain = (n: any) => split(n, TALK, [voice(LAN, 0.2), voice(HUNG, 0.2)]);
/** File khác: Mai (chưa có hồ sơ) nói trước, rồi tới Lan */
const other = (n: any) => split(n, [[4, 15, 0], [28, 40, 1]], [voice(MAI), voice(LAN, 0.2)]);
/** File khác, không ai có hồ sơ */
const strangers = (n: any) => split(n, [[4, 15, 0], [28, 40, 1]], [voice(MAI), voice(6)]);
const live = async (n: any) => { n.tsource = 'whisper-pending'; for (const l of LINES([5, 30])) n.transcript.push(l); };

/** Ba đường đổi file ghi âm */
async function record(n: any) { await recStart(n.id); press('[data-action="confirm-ok"]'); await settle(); expect(n.audio).toBeUndefined(); }
async function overwrite(n: any) { await record(n); await live(n); n.audio = audio('a-2'); await liveDone(n, Promise.resolve({ ok: true, lines: 3 })); await settle(); }
async function recover(n: any) { await record(n); await live(n); Object.assign(recovery, { blob: new Blob(['x']), meta: { noteId: n.id, title: n.title, mime: 'audio/webm', seconds: 60, channels: 'mic+system' }, keys: [] }); await recoverSave(); await settle(); n.tsource = 'whisper-local'; }
async function importOver(n: any) {
  vi.stubGlobal('Audio', class { duration = 30; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } }); // file đọc được (#403)
  const job = importAudio(new File(['x'], 'hop.wav', { type: 'audio/wav' }), { target: n.id, batch: true }); // batch: không tự chạy whisper
  await vi.advanceTimersByTimeAsync(10); await job; press('[data-action="confirm-ok"]'); for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
  // File nhập không ghi riêng kênh máy nên app không tách; gắn cờ hai kênh để kiểm cả đường tách
  expect(n.audio.imported).toBe(true); n.audio.channels = 'mic+system'; forgetSplit(n); n.transcript = LINES([5, 30]); n.tsource = 'whisper-local'; n.speakers = { spk2: 'Other side', ...n.speakers };
}

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-voice-splits-')); file = path.join(dir, 'voices.json'); s = new VoiceStore(file, 'm.onnx');
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.notes = []; state.settings.onboarded = true; state.settings.autoEnhance = false; recCfg().diarizeLocal = true; rec.active = false;
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null }); onRun = () => {}; onListen = () => {}; bindFails = false; vi.clearAllMocks();
  (window as any).tawny = { platform: 'darwin', diarize: { run: async () => { await onRun(); return result; }, abort() {} }, voices };
  // Giải mã file ghi âm khi nghe lại: hai kênh, 1 giây im lặng
  (globalThis as any).AudioContext = class { decodeAudioData() { return Promise.resolve({ sampleRate: 16000, numberOfChannels: 2, length: 16000, duration: 1, getChannelData: () => new Float32Array(16000) }); } close() { return Promise.resolve(); } };
  await s.enable();
});
// Danh sách chờ nghe lại (voices.ts) là của cả module: để nó chạy hết, không sang test sau
afterEach(async () => { rec.active = false; state.notes = []; for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(LISTEN_MS + 10); await settle(); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); delete (globalThis as any).AudioContext; rmSync(dir, { recursive: true, force: true }); });

/** Cuộc họp trước: Lan và Hùng đã có hồ sơ */
async function met() { const a = note(); await talk(a); await name(a, { spk2: 'Lan', spk3: 'Hùng' }); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 }); return a; }
/** Ghi chú đã tách, đã xác nhận: spk2 = Lan, spk3 = Hùng */
async function named() { await met(); const n = note(); await talk(n); await name(n, {}); expect(shown(n)).toBe('Lan | Hùng'); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 }); return n; }
const undoToast = async () => { ([...document.querySelectorAll('#toast-root button')].filter(b => /Undo/.test(b.textContent!)).pop() as HTMLElement).click(); await settle(); };

type Col = { start: () => Promise<any>; change: (n: any) => unknown; split: (n: any) => Promise<unknown> };
const COLS: Record<string, Col> = {
  'tách lần đầu': { start: async () => { await met(); return note(); }, change: () => {}, split: talk },
  'tách lại, thứ tự đảo': { start: named, change: again, split: talkAgain },
  'ghi đè': { start: named, change: overwrite, split: other },
  'khôi phục': { start: named, change: recover, split: other },
  'nhập file': { start: named, change: importOver, split: other },
  // Gộp spk3 vào spk2 rồi Hoàn tác, ở cuối: kết quả phải như chưa gộp
  'Hoàn tác': { start: async () => { await met(); return note(); }, change: () => {}, split: talk },
};
/** spk2 được gõ "Vy" ở thời điểm của hàng */
const ROWS: Record<string, (n: any, c: Col, mergeUndo: () => Promise<void>) => Promise<void>> = {
  'đặt tên trước khi tách': async (n, c, end) => { await name(n, { spk2: 'Vy' }); await c.change(n); await c.split(n); await end(); },
  'đặt tên trong lúc tách': async (n, c, end) => { await c.change(n); onRun = () => { onRun = () => {}; type(n, { spk2: 'Vy' }); speakersSave(n); }; await c.split(n); await end(); },
  'đặt tên sau khi tách': async (n, c, end) => { await c.change(n); await c.split(n); speakersModal(n); field('spk2').value = 'Vy'; field('spk3').removeAttribute('data-spk'); speakersSave(n); await settle(); await end(); },
  'đổi tên': async (n, c, end) => { await c.change(n); await c.split(n); await name(n, {}); await name(n, { spk3: 'Thu' }); await end(); },
  'xoá hồ sơ': async (n, c, end) => { await forget('Lan'); await c.change(n); await c.split(n); await end(); },
  'hộp đang mở': async (n, c, end) => { await c.change(n); type(n, { spk2: 'Vy' }); await c.split(n); speakersSave(n); await settle(); await end(); },
};
const L1H1 = { Lan: 1, 'Hùng': 1 }, L2H2 = { Lan: 2, 'Hùng': 2 };
const TABLE: [row: string, col: string, names: string, profiles: Record<string, number>][] = [
  ['đặt tên trước khi tách', 'tách lần đầu', 'Vy? | Hùng?', L1H1],
  ['đặt tên trước khi tách', 'tách lại, thứ tự đảo', 'Hùng? | Vy?', { Lan: 1, 'Hùng': 2, Vy: 1 }],
  ['đặt tên trước khi tách', 'ghi đè', '- | -', { Lan: 1, 'Hùng': 2, Vy: 1 }], // Lan và Vy giờ cùng một giọng: không chắc thì để trống
  ['đặt tên trước khi tách', 'khôi phục', '- | -', { Lan: 1, 'Hùng': 2, Vy: 1 }],
  ['đặt tên trước khi tách', 'nhập file', '- | -', { Lan: 1, 'Hùng': 2, Vy: 1 }],
  ['đặt tên trước khi tách', 'Hoàn tác', 'Vy? | Hùng?', L1H1],
  ['đặt tên trong lúc tách', 'tách lần đầu', 'Vy? | Hùng?', L1H1],
  ['đặt tên trong lúc tách', 'tách lại, thứ tự đảo', 'Vy? | Lan?', L2H2],
  ['đặt tên trong lúc tách', 'ghi đè', 'Vy? | Lan?', L2H2],
  ['đặt tên trong lúc tách', 'khôi phục', 'Vy? | Lan?', L2H2],
  ['đặt tên trong lúc tách', 'nhập file', 'Vy? | Lan?', L2H2],
  ['đặt tên trong lúc tách', 'Hoàn tác', 'Vy? | Hùng?', L1H1],
  ['đặt tên sau khi tách', 'tách lần đầu', 'Vy | Hùng?', { ...L1H1, Vy: 1 }],
  ['đặt tên sau khi tách', 'tách lại, thứ tự đảo', 'Vy | Lan?', { Lan: 2, 'Hùng': 1, Vy: 1 }],
  ['đặt tên sau khi tách', 'ghi đè', 'Vy | Lan?', { ...L2H2, Vy: 1 }],
  ['đặt tên sau khi tách', 'khôi phục', 'Vy | Lan?', { ...L2H2, Vy: 1 }],
  ['đặt tên sau khi tách', 'nhập file', 'Vy | Lan?', { ...L2H2, Vy: 1 }],
  ['đặt tên sau khi tách', 'Hoàn tác', 'Vy | Hùng?', { ...L1H1, Vy: 1 }],
  ['đổi tên', 'tách lần đầu', 'Lan | Thu', { Lan: 2, 'Hùng': 1, Thu: 1 }],
  ['đổi tên', 'tách lại, thứ tự đảo', 'Hùng | Thu', { Lan: 1, 'Hùng': 2, Thu: 1 }],
  ['đổi tên', 'ghi đè', '- | Thu', { ...L2H2, Thu: 1 }],
  ['đổi tên', 'khôi phục', '- | Thu', { ...L2H2, Thu: 1 }],
  ['đổi tên', 'nhập file', '- | Thu', { ...L2H2, Thu: 1 }],
  ['đổi tên', 'Hoàn tác', 'Lan | Thu', { Lan: 2, 'Hùng': 1, Thu: 1 }],
  ['xoá hồ sơ', 'tách lần đầu', '- | Hùng?', { 'Hùng': 1 }],
  ['xoá hồ sơ', 'tách lại, thứ tự đảo', 'Hùng? | Lan?', { 'Hùng': 2 }], // tên người dùng đã gõ còn trong ghi chú, mẫu thì không
  ['xoá hồ sơ', 'ghi đè', '- | -', { 'Hùng': 2 }],
  ['xoá hồ sơ', 'khôi phục', '- | -', { 'Hùng': 2 }],
  ['xoá hồ sơ', 'nhập file', '- | -', { 'Hùng': 2 }],
  ['xoá hồ sơ', 'Hoàn tác', '- | Hùng?', { 'Hùng': 1 }],
  ['hộp đang mở', 'tách lần đầu', 'Vy? | Hùng?', L1H1],
  ['hộp đang mở', 'tách lại, thứ tự đảo', 'Vy? | Lan?', L2H2],
  ['hộp đang mở', 'ghi đè', 'Vy? | Lan?', L2H2],
  ['hộp đang mở', 'khôi phục', 'Vy? | Lan?', L2H2],
  ['hộp đang mở', 'nhập file', 'Vy? | Lan?', L2H2],
  ['hộp đang mở', 'Hoàn tác', 'Vy? | Hùng?', L1H1],
];
describe('ma trận: lúc đặt tên × cách đổi lượt tách', () => {
  it('bảng có đủ mọi ô', () => { expect(TABLE.map(x => `${x[0]} × ${x[1]}`).sort()).toEqual(Object.keys(ROWS).flatMap(r => Object.keys(COLS).map(c => `${r} × ${c}`)).sort()); });
  it.each(TABLE)('%s × %s: %s', async (row, col, names, profiles) => {
    const c = COLS[col]; const n = await c.start();
    const mergeUndo = async () => { if (col !== 'Hoàn tác') return; const before = JSON.stringify(n.transcript.map((l: any) => l[0])); setSpeaker(n.id, n.transcript.findIndex((l: any) => l[0] === 'spk3'), 'spk2'); await settle(); await undoToast(); expect(JSON.stringify(n.transcript.map((l: any) => l[0]))).toBe(before); };
    await ROWS[row](n, c, mergeUndo); await later();
    expect({ names: shown(n), profiles: await people() }).toEqual({ names, profiles });
    for (const [who, heard] of Object.entries(axes())) expect([who, heard]).toEqual([who, [heard[0]]]);
  });
});

describe('sáu lỗi của #383', () => {
  it('ghi đè: tên của cuộc họp cũ không thắng giọng nhận ra ở cuộc họp mới', async () => {
    const a = note(); await talk(a); await name(a, { spk2: 'Mai Anh', spk3: 'Hùng' }); await forget('Mai Anh'); const n = await (async () => { const x = note(); await split(x, TALK, [voice(MAI), voice(HUNG)]); await name(x, { spk2: 'Mai' }); return note(); })();
    await talk(n); await name(n, { spk2: 'Lan' }); await overwrite(n); await other(n); expect(shown(n)).toBe('Mai? | Lan?');
  });
  it('ghi đè, không tách, bỏ file, rồi đặt tên: mẫu của Lan không sang hồ sơ mới', async () => {
    const n = await named(); await overwrite(n); delete n.audio; expect(n.diarized).toBeUndefined(); voices.set.mockClear(); await name(n, { spk2: 'Khang' }); await later(); expect(voices.set).not.toHaveBeenCalled(); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 }); expect(axes()).toEqual({ Lan: [LAN], 'Hùng': [HUNG] });
  });
  it('đổi tên trong lúc tách lại, giọng vẫn đúng: tên mới là gợi ý; xác nhận thì hồ sơ đổi theo, không còn hai hồ sơ cùng giọng', async () => {
    const n = note(); await talk(n); await name(n, { spk2: 'Lan', spk3: 'Hùng' }); forgetSplit(n); n.transcript = LINES([4, 10, 30, 45]);
    onRun = () => { onRun = () => {}; type(n, { spk2: 'Vy' }); speakersSave(n); }; await talk(n); expect(shown(n)).toBe('Vy? | Hùng'); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
    await name(n, {}); expect(shown(n)).toBe('Vy | Hùng'); expect(await people()).toEqual({ Vy: 1, 'Hùng': 1 });
    const m = note(); await talk(m); expect(shown(m)).toBe('Vy? | Hùng?');
  });
  it('hộp mở trước khi tách xong, Lưu sau: tên gõ là của người khác theo giọng thì không đè; hồ sơ không đổi', async () => {
    await met(); const n = note(); type(n, { spk2: 'Lan' }); await split(n, [[4, 15, 0], [28, 40, 1], [44, 60, 0]], [voice(HUNG, 0.2), voice(LAN, 0.2)]); expect(shown(n)).toBe('Hùng? | Lan?');
    speakersSave(n); await later(); expect(shown(n)).toBe('Hùng? | Lan?'); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
  });
  it('hộp mở trước khi tách xong, Lưu sau, chưa có hồ sơ nào: tên là gợi ý, chưa có mẫu; xác nhận thì có', async () => {
    const n = note(); type(n, { spk2: 'Mai' }); await talk(n); speakersSave(n); await later(); expect(shown(n)).toBe('Mai? | -'); expect(await people()).toEqual({});
    await name(n, {}); expect(shown(n)).toBe('Mai | -'); expect(await people()).toEqual({ Mai: 1 });
  });
  it('hồ sơ "Lan" đổi thành "Phạm Lan" qua ghi chú khác rồi bị xoá: chuyển dòng, và lượt nghe lại đang chờ, không tạo lại', async () => {
    for (const quick of [false, true]) {
      const n = note(); await talk(n); await name(n, { spk2: 'Lan' }); if (!quick) onListen = () => { s.gen++; }; setSpeaker(n.id, 1, 'spk3'); await (quick ? settle() : later()); onListen = () => {};
      const b = note(); await talk(b); await name(b, { spk2: 'Phạm Lan' }); expect(await people()).toEqual({ 'Phạm Lan': 2 }); await forget('Phạm Lan');
      if (!quick) setSpeaker(n.id, 2, 'spk3'); await later(); expect(await people()).toEqual({});
    }
  });
});

describe('các ca bên cạnh', () => {
  it('hộp mở ở lượt đã tách, Lưu khi lượt sau đã xong hay đang chờ tách: tên đi theo đúng người, là gợi ý', async () => {
    const n = await named(); type(n, { spk2: 'Vy' }); again(n); await talkAgain(n); speakersSave(n); await later(); expect(shown(n)).toBe('Hùng? | Vy?'); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 });
    const m = note(); await talk(m); await name(m, {}); type(m, { spk2: 'Vy' }); again(m); speakersSave(m); await talkAgain(m); expect(shown(m)).toBe('Hùng? | Vy?'); expect(await people()).toEqual({ Lan: 3, 'Hùng': 3 });
  });
  it('hộp mở ở cuộc họp cũ, Lưu sau khi ghi chú đã nhận file khác: tên bị bỏ', async () => {
    const n = await named(); type(n, { spk2: 'Vy' }); const input = field('spk2').closest('.spk-grid')!; await overwrite(n); await other(n); document.querySelector('#modal-root')!.append(input); speakersSave(n); await later();
    expect(shown(n)).toBe('- | Lan?'); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 });
  });
  it('ghi đè trong lúc bộ tách còn chạy: kết quả của file cũ không áp cho file mới', async () => {
    await met(); const n = note(); onRun = async () => { onRun = () => {}; await overwrite(n); }; expect(await talk(n)).toBe(false);
    expect(n.transcript.map((l: any) => l[0])).toEqual(['me', 'spk2', 'spk2']); expect(n.diarized).toBeUndefined(); await name(n, { spk2: 'Vy' }); await later(); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
  });
  it('xoá lời thoại, xoá file, rồi ghi mới (không có hộp Ghi đè): tên cũ không áp cho bản ghi mới', async () => {
    const n = await named(); const btn = document.createElement('button'); btn.dataset.action = 'clear-transcript'; btn.dataset.note = n.id; document.body.append(btn); location.hash = `#/note/${n.id}`;
    onClick({ target: btn, preventDefault() {}, stopPropagation() {} } as any); press('[data-action="confirm-ok"]'); expect(n.transcript).toEqual([]); delete n.audio;
    await recStart(n.id, { sample: true }); rec.active = false; clearInterval(rec.timer); clearTimeout(rec.lineTimer); n.transcript.length = 0; await live(n); n.audio = audio('a-2'); await liveDone(n, Promise.resolve({ ok: true, lines: 3 })); await strangers(n); expect(shown(n)).toBe('- | -');
  });
  it('khôi phục bản ghi dở khi ghi chú đã có file khác: tên và hồ sơ của ghi chú đó không đổi, bản khôi phục ở ghi chú riêng', async () => {
    const n = await named(); Object.assign(recovery, { blob: new Blob(['x']), meta: { noteId: n.id, title: n.title, mime: 'audio/webm', seconds: 60, channels: 'mic+system' }, keys: [] }); const was = n.audio; await recoverSave(); expect(shown(n)).toBe('Lan | Hùng'); expect(n.audio).toBe(was);
    const own: any = state.notes[0]; expect(own).toMatchObject({ audio: { recovered: true }, transcript: [] }); expect(own.speakers || {}).toEqual({}); await later(); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 });
  });
  it('ghi đè, không tách được: người bên kia có tên mặc định, không phải "Speaker 2"', async () => {
    const n = await named(); await overwrite(n); expect(n.speakers).toEqual({ spk2: 'Other side' }); again(n); expect(n.speakers).toEqual({ spk2: 'Other side' });
  });
  it('ghi đè, tách xong chưa đặt tên, chép lại ra thứ tự đảo: việc trong biên bản vẫn đúng người', async () => {
    const n = await named(); await overwrite(n); n.transcript = LINES([4, 10, 30, 45]); await strangers(n); expect(shown(n)).toBe('- | -');
    n.enhanced = { actions: [{ owner: 'spk2', text: 'Việc của người nói trước' }, { owner: 'spk3', text: 'Việc của người nói sau' }] };
    replaceContent(n, { lines: LINES([30, 45, 50]) as any }); expect(n.enhanced.actions.map((x: any) => x.owner)).toEqual(['spk2', 'spk3']);
    // Người nói sau (28–40) giờ là spk2, người nói trước (4–15, 44–60) là spk3
    await split(n, TALK, [voice(MAI), voice(6)]); expect(n.enhanced.actions.map((x: any) => x.owner)).toEqual(['spk3', 'spk2']);
  });
  it('ghi đè: việc của file cũ giữ tên cũ bằng chữ, kể cả tên mặc định', async () => {
    const n = note(); await split(n, TALK, [voice(MAI), voice(6)]); n.enhanced = { actions: [{ owner: 'spk3', text: 'Việc cũ' }] }; await overwrite(n);
    expect(n.enhanced.actions[0]).toMatchObject({ owner: 'me', otherOwner: 'Other side 2' }); expect(n.speakers).toEqual({ spk2: 'Other side' });
  });
  it('kho giọng lỗi lúc nhận giọng: tên cũ thành gợi ý, mẫu của lượt trước không bị chuyển', async () => {
    const n = await named(); again(n); bindFails = true; await talkAgain(n); expect(shown(n)).toBe('Hùng? | Lan?'); bindFails = false;
    await name(n, { spk2: 'Vy' }); await settle(); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 }); expect(axes()).toEqual({ Lan: [LAN], 'Hùng': [HUNG] });
  });
  it('gợi ý chưa xác nhận, tách lại, giọng vẫn đúng: vẫn là gợi ý; "Phạm Lan" đã gõ không bị rút thành "Lan"', async () => {
    const n = await named(); again(n); await talkAgain(n); expect(shown(n)).toBe('Hùng? | Lan?'); forgetSplit(n); n.transcript = LINES([30, 45]); await talkAgain(n); expect(shown(n)).toBe('Hùng? | Lan?');
    delete (window as any).tawny.voices; const m = note(); await talk(m); await name(m, { spk2: 'Phạm Lan' }); (window as any).tawny.voices = voices; again(m); await talkAgain(m); expect(shown(m)).toBe('Hùng? | Phạm Lan?');
  });
  it('gợi ý chưa xác nhận, chép lại ra giờ khác hẳn: tên theo giọng, vẫn là gợi ý', async () => {
    const n = await named(); again(n); await talkAgain(n); expect(shown(n)).toBe('Hùng? | Lan?'); forgetSplit(n); n.transcript = [['me', 'Chào', 0, 2], ['spk2', 'Một', 4, 14], ['spk2', 'Hai', 16, 26]];
    await split(n, [[4, 15, 0], [15, 27, 1]], [voice(HUNG), voice(LAN)]); expect(shown(n)).toBe('Hùng? | Lan?'); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 });
  });
  it('gợi ý đang chờ: chuyển một dòng, hay gộp rồi Hoàn tác, không làm mất mẫu của hồ sơ', async () => {
    const n = await named(); n.transcript = LINES([30, 45, 50]); forgetSplit(n); n.transcript = LINES([30, 45, 50]); await talkAgain(n); expect(shown(n)).toBe('Hùng? | Lan?');
    setSpeaker(n.id, 3, 'me'); await later(); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 }); setSpeaker(n.id, 2, 'spk2'); await settle(); await undoToast(); await later(); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 });
  });
  it('Hoàn tác lần gộp sau khi đã tách lại: không chạm giọng của lượt mới', async () => {
    const n = await named(); setSpeaker(n.id, 3, 'spk2'); await settle(); const calls = voices.set.mock.calls.length; const lines = n.transcript; again(n); await talkAgain(n); n.transcript = lines; await undoToast(); expect(voices.set.mock.calls.length).toBe(calls); expect(lines[3][0]).toBe('spk2'); expect(toasts().at(-1)).toMatch(/undo/i);
  });
  it('đang nghe lại mà lượt tách đổi: giọng vừa nghe không vào người của lượt mới', async () => {
    const n = await named(); setSpeaker(n.id, 1, 'spk3'); onListen = async () => { onListen = () => {}; again(n); await talkAgain(n); await name(n, { spk2: 'Vy' }); }; await later(); await later(); expect(voices.listen).toHaveBeenCalledTimes(1); expect(axes()).toEqual({ Lan: [LAN], 'Hùng': [HUNG], Vy: [HUNG] });
  });
  it('ghi đè trong lúc tách sau khi dừng ghi, đã chọn Chỉ giữ lời thoại: file mới và lời thoại mới còn nguyên', async () => {
    const n = note(); n.whisper = { post: true }; onRun = async () => { onRun = () => {}; await overwrite(n); }; const lines = () => JSON.stringify(n.transcript); let fresh = '';
    const run = onRun; onRun = async () => { await run(); n.transcript = [['spk2', 'Chào', 0, 2], ['spk2', 'cả nhà', 2, 4]]; fresh = lines(); }; result = { ok: true, segments: TALK }; clusters = [voice(LAN), voice(HUNG)];
    await postLive(n.id, { drop: true, then: 'enhance' }); await settle(); expect(n.audio?.id).toBe('a-2'); expect(lines()).toBe(fresh);
  });
  it('ghi trực tiếp: tên gõ lúc ghi còn sau khi dừng; gộp dòng sau khi tách không đổi lượt, đặt tên sau đó có đúng mẫu', async () => {
    const n = note(); n.transcript = []; delete n.audio; await live(n); await name(n, { spk2: 'Vy' }); n.audio = audio('a-2'); await liveDone(n, Promise.resolve({ ok: true, lines: 2 })); expect(n.speakers.spk2).toBe('Vy');
    result = { ok: true, segments: [[4, 15, 0], [28, 40, 1]] }; clusters = [voice(LAN), voice(HUNG)]; await postLive(n.id); await settle(); expect(shown(n)).toBe('Vy? | -'); await name(n, { spk3: 'Hùng' }); expect(await people()).toEqual({ Vy: 1, 'Hùng': 1 }); expect(axes()).toEqual({ Vy: [LAN], 'Hùng': [HUNG] });
  });
  it.each([['tắt Tách người nói', () => { recCfg().diarizeLocal = false; }], ['bộ tách lỗi', () => { result = { ok: false, kind: 'error' } as any; }], ['người dùng huỷ', () => { onRun = () => proc.ctrl!.abort(); }]])('chép lại rồi không tách được (%s): đổi tên không chạm hồ sơ của lượt trước', async (_t, set) => {
    const n = await named(); again(n); result = { ok: true, segments: TALK }; set(); expect(await diarizeNote(n.id, async () => ({ wav: new Uint8Array([1]), seconds: 60 }))).toBe(false); await name(n, { spk2: 'Vy' }); await later(); expect(n.speakers.spk2).toBe('Vy'); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 });
  });
  it('tách lại chỉ còn một người: tên theo giọng, là gợi ý; mẫu của người kia còn trong hồ sơ', async () => {
    const n = await named(); forgetSplit(n); n.transcript = LINES([30]); await split(n, [[28, 40, 0]], [voice(HUNG, 0.2)]); expect(shown(n)).toBe('Hùng?'); expect(await people()).toEqual({ Lan: 2, 'Hùng': 2 });
  });
  it('công tắc tắt: tên theo đúng người, không có nhãn gợi ý; bật lại thì tên đó cũng không tự vào hồ sơ', async () => {
    await s.erase(); const n = note(); await talk(n); await name(n, { spk2: 'Lan', spk3: 'Hùng' }); again(n); await talkAgain(n); expect(shown(n)).toBe('Hùng | Lan'); expect([profileName(n, 'spk2'), profileName(n, 'spk3')]).toEqual([null, null]);
    const m = note(); type(m, { spk2: 'Vy' }); await talk(m); speakersSave(m); expect(shown(m)).toBe('Vy | -'); expect(profileName(m, 'spk2')).toBeNull();
    await s.enable(); await name(n, {}); setSpeaker(n.id, 1, 'spk3'); await later(); expect(await people()).toEqual({}); await name(m, { spk2: 'Vy Lê' }); expect(profileName(m, 'spk2')).toBe('Vy Lê');
  });
  it('file ghi âm bị xoá mà lời thoại còn (Tự xoá, Chỉ giữ lời thoại): lượt giữ nguyên, đổi tên thì hồ sơ theo', async () => {
    const n = await named(); delete n.audio; await name(n, { spk2: 'Vy' }); expect(shown(n)).toBe('Vy | Hùng'); expect(await people()).toEqual({ Lan: 1, 'Hùng': 2, Vy: 1 });
  });
  it('lời thoại bị thay đúng lúc hỏi kho giọng: không ghi đè bản mới', async () => {
    const n = note(); const bind = voices.bind; (window as any).tawny.voices = { ...voices, bind: async (...a: any) => { const r = await (bind as any)(...a); n.transcript = LINES([50]); return r; } }; expect(await talk(n)).toBe(false); expect(n.transcript).toEqual(LINES([50]));
  });
  it('vào thùng rác lúc hỏi kho giọng, khôi phục, tách lại, đổi tên: mẫu đi theo', async () => {
    const n = await named(); again(n); const bind = voices.bind; (window as any).tawny.voices = { ...voices, bind: async (...a: any) => { const r = await (bind as any)(...a); state.notes = state.notes.filter(x => x !== n); return r; } }; expect(await talkAgain(n)).toBe(false);
    (window as any).tawny.voices = voices; state.notes.unshift(n); await talkAgain(n); expect(shown(n)).toBe('Hùng? | Lan?'); await name(n, { spk3: 'Vy' }); expect(await people()).toEqual({ Lan: 1, 'Hùng': 2, Vy: 1 });
  });
  it('việc trong biên bản: ghi đè thì giữ tên bằng chữ, tách lại đảo thứ tự thì theo đúng người', async () => {
    const act = (owner: string) => ({ text: 'Gửi báo giá', owner, done: false }); const n = await named(); n.enhanced = { summary: '', points: [], decisions: [], questions: [], actions: [act('spk2'), act('spk3'), act('me')] };
    again(n); await talkAgain(n); expect(n.enhanced.actions.map((a: any) => a.owner)).toEqual(['spk3', 'spk2', 'me']); await overwrite(n); expect(n.enhanced.actions.map((a: any) => a.otherOwner || a.owner)).toEqual(['Lan', 'Hùng', 'me']); expect(n.enhanced.actions[0].owner).toBe('me');
  });
  it('hộp Người nói mới mở trước khi tách xong, Lưu sau: không gán nhầm dòng', async () => {
    const n = note(); newSpeakerModal(n.id, 3); const f = document.querySelector('#t-spk-form') as HTMLFormElement; (f.elements.namedItem('name') as HTMLInputElement).value = 'Minh'; await talk(n); n.transcript.splice(1, 1); const who = JSON.stringify(n.transcript.map((l: any) => l[0]));
    newSpeakerSubmit(f); expect(toasts().at(-1)).toContain('Minh'); await later(); expect(JSON.stringify(n.transcript.map((l: any) => l[0]))).toBe(who); expect(await people()).toEqual({});
  });
});

describe('ghi chú và voices.json lưu bằng bản trước', () => {
  /** Bản trước không có split, namedIn ở ghi chú, và không có split ở mẫu */
  const legacy = (n: any) => { delete n.split; delete n.namedIn; const d = JSON.parse(readFileSync(file, 'utf8')); expect(d.profiles.length).toBeGreaterThan(0); };
  async function old() { const n = note(); s.hear('1:900', new Map([[0, voice(LAN)], [1, voice(HUNG)]]), s.gen); await s.bind('1:900', n.id, { spk2: 0, spk3: 1 }, []); await s.set(n.id, [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]); n.transcript[3][0] = 'spk3'; n.speakers = { spk2: 'Lan', spk3: 'Hùng' }; n.diarized = 'a-1'; legacy(n); return n; }
  it('đổi tên: mẫu đi theo như trước', async () => { const n = await old(); await name(n, { spk2: 'Vy' }); expect(await people()).toEqual({ Vy: 1, 'Hùng': 1 }); });
  it('chép lại, thứ tự đảo: tên theo người, mẫu theo giọng', async () => { const n = await old(); again(n); await talkAgain(n); expect(shown(n)).toBe('Hùng? | Lan?'); await name(n, { spk3: 'Vy' }); expect(await people()).toEqual({ Vy: 1, 'Hùng': 1 }); });
  it('app đóng giữa lúc chép lại và tách xong (splitNames): tên cũ theo giọng, tên vừa gõ được giữ', async () => {
    const n = await old(); n.transcript = LINES([4, 10, 30, 45]); delete n.diarized; n.splitNames = { spk2: 'Lan', spk3: 'Hùng' }; n.speakers.spk2 = 'Vy'; await talk(n); expect(shown(n)).toBe('Vy? | Hùng'); expect(n.splitNames).toBeUndefined();
  });
  it('bản trước đã ghi đè mà còn diarized của file cũ: đặt tên không chạm mẫu; tách file mới thì bỏ tên cũ', async () => {
    const n = await old(); n.audio = audio('a-2'); await name(n, { spk2: 'Vy' }); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
    const m = await old(); m.audio = audio('a-2'); m.tsource = 'whisper-pending'; m.transcript = LINES([5, 30]); await liveDone(m, Promise.resolve({ ok: true, lines: 3 })); await strangers(m); expect(shown(m)).toBe('- | -');
  });
});

describe('dòng chặn', () => {
  it('đang ghi âm thì chưa nghe lại file', async () => { const n = await named(); setSpeaker(n.id, 1, 'spk3'); await settle(); rec.active = true; await later(); expect(voices.listen).not.toHaveBeenCalled(); rec.active = false; await later(); expect(voices.listen).toHaveBeenCalled(); });
  it('tên đang giữ ở một người thì không điền cho người thứ hai có giọng gần giống', async () => {
    const n = note(); await talk(n); await name(n, { spk2: 'Lan' }); forgetSplit(n); n.transcript = LINES([4, 10, 30, 45]); await split(n, TALK, [voice(LAN, 0.1), voice(LAN, 0.5)]); expect(shown(n)).toBe('Lan | -');
  });
  it('giọng nghe xong sau khi xoá mẫu hay sau khi tách lại thì bị bỏ', async () => {
    s.hear('1:1', new Map([[0, voice(LAN)]]), s.gen); await s.bind('1:1', 'x', { spk2: 0 }, []); await s.set('x', [{ id: 'spk2', name: 'Lan' }]); await s.set('x', [{ id: 'spk2', redo: true, name: 'Lan' }]); const gen = s.gen;
    await s.clear(); await s.set('x', [{ id: 'spk2', name: 'Lan' }]); s.add('x', new Map([['spk2', voice(MAI)]]), gen); await s.set('x', [{ id: 'spk2', name: 'Lan', heard: true }]); expect(await people()).toEqual({});
    expect(s.wanted('x', 'spk2')).toBe(true); s.hear('1:2', new Map(), s.gen); await s.bind('1:2', 'x', { spk2: 0 }, []); expect(s.wanted('x', 'spk2')).toBe(false);
  });
  it('hồ sơ đổi tên qua ghi chú khác, rồi mới xoá: người chờ nghe lại dưới tên cũ, lần gộp chờ Hoàn tác, và người chưa có mẫu đều không tạo lại', async () => {
    const meet = async (n: string, v: Voice[]) => { s.hear(`1:${n}`, new Map(v.map((x, k) => [k, x])), s.gen); await s.bind(`1:${n}`, n, Object.fromEntries(v.map((_, k) => [`spk${k + 2}`, k])), []); }; const put = (n: string, id: string, as: string) => s.set(n, [{ id, name: as }]);
    const heard = async (n: string) => { s.add(n, new Map([['spk2', voice(LAN)]]), s.gen); await s.set(n, [{ id: 'spk2', name: 'Lan', heard: true }]); };
    // Đổi tên trước, chuyển dòng sau: tên chờ là "Lan", hồ sơ là "Phạm Lan"
    await meet('a', [voice(LAN)]); await put('a', 'spk2', 'Lan'); await meet('b', [voice(LAN)]); await put('b', 'spk2', 'Phạm Lan'); await s.set('a', [{ id: 'spk2', redo: true, name: 'Lan' }]); await forget('Phạm Lan'); await heard('a'); expect(await people()).toEqual({});
    // Chưa nghe được giọng nào của "Lan"
    await put('c', 'spk2', 'Lan'); await meet('d', [voice(LAN)]); await put('d', 'spk2', 'Lan'); await meet('e', [voice(LAN)]); await put('e', 'spk2', 'Phạm Lan'); await forget('Phạm Lan'); await heard('c'); expect(await people()).toEqual({});
    // Gộp Lan vào Hùng, hồ sơ Lan đổi tên rồi bị xoá, Hoàn tác
    for (const n of ['g', 'h']) { await meet(n, [voice(LAN), voice(HUNG)]); await put(n, 'spk2', 'Lan'); await put(n, 'spk3', 'Hùng'); } await s.set('g', [{ id: 'spk2', to: 'spk3', name: 'Hùng' }]); await meet('i', [voice(LAN)]); await put('i', 'spk2', 'Phạm Lan'); await forget('Phạm Lan');
    await s.set('g', [{ id: 'spk2', to: 'spk3', back: true, name: 'Lan' }]); expect(await people()).toEqual({ 'Hùng': 2 });
  });
  it('kho giọng: tên đang giữ không điền lần hai; tách lại thì bỏ lần gộp đang chờ Hoàn tác', async () => {
    const meet = (v: Voice[]) => { s.hear('1:7', new Map(v.map((x, k) => [k, x])), s.gen); return s.bind('1:7', 'n', { spk2: 0, spk3: 1 }, []); };
    await meet([voice(LAN), voice(HUNG)]); await s.set('n', [{ id: 'spk2', name: 'Lan' }]); expect(await meet([voice(LAN), voice(LAN, 0.5)])).toEqual({ names: {}, kept: ['spk2'] });
    await meet([voice(LAN), voice(HUNG)]); await s.set('n', [{ id: 'spk3', name: 'Hùng' }]); await s.set('n', [{ id: 'spk2', to: 'spk3', name: 'Hùng' }]); const was = await people(); await meet([voice(LAN), voice(HUNG)]); const now = await people(); expect(now).toEqual(was); await s.set('n', [{ id: 'spk2', to: 'spk3', back: true, name: 'Lan' }]); expect(await people()).toEqual(was);
    await s.clear(); await meet([voice(LAN), voice(HUNG)]); await s.set('n', [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]); await s.set('n', [{ id: 'spk2', to: 'spk3', name: 'Hùng' }]); await meet([voice(MAI), voice(LAN)]); await s.set('n', [{ id: 'spk2', to: 'spk3', back: true, name: 'Lan' }]); expect(await people()).toEqual({ 'Hùng': 2 });
  });
});

/* Chỗ mới đổi file ghi âm hay thay cả lời thoại mà quên lượt tách thì test này đỏ. */
describe('mọi chỗ đổi file ghi âm hay thay lời thoại đi qua replaceContent', () => {
  const sources = import.meta.glob('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const found = (re: RegExp) => Object.entries(sources).flatMap(([f, text]) => [...text.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '').matchAll(re)].map(m => `${f.replace('../../src/', '')}: ${m[0].replace(/\s+/g, ' ')}`)).sort();
  // Mọi phép gán, vế phải là gì cũng bắt: `= []` là cách viết đã gây lỗi ghi đè
  const LINES_SET = /[\w!)]+(?:\.transcript|\[['"]transcript['"]\])!?\s*=(?![=>])\s*[\w.[]+|\.transcript!?\.length\s*=(?!=)|\.transcript!?\.splice\(\s*0\s*[,)]|Object\.assign\(\w+, \{[^;]*\btranscript\b|delete \w+!?\.transcript\b/g;
  it.each(['n.transcript = []', 'n.transcript = [...a]', "n['transcript'] = x", 'n.transcript! = lines', 'n.transcript.length = 0', 'n.transcript.splice(0, 9)', 'n.transcript.splice(0)', 'Object.assign(n, { transcript: [] })', 'delete n.transcript'])('mẫu quét bắt được: %s', code => { expect(code.match(LINES_SET)).not.toBeNull(); });
  it.each(['n.transcript === x', 'n.transcript.splice(i, 1)', 'n.transcript.length === 0', 'n.transcript.map(l => l)'])('mẫu quét bỏ qua: %s', code => { expect(code.match(LINES_SET)).toBeNull(); });
  it('thay lời thoại', () => {
    expect(found(LINES_SET)).toEqual([
      'agents/view.ts: a.transcript = false', 'agents/view.ts: cfg.transcript = d.transcript', 'agents/view.ts: draft.transcript = tr.checked', // công tắc "gửi kèm lời thoại"
      'data/store.ts: n.transcript = Array.isArray', 'data/store.ts: n.transcript = Array.isArray', // đọc ghi chú từ đĩa
      'transcript/voice-names.ts: n.transcript = by.lines', 'transcript/voice-names.ts: n.transcript = lines',
      'transcript/whisper.ts: cur.transcript = mergeTurns', // gộp dòng cùng người nói
    ]);
  });
  it('đổi file', () => {
    expect(found(/\.audio!?\s*=(?!=)|\[['"]audio['"]\]\s*=(?!=)|Object\.assign\(\w+, \{[^;]*\baudio\b|delete \w+!?\.audio\b/g).map(x => x.slice(0, 61))).toEqual([
      'events/click.ts: delete c.audio', // nhân đôi ghi chú: bản sao không có file
      'recording/files.ts: delete n.audio', 'recording/files.ts: delete n.audio', // dropAudio, detachAudio: file mất, lời thoại và lượt giữ nguyên
      'transcript/import.ts: Object.assign(n, { inbox: f.hash, audio', // ghi chú vừa tạo từ thư mục nhập tự động
      'transcript/voice-names.ts: .audio =',
    ]);
    expect(found(/\bdetachAudio\s*\(/g)).toEqual(['recording/files.ts: detachAudio(', 'recording/files.ts: detachAudio(', 'transcript/voice-names.ts: detachAudio(']); // files.ts: hàm, và Tự xoá file quá hạn (lời thoại giữ nguyên)
  });
  it('các chỗ gọi', () => {
    expect(found(/\breplaceContent\((?:n|to), \{ \w+/g)).toEqual([
      'events/click.ts: replaceContent(n, { lines', 'recording/capture.ts: replaceContent(n, { audio', 'recording/capture.ts: replaceContent(n, { audio', 'recording/capture.ts: replaceContent(n, { lines', 'recording/capture.ts: replaceContent(to, { audio',
      'recording/held.ts: replaceContent(n, { audio', 'recording/recovery.ts: replaceContent(n, { audio', 'transcript/import.ts: replaceContent(n, { audio', 'transcript/import.ts: replaceContent(n, { audio', 'transcript/whisper.ts: replaceContent(n, { lines',
    ]);
  });
});
