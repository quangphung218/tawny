import type { Note, TranscriptLine } from '../data/types';
import { Bleed } from './bleed';
import { joinSegments, SEG_RATE, type Segment, Segmenter, type Track } from './segmenter';
import { joinText, splitWords } from '../core/cjk';
import { cutTail, dropClipped, dropEcho, dropKnown, dropOverlap, type Known } from './whisper-lines';

/* =====================================================================
   LỜI THOẠI TRỰC TIẾP (#61): chia đoạn (segmenter.ts), gửi từng đoạn đã đóng cho whisper-server, một request một lúc, theo thứ tự.
   Bản ghi hai kênh có hai track, "Bạn" và "Người khác" (#287): mỗi track chia đoạn và lọc chữ lặp riêng, chung một hàng đợi. Đoạn đóng
   trước được gửi trước, nên hai người cùng nói thì hai track lần lượt có chữ.
   Chỉ gửi đoạn đã đóng: gửi thêm đoạn đang mở để xem trước thì đoạn thật phải chờ, và GPU chạy gần như liên tục (#330).
   Không gọi mạng, không đụng DOM: recording/live-tap.ts nối với whisper-server và khung lời thoại qua LiveDeps.
   ===================================================================== */
export interface LiveDeps {
  /** Lời thoại của một đoạn, mốc tính từ đầu đoạn. prev: dòng cuối đã có của track đó (lọc câu lặp nối qua hai đoạn), null khi đoạn có kèm
      các câu trước: `overlap` giây đầu là phần kèm. Lỗi thì ném. */
  transcribe(seg: Segment, prev: TranscriptLine | null, signal: AbortSignal): Promise<TranscriptLine[]>;
  /** Dòng mới, mốc đã cộng đầu đoạn (giây trong file ghi). track: kênh đã nghe ra dòng này, thiếu khi chỉ ghi micro */
  onLine(line: TranscriptLine, track?: Track): void;
  /** Dòng của "Bạn" đã báo bằng onLine hoá ra chỉ lặp lại lời người khác: gỡ đi */
  onDrop?(line: TranscriptLine): void;
  /** Câu sau cho nghe lại phần cuối của dòng này: đổi chữ và mốc hết của chính dòng đó. Trả false khi không được đổi (người dùng đã sửa hay
      đang dùng dòng, dòng không còn): dòng giữ nguyên. */
  onFix?(line: TranscriptLine, text: string, end: number): boolean;
  /** Hai đoạn nối liền có cùng ngôn ngữ không; khác thì không ghép (#287). Thiếu: luôn cùng */
  sameLang?(a: Segment, b: Segment): boolean;
  /** Whisper bắt đầu chép (true), hay đã chép hết hàng đợi (false): phần dịch nhường GPU (#287) */
  onBusy?(busy: boolean): void;
}

/** Các đoạn cắt từ cùng một lời nói mà đang chờ thì ghép lại thành một request, dài tối đa chừng này giây. Một request tốn gần như
    nhau dù đoạn ngắn hay dài, nên khi model không theo kịp, số request không nhiều hơn lúc chưa cắt (#330). */
export const JOIN_MAX_S = 25;
/** Đoạn nối liền lời đang nói thì gửi kèm âm thanh các đoạn ngay trước, tổng cộng tối đa chừng này giây (#330). Whisper nghe một câu ngắn đứng riêng
    thì sai dấu nhiều hơn khi nghe cả câu trước. Chữ của phần kèm bị bỏ (dropKnown). Phần kèm dài hơn không làm chữ đúng hơn mà tốn thêm thời gian. */
export const CONTEXT_S = 8;

/** redo: lời thoại đã đủ dòng nhưng cần chép lại cả file sau khi dừng (recording/live-tap.ts finishLive) */
export type LiveResult = { ok: boolean; lines: number; redo?: boolean };

/** Một lượt nói đã nghe mà chưa có chữ (giây trong file ghi) */
export interface Turn { track: Track; from: number; to: number }

/** Đoạn đã chép và chữ nghe được của nó, trước khi bỏ chữ lặp. line: dòng cuối của đoạn đã hiện.
    whole: đoạn chỉ có dòng đó */
interface Heard { seg: Segment; text: string; line?: TranscriptLine; whole?: boolean }
/** Một track đang nghe. last, tail, held: dòng cuối, chữ của đoạn ngay trước, và chữ bị cắt đang chờ đoạn sau nghe lại.
    heard: các đoạn liền nhau gần nhất của lời đang nói */
