/* =====================================================================
   CHIA FILE THÀNH ĐOẠN CHO LƯỢT CHÉP CẢ FILE (#61): giữa hai đoạn, đoạn của lời thoại trực tiếp được gửi trước (whisper-gate.ts).
   Đoạn dài tối đa CHUNK_S giây (đúng cửa sổ 30 giây của whisper), cắt ở khung im nhất trong CUT_SEARCH_S giây cuối để không cắt
   giữa chữ. Kết quả các đoạn gộp lại (mốc cộng đầu đoạn) rồi whisperLines chạy một lần trên toàn file như trước.
   Đầu vào là nguồn PCM 16 kHz mono (pcm.ts: WAV trên Blob hay file tạm của tawny-helper, #224), hoặc WAV PCM 16-bit mono
   44 byte header do toWav16k tạo (whisper.ts). Chỉ đọc vùng cần, không đọc cả file. Thuần, không DOM.
   ===================================================================== */
import type { TranscriptLine } from '../data/types';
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

/** Cắt thêm ở các giây `at` (chỗ người dùng đổi ngôn ngữ của track, #287). Chỗ cắt sát mép đoạn thì bỏ. */
export function cutChunks(chunks: Chunk[], at: number[]): Chunk[] {
  const near = SLACK_S * RATE;
  return at.map(t => Math.round(t * RATE)).reduce((all, x) => all.flatMap(c => (x - c.from > near && c.to - x > near ? [{ from: c.from, to: x }, { from: x, to: c.to }] : [c])), chunks);
}
/** Giây để hỏi ngôn ngữ của một đoạn. Không lấy đúng mép đoạn: cutChunks bỏ chỗ đổi nằm sát sau mép, và phần còn lại của đoạn là ngôn ngữ mới. */
export const langSecond = (c: Chunk) => c.from / RATE + SLACK_S;
/** Dưới mức này (RMS, −60 dBFS) là im. Đặt thấp để người nói nhỏ không mất chữ */
const SOUND_RMS = 0.001;
/** Đoạn có ít nhất chừng này khung 30 ms có tiếng thì mới đáng gửi */
const SOUND_FRAMES = 4;
/** Đoạn có tiếng không: mỗi track của bản ghi hai kênh (#287) im trong phần lớn thời gian người kia nói */
export async function hasSound(src: Pcm, c: Chunk): Promise<boolean> {
  const b = await src.read(c.from, c.to); const pcm = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1); let loud = 0;
  for (let f = 0; f + FRAME <= pcm.length; f += FRAME) {
    let e = 0; for (let i = f; i < f + FRAME; i++) e += pcm[i] * pcm[i];
    if (e > FRAME * (SOUND_RMS * 32768) ** 2 && ++loud >= SOUND_FRAMES) return true;
  }
  return false;
}

/** Chồng lên đoạn bên cạnh không quá chừng này giây thì coi như không chồng (mốc của whisper lệch cỡ này); phần âm thanh ngắn hơn cũng không gửi */
const SLACK_S = 0.3;
/** Đoạn giữ lời thoại trực tiếp (live) thì không chép lại */
export type KeptChunk = Chunk & { live?: boolean };
type Span = [number, number];
const spanOf = (l: TranscriptLine): Span => [l[2] ?? 0, Math.max(l[2] ?? 0, l[3] ?? 0)];
/** Đoạn chứa điểm giữa của một khoảng (giây); quá cuối file thì là đoạn cuối */
const chunkAt = <T extends Chunk>(chunks: T[], [a, b]: Span) => chunks.find(c => (a + b) / 2 * RATE <= c.to) || chunks[chunks.length - 1];
/** Chép lại cả file mà giữ chỗ người dùng đã sửa (#330): đoạn có dòng đã sửa hay đã xoá (held, giây) giữ nguyên lời thoại trực tiếp của
    cả đoạn. Không cắt âm thanh theo mốc của dòng: chỗ cắt đó có thể ở giữa câu, whisper bỏ mất chữ của các dòng bên cạnh.
    Dòng trực tiếp nằm trên ranh giới của một đoạn giữ lại thì đoạn bên kia cũng giữ, không thì chữ ở ranh giới bị mất hay lặp.
    until: lời thoại trực tiếp dừng giữa chừng ở giây này; phần âm thanh sau đó chưa có chữ nên vẫn chép. Giây này có thể ở giữa câu:
    phần đó bắt đầu sớm hơn back giây, nơi gọi bỏ chữ lặp (dropOverlap). */
export function liveChunks(chunks: Chunk[], lines: TranscriptLine[], held: Span[], until = Infinity, back = 0): KeptChunk[] {
  if (!held.length) return chunks;
  const live = new Set<Chunk>(held.map(h => chunkAt(chunks, h)));
  const under = ([a, b]: Span) => chunks.filter(c => Math.min(b * RATE, c.to) - Math.max(a * RATE, c.from) > SLACK_S * RATE);
  for (const h of held) for (const c of under(h)) live.add(c);
  const across = lines.map(l => under(spanOf(l))).filter(x => x.length > 1);
  for (let size = -1; size !== live.size;) { size = live.size; for (const x of across) if (x.some(c => live.has(c))) x.forEach(c => live.add(c)); }
  const stop = Math.round(until * RATE);
  return chunks.flatMap((c): KeptChunk[] => !live.has(c) ? [c] : stop > c.from && c.to - stop > SLACK_S * RATE ? [{ from: c.from, to: stop, live: true }, { from: Math.max(c.from, stop - Math.round(back * RATE)), to: c.to }] : [{ ...c, live: true }]);
}
/** Các dòng trực tiếp thuộc những đoạn giữ lại */
export const liveLines = (chunks: KeptChunk[], lines: TranscriptLine[]) => lines.filter(l => chunkAt(chunks, spanOf(l)).live);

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
