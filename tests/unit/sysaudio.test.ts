import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, FakeMediaRecorder, installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { SysAudioMessage, SysAudioPort, SysAudioResult } from '../../src/platform/bridge';
import { media, QUALITY, recStop, startCapture } from '../../src/recording/capture';
import { sysProbe } from '../../src/recording/sys-perm';
import { getMic, listMics } from '../../src/recording/devices';
import { startSysAudio, tryDisplayMedia } from '../../src/recording/sysaudio';
import { SampleRing } from '../../src/recording/sysaudio-worklet';
import { toWav16k } from '../../src/transcript/whisper';

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async (prefix: string) => { [...db.keys()].filter(k => k.startsWith(prefix)).forEach(k => db.delete(k)); },
    clear: async () => { db.clear(); },
  },
}));

/* ---------- Cầu nối sysAudio giả ---------- */
function fakePort(sampleRate = 48000) {
  let cb: ((m: SysAudioMessage) => void) | null = null;
  const port = { sampleRate, onMessage: vi.fn((f: (m: SysAudioMessage) => void) => { cb = f; }), close: vi.fn(), emit: (m: SysAudioMessage) => cb?.(m) };
  return port as SysAudioPort & { onMessage: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; emit: (m: SysAudioMessage) => void };
}
/** portWhen: 'before' gửi port trước khi start trả về, 'after' ngay sau, 'never' không gửi */
function fakeApi(result: SysAudioResult | Error, portWhen: 'before' | 'after' | 'never' = 'before') {
  const port = fakePort();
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
  port = { postMessage: vi.fn(), close: vi.fn() };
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
async function stop() { recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(0); }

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
afterEach(() => { if (rec.active) recStop({ discard: true }); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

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
    // PCM từ port đi thẳng vào worklet
    const pcm = new Float32Array(4800).buffer; port.emit({ pcm });
    expect(node.port.postMessage).toHaveBeenCalledWith(pcm, [pcm]);
  });

  it('helper chết giữa chừng: báo, vẫn ghi tiếp', async () => {
    const { api, port } = fakeApi({ ok: true, sampleRate: 48000 }); desktop(api); displayMedia(true);
    await start(newNote());
    port.emit({ ended: true });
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