interface Lane { heard: Heard[]; track?: Track; seg: Segmenter; last: TranscriptLine | null; tail: string; held: TranscriptLine | null; sent: boolean }
const lane = (seg: Segmenter, track?: Track): Lane => ({ track, seg, heard: [], last: null, tail: '', held: null, sent: false });
/** Số dòng gần nhất của "Người khác" được so với câu của "Bạn" (dropEcho) */
const RECENT = 12;

export class LiveSession {
  /** Bản ghi chỉ có micro: một track không tên. Có âm thanh của máy: 'them' trước để đoạn của người khác vào hàng trước tiếng lọt của nó */
  private lanes: Lane[] = [lane(new Segmenter())];
  private queue: Segment[] = [];
  /** Đoạn đang chờ whisper-server trả lời */
  private sending: Segment | null = null;
  private busy = false; private paused = false; private closing = false; private aborted = false;
  private failed = false; private lines = 0;
  private echo = new Bleed(); private others: TranscriptLine[] = []; private mine: TranscriptLine[] = [];
  private ctrl = new AbortController();
  private idle: (() => void)[] = [];
  constructor(private deps: LiveDeps) {}

  /** Có lỗi (server không trả lời, HTTP lỗi): ngừng chép trực tiếp, phần sau dừng ghi chạy lại cả file */
  get ok() { return !this.failed && !this.aborted; }
  /** Còn tiếng đã nghe mà chưa ra chữ: đoạn đang mở, đoạn chờ gửi, request đang chạy */
  get pending() { return this.ok && (this.busy || this.queue.length > 0 || this.lanes.some(l => l.seg.isOpen)); }
  /** Các lượt chưa có chữ của bản ghi hai kênh, theo giờ nói. Các đoạn cắt từ cùng một lời là một lượt. Chữ của lượt tới (onLine) thì lượt
      không còn ở đây. Lượt của "Bạn" có thể chỉ là tiếng loa lọt vào mà chưa đo được mức lọt: chưa kể, để không hiện nhầm người nói. */
  get turns(): Turn[] {
    if (!this.ok) return [];
    const out: Turn[] = []; const wait = this.sending ? [this.sending, ...this.queue] : this.queue;
    for (const { track, seg } of this.lanes) {
      if (!track) continue;
      const parts = wait.filter(s => s.track === track).map(s => ({ from: s.start + (s.overlap || 0), to: s.start + s.pcm.length / SEG_RATE, joined: !!s.joined }));
      const now = seg.speaking; if (now) parts.push(now);
      let last: Turn | null = null;
      for (const p of parts) { if (last && p.joined) last.to = p.to; else out.push(last = { track, from: p.from, to: p.to }); }
    }
    return out.filter(x => x.track === 'them' || this.echo.found || !this.echo.maybe(x.from, x.to)).sort((a, b) => a.from - b.from);
  }
  /** Giây đã nhận (mốc trong file ghi) */
  get seconds() { return this.lanes[0].seg.seconds; }
  /** Đổi ngôn ngữ của một track thì áp dụng từ giây này: đầu câu đang nói, 0 khi track chưa có câu nào */
  turnStart(track: Track): number {
    const l = this.lanes.find(x => x.track === track);
    return !l || !(l.sent || this.queue.some(s => s.track === track)) ? 0 : l.seg.openStart ?? this.seconds;
  }

  /** Tiếng của micro trong khoảng này (giây) có thể là tiếng người khác lọt vào (Bleed.maybe) */
  maybeEcho(from: number, to: number) { return this.echo.maybe(from, to); }

