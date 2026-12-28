/* ---------- Câu whisper hay bịa khi nghe tiếng ồn hay im lặng (#63) ----------
   whisper học từ phụ đề YouTube nên trên đoạn không có lời hay đọc ra câu kết video ("Hãy subscribe cho kênh…",
   "Thanks for watching"), nhãn âm thanh ("[Music]", "(cười)") hay nốt nhạc. Các câu này có thể có độ tin cao,
   nên lọc theo no_speech_prob/avg_logprob (silentSeg) không bắt được. Danh sách lấy theo is_hallucination của Minuta.
   Câu họp thật cũng có thể chứa các cụm này ("Bên mình đăng ký kênh phân phối mới", "Hẹn gặp lại các bạn tuần sau"),
   nên chỉ bỏ khi ngoài cụm ra đoạn chỉ còn chữ đệm hay chữ của câu kết video (FILLER). */

/** Cụm của câu kết video: bỏ đoạn khi phần còn lại chỉ gồm chữ trong FILLER */
export const HALLUCINATION_PHRASES = [
  'đăng ký kênh', 'đăng kí kênh', 'nhớ like', 'like và subscribe', 'like share', 'bấm chuông thông báo', 'nhấn chuông thông báo', 'bấm chuông để nhận', 'ghiền mì gõ',
  'subtitles by', 'subtitled by', 'thanks for watching', 'thank you for watching', 'please subscribe', 'hãy subscribe',
  'amara org', 'vietsub by', 'cảm ơn các bạn đã theo dõi', 'cảm ơn các bạn đã xem', 'hẹn gặp lại các bạn trong những video tiếp theo',
  'không bỏ lỡ những video', 'không bỏ lỡ các video', 'không bỏ lỡ video',
];
/** Cụm cũng hay gặp trong câu họp thật ngắn ("Mình subscribe rồi", "Phụ đề tiếng Việt", "Hẹn gặp lại các bạn", "Để không bỏ lỡ thông báo"):
    ngoài điều kiện FILLER còn phải có tín hiệu khác (HallucinationSignal) mới bỏ */
export const HALLUCINATION_SHORT = ['subscribe', 'phụ đề', 'bấm chuông', 'nhấn chuông', 'hẹn gặp lại các bạn', 'không bỏ lỡ', 'video hấp dẫn'];
/** Chữ đệm và chữ của câu kết video. Còn chữ nào ngoài danh sách này thì đoạn có nội dung thật, giữ lại. */
export const FILLER = new Set((
  'nhé nha nhá ạ à ơi nhen và với cho của để hãy nhớ các bạn mình kênh video những tiếp theo mới nhất ủng hộ không bỏ lỡ hấp dẫn ' +
  'thông báo nhận like share subscribe đăng ký kí bấm nhấn chuông xem theo dõi cảm ơn đã rất nhiều bởi ok vâng ' +
  'the a and to for my our please channel community video videos next see you thanks thank watching'
).split(' '));

/** Lời cảm ơn đã xem video mà whisper bịa trên đoạn im lặng tiếng Nhật (#287) */
const JA_OUTRO = /^(最後まで)?ご視聴(いただき)?(本当に)?ありがとうございま(した|す)[。！!]*$/u;
/** Tín hiệu từ whisper đi kèm đoạn: độ tin của đoạn, và đoạn liền trước có cùng chữ */
export type HallucinationSignal = { noSpeechProb?: unknown; avgLogprob?: unknown; repeated?: boolean };
/** Ngưỡng mỗi tín hiệu riêng lẻ (silentSeg cần cả hai cùng lúc) */
const NO_SPEECH_MIN = 0.6;
const LOGPROB_MAX = -1;

/** Chữ thường, NFC, bỏ dấu câu và ký hiệu, gộp khoảng trắng; bọc khoảng trắng hai đầu để khớp theo ranh giới chữ */
const words = (s: string) => ' ' + s.normalize('NFC').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';
/** Số lần cụm k (có khoảng trắng hai đầu) xuất hiện trong w; khoảng trắng giữa hai lần liền nhau dùng chung */
const count = (w: string, k: string) => { let n = 0; for (let i = w.indexOf(k); i >= 0; i = w.indexOf(k, i + 1)) n++; return n; };
/** Bỏ mọi lần xuất hiện của các cụm khớp; phần còn lại chỉ gồm chữ đệm thì true */
function onlyFiller(w: string, hits: string[]) {
  let rest = w;
  for (const k of hits) rest = rest.split(k).join(' ');
  return rest.trim().split(' ').filter(Boolean).every(x => FILLER.has(x));
}
function lowConfidence(sig?: HallucinationSignal) {
  if (!sig) return false;
  const p = Number(sig.noSpeechProb); const lp = Number(sig.avgLogprob);
  return (sig.noSpeechProb != null && Number.isFinite(p) && p > NO_SPEECH_MIN) || (sig.avgLogprob != null && Number.isFinite(lp) && lp < LOGPROB_MAX);
}

/** Đoạn lời thoại là câu bịa của whisper: rỗng, chỉ dấu câu/ký hiệu, nhãn trong [] () **, mở đầu ♪, hay câu kết video */
export function isHallucination(text: string, sig?: HallucinationSignal) {
  const s = String(text || '').normalize('NFC').trim();
  if (!s) return true;
  // Không còn chữ hay số nào: "...", "♪♪", "-", "*"
  if (!/[\p{L}\p{N}]/u.test(s)) return true;
  if (/^\[[^\]]*\]$/.test(s) || /^\([^)]*\)$/.test(s) || /^\*\*[^*]*\*\*$/.test(s)) return true;
  if (/^[♪♫🎵🎶]/u.test(s)) return true;
  if (JA_OUTRO.test(s.replace(/\s+/g, ''))) return true;
  const w = words(s);
  const strong = HALLUCINATION_PHRASES.map(words).filter(k => w.includes(k));
  const short = HALLUCINATION_SHORT.map(words).filter(k => w.includes(k));
  if (!strong.length && !short.length) return false;
  if (!onlyFiller(w, [...strong, ...short])) return false;
  if (strong.length) return true;
  // Chỉ có cụm mơ hồ: cần whisper kém tin, đoạn lặp đoạn trước, hoặc cụm lặp trong chính đoạn ("Subscribe! Subscribe!")
  return lowConfidence(sig) || !!(sig && sig.repeated) || short.some(k => count(w, k) >= 2);
}
