import './helpers/env';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHANNEL_RATIO, OTHER_SPEAKER, channelEnergy, channelSpeaker } from '../../src/transcript/channels';
import { toWav16k, whisperLines } from '../../src/transcript/whisper';

const RATE = 16000;
/** Tiếng nói giả: sóng sin biên độ amp trong [from, to) giây, ngoài khoảng là im lặng */
const tone = (secs: number, parts: [from: number, to: number, amp: number][]) => {
  const out = new Float32Array(secs * RATE);
  for (const [from, to, amp] of parts) for (let i = from * RATE; i < to * RATE; i++) out[i] = amp * Math.sin(i / 8);
  return out;
};
const seg = (start: number, end: number, text: string) => ({ start, end, text, words: [{ word: ' ' + text }] });
const speakers = (lines: any[]) => lines.map(l => l[0]);

describe('channelEnergy: năng lượng từng kênh theo khung 100 ms', () => {
  it('file mono (1 kênh) thì null, giữ hành vi cũ', () => {
    expect(channelEnergy([tone(2, [[0, 2, 0.5]])], RATE)).toBeNull();
    expect(whisperLines({ segments: [seg(0, 1, 'Một.'), seg(1, 2, 'Hai.')] }, null).map(l => l[0])).toEqual(['me', 'me']);
  });

  it('chỉ giữ một số mỗi khung mỗi kênh, không giữ bản sao PCM', () => {
    const e = channelEnergy([tone(60, []), tone(60, [])], RATE)!;
    expect(e.win).toBeCloseTo(0.1);
    expect(e.mic).toHaveLength(600); expect(e.sys).toHaveLength(600);
  });
});

describe('channelSpeaker: Tôi / Người bên kia theo kênh trội', () => {
  it('chỉ có micro thì mọi đoạn là me', () => {
    const e = channelEnergy([tone(4, [[0, 4, 0.4]]), tone(4, [])], RATE);
    expect(speakers(whisperLines({ segments: [seg(0, 2, 'Chào.'), seg(2, 4, 'Bắt đầu nhé.')] }, e))).toEqual(['me', 'me']);
  });

  it('chỉ có âm thanh của máy thì mọi đoạn là người bên kia, kể cả đoạn đầu', () => {
    const e = channelEnergy([tone(4, []), tone(4, [[0, 4, 0.4]])], RATE);
    expect(speakers(whisperLines({ segments: [seg(0, 2, 'Hello.'), seg(2, 4, 'Nghe rõ không?')] }, e))).toEqual([OTHER_SPEAKER, OTHER_SPEAKER]);
  });

  it('xen kẽ: mỗi đoạn theo kênh trội trong khoảng thời gian của đoạn, micro có tiếng vọng nhỏ vẫn đúng', () => {
    const mic = tone(8, [[0, 2, 0.5], [4, 6, 0.5], [2, 4, 0.05]]);
    const sys = tone(8, [[2, 4, 0.5], [6, 8, 0.5]]);
    const e = channelEnergy([mic, sys], RATE);
    const lines = whisperLines({ segments: [seg(0, 2, 'A.'), seg(2, 4, 'B.'), seg(4, 6, 'C.'), seg(6, 8, 'D.')] }, e);
    expect(lines).toEqual([['me', 'A.', 0, 2], [OTHER_SPEAKER, 'B.', 2, 4], ['me', 'C.', 4, 6], [OTHER_SPEAKER, 'D.', 6, 8]]);
  });

  it('gần bằng nhau (dưới 1,5 lần) thì giữ người nói của đoạn trước', () => {
    const e = channelEnergy([tone(4, [[0, 4, 0.4]]), tone(4, [[0, 2, 0.1], [2, 4, 0.4 * (CHANNEL_RATIO - 0.2)]])], RATE)!;
    expect(channelSpeaker(e, 0, 2, OTHER_SPEAKER)).toBe('me');
    expect(channelSpeaker(e, 2, 4, OTHER_SPEAKER)).toBe(OTHER_SPEAKER);
    expect(channelSpeaker(e, 2, 4, 'me')).toBe('me');
  });

  it('im lặng ở cả hai kênh, hay đoạn nằm ngoài file, thì giữ người nói của đoạn trước', () => {
    const e = channelEnergy([tone(6, [[4, 6, 0.4]]), tone(6, [[0, 2, 0.4]])], RATE);
    const lines = whisperLines({ segments: [seg(0, 2, 'Bên kia.'), seg(2, 4, 'Ừ.'), seg(4, 6, 'Tôi.'), seg(9, 10, 'Ngoài file.')] }, e);
    expect(speakers(lines)).toEqual([OTHER_SPEAKER, OTHER_SPEAKER, 'me', 'me']);
    expect(speakers(whisperLines({ segments: [seg(2, 4, 'Im lặng.')] }, e))).toEqual(['me']);
  });

  it('đoạn ghép tiếp chữ bị tách giữ người nói của dòng trước', () => {
    const e = channelEnergy([tone(4, [[2, 4, 0.5]]), tone(4, [[0, 2, 0.5]])], RATE);
    const lines = whisperLines({ segments: [seg(0, 2, 'về k'), { start: 2, end: 4, text: 'ế hoạch.', words: [{ word: 'ế' }] }] }, e);
    expect(lines).toEqual([[OTHER_SPEAKER, 'về kế hoạch.', 0, 4]]);
  });

  it('mốc thời gian chỉ có offsets (ms) cũng dùng được', () => {
    const e = channelEnergy([tone(4, [[0, 2, 0.5]]), tone(4, [[2, 4, 0.5]])], RATE);
    const segs = [{ text: ' A.', offsets: { from: 0, to: 2000 } }, { text: ' B.', offsets: { from: 2000, to: 4000 } }];
    expect(whisperLines({ segments: segs }, e)).toEqual([['me', 'A.', 0, 2], [OTHER_SPEAKER, 'B.', 2, 4]]);
  });
});

describe('toWav16k: tính năng lượng kênh trên chính bản đã giải mã', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  function install(chans: Float32Array[]) {
    let decodes = 0;
    class AC {
      sampleRate = RATE;
      decodeAudioData() { decodes++; return Promise.resolve({ sampleRate: RATE, numberOfChannels: chans.length, length: chans[0].length, duration: chans[0].length / RATE, getChannelData: (c: number) => chans[c] }); }
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal('AudioContext', AC);
    return () => decodes;
  }

  it('file 2 kênh: gọi onChannels một lần, chỉ giải mã một lần, WAV vẫn mono', async () => {
    const decodes = install([tone(2, [[0, 1, 0.5]]), tone(2, [[1, 2, 0.5]])]);
    const got = vi.fn();
    const wav = await toWav16k(new Blob([new Uint8Array(8)]), got);
    expect(decodes()).toBe(1);
    expect(got).toHaveBeenCalledTimes(1);
    expect(new DataView(await wav.arrayBuffer()).getUint16(22, true)).toBe(1);
    const e = got.mock.calls[0][0];
    expect([channelSpeaker(e, 0, 1, 'me'), channelSpeaker(e, 1, 2, 'me')]).toEqual(['me', OTHER_SPEAKER]);
  });

  it('file mono: không gọi onChannels', async () => {
    install([tone(2, [[0, 2, 0.5]])]);
    const got = vi.fn();
    await toWav16k(new Blob([new Uint8Array(8)]), got);
    expect(got).not.toHaveBeenCalled();
  });
});
