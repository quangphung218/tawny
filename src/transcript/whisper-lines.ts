import { type ChannelEnergy, channelSpeaker } from './channels';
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
