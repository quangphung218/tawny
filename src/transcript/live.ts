import type { Note, TranscriptLine } from '../data/types';
import { Bleed } from './bleed';
import { joinSegments, SEG_RATE, type Segment, Segmenter, type Track } from './segmenter';
import { dropClipped, dropEcho, dropOverlap } from './whisper-lines';

/* =====================================================================
   LỜI THOẠI TRỰC TIẾP (#61): chia đoạn (segmenter.ts), gửi từng đoạn đã đóng cho whisper-server, một request một lúc, theo thứ tự.
   Bản ghi hai kênh có hai track, "Bạn" và "Người khác" (#287): mỗi track chia đoạn và lọc chữ lặp riêng, chung một hàng đợi. Đoạn đóng
   trước được gửi trước, nên hai người cùng nói thì hai track lần lượt có chữ.
   Hàng đợi rỗng thì mỗi ~1 giây gửi đoạn đang mở để xem trước (dòng xám). Không gọi mạng, không đụng DOM: recording/live-tap.ts
   nối với whisper-server và khung lời thoại qua LiveDeps.
   ===================================================================== */
export interface LiveDeps {
  /** Lời thoại của một đoạn, mốc tính từ đầu đoạn. prev: dòng cuối đã có của track đó (lọc câu lặp nối qua hai đoạn). Lỗi thì ném. */
  transcribe(seg: Segment, prev: TranscriptLine | null, signal: AbortSignal): Promise<TranscriptLine[]>;
  /** Chữ xem trước của đoạn đang mở */
  preview(seg: Segment, signal: AbortSignal): Promise<string>;
  /** Dòng mới, mốc đã cộng đầu đoạn (giây trong file ghi) */
  onLine(line: TranscriptLine): void;
  /** Dòng của "Bạn" đã báo bằng onLine hoá ra chỉ lặp lại lời người khác: gỡ đi */
  onDrop?(line: TranscriptLine): void;
  /** Hai đoạn nối liền có cùng ngôn ngữ không; khác thì không ghép (#287). Thiếu: luôn cùng */
  sameLang?(a: Segment, b: Segment): boolean;
  /** Chữ xem trước; '' là xoá */
  onPartial(text: string): void;
  now?(): number;
}
/** Xem trước mỗi chừng này mili giây khi rảnh */
export const PARTIAL_MS = 1000;
/** Xem trước chỉ gửi chừng này giây cuối của đoạn đang mở, để không giữ server lâu */
export const PARTIAL_MAX_S = 12;
/** Đoạn đang mở ngắn hơn chừng này giây thì chưa xem trước */
const PARTIAL_MIN_S = 0.8;

/** Các đoạn cắt từ cùng một lời nói mà đang chờ thì ghép lại thành một request, dài tối đa chừng này giây. Một request tốn gần như
    nhau dù đoạn ngắn hay dài, nên khi model không theo kịp, số request không nhiều hơn lúc chưa cắt (#330). */
export const JOIN_MAX_S = 25;

/** redo: lời thoại đã đủ dòng nhưng cần chép lại cả file sau khi dừng (recording/live-tap.ts finishLive) */
export type LiveResult = { ok: boolean; lines: number; redo?: boolean };

/** Một track đang nghe. last, tail, held: dòng cuối, chữ của đoạn ngay trước, và chữ bị cắt đang chờ đoạn sau nghe lại */
interface Lane { track?: Track; seg: Segmenter; last: TranscriptLine | null; tail: string; held: TranscriptLine | null; sent: boolean }
const lane = (seg: Segmenter, track?: Track): Lane => ({ track, seg, last: null, tail: '', held: null, sent: false });
/** Số dòng gần nhất của "Người khác" được so với câu của "Bạn" (dropEcho) */
const RECENT = 12;

export class LiveSession {
  /** Bản ghi chỉ có micro: một track không tên. Có âm thanh của máy: 'them' trước để đoạn của người khác vào hàng trước tiếng lọt của nó */
  private lanes: Lane[] = [lane(new Segmenter())];
  private queue: Segment[] = [];
  private busy = false; private paused = false; private closing = false; private aborted = false;
  private failed = false; private lines = 0; private lastPartial = 0; private partialOf: Lane | null = null;
  private echo = new Bleed(); private others: TranscriptLine[] = []; private mine: TranscriptLine[] = [];
  private ctrl = new AbortController();
  private idle: (() => void)[] = [];
  constructor(private deps: LiveDeps) {}
  private now() { return this.deps.now ? this.deps.now() : Date.now(); }

