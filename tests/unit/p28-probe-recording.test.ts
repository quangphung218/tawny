import './helpers/env';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { whisperInference } from '../../src/ai/http';
import { llmChat } from '../../src/ai/llm';
import { defaultRecCfg } from '../../src/config/defaults';
import { pendingPart, QUALITY } from '../../src/recording/capture';
import { wavBlob } from '../../src/transcript/whisper';

/* P28 (review bản 0.1): ghi lại HÀNH VI HIỆN TẠI của luồng ghi âm, lời thoại, tóm tắt. Test xanh nghĩa là hành vi
   (kể cả lỗi) vẫn còn, không phải là hành vi đúng. Báo cáo: docs/reports/p28/ghi-am.md. */

const MB = 1e6;
const HOUR = 3600;

/** Byte của file nén MediaRecorder sau `sec` giây ở `bps` (bỏ qua header webm và sai số bitrate). */
const compressed = (bps: number, sec: number) => bps / 8 * sec;
/** Byte của WAV mono 16 kHz 16-bit mà whisperTranscribe gửi đi (wavBytes: 44 byte header + 2 byte mỗi mẫu). */
const wav16k = (sec: number) => 44 + sec * 16000 * 2;
/** Byte của AudioBuffer Float32 16 kHz sau decodeAudioData, mỗi kênh. */
const float16k = (sec: number, ch: number) => sec * 16000 * 4 * ch;

/* Ước lượng đỉnh RAM renderer sau khi dừng ghi (không tính phần nền của app), cùng giả định với bảng trong ghi-am.md:
   - Pha giải mã (toWav16k): Blob đọc từ IndexedDB + arrayBuffer + Float32 16 kHz mọi kênh + WAV mono (ArrayBuffer và
     bản chép vào Blob) + WAV kênh máy cho Tách người nói khi file 2 kênh.
   - Pha gửi (ipcFetch, bản desktop): WAV Blob + req.arrayBuffer() + bản tuần tự hoá qua IPC + WAV kênh máy còn giữ. */
function peakEstimate(min: number, ch: 1 | 2) {
  const sec = min * 60; const c = compressed(QUALITY.standard.bps, sec); const w = wav16k(sec); const sys = ch === 2 ? w : 0;
  const decode = 2 * c + float16k(sec, ch) + 2 * w + sys;
  const send = 3 * w + sys;
  return Math.round(Math.max(decode, send) / MB);
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('R1 + R2 bộ nhớ: kích thước file và ước lượng (công thức, không đo) đỉnh RAM', () => {
  it('chất lượng Chuẩn 64 kbps: 28,8 MB mỗi giờ, 86,4 MB cho 180 phút', () => {
    expect(QUALITY.standard.bps).toBe(64000);
    expect(compressed(QUALITY.standard.bps, HOUR) / MB).toBeCloseTo(28.8);
    expect(compressed(QUALITY.standard.bps, 3 * HOUR) / MB).toBeCloseTo(86.4);
  });

  it('WAV gửi whisper là 16 kHz mono 16-bit: 44 + 2 byte mỗi mẫu, 60 phút là 115,2 MB', () => {
    expect(wavBlob(16000, 16000, () => 0).size).toBe(wav16k(1));
    expect(wav16k(HOUR) / MB).toBeCloseTo(115.2);
    expect(wav16k(3 * HOUR) / MB).toBeCloseTo(345.6);
  });

  // Chỉ kiểm công thức peakEstimate ở trên, không đo RSS thật: số đo thật ở checklist ca 4 của tong-hop.md
  it('ước lượng (công thức) đỉnh RAM sau khi dừng: 60 phút ~0,5–0,9 GB, 180 phút ~1,6–2,6 GB', () => {
    expect(peakEstimate(60, 1)).toBe(518);
    expect(peakEstimate(60, 2)).toBe(864);
    expect(peakEstimate(180, 1)).toBe(1555);
    expect(peakEstimate(180, 2)).toBe(2592);
  });

  it('WAV vượt 100 MiB (trần payload hay gặp của cpp-httplib) từ khoảng phút 54,6', () => {
    const limit = 100 * 1024 * 1024;
    const sec = (limit - 44) / 32000;
    expect(sec / 60).toBeCloseTo(54.6, 1);
    expect(wav16k(HOUR)).toBeGreaterThan(limit);
  });
});

describe('R3 whisper: một request cho cả file, không có hạn thời gian', () => {
  it('whisperInference không tự huỷ: server treo 2 giờ thì promise vẫn chờ', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => { signal = init.signal ?? undefined; return new Promise<Response>(() => {}); }));
    let settled = false;
    const ctrl = new AbortController();
    whisperInference('http://127.0.0.1:17821', new FormData(), ctrl.signal).then(() => { settled = true; }, () => { settled = true; });
    await vi.advanceTimersByTimeAsync(2 * HOUR * 1000);
    expect(settled).toBe(false);
    expect(signal?.aborted).toBe(false);
    // Chỉ người dùng bấm Huỷ mới đặt abort cho request
    ctrl.abort();
    expect(signal?.aborted).toBe(true);
  });
});

describe('R4 tóm tắt: Ollama treo hay tắt giữa chừng', () => {
  const use = { provider: 'ollama', model: 'm', endpoint: 'http://localhost:11434', temperature: 0.3, prompt: '' };
  const messages = [{ role: 'user', content: 'xin chào' }];

  it('stream không gửi thêm token nào: llmChat chờ mãi, không có hạn chờ token', async () => {
    vi.useFakeTimers();
    const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify({ message: { content: 'Tổng' }, done: false }) + '\n')); } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200 })));
    let settled = false;
    llmChat({ use, messages }).then(() => { settled = true; }, () => { settled = true; });
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(settled).toBe(false);
  });

  it('Ollama tắt giữa stream: lỗi ném ra không có kind (không phải net/http)', async () => {
    let n = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) { if (n++ === 0) c.enqueue(new TextEncoder().encode(JSON.stringify({ message: { content: 'Tổng' }, done: false }) + '\n')); else c.error(new TypeError('network error')); },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200 })));
    const err: any = await llmChat({ use, messages }).catch(e => e);
    expect(err).toBeInstanceOf(TypeError);
    expect(err.kind).toBeUndefined();
  });
});

describe('R11 tự dừng', () => {
  it('mặc định tự dừng sau 15 phút im lặng và tối đa 180 phút', () => {
    const c = defaultRecCfg();
    expect(c.silenceMin).toBe(15);
    expect(c.maxMin).toBe(180);
  });
});

describe('R12 KNOWN_ISSUES lệch code', () => {
  it('bản ghi dở lưu theo từng mẩu (KNOWN_ISSUES mục 3 đã cũ)', () => {
    expect(pendingPart(0)).toBe('pending-0');
    expect(pendingPart(12)).toBe('pending-12');
  });
});
