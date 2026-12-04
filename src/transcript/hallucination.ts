/* ---------- Câu whisper hay bịa khi nghe tiếng ồn hay im lặng (#63) ----------
   whisper học từ phụ đề YouTube nên trên đoạn không có lời hay đọc ra câu kết video ("Hãy subscribe cho kênh…",
   "Thanks for watching"), nhãn âm thanh ("[Music]", "(cười)") hay nốt nhạc. Các câu này có thể có độ tin cao,
   nên lọc theo no_speech_prob/avg_logprob (silentSeg) không bắt được. Danh sách lấy theo is_hallucination của Minuta. */

/** Cụm chỉ gặp trong câu kết video: có ở đâu trong đoạn cũng bỏ cả đoạn */
export const HALLUCINATION_PHRASES = [
  'đăng ký kênh', 'đăng kí kênh', 'nhớ like', 'like và subscribe', 'like share', 'bấm chuông thông báo', 'nhấn chuông thông báo', 'bấm chuông để nhận', 'ghiền mì gõ',
  'subtitles by', 'subtitled by', 'thanks for watching', 'thank you for watching', 'please subscribe', 'hãy subscribe',
  'amara org', 'vietsub by',
];
/** Cụm cũng có trong câu họp thật ("mình subscribe gói Pro", "thêm phụ đề cho video"): chỉ bỏ khi đoạn gần như chỉ có cụm đó */
export const HALLUCINATION_SHORT = [
  'subscribe', 'phụ đề', 'bấm chuông', 'nhấn chuông', 'cảm ơn các bạn đã theo dõi', 'cảm ơn các bạn đã xem', 'hẹn gặp lại các bạn', 'hẹn gặp lại các bạn trong những video tiếp theo',
];
/** Số chữ được phép còn lại ngoài cụm mơ hồ ("Cảm ơn các bạn đã theo dõi nhé" vẫn là câu bịa) */
const SHORT_REST_MAX = 2;

/** Chữ thường, NFC, bỏ dấu câu và ký hiệu, gộp khoảng trắng; bọc khoảng trắng hai đầu để khớp theo ranh giới chữ */
const words = (s: string) => ' ' + s.normalize('NFC').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';

/** Đoạn lời thoại là câu bịa của whisper: rỗng, chỉ dấu câu/ký hiệu, nhãn trong [] () **, mở đầu ♪, hay câu kết video */
export function isHallucination(text: string) {
  const s = String(text || '').normalize('NFC').trim();
  if (!s) return true;
  // Không còn chữ hay số nào: "...", "♪♪", "-", "*"
  if (!/[\p{L}\p{N}]/u.test(s)) return true;
  if (/^\[[^\]]*\]$/.test(s) || /^\([^)]*\)$/.test(s) || /^\*\*[^*]*\*\*$/.test(s)) return true;
  if (/^[♪♫🎵🎶]/u.test(s)) return true;
  const w = words(s);
  if (HALLUCINATION_PHRASES.some(p => w.includes(words(p)))) return true;
  return HALLUCINATION_SHORT.some(p => {
    const k = words(p); if (!w.includes(k)) return false;
    const rest = w.replace(k, ' ').trim();
    return (rest ? rest.split(' ').length : 0) <= SHORT_REST_MAX;
  });
}