  /** Có lỗi (server không trả lời, HTTP lỗi): ngừng chép trực tiếp, phần sau dừng ghi chạy lại cả file */
  get ok() { return !this.failed && !this.aborted; }
  /** Giây đã nhận (mốc trong file ghi) */
  get seconds() { return this.lanes[0].seg.seconds; }
  /** Đổi ngôn ngữ của một track thì áp dụng từ giây này: đầu câu đang nói, 0 khi track chưa có câu nào */
  turnStart(track: Track): number {
    const l = this.lanes.find(x => x.track === track);
    return !l || !(l.sent || this.queue.some(s => s.track === track)) ? 0 : l.seg.openStart ?? this.seconds;
  }

  /** Mẫu 16 kHz mới: micro và (nếu có) âm thanh máy. Tạm dừng, đã lỗi hay đang kết thúc thì bỏ qua (file ghi cũng không có phần này). */
  feed(mic: Float32Array, sys: Float32Array | null = null) {
    if (this.paused || this.closing || !this.ok) return;
    if (sys && this.lanes.length < 2) this.lanes = [lane(new Segmenter('them'), 'them'), lane(new Segmenter('me', this.echo), 'me')];
    for (const l of this.lanes) this.queue.push(...(l.track === 'them' ? l.seg.push(sys || new Float32Array(mic.length)) : l.seg.push(mic, sys)));
    this.pump();
  }
  /** Tạm dừng: đóng đoạn đang mở để chép ngay, ngừng nhận mẫu. Mốc sau khi tiếp tục nối tiếp mốc trước (file ghi cũng thế). */
  pause() { if (this.paused) return; this.paused = true; this.flush(); this.partial(null); this.pump(); }
  private flush() { for (const l of this.lanes) { const s = l.seg.flush(); if (s) this.queue.push(s); } }
  private partial(l: Lane | null, text = '') { this.partialOf = l; this.deps.onPartial(text); }
  resume() { this.paused = false; }
  /** Dừng ghi: đóng đoạn cuối, chờ chép hết hàng đợi (tối đa timeoutMs). Quá giờ thì huỷ và coi như lỗi. */
  async finish(timeoutMs = 60_000): Promise<LiveResult> {
    this.closing = true;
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
    this.partial(null);
    return { ok: this.ok, lines: this.lines };
  }
  /** Huỷ mọi request, không thêm dòng nào nữa (xoá dữ liệu, ghi chú bị xoá) */
  abort() { this.aborted = true; this.queue = []; this.ctrl.abort(); this.wake(); }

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
  private async pump() {
    if (this.busy || !this.ok) { if (!this.ok) this.wake(); return; }
    const s = this.take();
    // Dòng xám của một track mà đoạn đang mở của nó đã bị bỏ vì chỉ là tiếng lọt vào
    if (!s && this.partialOf?.track && !this.partialOf.seg.isOpen) this.partial(null);
    if (!s) { this.maybePreview(); if (!this.busy) this.wake(); return; }
    this.busy = true;
    const l = this.lanes.find(x => x.track === s.track)!; l.sent = true;
    try {
      let got = await this.deps.transcribe(s, l.last, this.ctrl.signal);
      if (!this.ok) return;
      // Đoạn này không nghe lại đoạn trước (đoạn ở giữa đã bị bỏ): chữ bị cắt không còn ai nghe lại
      if (!s.overlap) this.release(l);
      const held = l.held; l.held = null; const len = s.pcm.length / SEG_RATE;
      if (s.clipped) { const cut = dropClipped(got); got = cut.lines; if (cut.held) l.held = this.shift(cut.held, s.start, len); }
      // Chữ của đoạn ngay trước, kể cả khi đoạn đó không ra chữ nào ('')
      const tail = l.tail; l.tail = got.map(x => x[1]).join(' ');
      if (s.overlap) { const seam = dropOverlap(got, tail, s.overlap, held?.[1], held ? held[2]! - s.start : undefined); got = seam.lines; if (seam.back && held) this.emit(l, held); }
      if (got.length && (!this.partialOf || this.partialOf === l)) this.partial(null);
      const lines = got.map(x => this.shift(x, s.start, len));
      for (const x of s.track === 'me' ? this.notEcho(lines) : lines) this.emit(l, x);
    } catch (e) {
      this.failed = true; this.queue = [];
    } finally {
      this.busy = false;
    }
    this.pump();
  }
  /** Mốc của dòng tính từ đầu đoạn → giây trong file ghi. Whisper có thể báo mốc sau chỗ đoạn kết thúc (len giây): dừng ở len, không thì
      dòng chồng lên âm thanh của đoạn sau và lượt chép lại cả file giữ nhầm đoạn đó (whisper-chunks.ts liveChunks) */
  private shift(l: TranscriptLine, start: number, len = Infinity) { return [l[0], l[1], round(start + Math.min(len, l[2] || 0)), round(start + Math.min(len, l[3] ?? l[2] ?? 0))] as TranscriptLine; }
  private emit(l: Lane, line: TranscriptLine) {
    l.last = line; this.lines++; this.deps.onLine(line);
    if (l.track === 'me') this.mine = [...this.mine.slice(1 - RECENT), line];
    if (l.track !== 'them') return;
    this.others = [...this.others.slice(1 - RECENT), line];
    // Câu lặp của "Bạn" có thể ra trước câu gốc, khi đoạn của người khác dài hơn
    const left = this.notEcho(this.mine); for (const x of this.mine) if (!left.includes(x)) { this.lines--; this.deps.onDrop?.(x); }
    this.mine = left;
  }
  private notEcho(mine: TranscriptLine[]) { return dropEcho(mine, this.others, (a, b) => this.echo.maybe(a, b)); }
  private release(l: Lane) { const h = l.held; l.held = null; if (h) this.emit(l, h); }
  private async maybePreview() {
    if (this.busy || this.queue.length || this.closing || this.paused || !this.ok) return;
    if (this.now() - this.lastPartial < PARTIAL_MS) return;
    if (this.lanes.some(l => l.seg.cutSoon)) return;
    // Hai người cùng nói: dòng xám là chữ của người khác, vì đoạn của "Bạn" lúc đó có thể là tiếng lọt vào
    let l: Lane | undefined; let open: Segment | null = null;
    for (const x of this.lanes) { open = x.seg.peek(PARTIAL_MAX_S); if (open && open.pcm.length >= PARTIAL_MIN_S * SEG_RATE) { l = x; break; } }
    if (!l || !open) return;
    this.lastPartial = this.now(); this.busy = true;
    try { const text = await this.deps.preview(open, this.ctrl.signal); if (this.ok && !this.closing && text) this.partial(l, text); }
    catch (e) { /* xem trước lỗi thì bỏ qua, đoạn đã đóng sẽ báo lỗi nếu server thật sự hỏng */ }
    finally { this.busy = false; }
    this.pump();
  }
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
      const m: TranscriptLine = [p[0], `${p[1]} ${l[1]}`.trim(), p[2], Math.max(pEnd, l[3] ?? l[2])]; if (f) m[4] = f;
      out[out.length - 1] = m; continue;
    }
    out.push([...l] as TranscriptLine);
  }
  return out;
}

/** Lời thoại hiện có của ghi chú có phần do model nhanh chép, còn chờ chép lại cả file ghi âm này bằng model đang chọn (#330).
    Lời thoại hiện có vẫn dùng được: chép lại không thành thì giữ nó. */
export function needsRedo(n: Pick<Note, 'audio' | 'whisperQueue' | 'transcript'>) { return !!n.audio && n.whisperQueue?.redo === n.audio.id && n.transcript.length > 0; }

/* Ghi chú còn đang chép phần cuối sau khi dừng ghi: chạy lại cả file lúc này sẽ ra dòng trùng (whisper.ts chặn) */
const tails = new Set<string>();
export function liveTailBusy(noteId: string) { return tails.has(noteId); }
export function markLiveTail(noteId: string, busy: boolean) { if (busy) tails.add(noteId); else tails.delete(noteId); }
