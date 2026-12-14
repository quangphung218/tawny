import { bridge, type DecodeResult } from '../platform/bridge';
import { SPEECH_RMS } from './whisper-lang';

/* =====================================================================
   NGUỒN PCM 16 kHz MONO 16-BIT CHO LƯỢT CHÉP CẢ FILE (#224). Không giữ cả file đã giải mã trong bộ nhớ:
   - blobPcm: file đã là WAV PCM 16-bit mono 16 kHz (tiếng tách từ video, WAV 16 kHz của máy ghi âm, kết quả toWav16k):
     đọc từng đoạn bằng Blob.slice, không giải mã.
   - helperPcm: bản desktop chép file sang tiến trình chính theo mẩu, tawny-helper decode (AVFoundation) ghi WAV 16 kHz
     ra đĩa, đọc từng đoạn qua IPC (electron/audio-decode.ts).
   whisper.ts chọn nguồn; wavChunks/chunkWav (whisper-chunks.ts) đọc qua giao diện Pcm.
   ===================================================================== */
export const RATE = 16000;
/** Mẩu chép file sang tiến trình chính */
export const COPY_PIECE = 8 * 1024 * 1024;
/** Một lần đọc qua IPC tối đa 2 phút (electron/audio-decode.ts READ_MAX_SAMPLES) */
export const READ_PIECE = RATE * 120;

export interface Pcm {
  /** Số mẫu */
  readonly samples: number;
  /** PCM s16le của mẫu [from, to) */
  read(from: number, to: number): Promise<Uint8Array>;
  /** Bỏ nguồn (xoá file tạm của helper). Gọi nhiều lần cũng được. */
  close(): void;
  /** Nguồn là một file WAV trên Blob: gửi thẳng file này khi chỉ có một đoạn (không đọc mẫu) */
  readonly whole?: Blob;
}

const tag = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

/** Vị trí và cỡ (byte) của PCM khi blob là WAV PCM 16-bit mono 16 kHz; không thì null. Đi qua các chunk (LIST, fact…),
    không giả định header 44 byte. Cỡ data 0 hay lớn hơn phần còn lại (WAV ghi theo luồng) thì lấy tới cuối file. */
export async function wav16kData(blob: Blob): Promise<{ offset: number; bytes: number } | null> {
  if (blob.size < 44) return null;
  const head = new DataView(await blob.slice(0, Math.min(blob.size, 64 * 1024)).arrayBuffer());
  if (tag(head, 0) !== 'RIFF' || tag(head, 8) !== 'WAVE') return null;
  let pos = 12; let fmtOk = false;
  while (pos + 8 <= head.byteLength) {
    const id = tag(head, pos); const size = head.getUint32(pos + 4, true);
    if (id === 'fmt ') {
      if (pos + 24 > head.byteLength) return null;
      fmtOk = head.getUint16(pos + 8, true) === 1 && head.getUint16(pos + 10, true) === 1 && head.getUint32(pos + 12, true) === RATE && head.getUint16(pos + 22, true) === 16;
      if (!fmtOk) return null;
    } else if (id === 'data') {
      if (!fmtOk) return null;
      const offset = pos + 8; const rest = blob.size - offset;
      return { offset, bytes: size && size <= rest ? size : rest };
    }
    pos += 8 + size + (size & 1);
  }
  return null;
}

/** Đọc thẳng PCM trong một WAV 16 kHz mono 16-bit */
export function blobPcm(blob: Blob, data: { offset: number; bytes: number }): Pcm {
  return {
    samples: Math.max(0, Math.floor(data.bytes / 2)), whole: blob,
    async read(from, to) { return new Uint8Array(await blob.slice(data.offset + from * 2, data.offset + to * 2).arrayBuffer()); },
    close() { /* không có gì để bỏ */ },
  };
}

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

/** Đuôi file cho helper (AVFoundation chọn bộ đọc theo đuôi): theo tên, không có thì theo kiểu MIME */
export function extOf(name = '', mime = '') {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name); if (m) return m[1].toLowerCase();
  const map: Record<string, string> = { 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v' };
  return map[mime.split(';')[0].trim().toLowerCase()] || '';
}
/** Giải mã bằng tawny-helper (bản desktop). Trả Pcm đọc từ file WAV tạm của tiến trình chính, hoặc { kind } khi không dùng được
    helper (unsupported: không có, helper cũ, định dạng AVFoundation không đọc; error: giải mã lỗi giữa chừng; no-audio).
    Huỷ (signal) lúc đang chép hay đang giải mã: dừng helper, xoá file tạm, ném AbortError. */
export async function helperPcm(blob: Blob, signal: AbortSignal, onProgress?: (seconds: number, duration: number) => void, ext = ''): Promise<Pcm | { kind: Exclude<DecodeResult, { ok: true }>['kind'] }> {
  const d = bridge()?.decode;
  if (!d?.available) return { kind: 'unsupported' };
  if (signal.aborted) throw abortError();
  const id = await d.begin(ext);
  let closed = false;
  const close = () => { if (closed) return; closed = true; signal.removeEventListener('abort', close); void d.end(id).catch(() => {}); };
  signal.addEventListener('abort', close);
  try {
    for (let off = 0; off < blob.size; off += COPY_PIECE) {
      if (signal.aborted) throw abortError();
      await d.write(id, new Uint8Array(await blob.slice(off, off + COPY_PIECE).arrayBuffer()));
    }
    if (signal.aborted) throw abortError();
    const r = await d.run(id, onProgress);
    if (signal.aborted) throw abortError();
    if ('kind' in r) { close(); return { kind: r.kind }; }
    return {
      samples: r.samples,
      async read(from, to) {
        const out = new Uint8Array((to - from) * 2);
        for (let at = from; at < to; at += READ_PIECE) out.set(await d.read(id, at, Math.min(to, at + READ_PIECE)), (at - from) * 2);
        return out;
      },
      close,
    };
  } catch (e) { close(); throw signal.aborted ? abortError() : e; }
}

/** Header WAV PCM 16-bit mono 16 kHz cho n mẫu */
export function wavHeader(n: number) {
  const ab = new ArrayBuffer(44); const v = new DataView(ab);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  return ab;
}

/** WAV của cả nguồn, ghép dần từng mẩu: renderer chỉ giữ một mẩu (tiếng tách từ video để lưu vào IndexedDB) */
export async function pcmWav(pcm: Pcm, signal?: AbortSignal): Promise<Blob> {
  let blob = new Blob([wavHeader(pcm.samples)], { type: 'audio/wav' });
  for (let at = 0; at < pcm.samples; at += READ_PIECE) {
    if (signal?.aborted) throw abortError();
    const part = await pcm.read(at, Math.min(pcm.samples, at + READ_PIECE));
    blob = new Blob([blob, part as BlobPart], { type: 'audio/wav' });
  }
  return blob;
}

/** Mẫu đầu tiên của khung 30 ms có RMS > SPEECH_RMS (như firstSpeech của whisper-lang.ts), đọc từng khối; không có thì 0 */
export async function firstSpeechPcm(pcm: Pcm, block = 480 * 2000): Promise<number> {
  const win = 480;
  for (let at = 0; at + win <= pcm.samples; at += block) {
    const end = Math.min(pcm.samples, at + block);
    const b = await pcm.read(at, end); const s = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1);
    for (let f = 0; f + win <= s.length; f += win) {
      let sum = 0; for (let i = f; i < f + win; i++) { const v = s[i] / 32768; sum += v * v; }
      if (Math.sqrt(sum / win) > SPEECH_RMS) return at + f;
    }
  }
  return 0;
}
