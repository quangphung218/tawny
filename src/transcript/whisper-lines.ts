import { cjkEdge, hasCjk, joinText, splitWords, wordCount } from '../core/cjk';
import { foldVi } from '../core/fold';
import { isHallucination } from './hallucination';
import type { TranscriptLine } from '../data/types';

/* ---------- verbose_json của whisper.cpp → dòng lời thoại ----------
   Không phụ thuộc DOM: benchmark WER (tests/wer) dùng đúng hàm này để lọc như app. src/transcript/whisper.ts export lại. */
/* Token BPE của whisper mở đầu chữ mới bằng khoảng trắng. whisper.cpp cắt đoạn ở mốc thời gian, mốc có thể rơi giữa một chữ
   có dấu ("… về k" | "ế hoạch …"): token đầu của đoạn sau không có khoảng trắng thì đó là phần còn lại của chữ cuối đoạn trước.
   Dựa vào words (verbose_json của whisper.cpp, mỗi phần tử là một token), không đoán trên chữ đã ghép.
   Tiếng Nhật không có dấu cách nên token nào cũng như vậy: chỗ nối là chữ Nhật thì là đoạn mới (#287). before: chữ của đoạn trước. */
function continuesWord(s, before: string) {
  const w = Array.isArray(s.words) ? s.words.find(x => x && String(x.word || '')) : null;
  return !!w && !/^\s/.test(String(w.word)) && !cjkEdge(before, String(w.word));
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
/* Bỏ đoạn im lặng, câu bịa kiểu kết video (transcript/hallucination.ts) và đoạn lặp lại gần nguyên văn đoạn liền trước (whisper bịa trên tiếng ồn rồi lặp theo ngữ cảnh), giữ đoạn đầu. */
/** Giây của mốc lời thoại, giữ tới 0,01 giây (#86: không làm tròn giây) */
const sec = (t: number) => Math.max(0, Math.round(t * 100) / 100);
/** prev: dòng cuối đã có trước lần này (lời thoại trực tiếp gửi từng đoạn, transcript/live.ts): dùng để lọc câu lặp nối qua hai đoạn
    không ghép chữ vào dòng đó. who: người nói của mọi dòng, vì mỗi lần chép chỉ nghe một track (#287). */
export function whisperLines(data, who = 'me', prev?: TranscriptLine | null): TranscriptLine[] {
  const segs = Array.isArray(data && data.segments) ? data.segments : [];
  const lines = [];
  // Đoạn trước đã bị bỏ thì phần chữ nối tiếp của nó cũng bỏ, không ghép nhầm vào dòng trước nữa
  let dropped = false; let before = '';
  // Chữ của đoạn liền trước (kể cả đoạn đã bỏ): đoạn lặp lại là một tín hiệu câu bịa
  let prevKey = prev ? dupKey(prev[1]) : '';
  for (const s of segs) {
    const text = String(s.text || '').trim(); if (!text) continue;
    const last = lines[lines.length - 1]; const ref = last || prev;
    const from = +s.start || (s.offsets ? s.offsets.from / 1000 : 0); const to = +s.end || (s.offsets ? s.offsets.to / 1000 : 0) || from;
    // Chữ nối tiếp kéo dài dòng trước tới hết đoạn này (#86: phụ đề hết đúng lúc người nói dừng)
    const goesOn = continuesWord(s, before); before = text;
    if (goesOn && (dropped || last)) { if (!dropped) { last[1] += text; last[3] = Math.max(last[3], sec(to)); } continue; }
    const key = dupKey(text);
    const repeated = !!prevKey && key === prevKey; prevKey = key;
    dropped = silentSeg(s) || isHallucination(text, { noSpeechProb: s.no_speech_prob, avgLogprob: s.avg_logprob, repeated }) || (!!ref && wordCount(key) >= DUP_MIN_WORDS && key === dupKey(ref[1]));
    if (dropped) continue;
    lines.push([who, text, sec(from), Math.max(sec(from), sec(to))]);
  }
  // Chỉ dùng text khi server không trả segments; mọi đoạn đều bị bỏ (im lặng) thì không lấy lại chữ bịa ở text
  if (!segs.length && data && data.text && data.text.trim() && !isHallucination(data.text) && !(prev && dupKey(data.text) === dupKey(prev[1]))) lines.push([who, data.text.trim(), 0]);
  return lines;
}

/* ---------- Chữ lặp ở chỗ cắt không có khoảng nghỉ (#330) ---------- */
const bare = (w: string) => w.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Số chữ đầu đoạn sau được so với cuối đoạn trước, và số chữ đầu có thể nghe sai vì đoạn bắt đầu giữa chữ */
const SEAM_WORDS = 8, SEAM_SKIP = 2;
const SEAM_CJK = 20, SEAM_CJK_MIN = 3;
/** Bỏ ở đầu `lines` những chữ đã có ở cuối `prev` (chữ của đoạn ngay trước). Đoạn này lặp lại `overlap` giây âm thanh cuối của
    đoạn trước (segmenter.ts). So chữ không dấu vì hai lần nghe hay lệch dấu thanh; chỉ khớp
    một chữ thì phải đúng cả dấu ("nay" và "này" là hai chữ khác nhau).
    held: chữ cuối đoạn trước mà dropClipped đã bỏ. Đoạn này không nghe lại đoạn trước chỗ nào thì chữ đó chưa có ở đâu khác:
    back là true, nơi gọi đưa nó trở lại. Nghe lại được thì dòng đầu bắt đầu từ mốc của chữ đó (heldAt, giây trong đoạn này), không
    từ chỗ cắt: khoảng của dòng phải chứa đúng âm thanh của chữ trong dòng, vì chép lại cả file chọn đoạn giữ lại theo khoảng đó (liveChunks). */
export function dropOverlap(lines: TranscriptLine[], prev: string, overlap: number, held = '', heldAt = overlap): { lines: TranscriptLine[]; back: boolean } {
  const words = lines.flatMap((l, i) => splitWords(l[1]).map(w => ({ i, w, key: bare(w) })));
  let drop = repeated(words, prev); const back = !!held && !drop;
  if (back) drop = repeated(words, `${prev} ${held}`);
  const rest = words.slice(drop); const floor = back ? overlap : Math.min(overlap, Math.max(0, heldAt));
  return { back, lines: lines.map((l, i) => {
    const m = [...l] as TranscriptLine; const from = Math.max(l[2] ?? 0, floor);
    m[1] = rest.filter(x => x.i === i).reduce((a, x) => joinText(a, x.w), ''); m[2] = from; m[3] = Math.max(l[3] ?? 0, from);
    return m;
  }).filter(l => l[1]) };
}
/** Số chữ đầu `words` đã có ở cuối `prev`, kể cả các chữ nghe sai trước chỗ khớp; 0 khi không khớp */
function repeated(words: { key: string }[], prev: string): number {
  // Chữ Nhật so từng chữ một: dãy dài hơn, và ít nhất SEAM_CJK_MIN chữ liền nhau mới là lặp ("の", "です" có ở mọi câu)
  const cjk = hasCjk(prev); const size = cjk ? SEAM_CJK : SEAM_WORDS;
  const tail = splitWords(prev).map(bare).filter(Boolean).slice(-size);
  const head = words.slice(0, size + SEAM_SKIP);
  let drop = 0; let best = 0;
  for (let j = 0; j <= SEAM_SKIP; j++) for (let k = Math.min(tail.length, head.length - j); k > best; k--) {
    const end = tail.slice(-k); if (cjk && k < SEAM_CJK_MIN && end.some(hasCjk)) continue;
    if (!end.every((w, x) => (k > 1 ? foldVi(w) === foldVi(head[j + x].key) : w === head[j].key))) continue;
    best = k; drop = j + k;
  }
  return drop;
}
/** Tách chữ cuối của câu. Tiếng Nhật: từ cuối theo Intl.Segmenter, kèm dấu câu sau nó */
function lastWord(s: string): [text: string, word: string] {
  const [, text = '', word = ''] = /^(.*?)\s*(\S+)\s*$/s.exec(s) || []; if (!hasCjk(word)) return [text, word];
  const parts = [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(word)]; const at = parts.filter(x => x.isWordLike).at(-1)?.index ?? 0;
  return [s.slice(0, s.lastIndexOf(word) + at).trimEnd(), word.slice(at)];
}
/** Bỏ chữ cuối của đoạn bị cắt khi đang nói (Segment.clipped): đoạn dừng giữa hay sát chữ đó nên whisper hay đoán sai. Đoạn sau nghe
    lại chữ này từ đầu; không nghe lại được thì dropOverlap báo để đưa chữ (held) trở lại. Đoạn chỉ có một chữ thì giữ.
    Dòng kết thúc ở chỗ chữ bị bỏ bắt đầu, ước theo tỉ lệ độ dài chữ. */
export function dropClipped(lines: TranscriptLine[]): { lines: TranscriptLine[]; held: TranscriptLine | null } {
  const last = lines[lines.length - 1]; const [text, word] = lastWord(last?.[1] || '');
  if (!word || (!text && lines.length < 2)) return { lines, held: null };
  const end = last[3] ?? last[2] ?? 0; const from = last[2] ?? 0; const rest = lines.slice(0, -1);
  const cut = text ? from + (end - from) * text.length / (text.length + word.length) : from;
  const held: TranscriptLine = [last[0], word, cut, end];
  if (!text) return { lines: rest, held };
  const m = [...last] as TranscriptLine; m[1] = text; m[3] = cut;
  return { lines: [...rest, m], held };
}

/* ---------- Tiếng của người khác lọt vào micro (#287) ---------- */
/** Câu ngắn hơn số chữ này ("Dạ vâng ạ") trùng nhau vẫn có thể là lời thật của hai người */
const ECHO_WORDS = 3;
/** Từ chừng này phần chữ của câu có trong câu của người khác thì là câu lặp: micro nghe lại qua loa nên sai vài chữ */
const ECHO_SHARE = 0.7;
/** Các chữ đó phải nằm gần như liền nhau trong câu của người khác: trong một dãy dài hơn câu lặp tối đa chừng này lần */
const ECHO_SPREAD = 1.25;
/** Tiếng lọt vào tới micro lệch câu gốc không quá chừng này giây (MAX_LAG của transcript/bleed.ts) */
const ECHO_LAG_S = 0.4;
/** Bỏ các dòng của "Bạn" chỉ lặp lại lời người khác nói cùng lúc. transcript/bleed.ts đã tắt tiếng phần lớn tiếng lọt vào; lớp này bắt
    vài câu đầu, khi chưa đo được mức lọt. Người trả lời hay nhắc lại chữ của câu hỏi, nên phải đủ cả ba điều: phần lớn dòng nằm trong lúc
    người khác đang nói; chữ khớp gần như liền nhau; và maybe (Bleed.maybe) không thấy micro khác hẳn kênh máy ở khoảng đó. */
export function dropEcho(lines: TranscriptLine[], others: TranscriptLine[], maybe: (from: number, to: number) => boolean): TranscriptLine[] {
  const words = (s: string) => splitWords(foldVi(s)).map(bare).filter(Boolean);
  return lines.filter(l => {
    const mine = words(l[1]); if (wordCount(mine.join(' ')) < ECHO_WORDS) return true;
    const from = l[2] ?? 0, to = Math.max(l[3] ?? from, from + 0.01); let during = 0, end = from; const heard: string[] = [];
    for (const o of others) {
      const a = o[2] ?? 0, b = (o[3] ?? a) + ECHO_LAG_S; if (a >= to || b <= from) continue;
      heard.push(...words(o[1])); during += Math.max(0, Math.min(to, b) - Math.max(end, a)); end = Math.max(end, Math.min(to, b));
    }
    if (during * 2 <= to - from || !maybe(from, to)) return true;
    const size = Math.ceil(mine.length * ECHO_SPREAD);
    for (let i = 0; i === 0 || i + size <= heard.length; i++) if (common(mine, heard.slice(i, i + size)) >= ECHO_SHARE * mine.length) return false;
    return true;
  });
}
/** Độ dài dãy chữ chung dài nhất, giữ thứ tự, không cần liền nhau */
function common(a: string[], b: string[]): number {
  let row: number[] = new Array(b.length + 1).fill(0);
  for (const w of a) { const next = [0]; b.forEach((v, j) => { next.push(v === w ? row[j] + 1 : Math.max(row[j + 1], next[j])); }); row = next; }
  return row[b.length];
}
