/* Micro, MediaRecorder, AudioContext và quyền giả cho test ghi âm.
   Mỗi micro có một mức âm (RMS); AudioContext đọc mức âm của stream đã nối vào analyser. */
import { vi } from 'vitest';

export interface FakeTrack { kind: 'audio'; deviceId: string; readyState: string; onended: null | (() => void); stop: ReturnType<typeof vi.fn>; getSettings: () => { deviceId: string } }
export interface FakeStream { deviceId: string; level: number; track: FakeTrack; getTracks: () => FakeTrack[]; getAudioTracks: () => FakeTrack[] }

export function fakeStream(deviceId: string, level: number): FakeStream {
  const track: FakeTrack = { kind: 'audio', deviceId, readyState: 'live', onended: null, stop: vi.fn(() => { track.readyState = 'ended'; }), getSettings: () => ({ deviceId }) };
  return { deviceId, level, track, getTracks: () => [track], getAudioTracks: () => [track] };
}

class FakeAnalyser {
  fftSize = 2048; sources: FakeStream[] = [];
  private lvl() { return Math.max(0, ...this.sources.map(s => s.level)); }
  getFloatTimeDomainData(buf: Float32Array) { buf.fill(this.lvl()); }
  getByteTimeDomainData(buf: Uint8Array) { buf.fill(128); }
  connect() {}
}
export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = 'running';
  constructor() { FakeAudioContext.instances.push(this); }
  createAnalyser() { return new FakeAnalyser(); }
  createMediaStreamSource(stream: FakeStream) { return { connect: (node: any) => { if (node instanceof FakeAnalyser) node.sources.push(stream); } }; }
  createMediaStreamDestination() { return { stream: fakeStream('mix', 0) }; }
  resume() { return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  // whisper.cpp: toWav16k giải mã file rồi lấy mẫu lại 16 kHz
  decodeAudioData() { return Promise.resolve({ duration: 1 }); }
}
export class FakeOfflineAudioContext {
  destination = {};
  createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
  startRendering() { return Promise.resolve({ getChannelData: () => new Float32Array(160) }); }
}

/** MediaRecorder giả: mỗi timeslice phát một đoạn 1 KB, stop() phát đoạn cuối rồi gọi onstop ở microtask sau. */
export class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported(t: string) { return t.startsWith('audio/webm'); }
  state = 'inactive'; mimeType: string; stream: any; options: any;
  ondataavailable: null | ((e: { data: Blob }) => void) = null;
  onstop: null | (() => void) = null;
  private timer: any = null;
  constructor(stream: any, options: any = {}) { this.stream = stream; this.options = options; this.mimeType = options.mimeType || 'audio/webm'; FakeMediaRecorder.instances.push(this); }
  private emit() { this.ondataavailable?.({ data: new Blob([new Uint8Array(1024)], { type: this.mimeType }) }); }
  start(timeslice = 1000) { this.state = 'recording'; this.timer = setInterval(() => { if (this.state === 'recording') this.emit(); }, timeslice); }
  pause() { this.state = 'paused'; }
  resume() { this.state = 'recording'; }
  stop() { clearInterval(this.timer); this.state = 'inactive'; this.emit(); Promise.resolve().then(() => this.onstop?.()); }
}

export interface MediaEnv {
  /** Mức âm theo deviceId. 'default' là micro mặc định của máy. */
  levels: Record<string, number>;
  devices: { deviceId: string; kind: string; label: string; groupId: string }[];
  permission: PermissionState;
  getUserMedia: ReturnType<typeof vi.fn>;
  streams: FakeStream[];
}

/** Cài micro, quyền, MediaRecorder, AudioContext giả lên window/navigator. Trả bộ điều khiển để test chỉnh. */
export function installMedia(mics: Record<string, number> = { 'default': 0.05 }): MediaEnv {
  const env: MediaEnv = {
    levels: { ...mics }, permission: 'granted', streams: [],
    devices: Object.keys(mics).map(id => ({ deviceId: id, kind: 'audioinput', label: id === 'default' ? 'Mặc định' : `Micro ${id}`, groupId: 'g' })),
    getUserMedia: vi.fn(),
  };
  env.getUserMedia.mockImplementation(async (c: any) => {
    const exact = c && c.audio && c.audio.deviceId && c.audio.deviceId.exact;
    const id = exact || 'default';
    if (!(id in env.levels)) throw Object.assign(new Error('not found'), { name: 'OverconstrainedError' });
    const s = fakeStream(id, env.levels[id]); env.streams.push(s); return s;
  });
  const status: any = { get state() { return env.permission; }, onchange: null };
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: env.getUserMedia, enumerateDevices: vi.fn(async () => env.devices.map(d => ({ ...d }))) } });
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: vi.fn(async () => status) } });
  FakeAudioContext.instances = []; FakeMediaRecorder.instances = [];
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('MediaStream', class { constructor(public tracks: any[]) {} getAudioTracks() { return this.tracks; } });
  return env;
}