  /** Mẫu 16 kHz mới: micro và (nếu có) âm thanh máy. Tạm dừng, đã lỗi hay đang kết thúc thì bỏ qua (file ghi cũng không có phần này). */
  feed(mic: Float32Array, sys: Float32Array | null = null) {
    if (this.paused || this.closing || !this.ok) return;
    if (sys && this.lanes.length < 2) this.lanes = [lane(new Segmenter('them'), 'them'), lane(new Segmenter('me', this.echo), 'me')];
    for (const l of this.lanes) this.queue.push(...(l.track === 'them' ? l.seg.push(sys || new Float32Array(mic.length)) : l.seg.push(mic, sys)));
    this.pump();
  }
  /** `seconds` giây âm thanh đã mất trước khối sắp tới (recording/lost-sound.ts): cả hai track nhận chừng ấy im lặng, nên mốc vẫn đúng với file ghi */
  skip(seconds: number) {
    if (this.paused || this.closing || !this.ok) return;
    const n = Math.round(seconds * SEG_RATE); for (const l of this.lanes) this.queue.push(...l.seg.skip(n, l.track === 'me'));
    this.pump();
  }
  /** Có track đang nói (đoạn đang mở) */
  get speaking() { return this.lanes.some(l => l.seg.isOpen); }
  get isPaused() { return this.paused; }
  /** Tạm dừng: đóng đoạn đang mở để chép ngay, ngừng nhận mẫu. Mốc sau khi tiếp tục nối tiếp mốc trước (file ghi cũng thế). */
  pause() { if (this.paused) return; this.paused = true; this.flush(); this.pump(); }
  private flush() { for (const l of this.lanes) { const s = l.seg.flush(); if (s) this.queue.push(s); } }
  resume() { this.paused = false; }
  /** Dừng ghi: đóng đoạn cuối, chờ chép hết hàng đợi (tối đa timeoutMs). Quá giờ thì huỷ và coi như lỗi. */
  async finish(timeoutMs = 60_000): Promise<LiveResult> {
    this.closing = true;
    // Đã lỗi trước đó: không còn gì chạy để báo xong, chờ ở dưới sẽ hết cả timeoutMs
    if (!this.ok) return { ok: false, lines: this.lines };
    this.flush();
    this.pump();
    if (this.busy || this.queue.length) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = await Promise.race([new Promise<boolean>(r => this.idle.push(() => r(false))), new Promise<boolean>(r => { timer = setTimeout(() => r(true), timeoutMs); })]);
      clearTimeout(timer);
      if (late) { this.failed = true; this.abort(); }
    }
    // Đoạn sau của một chữ bị cắt có thể chỉ là tiếng lọt vào nên không được gửi: đưa chữ đó trở lại
    if (this.ok) for (const l of this.lanes) this.release(l);
    return { ok: this.ok, lines: this.lines };
  }
  /** Huỷ mọi request, không thêm dòng nào nữa (xoá dữ liệu, ghi chú bị xoá) */
  abort() { this.aborted = true; this.queue = []; this.ctrl.abort(); this.wake(); }

  private told = false;
  private tell(on: boolean) { if (on === this.told) return; this.told = on; this.deps.onBusy?.(on); }
  private wake() { const w = this.idle; this.idle = []; w.forEach(f => f()); }
  /** Đoạn kế trong hàng, ghép với các đoạn nối liền nó (cùng track) đang chờ. Đoạn của "Bạn" nhường các đoạn của "Người khác" bắt đầu
      trước khi nó hết: phải có chữ của họ thì mới biết câu của "Bạn" có phải tiếng lọt vào không. */
  private take(): Segment | undefined {
    const end = (x: Segment) => x.start + x.pcm.length / SEG_RATE; const q = this.queue;
    const over = q[0]?.track === 'me' ? q.findIndex(x => x.track === 'them' && x.start < end(q[0]) && end(x) > q[0].start) : -1;
    let s = q.splice(Math.max(0, over), 1)[0];
    for (;;) {
      const i = s ? q.findIndex(x => x.track === s.track) : -1;
      if (i < 0 || !q[i].joined || this.deps.sameLang?.(s, q[i]) === false || end(q[i]) - s.start > JOIN_MAX_S) return s;
      s = joinSegments(s, q.splice(i, 1)[0]);
    }
  }
  /** Các đoạn ngay trước `s` để gửi kèm. Đoạn lặp lại âm thanh (overlap) chỉ có thể là đoạn đầu: nó và đoạn bị cắt trước nó dài hơn CONTEXT_S. null khi `s` mở đầu một lời nói, đã lặp lại âm thanh (overlap), hay còn đoạn khác đang chờ */
  private context(l: Lane, s: Segment): { seg: Segment; text: string; sec: number; one: boolean } | null {
    if (!s.joined || s.overlap || this.queue.length) return null;
    const end = s.start + s.pcm.length / SEG_RATE; let from = l.heard.length;
    while (from > 0) {
      const h = l.heard[from - 1];
      if (!h.text || end - h.seg.start > CONTEXT_S || this.deps.sameLang?.(h.seg, s) === false) break;
      from--;
    }
    const used = l.heard.slice(from); if (!used.length) return null;
    const sec = s.start - used[0].seg.start; const seg = [...used.slice(1).map(h => h.seg), s].reduce(joinSegments, used[0].seg);
    return { seg: { ...seg, overlap: sec }, text: used.reduce((a, h) => joinText(a, h.text), ''), sec, one: used.length === 1 };
  }
  /** Câu của dòng trước nối tiếp sang đoạn này (Known.redo, Known.mark): sửa dòng trước theo lần nghe liền cả câu. Phần gửi kèm chỉ là dòng đó (one)
      thì lấy cả chữ nghe lại, không thì chỉ sửa cuối dòng. false khi con số thuộc cả hai dòng mà dòng trước không sửa được */
  private fix(h: Heard, k: Known, s: Segment, one: boolean): boolean {
    const line = h.line; if (!k.redo && (k.mark === null || !line || !/[.。…]$/u.test(line[1]))) return true;
    const cut = line && (k.redo ? cutTail(line, splitWords(h.text).slice(-k.redo)) : { text: line[1].replace(/[.。…]+$/u, '') + k.mark, end: line[3] ?? line[2] ?? 0 });
    const whole = one && !!h.whole && !!k.before; const text = whole ? k.before : cut && cut.text;
    if (!line || !cut || !text || !this.deps.onFix?.(line, text, round(cut.end))) return !k.redo;
    h.text = whole ? text : splitWords(h.text).slice(0, k.redo ? -k.redo : undefined).reduce((a, w) => joinText(a, w), '');
    if (k.redo) k.lines[0][2] = line[3]! - s.start;
    return true;
  }
  private async transcribe(l: Lane, s: Segment): Promise<TranscriptLine[]> {
    const ctx = this.context(l, s);
    if (ctx) {
      const k = dropKnown(await this.deps.transcribe(ctx.seg, null, this.ctrl.signal), ctx.text, ctx.sec, s.pcm.length / SEG_RATE);
      const got = k && this.ok && !this.fix(l.heard[l.heard.length - 1], k, s, ctx.one) ? null : k?.lines;
      // Không chắc, hay không ra chữ mới: gửi lại riêng đoạn này để không mất chữ. Tiếng quá ngắn thì tin lượt đầu: nghe riêng tiếng đó whisper hay bịa chữ
      if (!this.ok || got?.length || (got && s.brief)) return got || [];
    }
    return this.deps.transcribe(ctx ? { ...s, again: true } : s, l.last, this.ctrl.signal);
  }
  private async pump() {
    if (this.busy || !this.ok) { if (!this.ok) { this.wake(); this.tell(false); } return; }
    const s = this.take();
    if (!s) { this.wake(); this.tell(false); return; }
    this.tell(true);
    this.busy = true; this.sending = s;
    const l = this.lanes.find(x => x.track === s.track)!; l.sent = true;
    try {
      let got = await this.transcribe(l, s); this.sending = null;
      if (!this.ok) return;
      l.heard = [...(s.joined ? l.heard : []), { seg: s, text: got.reduce((a, x) => joinText(a, x[1]), '') }].filter(h => s.start - h.seg.start < CONTEXT_S);
      // Đoạn này không nghe lại đoạn trước (đoạn ở giữa đã bị bỏ): chữ bị cắt không còn ai nghe lại
      if (!s.overlap) this.release(l);
      const held = l.held; l.held = null; const len = s.pcm.length / SEG_RATE;
      if (s.clipped) { const cut = dropClipped(got); got = cut.lines; if (cut.held) l.held = this.shift(cut.held, s.start, len); }
      // Chữ của đoạn ngay trước, kể cả khi đoạn đó không ra chữ nào ('')
      const tail = l.tail; l.tail = got.reduce((a, x) => joinText(a, x[1]), '');
      if (s.overlap) { const seam = dropOverlap(got, tail, s.overlap, held?.[1], held ? held[2]! - s.start : undefined); got = seam.lines; if (seam.back && held) this.emit(l, held); }
      const lines = got.map(x => this.shift(x, s.start, len));
      const shown = s.track === 'me' ? this.notEcho(lines) : lines; for (const x of shown) this.emit(l, x);
      if (!l.held) Object.assign(l.heard[l.heard.length - 1], { line: shown[shown.length - 1], whole: lines.length === 1 && shown.length === 1 && !s.overlap });
    } catch (e) {
      this.failed = true; this.queue = [];
    } finally {
      this.busy = false; this.sending = null;
    }
    this.pump();
  }
  /** Mốc của dòng tính từ đầu đoạn → giây trong file ghi. Whisper có thể báo mốc sau chỗ đoạn kết thúc (len giây): dừng ở len, không thì
      dòng chồng lên âm thanh của đoạn sau và lượt chép lại cả file giữ nhầm đoạn đó (whisper-chunks.ts liveChunks) */
  private shift(l: TranscriptLine, start: number, len = Infinity) { return [l[0], l[1], round(start + Math.min(len, l[2] || 0)), round(start + Math.min(len, l[3] ?? l[2] ?? 0))] as TranscriptLine; }
  private emit(l: Lane, line: TranscriptLine) {
    l.last = line; this.lines++; this.deps.onLine(line, l.track);
    if (l.track === 'me') this.mine = [...this.mine.slice(1 - RECENT), line];
    if (l.track !== 'them') return;
    this.others = [...this.others.slice(1 - RECENT), line];
    // Câu lặp của "Bạn" có thể ra trước câu gốc, khi đoạn của người khác dài hơn
    const left = this.notEcho(this.mine); for (const x of this.mine) if (!left.includes(x)) { this.lines--; this.deps.onDrop?.(x); }
    this.mine = left;
  }
  private notEcho(mine: TranscriptLine[]) { return dropEcho(mine, this.others, (a, b) => this.echo.maybe(a, b)); }
  private release(l: Lane) { const h = l.held; l.held = null; if (h) this.emit(l, h); }
}
const round = (t: number) => Math.max(0, Math.round(t * 100) / 100);

