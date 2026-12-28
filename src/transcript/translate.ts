import type { AskWords } from '../data/terms';
import type { TranscriptLine } from '../data/types';

/* =====================================================================
   HÀNG ĐỢI DỊCH TRỰC TIẾP (#287): mỗi câu của "Người khác" một request, một request một lúc. Không gọi mạng, không đụng DOM:
   recording/live-translate.ts nối với llama-server (electron/translate.ts) và màn đang ghi.
   1. Câu mới nhất được dịch trước: người đang họp cần câu vừa nghe.
   2. Câu chưa có bản dịch sau LATE_MS kể từ lúc câu gốc hiện thì bỏ, câu gốc ở lại.
   3. Một GPU: whisper đang chép (hold) thì không gửi câu mới, câu đang dịch bị huỷ và dịch lại sau. Mỗi câu nhường tối đa một lần,
      mỗi lượt bận nhường tối đa HOLD_MS: whisper chép không kịp (bận liên tục) thì vẫn có bản dịch.
   Bản dịch chỉ nằm trong bộ nhớ, gắn với dòng lời thoại và đúng chữ của dòng lúc dịch: người dùng sửa dòng thì bản dịch cũ không còn dùng.
   ===================================================================== */
export const LATE_MS = 8000;
export const HOLD_MS = 2500;
/** Số câu trước gửi kèm làm bối cảnh */
export const BEFORE = 4;

export interface Ask extends AskWords { id: number; text: string; before: string[] }
export interface TranslatorDeps {
  /** Bản dịch, '' khi không dịch được */
  send(a: Ask): Promise<string>;
  abort(id: number): void;
  /** Bản dịch của dòng vừa tới, hay dòng thôi chờ */
  onChange(line: TranscriptLine): void;
}
/** tr: bản dịch, '' khi chưa có. wait: đang chờ dịch */
export interface LineTr { tr: string; wait: boolean }

const kept = new WeakMap<object, LineTr & { text: string }>();
/** Bản dịch của dòng; null khi dòng này không đi qua phần dịch */
export function lineTr(line: TranscriptLine | null | undefined): LineTr | null { const k = line && kept.get(line); return k && k.text === line[1] ? k : null; }

interface Item { n: number; line: TranscriptLine; text: string; before: string[]; words: AskWords; at: number; timer: ReturnType<typeof setTimeout>; gave: boolean }
let seq = 0;
/** Số của một request dịch, không trùng giữa dịch trực tiếp và dịch sau cuộc họp: tiến trình chính huỷ theo số này */
export const newAskId = () => ++seq;

export class Translator {
  private waiting: Item[] = []; private now: { id: number; it: Item } | null = null;
  private held: ReturnType<typeof setTimeout> | null = null; private off = false;
  constructor(private deps: TranslatorDeps) {}

  add(line: TranscriptLine, before: string[], words: AskWords) {
    const text = line[1]; if (this.off || !text.trim()) return;
    const it: Item = { n: ++seq, line, text, before, words, gave: false, at: performance.now(), timer: setTimeout(() => this.late(it), LATE_MS) };
    kept.set(line, { text, tr: '', wait: true }); this.waiting.push(it); this.next();
  }
  /** Chữ của dòng vừa đổi từ `was`. Câu đang chờ dịch thì dịch theo chữ mới; chỉ đổi dấu câu thì giữ bản dịch đã có. Trả true khi phải dịch lại
      từ đầu (nơi gọi gọi add) */
  change(line: TranscriptLine, was: string): boolean {
    const k = kept.get(line); if (this.off || !k || k.text !== was) return false;
    const text = line[1]; const it = this.now?.it.line === line ? this.now.it : this.waiting.find(x => x.line === line);
    if (it) {
      it.text = text; kept.set(line, { ...k, text });
      if (this.now?.it === it) { this.drop(); this.waiting.push(it); this.waiting.sort((a, b) => a.n - b.n); this.next(); }
      return false;
    }
    const words = (s: string) => s.replace(/[\p{P}\s]+$/u, ''); if (k.tr && words(was) !== words(text)) return true;
    kept.set(line, { ...k, text }); return false;
  }
  /** Whisper bắt đầu hay xong một đoạn */
  hold(on: boolean) {
    if (this.held) clearTimeout(this.held); this.held = null; if (this.off) return;
    if (!on) { this.next(); return; }
    this.held = setTimeout(() => { this.held = null; this.next(); }, HOLD_MS);
    if (!this.now || this.now.it.gave) return;
    const { it } = this.now; it.gave = true; this.drop(); this.waiting.push(it); this.waiting.sort((a, b) => a.n - b.n);
  }
  /** Dừng ghi hay tắt dịch: không câu nào còn được dịch */
  stop() {
    this.off = true; if (this.held) clearTimeout(this.held); this.held = null; const all = [...this.waiting, ...(this.now ? [this.now.it] : [])]; this.drop(); this.waiting = [];
    for (const it of all) this.done(it, '');
  }
  private drop() { const x = this.now; this.now = null; if (x) this.deps.abort(x.id); }
  private late(it: Item) { if (this.now?.it === it) this.drop(); this.waiting = this.waiting.filter(x => x !== it); this.done(it, ''); this.next(); }
  private done(it: Item, tr: string) { clearTimeout(it.timer); kept.set(it.line, { text: it.text, tr, wait: false }); this.deps.onChange(it.line); }
  private next() {
    if (this.off || this.held || this.now) return;
    let it = this.waiting.pop();
    // Hết hạn cùng lúc với câu vừa bỏ: không gửi
    while (it && performance.now() - it.at >= LATE_MS) { this.done(it, ''); it = this.waiting.pop(); }
    if (!it) return;
    this.send(it);
  }
  private send(it: Item) {
    const id = ++seq; this.now = { id, it };
    void this.deps.send({ id, text: it.text, before: it.before, ...it.words }).catch(() => '').then(tr => {
      if (this.now?.id !== id) return;
      this.now = null;
      // Hẹn giờ của cửa sổ ẩn có thể chạy muộn
      this.done(it, performance.now() - it.at <= LATE_MS ? tr : ''); this.next();
    });
  }
}

/** Các câu ngay trước dòng này của cùng người nói với kênh dịch, cũ trước mới sau */
export function linesBefore(lines: TranscriptLine[], line: TranscriptLine, same: (l: TranscriptLine) => boolean): string[] {
  const out: string[] = []; for (let i = lines.lastIndexOf(line) - 1; i >= 0 && out.length < BEFORE; i--) if (same(lines[i]!)) out.unshift(lines[i]![1]);
  return out;
}
