import type { Note, TranscriptLine } from '../data/types';
import { joinSegments, SEG_RATE, type Segment, Segmenter } from './segmenter';
import { dropClipped, dropOverlap } from './whisper-lines';

/* =====================================================================
   LỜI THOẠI TRỰC TIẾP (#61): chia đoạn (segmenter.ts), gửi từng đoạn đã đóng cho whisper-server, một request một lúc, theo thứ tự.
   Hàng đợi rỗng thì mỗi ~1 giây gửi đoạn đang mở để xem trước (dòng xám). Không gọi mạng, không đụng DOM: recording/live-tap.ts
   nối với whisper-server và khung lời thoại qua LiveDeps.
   ===================================================================== */
export interface LiveDeps {
  /** Lời thoại của một đoạn, mốc tính từ đầu đoạn. prev: dòng cuối đã có (lọc câu lặp nối qua hai đoạn). Lỗi thì ném. */
  transcribe(seg: Segment, prev: TranscriptLine | null, signal: AbortSignal): Promise<TranscriptLine[]>;
  /** Chữ xem trước của đoạn đang mở */
  preview(seg: Segment, signal: AbortSignal): Promise<string>;
  /** Dòng mới, mốc đã cộng đầu đoạn (giây trong file ghi) */
  onLine(line: TranscriptLine): void;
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

export class LiveSession {
  private seg = new Segmenter();
  private queue: Segment[] = [];
  private busy = false; private paused = false; private closing = false; private aborted = false;
  private failed = false; private lines = 0; private last: TranscriptLine | null = null; private tail = ''; private held: TranscriptLine | null = null; private lastPartial = 0;
  private ctrl = new AbortController();
  private idle: (() => void)[] = [];
  constructor(private deps: LiveDeps) {}
  private now() { return this.deps.now ? this.deps.now() : Date.now(); }

  /** Có lỗi (server không trả lời, HTTP lỗi): ngừng chép trực tiếp, phần sau dừng ghi chạy lại cả file */
  get ok() { return !this.failed && !this.aborted; }
  /** Giây đã nhận (mốc trong file ghi) */
  get seconds() { return this.seg.seconds; }

  /** Mẫu 16 kHz mới: micro và (nếu có) âm thanh máy. Tạm dừng, đã lỗi hay đang kết thúc thì bỏ qua (file ghi cũng không có phần này). */
  feed(mic: Float32Array, sys: Float32Array | null = null) {
    if (this.paused || this.closing || !this.ok) return;
    for (const s of this.seg.push(mic, sys)) this.queue.push(s);
    this.pump();
  }
  /** Tạm dừng: đóng đoạn đang mở để chép ngay, ngừng nhận mẫu. Mốc sau khi tiếp tục nối tiếp mốc trước (file ghi cũng thế). */
  pause() { if (this.paused) return; this.paused = true; const s = this.seg.flush(); if (s) this.queue.push(s); this.deps.onPartial(''); this.pump(); }
  resume() { this.paused = false; }
  /** Dừng ghi: đóng đoạn cuối, chờ chép hết hàng đợi (tối đa timeoutMs). Quá giờ thì huỷ và coi như lỗi. */
  async finish(timeoutMs = 60_000): Promise<LiveResult> {
    this.closing = true;
    const s = this.seg.flush(); if (s) this.queue.push(s);
    this.pump();
    if (this.busy || this.queue.length) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = await Promise.race([new Promise<boolean>(r => this.idle.push(() => r(false))), new Promise<boolean>(r => { timer = setTimeout(() => r(true), timeoutMs); })]);
      clearTimeout(timer);
      if (late) { this.failed = true; this.abort(); }
    }
    this.deps.onPartial('');
    return { ok: this.ok, lines: this.lines };
  }
  /** Huỷ mọi request, không thêm dòng nào nữa (xoá dữ liệu, ghi chú bị xoá) */
  abort() { this.aborted = true; this.queue = []; this.ctrl.abort(); this.wake(); }

  private wake() { const w = this.idle; this.idle = []; w.forEach(f => f()); }
  /** Đoạn kế trong hàng, ghép với các đoạn nối liền nó đang chờ */
  private take(): Segment | undefined {
    let s = this.queue.shift();
    while (s && this.queue[0]?.joined && this.queue[0].start + this.queue[0].mic.length / SEG_RATE - s.start <= JOIN_MAX_S) s = joinSegments(s, this.queue.shift()!);
    return s;
  }
  private async pump() {
    if (this.busy || !this.ok) { if (!this.ok) this.wake(); return; }
    const s = this.take();
    if (!s) { this.maybePreview(); if (!this.busy) this.wake(); return; }
    this.busy = true;
    try {
      let got = await this.deps.transcribe(s, this.last, this.ctrl.signal);
      if (!this.ok) return;
      const held = this.held; this.held = null;
      if (s.clipped) { const cut = dropClipped(got); got = cut.lines; if (cut.held) this.held = this.shift(cut.held, s.start, s.mic.length / SEG_RATE); }
      // Chữ của đoạn ngay trước, kể cả khi đoạn đó không ra chữ nào ('')
      const tail = this.tail; this.tail = got.map(l => l[1]).join(' ');
      if (s.overlap) { const seam = dropOverlap(got, tail, s.overlap, held?.[1], held ? held[2]! - s.start : undefined); got = seam.lines; if (seam.back && held) this.emit(held); }
      if (got.length) this.deps.onPartial('');
      for (const l of got) this.emit(this.shift(l, s.start, s.mic.length / SEG_RATE));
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
  private emit(line: TranscriptLine) { this.last = line; this.lines++; this.deps.onLine(line); }
  private async maybePreview() {
    if (this.busy || this.queue.length || this.closing || this.paused || !this.ok) return;
    if (this.now() - this.lastPartial < PARTIAL_MS) return;
    const open = this.seg.peek(PARTIAL_MAX_S);
    if (!open || open.mic.length < PARTIAL_MIN_S * 16000 || this.seg.cutSoon) return;
    this.lastPartial = this.now(); this.busy = true;
    try { const text = await this.deps.preview(open, this.ctrl.signal); if (this.ok && !this.closing && text) this.deps.onPartial(text); }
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
