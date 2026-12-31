import { EN_MARGIN, heardLang, LangVote, MIN_DETECT_S, type WhisperLang } from './whisper-lang';

/* =====================================================================
   NGÔN NGỮ CỦA MỘT TRACK THEO THỜI GIAN (#393). Người khác có thể nói tiếng Anh ở đầu cuộc họp và tiếng Việt ở cuối. Một ngôn ngữ cho cả track thì nửa kia
   thành câu sai nghĩa. Mỗi phản hồi của whisper-server có xác suất ngôn ngữ của đúng âm thanh đó, nên không cần request riêng để biết track đã đổi tiếng.
   Dùng chung cho lời thoại trực tiếp (recording/live-tap.ts) và lượt chép cả file (whisper.ts).
   - Phần đầu: LangVote cộng dồn tới khi đủ 30 giây có lời (#63, #363).
   - Đổi: nghe rõ thứ tiếng khác đủ MIN_DETECT_S giây liền thì phần mới bắt đầu từ câu đầu tiên của dãy đó. "OK", "yeah" không đủ để đổi.
   - Phần đầu nghe rõ chưa đủ MIN_DETECT_S giây thì không đứng riêng: có thể là whisper nghe nhầm câu đầu, và mọi câu theo tiếng của phần sau (#363).
   ===================================================================== */
/** Xác suất từ mức này thì đoạn đó rõ là thứ tiếng đó. Đo với giọng máy, câu 2–4 giây: 33/34 câu đúng tiếng từ 0,75 trở lên; giọng nặng hay nghe ra 0,3–0,5 */
export const CLEAR = 0.75;
/** Tiếng ngắn hơn chừng này giây không tính vào việc đổi */
const MIN_VOICE_S = 1;

export interface LangPart { from: number; lang: WhisperLang }
interface Asked { at: number; lang: string }

export class LangTimeline {
  /** Các phần đã chốt, theo thứ tự */
  readonly parts: LangPart[] = [];
  private vote: LangVote | null;
  /** Giây nghe rõ từng thứ tiếng của phần đầu */
  private clear = new Map<WhisperLang, number>();
  /** Các đoạn liền nhau gần nhất nghe ra cùng một thứ tiếng khác với phần đang nói */
  private turn: { lang: WhisperLang; from: number; seconds: number } | null = null;
  private asked: Asked[] = []; private spoken = false;
  /** meeting: ngôn ngữ cuộc họp, '' khi để Tự nhận diện */
  constructor(meeting: WhisperLang | '' = '') { this.vote = new LangVote(meeting); }

  /** Đang ở phần đã chốt ngôn ngữ */
  get settled() { return !this.vote; }
  /** Ngôn ngữ của phần đang nói */
  get now(): WhisperLang { return this.vote ? this.vote.pick : this.parts[this.parts.length - 1].lang; }
  /** Ngôn ngữ của track tại giây `at` */
  at(at: number): WhisperLang { return this.parts.filter(p => p.from <= at).at(-1)?.lang ?? (this.parts[0]?.lang || this.now); }
  /** Có đoạn đã chép bằng thứ tiếng khác thứ tiếng của phần chứa nó */
  get wrong() { return this.asked.some(a => a.lang !== this.at(a.at)); }
  /** Đoạn ở giây này đã được gửi lại bằng ngôn ngữ lang */
  sent(at: number, lang: string) { const a = this.asked.find(x => x.at === at); if (a) a.lang = lang; else this.asked.push({ at, lang }); }

  /** Chép đoạn bắt đầu ở giây `at` và nghe ngôn ngữ của nó. seconds: số giây có lời. long: LangVote.hear.
      Trả ngôn ngữ đã dùng để chép, null khi đoạn không có lời. Khác `now` thì nơi gọi gửi lại (ngay, hay sau khi nghe hết file). */
  async hear(send: (lang: WhisperLang | 'auto') => Promise<any>, at: number, seconds: (data: any) => number, long = false): Promise<{ data: any; lang: WhisperLang | '' | null }> {
    let data: any; let lang: WhisperLang | '' | null; const was = this.now;
    if (this.vote) ({ data, lang } = await this.vote.hear(send, seconds, long));
    else { data = await send(was); lang = data?.segments?.length ? was : null; }
    if (lang === null) return { data, lang };
    this.spoken = true; this.sent(at, lang); this.follow(data, at, seconds(data), was);
    if (this.vote?.done) this.settle();
    return { data, lang };
  }
  /** Chốt phần đang nghe dở: đủ 30 giây có lời, hay hết bản ghi */
  settle() { if (!this.vote || !this.spoken) return; this.parts.push({ from: 0, lang: this.vote.pick }); this.vote = null; }

  /** Chỗ đổi sang phần thứ i thật ra ở giây from (lang-cut.ts) */
  move(i: number, from: number) { this.parts[i]!.from = from; }
  /** Phần đầu (hay phần cuối, tail) nói tiếng lang; chỗ đổi ở giây at */
  split(at: number, lang: WhisperLang, tail: boolean) { if (tail) this.parts.push({ from: at, lang }); else { this.parts[0]!.from = at; this.parts.unshift({ from: 0, lang }); } }

  private follow(data: any, at: number, seconds: number, was: WhisperLang) {
    const probs = data?.language_probabilities; const heard = heardLang(data); if (!probs || !heard || !(seconds > 0)) return;
    const p = (l: string) => Number(probs[l]) || 0; const sure = p(heard) >= CLEAR;
    // Phần đầu chưa chốt: so với thứ tiếng nghe rõ nhiều nhất, không với ngôn ngữ cuộc họp
    const [first] = [...this.clear].sort((a, b) => b[1] - a[1]); const cur = this.vote ? first?.[0] : was;
    if (!cur || heard === cur) { this.turn = null; if (this.vote && sure) this.clear.set(heard, (this.clear.get(heard) || 0) + seconds); return; }
    if (p(heard) < EN_MARGIN * p(cur)) return;
    if (this.turn?.lang !== heard) this.turn = { lang: heard, from: at, seconds: 0 };
    if (sure && seconds >= MIN_VOICE_S) this.turn.seconds += seconds;
    if (this.turn.seconds < MIN_DETECT_S) return;
    const { from } = this.turn; this.turn = null;
    if (this.vote) {
      if (first![1] < MIN_DETECT_S) { this.clear.clear(); this.clear.set(heard, seconds); return; }
      this.parts.push({ from: 0, lang: cur }); this.vote = null;
    }
    this.parts.push({ from, lang: heard });
  }
}
