import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSysPort } from './helpers/sysaudio';
import { FakeAudioContext, FakeMediaRecorder, installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { inReview, rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { recSaving } from '../../src/data/unsaved';
import { AudioDB } from '../../src/data/audio-db';
import { onShortcutKey } from '../../src/events/keys';
import { deleteNote } from '../../src/events/trash';
import { render } from '../../src/router';
import { nextMeeting } from '../../src/screens/home';
import { noteMenu } from '../../src/screens/editor';
import { restoreBlocked } from '../../src/screens/restore';
import { importAudio, importTranscriptFile } from '../../src/transcript/import';
import { closeModal } from '../../src/overlays/modal';
import { trashed } from '../../src/data/trash';
import { fresh } from '../../src/data/store';
import type { SysAudioPort, SysAudioResult } from '../../src/platform/bridge';
import { media, QUALITY, recStop, recTogglePause, startCapture, stopSettled } from '../../src/recording/capture';
import { sysProbe } from '../../src/recording/sys-perm';
import { getMic, listMics } from '../../src/recording/devices';
import { DRAIN_MS, startSysAudio, stopSysAudio, tryDisplayMedia } from '../../src/recording/sysaudio';
import { SampleRing, SysAudioQueue } from '../../src/recording/sysaudio-worklet';
import { toWav16k } from '../../src/transcript/whisper';

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));

/* ---------- Cầu nối sysAudio giả ---------- */
/** portWhen: 'before' gửi port trước khi start trả về, 'after' ngay sau, 'never' không gửi */
function fakeApi(result: SysAudioResult | Error, portWhen: 'before' | 'after' | 'never' = 'before') {
  const port = fakeSysPort();
  const api = {
    probe: vi.fn(async () => ({ ok: true as const })),
    start: vi.fn(async (onPort: (p: SysAudioPort) => void) => {
      if (result instanceof Error) throw result;
      if (result.ok && portWhen === 'before') onPort(port);
      if (result.ok && portWhen === 'after') setTimeout(() => onPort(port), 10);
      return result;
    }),
    stop: vi.fn(async () => {}),
  };
  return { api, port };
}

/* ---------- AudioContext có ChannelMerger và AudioWorklet ---------- */
class FakeWorkletNode {
  static instances: FakeWorkletNode[] = [];
  port = { postMessage: vi.fn(), close: vi.fn(), onmessage: null as null | ((e: { data: unknown }) => void) };
  connected: any[] = [];
  disconnect = vi.fn();
  constructor(public ctx: any, public name: string, public opts: any) { FakeWorkletNode.instances.push(this); }
  connect(node: any, out = 0, input = 0) { this.connected.push([node, out, input]); }
}
class MixContext extends FakeAudioContext {
  static addModule = vi.fn(async (_url: string) => {});
  static rejectRate = false;
  sampleRate: number; merger: any = null; dest: any = null;
  audioWorklet = { addModule: (u: string) => MixContext.addModule(u) };
  constructor(o?: { sampleRate?: number }) {
    super();
    if (o?.sampleRate && MixContext.rejectRate) throw new Error('rate');
    this.sampleRate = o?.sampleRate ?? 44100;
  }
  createChannelMerger(n: number) { this.merger = { n, inputs: [] as any[], outs: [] as any[], connect: (d: any) => { this.merger.outs.push(d); if (!this.merger.out) this.merger.out = d; } }; return this.merger; }
  createMediaStreamSource(stream: any) {
    const src = super.createMediaStreamSource(stream);
    // Âm thanh tab đi qua new MediaStream(tracks): lấy tên từ track
    const id = stream.deviceId ?? stream.tracks?.[0]?.deviceId;
    return { connect: (node: any, out?: number, input?: number) => { if (node === this.merger) node.inputs[input!] = id; else src.connect(node); } };
  }
  createMediaStreamDestination() { this.dest = { ...super.createMediaStreamDestination(), channelCount: 1 }; return this.dest; }
}
const ctx = () => FakeAudioContext.instances[FakeAudioContext.instances.length - 1] as MixContext;
const recorder = () => FakeMediaRecorder.instances[FakeMediaRecorder.instances.length - 1];

