import { type ChannelEnergy, channelSpeaker } from './channels';
import { foldVi } from '../core/fold';
import { isHallucination } from './hallucination';
import type { TranscriptLine } from '../data/types';

/* ---------- verbose_json của whisper.cpp → dòng lời thoại ----------
   Không phụ thuộc DOM: benchmark WER (tests/wer) dùng đúng hàm này để lọc như app. src/transcript/whisper.ts export lại. */
/* Token BPE của whisper mở đầu chữ mới bằng khoảng trắng. whisper.cpp cắt đoạn ở mốc thời gian, mốc có thể rơi giữa một chữ
   có dấu ("… về k" | "ế hoạch …"): token đầu của đoạn sau không có khoảng trắng thì đó là phần còn lại của chữ cuối đoạn trước.
   Dựa vào words (verbose_json của whisper.cpp, mỗi phần tử là một token), không đoán trên chữ đã ghép. */
function continuesWord(s) {
  const w = Array.isArray(s.words) ? s.words.find(x => x && String(x.word || '')) : null;
  return !!w && !/^\s/.test(String(w.word));
}
/* Đoạn whisper tự đánh giá là im lặng: xác suất không có lời nói cao và độ tin thấp (cùng ngưỡng mặc định của whisper,
   no_speech_prob > 0,6 và avg_logprob < -1). Server không trả hai số này thì giữ đoạn. */
