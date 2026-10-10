import './helpers/env';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toWav16k } from '../../src/transcript/whisper';

/** AudioBuffer giả: mỗi kênh một mảng mẫu, cùng sampleRate */
const buffer = (sampleRate: number, chans: number[][]) => ({
  sampleRate, numberOfChannels: chans.length, length: chans[0].length, duration: chans[0].length / sampleRate,
  getChannelData: (c: number) => Float32Array.from(chans[c]),
});

/** AudioContext giả: ghi lại option được truyền; decodeAudioData trả buffer 2 kênh ở sampleRate của context (mặc định 48 kHz),
    hoặc ở decodeRate nếu có (trình duyệt không hạ mẫu theo context) */
function installAudio(opts: { reject16k?: boolean; decodeRate?: number } = {}) {
  const made: (number | undefined)[] = []; const offline: any[] = [];
  class AC {
    sampleRate: number;
    constructor(o?: { sampleRate?: number }) {
      made.push(o?.sampleRate);
      if (opts.reject16k && o?.sampleRate) throw Object.assign(new Error('not supported'), { name: 'NotSupportedError' });
      this.sampleRate = o?.sampleRate ?? 48000;
    }
    decodeAudioData() {
      return Promise.resolve((opts.decodeRate ?? this.sampleRate) === 16000
        ? buffer(16000, [[0.5, -1, 1, 0.2], [0.1, -1, -1, 2]])
        : buffer(48000, [new Array(48000).fill(0.3), new Array(48000).fill(0.3)]));
    }
    close() { return Promise.resolve(); }
  }
  class Offline {
    destination = {};
    constructor(public channels: number, public length: number, public rate: number) { offline.push(this); }
    createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
    startRendering() { return Promise.resolve({ getChannelData: () => new Float32Array(this.length).fill(0.25) }); }
  }
  vi.stubGlobal('AudioContext', AC);
  vi.stubGlobal('OfflineAudioContext', Offline);
  return { made, offline };
}

async function readWav(blob: Blob) {
  const v = new DataView(await blob.arrayBuffer());
  const str = (o: number, n: number) => String.fromCharCode(...Array.from({ length: n }, (_, i) => v.getUint8(o + i)));
  const samples = Array.from({ length: v.getUint32(40, true) / 2 }, (_, i) => v.getInt16(44 + i * 2, true));
  return {
    riff: str(0, 4), riffSize: v.getUint32(4, true), wave: str(8, 4), fmt: str(12, 4), fmtSize: v.getUint32(16, true),
    format: v.getUint16(20, true), channels: v.getUint16(22, true), rate: v.getUint32(24, true), byteRate: v.getUint32(28, true),
    blockAlign: v.getUint16(32, true), bits: v.getUint16(34, true), data: str(36, 4), size: v.byteLength, samples,
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('toWav16k: WAV 16 kHz cho whisper.cpp', () => {
  it('giải mã bằng AudioContext 16 kHz, không qua OfflineAudioContext', async () => {
    const { made, offline } = installAudio();
    const wav = await toWav16k(new Blob([new Uint8Array(8)]));
    expect(made).toEqual([16000]);
    expect(offline).toHaveLength(0);
    expect(wav.type).toBe('audio/wav');
  });

  it('header RIFF PCM 16-bit mono 16 kHz, số mẫu bằng độ dài buffer', async () => {
    installAudio();
    const h = await readWav(await toWav16k(new Blob([new Uint8Array(8)])));
    expect(h).toMatchObject({ riff: 'RIFF', riffSize: 36 + 8, wave: 'WAVE', fmt: 'fmt ', fmtSize: 16, format: 1, channels: 1, rate: 16000, byteRate: 32000, blockAlign: 2, bits: 16, data: 'data', size: 44 + 8 });
    expect(h.samples).toHaveLength(4);
  });

  it('trộn 2 kênh thành mono bằng trung bình, cắt về [-1, 1]', async () => {
    installAudio();
    const { samples } = await readWav(await toWav16k(new Blob([new Uint8Array(8)])));
    // (0.5+0.1)/2 = 0.3; (-1-1)/2 = -1; (1-1)/2 = 0; (0.2+2)/2 = 1.1 → 1
    expect(samples).toEqual([Math.trunc(0.3 * 0x7fff), -0x8000, 0, 0x7fff]);
  });

  it('không tạo được context 16 kHz thì giải mã ở tần số mặc định rồi lấy mẫu lại bằng OfflineAudioContext', async () => {
    const { made, offline } = installAudio({ reject16k: true });
    const h = await readWav(await toWav16k(new Blob([new Uint8Array(8)])));
    expect(made).toEqual([16000, undefined]);
    expect(offline).toHaveLength(1);
    expect(offline[0]).toMatchObject({ channels: 1, length: 16000, rate: 16000 });
    expect(h).toMatchObject({ riff: 'RIFF', channels: 1, rate: 16000, bits: 16, size: 44 + 16000 * 2 });
    expect(h.samples[0]).toBe(Math.trunc(0.25 * 0x7fff));
  });

  it('context 16 kHz tạo được nhưng buffer giải mã ra 48 kHz thì vẫn lấy mẫu lại bằng OfflineAudioContext', async () => {
    const { made, offline } = installAudio({ decodeRate: 48000 });
    const h = await readWav(await toWav16k(new Blob([new Uint8Array(8)])));
    expect(made).toEqual([16000]);
    expect(offline).toHaveLength(1);
    expect(offline[0]).toMatchObject({ channels: 1, length: 16000, rate: 16000 });
    expect(h).toMatchObject({ riff: 'RIFF', channels: 1, rate: 16000, byteRate: 32000, bits: 16, size: 44 + 16000 * 2 });
    expect(h.samples).toHaveLength(16000);
    expect(h.samples[0]).toBe(Math.trunc(0.25 * 0x7fff));
  });
});