function desktop(api?: any) { (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper: null, ...(api ? { sysAudio: api } : {}) }; }
function displayMedia(withAudio: boolean | 'throw') {
  const gdm = vi.fn(async () => {
    if (withAudio === 'throw') throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const tab = { kind: 'audio', deviceId: 'tab', stop: vi.fn(), onended: null };
    const vid = { kind: 'video', stop: vi.fn(), onended: null };
    return { getTracks: () => withAudio ? [tab, vid] : [vid], getAudioTracks: () => withAudio ? [tab] : [], deviceId: 'tab', level: 0 };
  });
  (navigator.mediaDevices as any).getDisplayMedia = gdm;
  return gdm;
}
function newNote() { const n: any = blankNote('Họp có người bên kia'); state.notes.unshift(n); return n; }
async function start(n: any) { await startCapture(n, (await getMic()) as unknown as FakeStream); }
async function stop() { recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(0); }

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().source = 'mic-tab';
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  Object.assign(media, { stream: null, display: null, sys: null, channels: '', recorder: null, chunks: [], ctx: null, analyser: null });
  installMedia({ 'default': 0.05 });
  vi.stubGlobal('AudioContext', MixContext);
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
  FakeWorkletNode.instances = []; MixContext.addModule.mockReset(); MixContext.addModule.mockResolvedValue(undefined); MixContext.rejectRate = false;
  await listMics();
  // macOS đã cho phép thu âm thanh hệ thống (#284: chưa chắc có quyền thì chờ tiếng đầu tiên, tests/unit/two-tracks.test.ts)
  Object.assign(sysProbe, { res: { ok: true, permission: 'granted' }, at: Date.now(), pending: null });
});
afterEach(() => { if (rec.active) recStop('user', { discard: true }); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('SampleRing: ring buffer của worklet', () => {
  it('lấy ra đúng thứ tự, thiếu dữ liệu thì phần còn lại là im lặng', () => {
    const r = new SampleRing(8); r.push(Float32Array.from([0.1, 0.2, 0.3]));
    const out = new Float32Array(5).fill(9);
    expect(r.pull(out)).toBe(3);
    expect(Array.from(out)).toEqual([0.1, 0.2, 0.3, 0, 0].map(Math.fround));
    expect(r.size).toBe(0);
  });
  it('đầy thì bỏ mẫu cũ nhất', () => {
    const r = new SampleRing(4); r.push(Float32Array.from([1, 2, 3, 4, 5, 6]));
    const out = new Float32Array(4); r.pull(out);
    expect(Array.from(out)).toEqual([3, 4, 5, 6]);
  });
  it('drop bỏ phần cũ để giảm trễ', () => {
    const r = new SampleRing(10); r.push(Float32Array.from([1, 2, 3, 4, 5]));
    r.drop(3); expect(r.size).toBe(2);
    const out = new Float32Array(2); r.pull(out); expect(Array.from(out)).toEqual([4, 5]);
  });
  it('step khác 1 thì nội suy tuyến tính', () => {
    const r = new SampleRing(10); r.push(Float32Array.from([0, 1, 2, 3]));
    const out = new Float32Array(4); r.pull(out, 0.5);
    expect(Array.from(out)).toEqual([0, 0.5, 1, 1.5]);
  });
});

/* Helper phát đều `RATE` mẫu mỗi giây; giá trị mỗi mẫu là số thứ tự của nó (giây × 1000 + 1), nên đầu ra cho biết mẫu nào mất và trễ bao nhiêu */
describe('SysAudioQueue: mẩu tới trễ trong lúc ghi', () => {
  const RATE = 1280; const Q = 128; const CHUNK = RATE / 10;
  type Src = (n: number) => number;
  const loud: Src = n => n + 1;
  /** Chạy từ giây 0. live: giây bắt đầu ghi. stall: trong [from, to) không mẩu nào tới worklet, rồi tới cùng lúc. freeze: luồng âm thanh đứng, worklet không phát.
      pause: tạm dừng trong [from, to), recorder không ghi đầu ra lúc đó. stop: dừng ghi ở giây này rồi phát nốt. back: từ giây này giờ hệ thống lùi 10 giây.
      Trả đầu ra từ lúc ghi, mỗi khung 0,1 giây */
  function run({ secs, live = 1, stall = [0, 0], freeze = [0, 0], src = loud, pause = [Infinity, Infinity], stop = Infinity, back = Infinity }: { secs: number; live?: number; stall?: number[]; freeze?: number[]; src?: Src; pause?: number[]; stop?: number; back?: number }) {
    const clock = (s: number) => Math.round((s >= back ? s - 10 : s) * 1000); let t = 0;
    const q = new SysAudioQueue(RATE, { clock: () => clock(t / 10) }); const out: number[] = []; let wait: [Float32Array, number][] = []; let paused = false;
    for (; t < secs * 10 && !q.drained; t++) {
      const from = t / 10; const at = (t + 1) / 10;
      if (from === live) q.live(clock(from));
      if (from === pause[0]) { q.hold(clock(from)); paused = true; }
      if (from === pause[1]) { q.live(clock(from)); paused = false; }
      if (from === stop) { q.drain(clock(from)); paused = false; }
      wait.push([Float32Array.from({ length: CHUNK }, (_, i) => src(t * CHUNK + i)), clock(at)]);
      if (!(at > stall[0]! && at < stall[1]!)) { for (const [pcm, ms] of wait) q.push(pcm, ms); wait = []; }
      if (from >= freeze[0]! && from < freeze[1]!) continue;
      const f = new Float32Array(Q); q.pull(f); if (from >= live && !paused) out.push(...f);
    }
    return { out, q };
  }
  /** Số thứ tự mẫu không có trong đầu ra (lệch dưới 2 mẫu do nội suy lúc phát nhanh) */
  const missing = (out: number[]) => { const heard = out.filter(x => x > 0).sort((a, b) => a - b); let lost = 0; for (let i = 1; i < heard.length; i++) lost += Math.max(0, heard[i]! - heard[i - 1]! - 2); return Math.round(lost); };
  const lag = (out: number[], live = 1) => (live * RATE + out.length - out.at(-1)!) / RATE;

  it.each([0.3, 0.7, 1.5, 4.5])('đứng %s giây: không mất mẫu nào', s => { const { out } = run({ secs: 12, stall: [3, 3 + s] }); expect(missing(out)).toBe(0); });
  it('nguồn có tiếng liên tục, trễ 1,5 giây: khớp lại với micro trong 35 giây, không mất mẫu', () => {
    const { out } = run({ secs: 40, stall: [3, 4.5] }); expect(missing(out)).toBe(0);
    expect(lag(run({ secs: 6, stall: [3, 4.5] }).out)).toBeGreaterThan(1); expect(lag(out)).toBeLessThan(0.3);
  });
  it('có khoảng im thì khớp lại ngay ở đó, không bỏ tiếng', () => {
    // Im trong giây 6–8
    const src: Src = n => (n >= 6 * RATE && n < 8 * RATE ? 0 : n + 1);
    const { out } = run({ secs: 10, stall: [3, 4.5], src }); expect(lag(out)).toBeLessThan(0.3);
    const words = out.filter(x => x > 0);
    // Nội suy ở ranh giới im lặng ra một giá trị lẻ, có thể nhỏ hơn mẫu đầu tiên
    expect(missing(words.filter(x => x >= out[0]! && x <= 6 * RATE))).toBe(0); expect(missing(words.filter(x => x > 8 * RATE))).toBe(0);
  });
  it('quá 5 giây: bộ nhớ không tăng thêm, file vẫn đúng độ dài, chỉ mất phần cũ quá giới hạn', () => {
    const { out, q } = run({ secs: 14, stall: [3, 11] }); expect(q.ring.capacity).toBe(5 * RATE);
    expect(out).toHaveLength(13 * RATE); const lost = missing(out) / RATE; expect(lost).toBeGreaterThan(2.5); expect(lost).toBeLessThan(3.5);
  });
  it('phần dồn lúc đếm ngược không vào bản ghi, kể cả khi tới worklet sau lúc bắt đầu', () => {
    for (const stall of [[0, 3.95], [0, 4.25]]) { const { out } = run({ secs: 6, live: 4, stall }); const first = out.find(x => x > 0)!; expect(first).toBeGreaterThan(3.4 * RATE); expect(lag(out, 4)).toBeLessThan(0.55); }
  });
  /** Nội suy ở chỗ nối hai đoạn ra một mẫu có giá trị nằm giữa: lệch tới 2 mẫu ở mỗi chỗ nối là bình thường */
  const edge = (n: number) => (n <= 2 ? 0 : n);
  /** Mẫu thu trong [from, to) giây có trong đầu ra */
  const within = (out: number[], from: number, to: number) => edge(out.filter(x => x > from * RATE + 1 && x < to * RATE).length);
  /** Thiếu bao nhiêu mẫu của đoạn [from, to) giây. Lúc phát nhanh, đầu ra có ít mẫu hơn 5% nên đếm chỗ hở, không đếm số mẫu */
  const lostIn = (out: number[], from: number, to: number) => edge(missing([from * RATE, ...out.filter(x => x > from * RATE && x <= to * RATE), to * RATE]));

  it.each([
    ['luồng âm thanh đứng 3 giây rồi tạm dừng', { freeze: [3, 6], pause: [7, 8.5] }],
    ['mẩu thu trước lúc tạm dừng tới worklet trong lúc tạm dừng', { stall: [3, 7.5], pause: [7, 8.5] }],
    ['mẩu thu trước lúc tạm dừng tới worklet sau khi ghi tiếp', { stall: [5, 8.95], pause: [7, 8.5] }],
    ['không trễ', { pause: [7, 8.5] }],
  ])('tạm dừng, %s: giữ đủ tiếng trước đó, không có tiếng thu lúc tạm dừng', (_name, o) => {
    const { out } = run({ secs: 20, ...o }); expect(lostIn(out, 1, 7)).toBe(0); expect(within(out, 7, 8.5)).toBe(0); expect(lostIn(out, 8.5, 15)).toBe(0);
  });
  it.each([10, 50, 90])('bắt đầu ghi %s ms sau mẩu gần nhất: tiếng ở đầu file liền mạch', ms => {
    const q = new SysAudioQueue(RATE); const out: number[] = [];
    for (let t = 0; t < 30; t++) { q.push(Float32Array.from({ length: CHUNK }, (_, i) => t * CHUNK + i + 1), (t + 1) * 100); if (t === 9) q.live(1000 + ms); const f = new Float32Array(Q); q.pull(f); if (t >= 9) out.push(...f); }
    expect(missing(out)).toBe(0);
  });
  it.each([20, 40, 60, 80, 95])('mẩu cuối trước lúc ghi được đọc trễ %s ms: tiếng ở đầu file liền mạch', late => {
    const q = new SysAudioQueue(RATE); const out: number[] = [];
    for (let t = 0; t < 30; t++) { q.push(Float32Array.from({ length: CHUNK }, (_, i) => t * CHUNK + i + 1), (t + 1) * 100 + (t === 9 ? late : 0)); if (t === 9) q.live(1000 + late); const f = new Float32Array(Q); q.pull(f); if (t >= 9) out.push(...f); }
    expect(missing(out)).toBe(0);
  });
  it('ghi thử không gọi live: trễ thì bỏ phần cũ, không dồn tới 5 giây', () => {
    const q = new SysAudioQueue(RATE); for (let t = 0; t < 40; t++) q.push(new Float32Array(CHUNK).fill(1), (t + 1) * 100); expect(q.ring.size / RATE).toBeLessThanOrEqual(0.5); expect(q.late).toBe(false);
  });
  it('tạm dừng hai lần lúc đang trễ: giữ đủ ba đoạn được ghi, bỏ hai đoạn tạm dừng', () => {
    const q = new SysAudioQueue(RATE); q.live(0); const out: number[] = [];
    // Mọi mẩu tới sau cả hai lần tạm dừng [1, 2) và [2,5, 3,5)
    q.hold(1000); q.live(2000); q.hold(2500); q.live(3500);
    for (let t = 0; t < 45; t++) q.push(Float32Array.from({ length: CHUNK }, (_, i) => t * CHUNK + i + 1), (t + 1) * 100);
    for (let i = 0; i < 40; i++) { const f = new Float32Array(Q); q.pull(f); out.push(...f); }
    expect([lostIn(out, 0, 1), lostIn(out, 2, 2.5), lostIn(out, 3.5, 4.5)]).toEqual([0, 0, 0]); expect(within(out, 1, 2) + within(out, 2.5, 3.5)).toBe(0);
  });
  it('mẩu thu sau lúc tạm dừng tới worklet trước tin tạm dừng: vẫn bị bỏ', () => {
    const q = new SysAudioQueue(RATE); q.live(0); for (let t = 0; t < 10; t++) q.push(Float32Array.from({ length: CHUNK }, (_, i) => t * CHUNK + i + 1), (t + 1) * 100);
    q.hold(850); q.live(2000); const f = new Float32Array(RATE * 2); q.pull(f); expect(Math.max(...f)).toBeCloseTo(0.85 * RATE, -1);
  });

  it('dừng ghi lúc đang trễ: phát nốt tiếng thu trước đó rồi báo xong, không có tiếng thu sau đó', () => {
    for (const o of [{ freeze: [3, 6], stop: 7 }, { stall: [3, 6.95], stop: 7 }]) {
      const { out, q } = run({ secs: 20, ...o }); expect(q.drained).toBe(true); expect(lostIn(out, 1, 7)).toBe(0); expect(Math.max(...out)).toBeLessThanOrEqual(7 * RATE + 1);
      // Trễ tối đa khoảng 4,5 giây, cộng đoạn im lặng cuối
      expect(out.length / RATE).toBeLessThan(6 + 5);
    }
  });
  it('dừng ghi trong lúc tạm dừng: phát nốt phần thu trước lúc tạm dừng', () => {
    const { out, q } = run({ secs: 20, freeze: [3, 6], pause: [7, Infinity], stop: 8.5 }); expect(q.drained).toBe(true); expect(lostIn(out, 1, 7)).toBe(0); expect(within(out, 7, 20)).toBe(0);
  });
  it('late: chỉ bật khi trễ, tắt khi đã khớp lại', () => {
    const late = (o: Parameters<typeof run>[0]) => run(o).q.late; expect(late({ secs: 10 })).toBe(false);
    expect(late({ secs: 6, freeze: [3, 5] })).toBe(true); expect(late({ secs: 10, freeze: [3, 5], src: n => (n > 6 * RATE ? 0 : n + 1) })).toBe(false);
    // Luồng âm thanh còn đứng: pull không chạy, push phải tự báo
    expect(late({ secs: 5, freeze: [3, 9] })).toBe(true);
  });

  it('nguồn nhỏ tiếng (biên độ 0,01): đang trễ vẫn không bị bỏ như im lặng', () => {
    const src: Src = n => 0.01 * Math.sin(2 * Math.PI * n / 16); const sound = (out: number[]) => out.reduce((s, x) => s + x * x, 0);
    const { out } = run({ secs: 20, freeze: [3, 6], stop: 7, src }); const whole = run({ secs: 7, src });
    // Phát nhanh 5% nên phần phát nốt ngắn hơn một chút
    expect(sound(out) / sound(whole.out)).toBeGreaterThan(0.9);
  });
  // Ghi từ giây 1, luồng âm thanh đứng trong giây 4–6, tạm dừng trong giây 7–8,5. 7: lùi giữa mẩu cuối và lúc bấm
  it.each([1.05, 1.5, 5, 7, 7.05, 7.5, 8.55, 9])('giờ hệ thống lùi 10 giây ở giây %s, đang trễ: không mất tiếng, không lọt tiếng lúc tạm dừng', back => {
    const { out } = run({ secs: 20, back, freeze: [4, 6], pause: [7, 8.5] });
    expect(lostIn(out, 1.2, 7)).toBe(0); expect(within(out, 7, 8.5)).toBe(0); expect(lostIn(out, 8.7, 15)).toBe(0);
  });
});

describe('SysAudioQueue: dừng ghi, trường hợp hiếm', () => {
  const RATE = 1280;
  it('giờ hệ thống lùi 10 giây ngay trước lúc dừng: vẫn phát nốt đủ hàng chờ', () => {
    const q = new SysAudioQueue(RATE, { clock: () => -5000 }); q.live(0); for (let t = 0; t < 30; t++) q.push(new Float32Array(128).fill(1), (t + 1) * 100);
    q.drain(-5000); expect(q.ring.size).toBe(3 * RATE);
  });
  it('luồng âm thanh đứng qua lúc tạm dừng: bỏ hết mẩu thu sau lúc bấm, dù nhiều hơn 0,5 giây', () => {
    const q = new SysAudioQueue(RATE, { clock: () => 3000 }); q.live(0); for (let t = 0; t < 30; t++) q.push(new Float32Array(128).fill(1), (t + 1) * 100);
    q.hold(1000); expect(q.ring.size).toBe(RATE);
  });
  it('hết hàng chờ rồi mới phát thêm 0,15 giây im lặng trước khi báo xong: mẫu cuối kịp tới recorder', () => {
    const q = new SysAudioQueue(RATE); q.live(0); q.push(new Float32Array(128).fill(1), 100); q.drain(100); const pull = (n: number) => q.pull(new Float32Array(n));
    pull(128); expect(q.ring.size).toBeLessThan(2); expect(q.drained).toBe(false); pull(32); expect(q.drained).toBe(false); pull(128); expect(q.drained).toBe(true);
  });
  it('worklet báo trễ ngay khi nhận mẩu, không chờ process: luồng âm thanh còn đứng lúc bấm dừng', async () => {
    let Processor: any; const sent: unknown[] = [];
    vi.stubGlobal('AudioWorkletProcessor', class { port = { postMessage: (m: unknown) => sent.push(m), onmessage: null as any }; }); vi.stubGlobal('registerProcessor', (_n: string, c: unknown) => { Processor = c; });
    vi.resetModules(); await import('../../src/recording/sysaudio-worklet'); const p = new Processor({ processorOptions: { sourceRate: RATE, contextRate: RATE } });
    const pcm: any = { close() {} }; p.port.onmessage({ data: { pcm } }); p.port.onmessage({ data: { do: 'live', at: 0 } });
    pcm.onmessage({ data: { pcm: new Float32Array(RATE).buffer, at: 1000 } }); expect(sent).toEqual([{ late: true }]);
    vi.stubGlobal('registerProcessor', undefined); vi.stubGlobal('AudioWorkletProcessor', undefined);
  });
});

describe('startSysAudio: chờ port của helper', () => {
  it('không có cầu nối thì missing', async () => {
    expect(await startSysAudio(undefined)).toEqual({ ok: false, kind: 'missing' });
  });
  it('port tới trước khi start trả về', async () => {
    const { api, port } = fakeApi({ ok: true, sampleRate: 48000 });
    expect(await startSysAudio(api)).toMatchObject({ port, sampleRate: 48000 });
  });
  it('port tới ngay sau khi start trả về', async () => {
    const { api, port } = fakeApi({ ok: true, sampleRate: 48000 }, 'after');
    const p = startSysAudio(api); await vi.advanceTimersByTimeAsync(20);
    expect(await p).toMatchObject({ port });
  });
  it('port không tới thì dừng helper và trả error', async () => {
    const { api } = fakeApi({ ok: true, sampleRate: 48000 }, 'never');
    const p = startSysAudio(api, 500); await vi.advanceTimersByTimeAsync(600);
    expect(await p).toEqual({ ok: false, kind: 'error' });
    expect(api.stop).toHaveBeenCalled();
  });
  it('helper báo lỗi thì giữ kind, start ném lỗi thì error', async () => {
    expect(await startSysAudio(fakeApi({ ok: false, kind: 'permission' }).api)).toEqual({ ok: false, kind: 'permission' });
    expect(await startSysAudio(fakeApi({ ok: false, kind: 'unsupported' }).api)).toEqual({ ok: false, kind: 'unsupported' });
    expect(await startSysAudio(fakeApi(new Error('ipc')).api)).toEqual({ ok: false, kind: 'error' });
  });
});

describe('tryDisplayMedia: kind của helper → có thử getDisplayMedia không', () => {
  it.each([['missing', true], ['unsupported', true], ['error', true], ['nodata', true], ['permission', false]] as const)('%s → %s', (kind, expected) => {
    expect(tryDisplayMedia(kind)).toBe(expected);
  });
});

describe('startCapture desktop, nguồn Micro và âm thanh của máy', () => {
  it('tawny-helper chạy được: không gọi getDisplayMedia, ghi 2 kênh (0 micro, 1 máy)', async () => {
    const { api, port } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); const gdm = displayMedia(true);
    await start(newNote());
    expect(api.start).toHaveBeenCalledTimes(1);
    expect(gdm).not.toHaveBeenCalled();
    const c = ctx(); const node = FakeWorkletNode.instances[0];
    expect(c.sampleRate).toBe(48000);
    // Hai worklet: âm thanh của máy, và lời thoại trực tiếp (#61) nghe đồ thị trộn 2 kênh
    expect(MixContext.addModule).toHaveBeenCalledTimes(2);
    expect(node.name).toBe('tawny-sysaudio');
    expect(node.opts).toMatchObject({ numberOfInputs: 0, outputChannelCount: [1], processorOptions: { sourceRate: 48000, contextRate: 48000 } });
    const tap = FakeWorkletNode.instances.find(x => x.name === 'tawny-live-tap')!;
    expect(tap.opts).toMatchObject({ numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, processorOptions: { stereoIsSys: true } });
    expect(c.merger.outs).toEqual([c.dest, tap]);
    expect(c.merger.n).toBe(2);
    expect(c.merger.inputs[0]).toBe('default');
    expect(node.connected).toContainEqual([c.merger, 0, 1]);
    expect(node.connected.some(([d]) => d === media.analyser)).toBe(true);
    expect(c.merger.out).toBe(c.dest); expect(c.dest.channelCount).toBe(2);
    expect(recorder().stream).toBe(c.dest.stream);
    expect(recorder().options.audioBitsPerSecond).toBe(QUALITY[recCfg().quality].bps);
    expect(toasts()).toContain('Recording started: mic and system audio.');
    // Port mang PCM được chuyển hẳn vào worklet: trang không đụng tới PCM nên trang đứng thì không mất tiếng
    expect(node.port.postMessage.mock.calls[0]).toEqual([{ pcm: port.pcm }, [port.pcm]]);
    // Recorder bắt đầu thì worklet bỏ phần dồn lúc đếm ngược và giữ mọi mẫu từ đây
    expect(node.port.postMessage.mock.calls[1]).toEqual([{ do: 'live', at: Date.now() }]);
    expect(node.port.postMessage).toHaveBeenCalledTimes(2);
  });

  it('tạm dừng và ghi tiếp: worklet nhận giờ của từng lần bấm', async () => {
    const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true);
    await start(newNote()); const sent = FakeWorkletNode.instances[0].port.postMessage; sent.mockClear();
    recTogglePause(); const at = Date.now(); expect(sent.mock.calls).toEqual([[{ do: 'hold', at }]]);
    // Recorder ghi lại rồi worklet mới phát: phát trước thì phần đầu không vào file
    const was: string[] = []; sent.mockImplementation(() => { was.push(recorder().state); });
    await vi.advanceTimersByTimeAsync(1500); recTogglePause(); expect(sent.mock.calls.slice(1)).toEqual([[{ do: 'live', at: at + 1500 }]]); expect(was).toEqual(['recording']);
  });

  it('helper chết giữa chừng: báo, vẫn ghi tiếp', async () => {
    const { api, port } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true);
    await start(newNote());
    port.end();
    expect(toasts()).toContain('System audio was cut off. Still recording from the mic.');
    expect(rec.active).toBe(true); expect(rec.other).toBe('ended');
  });

  it('dừng ghi: dừng helper, đóng port, tháo worklet, lưu channels', async () => {
    const { api, port } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true);
    const n = newNote(); await start(n);
    const node = FakeWorkletNode.instances[0];
    await vi.advanceTimersByTimeAsync(1000); await stop();
    expect(api.stop).toHaveBeenCalledTimes(1);
    expect(port.close).toHaveBeenCalled();
    expect(node.port.postMessage).toHaveBeenCalledWith('stop');
    expect(node.disconnect).toHaveBeenCalled();
    expect(media.sys).toBeNull();
    expect(n.audio.channels).toBe('mic+system');
  });

  describe('dừng ghi lúc tiếng của người khác đang trễ', () => {
    /** Ghi 10 giây, rồi worklet báo đang trễ */
    async function late() {
      const { api, port } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); const n = newNote(); await start(n); await vi.advanceTimersByTimeAsync(10_000);
      const node = FakeWorkletNode.instances[0]; const say = (data: unknown) => node.port.onmessage!({ data }); say({ late: true });
      const sent = () => node.port.postMessage.mock.calls.map(c => c[0].do ?? c[0]); return { api, port, n, say, sent, mic: media.stream as FakeStream, rec: recorder() };
    }
    const end = (o: Parameters<typeof recStop>[1] = {}) => recStop('user', { silentReview: true, ...o });

    it('recorder chạy tiếp tới khi worklet phát hết; micro và helper dừng ngay, giao diện báo đã dừng', async () => {
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
      const x = await late(); const tap = FakeWorkletNode.instances.find(i => i.name === 'tawny-live-tap')!; end(); expect(x.sent().at(-1)).toBe('drain'); expect(x.rec.state).toBe('recording');
      expect(x.mic.track.readyState).toBe('ended'); expect(x.api.stop).toHaveBeenCalled(); expect(rec.active).toBe(false); expect(document.querySelector('[data-action="rec-stop"]')).toBeNull();
      await vi.advanceTimersByTimeAsync(3000); expect(x.rec.state).toBe('recording'); expect(x.n.audio).toBeFalsy();
      // Lời thoại trực tiếp cũng nghe phần phát nốt
      expect(tap.port.postMessage).not.toHaveBeenCalledWith('stop'); x.say({ drained: true }); await vi.advanceTimersByTimeAsync(0); expect(tap.port.postMessage).toHaveBeenCalledWith('stop'); clock.mockRestore();
      // File dài thêm đúng phần phát nốt; phút của ghi chú tính theo lúc bấm dừng
      expect(x.rec.state).toBe('inactive'); expect(x.n.audio).toMatchObject({ duration: 13, channels: 'mic+system' }); expect(x.n.duration).toBe(1); expect(media.stopping).toBeNull();
    });
    it('worklet không trả lời: hết DRAIN_MS thì dừng và lưu', async () => {
      const x = await late(); end(); await vi.advanceTimersByTimeAsync(DRAIN_MS - 1); expect(x.rec.state).toBe('recording'); await vi.advanceTimersByTimeAsync(1); expect(x.rec.state).toBe('inactive'); expect(x.n.audio).toBeTruthy();
    });
    it('đang tạm dừng: nhả micro rồi mới ghi tiếp để nhận phần chờ', async () => {
      const x = await late(); recTogglePause(); const live = vi.spyOn(media.live.session, 'resume'); const resume = vi.spyOn(x.rec, 'resume').mockImplementation(() => { expect(x.mic.track.readyState).toBe('ended'); x.rec.state = 'recording'; });
      end(); expect(resume).toHaveBeenCalledTimes(1); expect(live, 'lời thoại trực tiếp cũng nghe phần chờ').toHaveBeenCalledTimes(1); expect(x.sent().slice(-2)).toEqual(['hold', 'drain']); x.say({ drained: true }); await vi.advanceTimersByTimeAsync(0); expect(x.n.audio).toBeTruthy();
    });
    it.each([
      ['đã khớp lại', (x: any) => x.say({ late: false }), {}], ['xoá bản ghi', () => {}, { discard: true }],
      ['recorder đã tự dừng', (x: any) => { x.rec.state = 'inactive'; }, {}], ['AudioContext không chạy', () => { ctx().state = 'suspended'; }, {}],
    ] as const)('%s: dừng ngay, không chờ', async (_name, before, o) => {
      const x = await late(); before(x); end(o); expect(x.sent()).not.toContain('drain'); expect(x.rec.state).toBe('inactive'); await vi.advanceTimersByTimeAsync(0); expect(media.stopping).toBeNull(); expect(!!x.n.audio).toBe(!('discard' in o));
    });
    it('máy sắp ngủ: lưu ngay', async () => { const x = await late(); recStop('sleep', { silentReview: true }); expect(x.rec.state).toBe('inactive'); });
    it('recorder lỗi trong lúc chờ: vẫn lưu phần đã có', async () => {
      const x = await late(); end(); x.rec.state = 'inactive'; x.say({ drained: true }); await vi.advanceTimersByTimeAsync(0); expect(x.n.audio).toBeTruthy();
    });
    it('ghi lần mới ngay sau khi dừng: chờ bản trước lưu xong', async () => {
      const x = await late(); end(); let ready = false; void stopSettled().then(() => { ready = true; }); await vi.advanceTimersByTimeAsync(2000); expect(ready).toBe(false);
      x.say({ drained: true }); await vi.advanceTimersByTimeAsync(0); expect(ready).toBe(true); expect(x.n.audio).toBeTruthy();
    });
    it('tắt app trong lúc chờ: hỏi trước khi đóng, và mẩu lưu tạm có đủ tới lúc bấm dừng', async () => {
      const x = await late(); await vi.advanceTimersByTimeAsync(3000); end(); const ask = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
      await vi.advanceTimersByTimeAsync(0); expect(ask()).toBe(true); expect((db.get('pending-meta') as any).secs).toEqual([5, 10, 13]);
      x.say({ drained: true }); await vi.advanceTimersByTimeAsync(10); expect(x.n.audio).toBeTruthy(); expect(ask()).toBe(false);
    });
    it('mẩu lưu tạm đang ghi dở lúc bấm dừng: ghi tiếp phần còn lại, số giây là lúc bấm; trong lúc chờ không ghi thêm mẩu 0 giây', async () => {
      const x = await late(); const secs = () => (db.get('pending-meta') as any).secs; let go!: () => void; const real = AudioDB.putAll;
      vi.spyOn(AudioDB, 'putAll').mockImplementationOnce(async list => { await new Promise<void>(r => { go = r; }); return real(list); });
      await vi.advanceTimersByTimeAsync(8000); end(); await vi.advanceTimersByTimeAsync(0); expect(secs()).toEqual([5, 10]);
      go(); await vi.advanceTimersByTimeAsync(0); expect(secs()).toEqual([5, 10, 15, 18]); await vi.advanceTimersByTimeAsync(5500); expect(secs()).toEqual([5, 10, 15, 18]);
      x.say({ drained: true }); await vi.advanceTimersByTimeAsync(10); expect(x.n.audio).toBeTruthy(); expect([...db.keys()].filter(k => k.startsWith('pending'))).toEqual([]);
    });
    describe('ghi chú đang lưu bản ghi', () => {
      const html = () => document.querySelector('#view')!.innerHTML;
      async function saving(o: Parameters<typeof end>[0] = {}, before: (n: any) => void = () => {}) { const x = await late(); before(x.n); location.hash = '#/note/' + x.n.id; end(o); render(); expect(recSaving(x.n.id)).toBe(true); return { ...x, done: async () => { x.say({ drained: true }); await vi.advanceTimersByTimeAsync(10); } }; }
      const wav = () => new File([new Uint8Array(64)], 'khac.wav', { type: 'audio/wav' }); const vtt = () => new File(['WEBVTT\n\n00:00.000 --> 00:02.000\nXin chào\n'], 'a.vtt', { type: 'text/vtt' });
      const WAIT = 'Tawny is saving the recording. Try again in a few seconds.';
      beforeEach(() => { vi.stubGlobal('Audio', class { duration = 30; onloadedmetadata: any; set src(_: string) { queueMicrotask(() => this.onloadedmetadata()); } }); });
      afterEach(() => { closeModal(true); location.hash = ''; });

      it('báo cho tiến trình chính lúc bắt đầu và lúc xong', async () => {
        const tell = vi.fn(); const x = await late(); (window as any).tawny.unsaved = tell; end(); expect(tell.mock.calls).toEqual([[false, true]]);
        x.say({ drained: true }); await vi.advanceTimersByTimeAsync(10); expect(tell.mock.calls.at(-1)).toEqual([false, false]); expect(recSaving()).toBe(false);
      });
      it('khung Lời thoại và thanh công cụ báo đang lưu, không mời ghi hay tải file; lưu xong thì hết', async () => {
        const x = await saving(); expect(document.querySelector('[data-rec-saving] strong')!.textContent).toBe('Saving the recording…'); expect(html()).not.toMatch(/data-action="(rec-start|import-audio)"/);
        await x.done(); expect(document.querySelector('[data-rec-saving]')).toBeNull(); expect(html()).toContain('data-action="rec-start"');
      });
      it('lưu file lỗi, không có lời thoại trực tiếp: trạng thái hết trước bước sau dừng ghi, ghi chú vẫn được tự tóm tắt', async () => {
        vi.spyOn(AudioDB, 'putDurable').mockRejectedValueOnce(new Error('đầy')); state.settings.autoEnhance = true;
        const x = await saving({}, n => { media.live = null; n.raw = 'Chốt giá với khách. Lan gửi báo giá trước thứ Sáu.'; }); await x.done(); expect(x.n.audio).toBeFalsy(); expect(recSaving()).toBe(false); expect(x.n.enhanced).toBeTruthy(); expect(toasts()).not.toContain(WAIT);
        await vi.advanceTimersByTimeAsync(11_000); expect(x.n.audio, 'app tự lưu lại').toBeTruthy();
      });
      it('file lời thoại, ghi chú đã có lời: từ chối ngay, không hỏi thay', async () => {
        const x = await saving({}, n => { n.transcript = [['me', 'Lời đang ghi', 0]]; }); const first = importTranscriptFile(vtt(), { target: x.n.id }); await vi.advanceTimersByTimeAsync(50); expect(modalTitle()).toBeNull(); expect(await first).toBeNull(); await x.done();
      });
      describe('bản ghi tới trong lúc đang nhập file: không bị thay, file nhập sang ghi chú riêng', () => {
        /** Nhập vào ghi chú, dừng ở bước chờ (lưu vào kho, hay hộp hỏi Thay); rồi ghi âm vào chính ghi chú đó. go: cho lượt nhập chạy tiếp */
        async function slowImport(kind: 'kho' | 'hộp âm thanh' | 'hộp lời thoại', stop: boolean) {
          const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); const n = newNote(); let go!: () => void; location.hash = '#/note/' + n.id;
          if (kind === 'kho') vi.spyOn(AudioDB, 'put').mockImplementationOnce(async (id: string, b: Blob) => { await new Promise<void>(r => { go = r; }); db.set(id, b); });
          else n.transcript = [['me', 'Lời cũ', 0]];
          const p = kind === 'hộp lời thoại' ? importTranscriptFile(vtt(), { target: n.id }) : importAudio(wav(), { target: n.id });
          if (kind !== 'kho') { await vi.waitFor(() => expect(modalTitle()).toBe('Replace with the uploaded file?')); const ok = document.querySelector<HTMLElement>('[data-action="confirm-ok"]')!; go = () => ok.click(); n.transcript = []; }
          await vi.waitFor(() => expect(go).toBeTruthy()); await start(n); await vi.advanceTimersByTimeAsync(2000); n.transcript.push(['me', 'Lời đang ghi', 1]);
          if (stop) { end(); await vi.advanceTimersByTimeAsync(10); expect(n.audio).toBeTruthy(); }
          const before = state.notes.length; go(); await vi.advanceTimersByTimeAsync(500); await p; expect(state.notes).toHaveLength(before + 1);
          expect(n.transcript).toEqual([['me', 'Lời đang ghi', 1]]); expect(location.hash).toBe('#/note/' + n.id); expect(toasts()).toContain(`Imported “${kind === 'hộp lời thoại' ? 'a.vtt' : 'khac.wav'}” into a separate note, to keep what is already in “${n.title}”.`);
          return { n, own: state.notes[0] as any };
        }
        it.each(['kho', 'hộp âm thanh'] as const)('file ghi âm chờ ở %s, bản ghi đã lưu xong', async kind => {
          const { n, own } = await slowImport(kind, true); expect(n.audio.channels).toBe('mic+system'); expect(db.has(n.audio.id)).toBe(true); expect(own).toMatchObject({ title: 'khac', audio: { name: 'khac.wav' } }); expect(db.has(own.audio.id)).toBe(true); expect(modalTitle()).toBeNull();
        });
        it('file ghi âm chờ ở kho, đang ghi', async () => { const { n, own } = await slowImport('kho', false); expect(rec).toMatchObject({ active: true, noteId: n.id }); expect(own.audio.name).toBe('khac.wav'); await stop(); expect(n.audio.channels).toBe('mic+system'); });
        it.each([true, false])('file lời thoại chờ ở hộp hỏi, bản ghi đã lưu xong: %s', async saved => { const { n, own } = await slowImport('hộp lời thoại', saved); expect(own).toMatchObject({ title: 'a', tsource: 'file' }); expect(own.transcript[0][1]).toBe('Xin chào'); if (!saved) await stop(); expect(db.has(n.audio.id)).toBe(true); });
        /** Nhập file ghi âm, dừng ở bước lưu vào kho */
        async function heldImport(target: string | null) {
          let go!: () => void; vi.spyOn(AudioDB, 'put').mockImplementationOnce(async (id: string, b: Blob) => { await new Promise<void>(r => { go = r; }); db.set(id, b); });
          const p = importAudio(wav(), { target }); await vi.waitFor(() => expect(go).toBeTruthy()); return async () => { go(); await vi.advanceTimersByTimeAsync(500); await p; };
        }
        it('file ghi âm chờ ở kho, file lời thoại nhập xong trước vào cùng ghi chú: lời thoại còn nguyên', async () => {
          const n = newNote(); const go = await heldImport(n.id); expect(await importTranscriptFile(vtt(), { target: n.id })).toBe(n.id); await go();
          expect(n.transcript[0][1]).toBe('Xin chào'); expect(n.audio).toBeFalsy(); expect(state.notes[0]).toMatchObject({ title: 'khac', audio: { name: 'khac.wav' } });
        });
        it('file ghi âm vào ghi chú mới, rồi ghi âm vào chính ghi chú đó: bản ghi còn nguyên', async () => {
          const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); const go = await heldImport(null); const n: any = state.notes[0];
          await start(n); await vi.advanceTimersByTimeAsync(2000); end(); await vi.advanceTimersByTimeAsync(10); const { id } = n.audio; await go();
          expect(n.audio).toMatchObject({ id, channels: 'mic+system' }); expect(db.has(id)).toBe(true); expect(state.notes[0]).toMatchObject({ audio: { name: 'khac.wav' } });
        });
        it('bản ghi không lưu được, còn giữ trong bộ nhớ: lời thoại của nó cũng không bị thay', async () => {
          vi.spyOn(AudioDB, 'putDurable').mockRejectedValueOnce(new Error('đầy')); const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); const n = newNote(); n.transcript = [['me', 'Lời cũ', 0]];
          const p = importTranscriptFile(vtt(), { target: n.id }); await vi.waitFor(() => expect(modalTitle()).toBeTruthy()); const ok = document.querySelector<HTMLElement>('[data-action="confirm-ok"]')!; n.transcript = []; await start(n); n.transcript.push(['me', 'Lời mới', 1]); end(); await vi.advanceTimersByTimeAsync(10); expect(n.audio).toBeFalsy();
          ok.click(); await p; expect(n.transcript).toEqual([['me', 'Lời mới', 1]]); await vi.advanceTimersByTimeAsync(11_000); expect(n.audio).toBeTruthy();
        });
      });
      it('đã có lời thoại trực tiếp: dòng nguồn báo đang lưu; menu không mời ghi lại', async () => {
        const x = await saving({}, n => { n.transcript = [['me', 'Xin chào', 0]]; n.calendar = true; n.enhanced = { summary: 's', points: [], decisions: [], actions: [], questions: [] }; });
        expect(document.querySelector('.t-source')!.textContent).toContain('Saving the recording…'); const menu = () => { const b = document.createElement('button'); document.body.appendChild(b); noteMenu(x.n.id, b); return !!document.querySelector('.menu [data-action="rec-start"], [role="menu"] [data-action="rec-start"]'); };
        expect(menu()).toBe(false); await x.done(); expect(menu()).toBe(true);
      });
      it.each([['ghi âm', () => importAudio(wav(), { target: state.notes[0].id })], ['lời thoại', () => importTranscriptFile(vtt(), { target: state.notes[0].id })]] as const)('nhập file %s vào ghi chú đó: từ chối, bản ghi còn nguyên', async (_n, run) => {
        const x = await saving(); const p = run(); await vi.advanceTimersByTimeAsync(50); expect(await p).toBeNull(); expect(toasts()).toContain(WAIT); expect(x.n.audio).toBeFalsy(); expect(modalTitle()).toBeNull();
        await x.done(); expect(x.n.audio.imported).toBeUndefined(); expect(x.n.audio.channels).toBe('mic+system');
      });
      it('ghi chú đã có lời, nhập file ghi âm lúc đang lưu: từ chối ngay, không hỏi Thay file', async () => {
        const x = await saving({}, n => { n.transcript = [['me', 'Xin chào', 0]]; }); const p = importAudio(wav(), { target: x.n.id }); await vi.advanceTimersByTimeAsync(50); expect(modalTitle()).toBeNull(); expect(await p).toBeNull(); expect(toasts()).toContain(WAIT); await x.done();
      });
      it('mẩu lưu tạm lúc bấm dừng còn dấu chỉ có micro', async () => {
        const x = await late(); await vi.advanceTimersByTimeAsync(3000); rec.other = 'wait'; end(); await vi.advanceTimersByTimeAsync(0); expect(db.get('pending-meta')).toMatchObject({ micOnly: true }); x.say({ drained: true }); await vi.advanceTimersByTimeAsync(10);
      });
      it('không trễ, file lưu chậm: sau 0,3 giây nút Dừng hết, khung Lời thoại báo đang lưu; lưu nhanh thì không vẽ xen màn đó', async () => {
        const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); const n = newNote(); await start(n); location.hash = '#/note/' + n.id; await vi.advanceTimersByTimeAsync(10); /* hashchange của jsdom tự vẽ một lần */ let go!: () => void; const real = AudioDB.putDurable;
        vi.spyOn(AudioDB, 'putDurable').mockImplementationOnce(async (id: string, b: Blob) => { await new Promise<void>(r => { go = r; }); return real(id, b); });
        expect(document.querySelector('[data-action="rec-stop"]')).toBeTruthy(); end(); await vi.advanceTimersByTimeAsync(250); expect(document.querySelector('[data-rec-saving]'), 'chuyển động dừng ghi cần lần vẽ đầu là màn cuối').toBeNull();
        await vi.advanceTimersByTimeAsync(100); expect(document.querySelector('[data-action="rec-stop"]')).toBeNull(); expect(document.querySelector('[data-rec-saving]')).toBeTruthy();
        go(); await vi.advanceTimersByTimeAsync(10); expect(document.querySelector('[data-rec-saving]')).toBeNull(); expect(n.audio).toBeTruthy();
      });
      describe('hộp Xem lại không mở giữa lúc người dùng đang gõ', () => {
        let box: HTMLTextAreaElement; const type = () => box.dispatchEvent(new Event('input', { bubbles: true })); const ms = (n: number) => vi.advanceTimersByTimeAsync(n);
        beforeEach(() => { state.settings.autoEnhance = false; box = document.createElement('textarea'); document.body.append(box); box.focus(); });
        afterEach(() => { box.remove(); });
        /** Ghi, gõ, app tự dừng. Hộp phải chờ tới khi ngừng gõ 2 giây */
        async function typed() { const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); const n = newNote(); await start(n); await ms(3000); type(); recStop('max-length'); await ms(10); expect(n.audio).toBeTruthy(); expect(modalTitle()).toBeNull(); expect(inReview(n.id)).toBe(true); return n; }
        it('lưu xong ngay, trước phím tiếp theo: chờ ngừng gõ mới mở, chưa chép lời', async () => {
          const n = await typed(); for (let i = 0; i < 4; i++) { type(); await ms(1000); } expect(modalTitle()).toBeNull(); expect(document.activeElement).toBe(box); await ms(1500); expect(modalTitle()).toBe('Review recording'); closeModal(true); expect(inReview(n.id)).toBe(false);
        });
        it('lưu chậm, gõ trong lúc chờ', async () => { const x = await saving({ silentReview: false }); type(); await x.done(); expect(x.n.audio).toBeTruthy(); type(); await ms(1000); expect(modalTitle()).toBeNull(); await ms(2500); expect(modalTitle()).toBe('Review recording'); });
        it('ngừng gõ từ lâu, con trỏ còn trong ô: mở ngay', async () => { const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); const n = newNote(); type(); await start(n); await ms(3000); recStop('max-length'); await ms(10); expect(modalTitle()).toBe('Review recording'); });
        it('đã ghi bản khác khi ngừng gõ: không mở hộp, ghi chú không kẹt', async () => { const n = await typed(); rec.active = true; await ms(2500); expect(modalTitle()).toBeNull(); expect(inReview(n.id)).toBe(false); rec.active = false; });
        it('ghi chú bị xoá trong lúc chờ: không mở hộp', async () => { const n = await typed(); deleteNote(n); await ms(2500); expect(modalTitle()).toBeNull(); expect(inReview(n.id)).toBe(false); });
        it('hộp Xem lại của ghi chú khác đang mở: cả hai ghi chú đều chưa chép lời', async () => {
          const a = await typed(); await ms(2500); expect(modalTitle()).toBe('Review recording'); const b = newNote(); desktop(fakeApi({ ok: true, sampleRate: 48000 }).api); /* port của helper giả chỉ dùng được một lần */ await start(b); await ms(3000); recStop('max-length'); await ms(10); expect(b.audio).toBeTruthy(); expect([inReview(a.id), inReview(b.id)]).toEqual([true, true]);
          closeModal(true); expect([inReview(a.id), inReview(b.id)]).toEqual([false, true]); /* đóng hộp thì focus về ô chữ */ await ms(2500); expect(modalTitle()).toBe('Review recording'); expect(inReview(b.id)).toBe(true);
        });
      });
      it('ghi chú đã nhận file khác: bản ghi sang ghi chú riêng, file kia còn nguyên', async () => {
        const x = await saving(); const other = { id: 'a-khac', mime: 'audio/wav', size: 9, duration: 30, createdAt: 1, imported: true }; x.n.audio = other; db.set('a-khac', new Blob(['x'])); const before = state.notes.length;
        await x.done(); expect(x.n.audio).toEqual(other); expect(db.has('a-khac')).toBe(true); expect(state.notes).toHaveLength(before + 1); expect(state.notes[0]).toMatchObject({ title: x.n.title, tsource: 'whisper-pending', whisperQueue: { at: expect.any(Number) }, audio: { channels: 'mic+system' } }); expect(x.n.whisperQueue).toBeUndefined();
      });
      it('phím R và ⌘Enter: báo chờ, không hỏi ghi đè, không tóm tắt; lời thoại còn nguyên, lưu xong vẫn chờ chép lại', async () => {
        const x = await saving({}, n => { n.transcript = [['me', 'Xin chào', 0]]; }); const press = (key: string, mod = false) => onShortcutKey({ key, metaKey: mod, ctrlKey: mod, target: document.body, preventDefault() {} } as any);
        for (const [k, mod] of [['r', false], ['Enter', true]] as const) { document.querySelector('#toast-root')!.innerHTML = ''; press(k, mod); await vi.advanceTimersByTimeAsync(0); expect(toasts(), k).toEqual([WAIT]); expect(modalTitle(), k).toBeNull(); }
        await x.done(); expect(x.n.transcript).toHaveLength(1); expect(x.n.whisperQueue).toBeTruthy(); press('r'); expect(modalTitle()).toBe('Replace the old recording?');
      });
      it('file nhập xong trong lúc đếm ngược: hỏi Thay, nhả micro và helper, file nhập còn chờ chép lời', async () => {
        const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true); recCfg().countdown = true; const n = newNote(); const mic = (await getMic()) as unknown as FakeStream;
        const p = startCapture(n, mic); await vi.advanceTimersByTimeAsync(1000); await importAudio(wav(), { target: n.id }); const audio = n.audio; expect(audio.imported).toBe(true); await vi.advanceTimersByTimeAsync(3000); await p;
        expect(modalTitle()).toBe('Replace the old recording?'); expect(rec.active).toBe(false); expect(mic.getTracks()[0]!.readyState).toBe('ended'); expect(api.stop).toHaveBeenCalledTimes(1); expect(n.audio).toBe(audio); expect(n.whisperQueue).toBeTruthy();
      });
      it('xoá ghi chú: không mở Xem lại, bản ghi nằm trong ghi chú ở thùng rác; không xoá thì Xem lại mở', async () => {
        const x = await saving({ silentReview: false }); deleteNote(x.n); await x.done(); expect(modalTitle()).toBeNull(); expect(trashed()[0]).toMatchObject({ id: x.n.id, audio: { channels: 'mic+system' } });
        const y = await saving({ silentReview: false }); await y.done(); expect(modalTitle()).toBe('Review recording');
      });
      it('ghi thử trong Cài đặt: lưu xong không dừng helper của lần thử', async () => {
        const x = await saving(); expect(x.api.stop).toHaveBeenCalledTimes(1); const other = fakeApi({ ok: true, sampleRate: 48000 }); const s = await startSysAudio(other.api as any); await x.done(); expect(x.api.stop).toHaveBeenCalledTimes(1);
        if ('api' in s) { stopSysAudio(s); stopSysAudio(s); } expect(other.api.stop).toHaveBeenCalledTimes(1);
      });
      it('khôi phục sao lưu: chờ lưu xong', async () => { const x = await saving(); expect(restoreBlocked()).toBe(WAIT); await x.done(); expect(restoreBlocked()).not.toBe(WAIT); });
      it('Trang chủ không mời ghi lại cuộc họp này', async () => {
        const x = await saving({}, n => { n.calendar = true; n.start = '00:00'; n.end = '23:59'; }); expect(nextMeeting([x.n])).toBeNull(); await x.done();
      });
    });
  });

  it('context không chạy được ở tần số của helper: worklet tự lấy mẫu lại', async () => {
    MixContext.rejectRate = true;
    const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true);
    await start(newNote());
    expect(FakeWorkletNode.instances[0].opts.processorOptions).toEqual({ sourceRate: 48000, contextRate: 44100 });
  });

  it('helper không chạy được: quay về getDisplayMedia, vẫn ghi 2 kênh', async () => {
    const { api } = fakeApi({ ok: false, kind: 'missing' }); desktop(api); const gdm = displayMedia(true);
    const n = newNote(); await start(n);
    expect(gdm).toHaveBeenCalledTimes(1);
    // Không có worklet âm thanh của máy; chỉ worklet lời thoại trực tiếp (#61), nghe 2 kênh micro + tab
    expect(FakeWorkletNode.instances.map(x => x.name)).toEqual(['tawny-live-tap']);
    expect(FakeWorkletNode.instances[0].opts.processorOptions).toEqual({ stereoIsSys: true });
    const c = ctx(); expect(c.merger.inputs).toEqual(['default', 'tab']); expect(c.dest.channelCount).toBe(2);
    expect(toasts()).toContain('Recording started: mic and system audio.');
    await stop();
    expect(n.audio.channels).toBe('mic+system');
  });

  it('helper không chạy được trên máy này (unsupported): quay về getDisplayMedia', async () => {
    const { api } = fakeApi({ ok: false, kind: 'unsupported' }); desktop(api); const gdm = displayMedia(true);
    const n = newNote(); await start(n);
    expect(gdm).toHaveBeenCalledTimes(1);
    expect(ctx().merger.inputs).toEqual(['default', 'tab']);
    await stop();
    expect(n.audio.channels).toBe('mic+system');
  });

  it('thiếu quyền (permission): không gọi getDisplayMedia, chỉ ghi micro, thanh ghi nói rõ thay cho toast (#284)', async () => {
    const { api } = fakeApi({ ok: false, kind: 'permission' }); desktop(api); const gdm = displayMedia(true);
    const n = newNote(); await start(n);
    expect(gdm).not.toHaveBeenCalled();
    expect(toasts().some(x => x.includes('Couldn’t capture system audio'))).toBe(false);
    expect(rec.other).toBe('off');
    expect(ctx().merger).toBeNull();
    expect(recorder().stream.deviceId).toBe('default');
    expect(toasts()).toContain('Recording started.');
    await stop();
    expect(n.audio.channels).toBeUndefined();
  });

  it.each(['error', 'nodata'] as const)('helper lỗi (%s): thử getDisplayMedia như bản 0.1, vẫn ghi 2 kênh', async kind => {
    const { api } = fakeApi({ ok: false, kind }); desktop(api); const gdm = displayMedia(true);
    const n = newNote(); await start(n);
    expect(gdm).toHaveBeenCalledTimes(1);
    expect(ctx().merger.inputs).toEqual(['default', 'tab']);
    expect(toasts()).toContain('Recording started: mic and system audio.');
    await stop();
    expect(n.audio.channels).toBe('mic+system');
  });

  it.each(['missing', 'unsupported', 'error', 'nodata'] as const)('helper %s, getDisplayMedia cũng hỏng: chỉ ghi micro, báo như cũ', async kind => {
    const { api } = fakeApi({ ok: false, kind }); desktop(api); const gdm = displayMedia('throw');
    const n = newNote(); await start(n);
    expect(gdm).toHaveBeenCalledTimes(1);
    expect(toasts()).toContain('Couldn’t capture system audio. Recording from the mic only.');
    expect(toasts().some(t => t.includes('Cài đặt hệ thống'))).toBe(false);
    expect(recorder().stream.deviceId).toBe('default');
    await stop();
    expect(n.audio.channels).toBeUndefined();
  });

  it('getDisplayMedia không có audio track: chỉ ghi micro', async () => {
    const { api } = fakeApi({ ok: false, kind: 'unsupported' }); desktop(api); displayMedia(false);
    await start(newNote());
    expect(toasts()).toContain('Couldn’t capture system audio. Recording from the mic only.');
    expect(recorder().stream.deviceId).toBe('default');
  });

  it('desktop không có cầu nối sysAudio: dùng getDisplayMedia như trước', async () => {
    desktop(); const gdm = displayMedia(true);
    await start(newNote());
    expect(gdm).toHaveBeenCalledTimes(1);
    expect(ctx().merger.inputs).toEqual(['default', 'tab']);
  });

  it('nạp worklet lỗi: dừng helper, báo không trộn được, chỉ ghi micro', async () => {
    MixContext.addModule.mockRejectedValue(new Error('load'));
    const { api, port } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true);
    const n = newNote(); await start(n);
    expect(toasts()).toContain('Couldn’t mix in system audio. Recording from the mic only.');
    expect(api.stop).toHaveBeenCalled(); expect(port.close).toHaveBeenCalled();
    expect(recorder().stream.deviceId).toBe('default');
    expect(media.sys).toBeNull();
  });

  it('huỷ đếm ngược: dừng helper', async () => {
    recCfg().countdown = true;
    const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true);
    const p = start(newNote()); await vi.advanceTimersByTimeAsync(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await p;
    expect(api.stop).toHaveBeenCalled();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it('nguồn chỉ micro: không chạy helper', async () => {
    recCfg().source = 'mic';
    const { api } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api);
    await start(newNote());
    expect(api.start).not.toHaveBeenCalled();
  });
});

