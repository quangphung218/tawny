/* ---------- Ngôn ngữ gửi whisper: Tự nhận diện nghiêng về tiếng Việt, khoá theo cuộc họp (#63) ----------
   whisper-server không có tuỳ chọn "chỉ chọn vi hoặc en". Chế độ auto dò một lần trên đoạn có tiếng đầu tiên
   (detect_language), chọn vi trừ khi en hơn hẳn, rồi gửi cả file với ngôn ngữ cố định đó. Không phụ thuộc DOM:
   tests/wer dùng lại đúng các hàm này. */

export type WhisperLang = 'vi' | 'en';
/** English chỉ thắng khi xác suất ít nhất gấp đôi tiếng Việt (EN_MARGIN của Minuta) */
export const EN_MARGIN = 2;
/** Độ dài đoạn gửi đi để dò ngôn ngữ: whisper chỉ nghe 30 giây đầu của đoạn này */
export const DETECT_SECONDS = 30;
/** RMS của khung 30 ms coi là có tiếng (gấp vài lần nền của micro còn sống, ngưỡng 0,0015 ở ensureLiveMic) */
export const SPEECH_RMS = 0.01;

/** Mã vi/en từ giá trị whisper trả ("vietnamese", "english", "vi", "en"); khác thì '' */
export function langCode(v: unknown): WhisperLang | '' {
  const s = String(v || '').toLowerCase().trim();
  return s === 'vi' || s === 'vietnamese' ? 'vi' : s === 'en' || s === 'english' ? 'en' : '';
}

/** Chọn vi hoặc en từ verbose_json của request dò. Có language_probabilities thì so xác suất (khoá thiếu là 0,
    server bỏ mọi khoá ≤ 0,001); không có thì theo tên ngôn ngữ server nhận ra; ngôn ngữ khác hay không rõ thì vi. */
export function pickLang(data: any): WhisperLang {
  const probs = data && typeof data.language_probabilities === 'object' && data.language_probabilities;
  if (probs) {
    const p = (k: string) => { const v = Number(probs[k]); return Number.isFinite(v) && v > 0 ? v : 0; };
    const vi = p('vi'); const en = p('en');
    if (vi || en) return en > 0 && en >= EN_MARGIN * vi ? 'en' : 'vi';
  }
  return langCode(data && (data.detected_language || data.language)) || 'vi';
}

/** Dò ngôn ngữ của một track trong lúc ghi (#287). Mỗi đoạn whisper-server trả kèm xác suất ngôn ngữ, nên không cần request riêng.
    Cộng dồn theo độ dài đoạn; nghe đủ DETECT_SECONDS giây thì chốt. */
export class LangVote {
  private vi = 0; private en = 0; seconds = 0;
  add(data: any, seconds: number) {
    const probs = data?.language_probabilities || {}; const one = langCode(data?.detected_language || data?.language);
    const p = (k: WhisperLang) => (data?.language_probabilities ? Math.max(0, Number(probs[k]) || 0) : one === k ? 1 : 0);
    this.vi += p('vi') * seconds; this.en += p('en') * seconds; this.seconds += seconds;
  }
  get pick(): WhisperLang { return pickLang({ language_probabilities: { vi: this.vi, en: this.en } }); }
  get done() { return this.seconds >= DETECT_SECONDS; }
}

/** Ngôn ngữ đã khoá cho ghi chú: chỉ khi lần chạy trước tự dò (auto: true) và ra vi/en.
    Ghi chú cũ lưu lang là tên đầy đủ hay 'auto' không có cờ auto nên dò lại. */
export function lockedLang(w: any): WhisperLang | '' {
  return w && w.auto === true ? langCode(w.lang) : '';
}

/** Ngôn ngữ cho lần chạy này: ép (nút Chép lại bằng …) → Cài đặt vi/en → đã khoá → 'detect' (phải dò) */
export function planLang(setting: unknown, w: any, force?: unknown): WhisperLang | 'detect' {
  const f = langCode(force); if (f) return f;
  if (setting === 'en') return 'en';
  if (setting !== 'auto') return 'vi';
  return lockedLang(w) || 'detect';
}

/** Chỉ số mẫu đầu tiên của khung 30 ms có RMS > SPEECH_RMS; không có thì 0 (gửi từ đầu file) */
export function firstSpeech(n: number, at: (i: number) => number, rate = 16000) {
  const win = Math.round(rate * 0.03);
  for (let s = 0; s + win <= n; s += win) {
    let sum = 0; for (let i = s; i < s + win; i++) { const v = at(i); sum += v * v; }
    if (Math.sqrt(sum / win) > SPEECH_RMS) return s;
  }
  return 0;
}

/** Trường form gửi /inference, chung cho app và benchmark WER (tests/wer): không nạp ngữ cảnh đoạn trước (gây lặp câu),
    chặn token không phải lời nói, nhiệt độ 0 */
export function inferenceFields(lang: WhisperLang | 'auto', vocab = '', detect = false): [string, string][] {
  const f: [string, string][] = [['response_format', 'verbose_json'], ['temperature', '0'], ['no_context', 'true'], ['suppress_nst', 'true'], ['language', lang]];
  if (detect) f.push(['detect_language', 'true']);
  else if (vocab) f.push(['prompt', vocab]);
  return f;
}
