/* ---------- Ngôn ngữ gửi whisper: Tự nhận diện nghiêng về tiếng Việt, khoá theo cuộc họp (#63) ----------
   whisper-server không có tuỳ chọn "chỉ chọn vi, en hoặc ja". Chế độ auto dò một lần trên đoạn có tiếng đầu tiên
   (detect_language), chọn vi trừ khi en hay ja hơn hẳn, rồi gửi cả file với ngôn ngữ cố định đó. Không phụ thuộc DOM:
   tests/wer dùng lại đúng các hàm này. */

export type WhisperLang = 'vi' | 'en' | 'ja';
export const WHISPER_LANGS: readonly WhisperLang[] = ['vi', 'en', 'ja'];
/** Tiếng Anh, tiếng Nhật chỉ thắng khi xác suất ít nhất gấp đôi tiếng Việt (EN_MARGIN của Minuta) */
export const EN_MARGIN = 2;
/** Độ dài đoạn gửi đi để dò ngôn ngữ: whisper chỉ nghe 30 giây đầu của đoạn này */
export const DETECT_SECONDS = 30;
/** Nghe ít hơn chừng này giây có lời thì chưa đủ để đổi khỏi ngôn ngữ cuộc họp (#363): "OK", "yeah" có ở mọi thứ tiếng */
export const MIN_DETECT_S = 3;
/** RMS của khung 30 ms coi là có tiếng (gấp vài lần nền của micro còn sống, ngưỡng 0,0015 ở ensureLiveMic) */
export const SPEECH_RMS = 0.01;

/** Mã vi/en/ja từ giá trị whisper trả ("vietnamese", "english", "japanese" hay mã); khác thì '' */
export function langCode(v: unknown): WhisperLang | '' {
  const s = String(v || '').toLowerCase().trim();
  return s === 'vi' || s === 'vietnamese' ? 'vi' : s === 'en' || s === 'english' ? 'en' : s === 'ja' || s === 'japanese' ? 'ja' : '';
}

/** Chọn vi, en hoặc ja từ verbose_json của request dò. Có language_probabilities thì so xác suất (khoá thiếu là 0,
    server bỏ mọi khoá ≤ 0,001); không có thì theo tên ngôn ngữ server nhận ra; ngôn ngữ khác hay không rõ thì vi. */
export function pickLang(data: any): WhisperLang {
  const probs = data && typeof data.language_probabilities === 'object' && data.language_probabilities;
  if (probs) {
    const p = (k: string) => { const v = Number(probs[k]); return Number.isFinite(v) && v > 0 ? v : 0; };
    const vi = p('vi'); const other = p('ja') > p('en') ? 'ja' : 'en'; const o = p(other);
    if (vi || o) return o > 0 && o >= EN_MARGIN * vi ? other : 'vi';
  }
  return langCode(data && (data.detected_language || data.language)) || 'vi';
}

/** Thứ tiếng nghe được trong âm thanh của một request, không phụ thuộc ngôn ngữ được gửi; '' khi server không trả xác suất hay là tiếng khác vi, en, ja */
export function heardLang(data: any): WhisperLang | '' {
  const probs = Object.entries<number>(data?.language_probabilities || {}); return langCode(probs.sort((a, b) => b[1] - a[1])[0]?.[0]);
}

/** Dò ngôn ngữ của một track (#287). Mỗi đoạn whisper-server trả kèm xác suất ngôn ngữ, nên không cần request riêng.
    Cộng dồn theo độ dài đoạn; nghe đủ DETECT_SECONDS giây thì chốt.
    meeting: ngôn ngữ cuộc họp (#363), '' khi cuộc họp để Tự nhận diện. Có meeting thì chỉ chọn thứ tiếng kia khi nó đứng đầu và gấp EN_MARGIN lần meeting. */
export class LangVote {
  private sum = new Map<string, number>(); private seconds = 0; private blind = false;
  constructor(private meeting: WhisperLang | '' = '') {}
  private add(data: any, seconds: number) {
    const name = String(data?.detected_language || data?.language || ''); const probs = data?.language_probabilities || { [langCode(name) || name]: 1 };
    for (const k of Object.keys(probs)) { const p = Number(probs[k]); if (p > 0) this.sum.set(k, this.of(k) + p * seconds); }
    this.seconds += seconds;
  }
  private of(k: string) { return this.sum.get(k) || 0; }
  get pick(): WhisperLang {
    if (!this.meeting) return pickLang({ language_probabilities: Object.fromEntries(WHISPER_LANGS.map(l => [l, this.of(l)])) });
    const [other] = WHISPER_LANGS.filter(l => l !== this.meeting).sort((a, b) => this.of(b) - this.of(a)); const p = this.of(other!);
    return this.seconds >= MIN_DETECT_S && p >= Math.max(...this.sum.values()) && p >= EN_MARGIN * this.of(this.meeting) ? other! : this.meeting;
  }
  get done() { return this.seconds >= DETECT_SECONDS; }
  /** Chép một đoạn khi chưa chốt. Có meeting thì gửi bằng ngôn ngữ đang đoán, vì xác suất trong phản hồi không phụ thuộc ngôn ngữ được gửi: bên kia nói
      đúng ngôn ngữ cuộc họp thì không tốn thêm gì. Server không trả xác suất thì phải gửi 'auto'. long: đoạn dài (bản web gửi cả file), gửi lại tốn hơn dò, nên gửi 'auto'.
      Trả ngôn ngữ đã dùng để chép, '' là thứ tiếng khác; null khi đoạn không có lời: xác suất trong phản hồi đó là của request trước, không tính. */
  async hear(send: (lang: WhisperLang | 'auto') => Promise<any>, seconds: (data: any) => number, long = false): Promise<{ data: any; lang: WhisperLang | '' | null }> {
    let lang: WhisperLang | 'auto' = this.meeting && !this.blind && !long ? this.pick : 'auto'; let data = await send(lang);
    if (lang !== 'auto' && data?.segments?.length && !data.language_probabilities) { this.blind = true; lang = 'auto'; data = await send(lang); }
    if (!data?.segments?.length) return { data, lang: null };
    this.add(data, seconds(data));
    return { data, lang: lang === 'auto' ? langCode(data.language) : lang };
  }
}

/** Ngôn ngữ đã khoá cho ghi chú: chỉ khi lần chạy trước tự dò (auto: true) và ra vi/en/ja.
    Ghi chú cũ lưu lang là tên đầy đủ hay 'auto' không có cờ auto nên dò lại. */
export function lockedLang(w: any): WhisperLang | '' {
  return w && w.auto === true ? langCode(w.lang) : '';
}

/** Ngôn ngữ cho lần chạy này: ép (nút Chép lại bằng …) → Cài đặt vi/en/ja → đã khoá → 'detect' (phải dò) */
export function planLang(setting: unknown, w: any, force?: unknown): WhisperLang | 'detect' {
  const f = langCode(force); if (f) return f;
  if (setting !== 'auto') return langCode(setting) || 'vi';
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