describe('toWav16k với file 2 kênh', () => {
  function decodeTo(chans: number[][]) {
    vi.stubGlobal('AudioContext', class {
      sampleRate = 16000; close() { return Promise.resolve(); }
      decodeAudioData() { return Promise.resolve({ sampleRate: 16000, numberOfChannels: chans.length, length: chans[0].length, duration: chans[0].length / 16000, getChannelData: (c: number) => Float32Array.from(chans[c]) }); }
    });
  }
  const samples = async (b: Blob) => { const v = new DataView(await b.arrayBuffer()); return Array.from({ length: v.getUint32(40, true) / 2 }, (_, i) => v.getInt16(44 + i * 2, true)); };

  it('file mono cũ giữ nguyên mẫu', async () => {
    decodeTo([[0.5, -0.5, 0.25]]);
    expect(await samples(await toWav16k(new Blob([new Uint8Array(4)])))).toEqual([0.5 * 0x7fff, -0.5 * 0x8000, 0.25 * 0x7fff].map(Math.trunc));
  });
  it('micro + máy: trộn trung bình hai kênh, người nói ở kênh nào cũng còn tiếng', async () => {
    decodeTo([[0.5, 0, 0.4], [0, 0.5, 0.4]]);
    expect(await samples(await toWav16k(new Blob([new Uint8Array(4)])))).toEqual([0.25 * 0x7fff, 0.25 * 0x7fff, 0.4 * 0x7fff].map(Math.trunc));
  });
});