/** Gộp các dòng liền nhau cùng người nói, cách nhau không quá gap giây (đoạn whisper ngắn không làm lời thoại vụn), như Minuta merge_turns */
export function mergeTurns(lines: TranscriptLine[], gap = 1.5): TranscriptLine[] {
  const out: TranscriptLine[] = [];
  for (const l of lines) {
    const p = out[out.length - 1];
    const pEnd = p ? (p[3] ?? p[2] ?? 0) : 0;
    if (p && p[0] === l[0] && l[2] != null && l[2] - pEnd <= gap) {
      // Cờ sửa tay (#153, phần tử thứ 5) của dòng gộp: có ở dòng nào thì giữ
      const f = (p[4] || 0) | (l[4] || 0);
      const m: TranscriptLine = [p[0], joinText(p[1], l[1]), p[2], Math.max(pEnd, l[3] ?? l[2])]; if (f) m[4] = f;
      out[out.length - 1] = m; continue;
    }
    out.push([...l] as TranscriptLine);
  }
  return out;
}

/** Lời thoại hiện có của ghi chú có phần do model nhanh chép, còn chờ chép lại cả file ghi âm này bằng model đang chọn (#330).
    Lời thoại hiện có vẫn dùng được: chép lại không thành thì giữ nó. */
export function needsRedo(n: Pick<Note, 'audio' | 'whisperQueue' | 'transcript'>) { return !!n.audio && n.whisperQueue?.redo === n.audio.id && n.transcript.length > 0; }

/** File ghi âm của ghi chú chưa được chép xong: chưa có dòng nào, hay lời thoại trực tiếp dừng giữa chừng. File là bản duy nhất của
    cuộc họp. Đúng cả với ghi chú của bản cũ không có whisperQueue, bản ghi khôi phục của bản cũ không có tsource (#358), và ghi chú mà
    người dùng đã xoá lời thoại (#402). */
export function unheard(n: Pick<Note, 'audio' | 'noSpeech' | 'transcript' | 'tsource'>) {
  return !!n.audio && n.noSpeech !== n.audio.id && (n.tsource === 'whisper-pending' || !n.transcript.length);
}

/* Ghi chú còn đang chép phần cuối sau khi dừng ghi: chạy lại cả file lúc này sẽ ra dòng trùng (whisper.ts chặn) */
const tails = new Set<string>();
export function liveTailBusy(noteId: string) { return tails.has(noteId); }
export function markLiveTail(noteId: string, busy: boolean) { if (busy) tails.add(noteId); else tails.delete(noteId); }
