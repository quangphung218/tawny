/* =====================================================================
   CHIA FILE THÀNH ĐOẠN CHO LƯỢT CHÉP CẢ FILE (#61): giữa hai đoạn, đoạn của lời thoại trực tiếp được gửi trước (whisper-gate.ts).
   Đoạn dài tối đa CHUNK_S giây (đúng cửa sổ 30 giây của whisper), cắt ở khung im nhất trong CUT_SEARCH_S giây cuối để không cắt
   giữa chữ. Kết quả các đoạn gộp lại (mốc cộng đầu đoạn) rồi whisperLines chạy một lần trên toàn file như trước.
   Đầu vào là nguồn PCM 16 kHz mono (pcm.ts: WAV trên Blob hay file tạm của tawny-helper, #224), hoặc WAV PCM 16-bit mono
   44 byte header do toWav16k tạo (whisper.ts). Chỉ đọc vùng cần, không đọc cả file. Thuần, không DOM.
   ===================================================================== */
import { blobPcm, type Pcm, wavHeader } from './pcm';
export const CHUNK_S = 30;
/** Tìm chỗ cắt trong chừng này giây cuối của đoạn */
export const CUT_SEARCH_S = 8;
const RATE = 16000;
const HEADER = 44;
/** Khung 30 ms để tìm chỗ im */
const FRAME = 480;

export interface Chunk { from: number; to: number }

/** Số mẫu của WAV 16-bit mono 44 byte header */
export const wavSamples = (wav: Blob) => Math.max(0, Math.floor((wav.size - HEADER) / 2));

/** Blob WAV 44 byte header thì đọc qua blobPcm; Pcm thì dùng thẳng */
const asPcm = (src: Blob | Pcm): Pcm => (src instanceof Blob ? blobPcm(src, { offset: HEADER, bytes: Math.max(0, src.size - HEADER) }) : src);

/** Ranh giới các đoạn (chỉ số mẫu, [from, to)). File ≤ maxS giây: một đoạn. Chỉ đọc vùng tìm chỗ cắt, không đọc cả file. */
export async function wavChunks(src: Blob | Pcm, maxS = CHUNK_S, searchS = CUT_SEARCH_S): Promise<Chunk[]> {
  const pcmSrc = asPcm(src);
  const n = pcmSrc.samples; const max = Math.round(maxS * RATE); const search = Math.min(Math.round(searchS * RATE), max - FRAME);
  const out: Chunk[] = [];
  let from = 0;
  while (n - from > max) {
    const lo = from + max - search; const hi = from + max;
    const b = await pcmSrc.read(lo, hi); const pcm = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1);
    // Khung có năng lượng thấp nhất; bằng nhau thì lấy khung sau (đoạn dài hơn, ít request hơn)
    let best = hi; let bestE = Infinity;
    for (let f = 0; f + FRAME <= pcm.length; f += FRAME) {
      let e = 0; for (let i = f; i < f + FRAME; i++) e += pcm[i] * pcm[i];
      if (e <= bestE) { bestE = e; best = lo + f + FRAME / 2; }
    }
    out.push({ from, to: best }); from = best;
  }
  out.push({ from, to: n });
  return out;
}

/** Phần chừa lại ngắn hơn chừng này giây thì bỏ: không đủ cho một chữ */
const MIN_GAP_S = 0.3;
/** Bỏ các khoảng `skip` (giây) khỏi các đoạn (#330): phần âm thanh của dòng người dùng đã sửa không chép lại */
export function skipRanges(chunks: Chunk[], skip: [number, number][]): Chunk[] {
  let out = chunks;
  for (const [a, b] of skip) {
    const from = Math.round(a * RATE); const to = Math.round(b * RATE); if (to <= from) continue;
    out = out.flatMap(c => (to <= c.from || from >= c.to ? [c] : [{ from: c.from, to: from }, { from: to, to: c.to }].filter(x => x.to - x.from >= MIN_GAP_S * RATE)));
  }
  return out;
}

/** WAV của một đoạn: header mới + PCM của đoạn đó (Blob WAV thì cắt thẳng bằng Blob.slice, không chép mẫu) */
export async function chunkWav(src: Blob | Pcm, c: Chunk): Promise<Blob> {
  const body: BlobPart = src instanceof Blob ? src.slice(HEADER + c.from * 2, HEADER + c.to * 2) : (await src.read(c.from, c.to)) as BlobPart;
  return new Blob([wavHeader(c.to - c.from), body], { type: 'audio/wav' });
}

const add = (v: unknown, d: number) => (v == null || v === '' || !Number.isFinite(+v) ? v : +v + d);
/** Dời một segment của verbose_json đi `at` giây: start/end (giây), offsets.from/to (mili giây), words[].start/end */
function shift(s: any, at: number) {
  if (!at) return s;
  return {
    ...s, start: add(s.start, at), end: add(s.end, at),
    ...(s.offsets ? { offsets: { ...s.offsets, from: add(s.offsets.from, at * 1000), to: add(s.offsets.to, at * 1000) } } : {}),
    ...(Array.isArray(s.words) ? { words: s.words.map((x: any) => (x ? { ...x, start: add(x.start, at), end: add(x.end, at) } : x)) } : {}),
  };
}
/** Gộp verbose_json của các đoạn thành một như khi gửi cả file: segments nối theo thứ tự, mốc tính từ đầu file; language và
    model lấy từ đoạn đầu có. Đoạn chỉ có text (không có segments) thành một segment ở mốc đầu đoạn để không mất chữ. */
export function mergeChunks(parts: { at: number; data: any }[]) {
  const segments: any[] = []; const texts: string[] = []; let language = ''; let model = '';
  for (const { at, data } of parts) {
    const segs = Array.isArray(data?.segments) ? data.segments : [];
    const text = String(data?.text || '').trim();
    if (segs.length) segs.forEach((s: any) => segments.push(shift(s, at)));
    else if (text) segments.push({ start: at, end: at, text });
    if (text) texts.push(text);
    if (!language && data?.language) language = data.language;
    if (!model && data?.model) model = data.model;
  }
  return { ...(language ? { language } : {}), ...(model ? { model } : {}), text: texts.join(' '), segments };
}