function silentSeg(s) {
  const p = Number(s.no_speech_prob); const lp = Number(s.avg_logprob);
  return Number.isFinite(p) && Number.isFinite(lp) && p > 0.6 && lp < -1;
}
/* Khoá so trùng: chữ thường, bỏ dấu câu, ký hiệu và chữ số ("…trước thứ 7." và "…trước thứ 8." là một câu lặp) */
const dupKey = (t: string) => t.normalize('NFC').toLowerCase().replace(/[\p{P}\p{S}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
// Câu ngắn hơn số chữ này ("Vâng.", "Ok ok") lặp lại vẫn có thể là lời thật nên giữ
const DUP_MIN_WORDS = 3;
/* Bỏ đoạn im lặng, câu bịa kiểu kết video (transcript/hallucination.ts) và đoạn lặp lại gần nguyên văn đoạn liền trước (whisper bịa trên tiếng ồn rồi lặp theo ngữ cảnh), giữ đoạn đầu.
   energy (file 'mic+system'): mỗi đoạn gán 'me' hoặc người bên kia theo kênh trội trong khoảng thời gian của đoạn; không có thì mọi đoạn là 'me' */
/** Giây của mốc lời thoại, giữ tới 0,01 giây (#86: không làm tròn giây) */
const sec = (t: number) => Math.max(0, Math.round(t * 100) / 100);
/** prev: dòng cuối đã có trước lần này (lời thoại trực tiếp gửi từng đoạn, transcript/live.ts): dùng để lọc câu lặp nối qua hai đoạn
    và làm người nói mặc định; không ghép chữ vào dòng đó. */
export function whisperLines(data, energy?: ChannelEnergy | null, prev?: TranscriptLine | null) {
  const segs = Array.isArray(data && data.segments) ? data.segments : [];
  const lines = [];
  // Đoạn trước đã bị bỏ thì phần chữ nối tiếp của nó cũng bỏ, không ghép nhầm vào dòng trước nữa
  let dropped = false;
  // Chữ của đoạn liền trước (kể cả đoạn đã bỏ): đoạn lặp lại là một tín hiệu câu bịa
  let prevKey = prev ? dupKey(prev[1]) : '';
  for (const s of segs) {
    const text = String(s.text || '').trim(); if (!text) continue;
    const last = lines[lines.length - 1]; const ref = last || prev;
    const from = +s.start || (s.offsets ? s.offsets.from / 1000 : 0); const to = +s.end || (s.offsets ? s.offsets.to / 1000 : 0) || from;
    // Chữ nối tiếp kéo dài dòng trước tới hết đoạn này (#86: phụ đề hết đúng lúc người nói dừng)
    if (continuesWord(s) && (dropped || last)) { if (!dropped) { last[1] += text; last[3] = Math.max(last[3], sec(to)); } continue; }
    const key = dupKey(text);
    const repeated = !!prevKey && key === prevKey; prevKey = key;
    dropped = silentSeg(s) || isHallucination(text, { noSpeechProb: s.no_speech_prob, avgLogprob: s.avg_logprob, repeated }) || (!!ref && key.split(' ').length >= DUP_MIN_WORDS && key === dupKey(ref[1]));
    if (dropped) continue;
    const who = energy ? channelSpeaker(energy, from, to, ref ? ref[0] : 'me') : 'me';
    lines.push([who, text, sec(from), Math.max(sec(from), sec(to))]);
  }
  // Chỉ dùng text khi server không trả segments; mọi đoạn đều bị bỏ (im lặng) thì không lấy lại chữ bịa ở text
  if (!segs.length && data && data.text && data.text.trim() && !isHallucination(data.text) && !(prev && dupKey(data.text) === dupKey(prev[1]))) lines.push(['me', data.text.trim(), 0]);
  return lines;
}

/** Lời thoại chép lại cả file, giữ các dòng `kept` người dùng đã sửa trong lúc ghi (#330). Dòng mới có điểm giữa nằm trong khoảng
    `held` (giây: dòng được giữ và dòng đã xoá) thì bỏ. Kết quả xếp theo mốc bắt đầu. */
export function keepLines(lines: TranscriptLine[], kept: TranscriptLine[], held: [number, number][]): TranscriptLine[] {
  if (!held.length && !kept.length) return lines;
  const free = lines.filter(l => { const mid = ((l[2] ?? 0) + (l[3] ?? l[2] ?? 0)) / 2; return !held.some(([a, b]) => mid >= a && mid <= b); });
  return [...free, ...kept].sort((a, b) => (a[2] ?? 0) - (b[2] ?? 0));
}

/* ---------- Chữ lặp ở chỗ cắt không có khoảng nghỉ (#330) ---------- */
const bare = (w: string) => w.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Số chữ đầu đoạn sau được so với cuối đoạn trước, và số chữ đầu có thể nghe sai vì đoạn bắt đầu giữa chữ */
const SEAM_WORDS = 8, SEAM_SKIP = 2;
/** Bỏ ở đầu `lines` những chữ đã có ở cuối `prev` (chữ của đoạn ngay trước). Đoạn này lặp lại `overlap` giây âm thanh cuối của
    đoạn trước (segmenter.ts). So chữ không dấu vì hai lần nghe hay lệch dấu thanh; chỉ khớp
    một chữ thì phải đúng cả dấu ("nay" và "này" là hai chữ khác nhau).
    held: chữ cuối đoạn trước mà dropClipped đã bỏ. Đoạn này không nghe lại đoạn trước chỗ nào thì chữ đó chưa có ở đâu khác:
    back là true, nơi gọi đưa nó trở lại. Nghe lại được thì dòng đầu bắt đầu từ mốc của chữ đó (heldAt, giây trong đoạn này), không
    từ chỗ cắt: khoảng của dòng phải chứa đúng âm thanh của chữ trong dòng, vì chép lại cả file bỏ qua khoảng của dòng đã sửa. */
export function dropOverlap(lines: TranscriptLine[], prev: string, overlap: number, held = '', heldAt = overlap): { lines: TranscriptLine[]; back: boolean } {
  const words = lines.flatMap((l, i) => l[1].split(/\s+/).filter(Boolean).map(w => ({ i, w, key: bare(w) })));
  let drop = repeated(words, prev); const back = !!held && !drop;
  if (back) drop = repeated(words, `${prev} ${held}`);
  const rest = words.slice(drop); const floor = back ? overlap : Math.min(overlap, Math.max(0, heldAt));
  return { back, lines: lines.map((l, i) => {
    const m = [...l] as TranscriptLine; const from = Math.max(l[2] ?? 0, floor);
    m[1] = rest.filter(x => x.i === i).map(x => x.w).join(' '); m[2] = from; m[3] = Math.max(l[3] ?? 0, from);
    return m;
  }).filter(l => l[1]) };
}
/** Số chữ đầu `words` đã có ở cuối `prev`, kể cả các chữ nghe sai trước chỗ khớp; 0 khi không khớp */
function repeated(words: { key: string }[], prev: string): number {
  const tail = prev.split(/\s+/).map(bare).filter(Boolean).slice(-SEAM_WORDS);
  const head = words.slice(0, SEAM_WORDS + SEAM_SKIP);
  let drop = 0; let best = 0;
  for (let j = 0; j <= SEAM_SKIP; j++) for (let k = Math.min(tail.length, head.length - j); k > best; k--) {
    const end = tail.slice(-k);
    if (!end.every((w, x) => (k > 1 ? foldVi(w) === foldVi(head[j + x].key) : w === head[j].key))) continue;
    best = k; drop = j + k;
  }
  return drop;
}
/** Bỏ chữ cuối của đoạn bị cắt khi đang nói (Segment.clipped): đoạn dừng giữa hay sát chữ đó nên whisper hay đoán sai. Đoạn sau nghe
    lại chữ này từ đầu; không nghe lại được thì dropOverlap báo để đưa chữ (held) trở lại. Đoạn chỉ có một chữ thì giữ.
    Dòng kết thúc ở chỗ chữ bị bỏ bắt đầu, ước theo tỉ lệ độ dài chữ. */
export function dropClipped(lines: TranscriptLine[]): { lines: TranscriptLine[]; held: TranscriptLine | null } {
  const last = lines[lines.length - 1]; const [, text, word] = /^(.*?)\s*(\S+)\s*$/.exec(last?.[1] || '') || [];
  if (!word || (!text && lines.length < 2)) return { lines, held: null };
  const end = last[3] ?? last[2] ?? 0; const from = last[2] ?? 0; const rest = lines.slice(0, -1);
  const cut = text ? from + (end - from) * text.length / (text.length + word.length) : from;
  const held: TranscriptLine = [last[0], word, cut, end];
  if (!text) return { lines: rest, held };
  const m = [...last] as TranscriptLine; m[1] = text; m[3] = cut;
  return { lines: [...rest, m], held };
}
