import { HOP, SEG_RATE } from './segmenter';
import { hopLevels, speech } from './turns';
import { CLEAR } from './lang-timeline';
import { WHISPER_LANGS, type WhisperLang } from './whisper-lang';

/* =====================================================================
   TÌM CHỖ ĐỔI TIẾNG BÊN TRONG ÂM THANH ĐÃ CHÉP (#393). whisper chỉ trả một bộ xác suất ngôn ngữ cho cả request. Chỗ đổi nằm giữa request (đoạn 30 giây của
   lượt chép cả file, hay đoạn trực tiếp gửi kèm câu trước) thì một phía bị chép bằng tiếng của phía kia. Khi đã biết trước là tiếng A, sau là tiếng B thì
   chia âm thanh ở các khoảng nghỉ rồi hỏi whisper từng mẩu theo cách chia đôi: 8 mẩu tốn 3 request. Track chỉ nói một thứ tiếng thì không tốn gì.
   ===================================================================== */
/** Nghỉ từ chừng này bước (khoảng 0,25 giây) thì chia mẩu được */
const PAUSE_HOPS = 8;
/** Mẩu có ít tiếng hơn chừng này giây thì ghép với mẩu sau: câu quá ngắn whisper hay nghe nhầm tiếng */
const PIECE_S = 1.5;
/** Chừa lại trước âm đầu của mẩu (giây) */
const LEAD_S = 0.1;

/** Xác suất của thứ tiếng đứng nhì từ mức này thì âm thanh có thể chứa cả hai. Đo với whisper small, 26 giây: một thứ tiếng ≤ 0,002; lẫn một câu tiếng khác
    trong tám câu ≥ 0,008 */
const MIXED = 0.005;

export interface Piece { from: number; to: number; voiced: number }

/** Chia âm thanh thành các mẩu ở khoảng nghỉ. from, to, voiced: giây, tính từ đầu pcm */
export function langPieces(pcm: ArrayLike<number>, scale = 1): Piece[] {
  const on = speech(hopLevels(pcm.length, i => pcm[i]! * scale)); const sec = HOP / SEG_RATE; const out: Piece[] = [];
  for (let i = 0; i < on.length;) {
    if (!on[i]) { i++; continue; }
    let end = i, quiet = 0, voiced = 0; for (let k = i; k < on.length && quiet < PAUSE_HOPS; k++) if (on[k]) { end = k + 1; quiet = 0; voiced++; } else quiet++;
    const last = out.at(-1); const v = voiced * sec;
    if (last && last.voiced < PIECE_S) { last.to = end * sec; last.voiced += v; } else out.push({ from: Math.max(0, i * sec - LEAD_S), to: end * sec, voiced: v });
    i = end;
  }
  // Mẩu cuối quá ngắn: ghép vào mẩu trước
  if (out.length > 1 && out.at(-1)!.voiced < PIECE_S) { const x = out.pop()!; const last = out.at(-1)!; last.to = x.to; last.voiced += x.voiced; }
  return out;
}
/** Âm thanh của phản hồi này có thể chứa hai thứ tiếng */
export function mixedLangs(data: any): boolean {
  const p = data?.language_probabilities || {}; return WHISPER_LANGS.map(l => Number(p[l]) || 0).sort((a, b) => b - a)[1]! >= MIXED;
}
/** Phản hồi này nghe rõ là tiếng lang. Mẩu không rõ hay có xác suất thấp ở cả hai tiếng (câu Việt 2,8 giây: vi 0,07, en 0,21), nên so hai số với nhau thì sai */
export const clearly = (data: any, lang: WhisperLang) => (Number(data?.language_probabilities?.[lang]) || 0) >= CLEAR;
/** Chỗ đổi từ tiếng `from` sang tiếng `to`: số thứ tự mẩu đầu tiên của phần mới; bằng số mẩu khi không mẩu nào rõ là tiếng `to`. Các mẩu phải có tối đa một chỗ đổi.
    Mẩu nghe không rõ không quyết định gì: xét mẩu rõ gần nhất sau nó. Mẩu không rõ nằm ngay chỗ đổi thì thuộc phần `unsure`. probe: phản hồi của whisper cho mẩu thứ i */
export async function switchAt(count: number, probe: (i: number) => Promise<any>, from: WhisperLang, to: WhisperLang, unsure: 'from' | 'to' = 'from'): Promise<number> {
  let lo = 0, hi = count, first = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1; let k = mid; let old = false;
    for (; k < hi; k++) { const data = await probe(k); if (clearly(data, to)) { first = k; break; } if (clearly(data, from)) { old = true; break; } }
    if (old) lo = k + 1; else hi = mid;
  }
  return unsure === 'from' ? first : lo;
}
