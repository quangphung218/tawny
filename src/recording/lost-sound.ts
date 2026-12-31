import { MAX_GAP_S } from '../transcript/webm-gaps';
import { LIVE_RATE, type LiveBlock } from './live-tap-worklet';

/* =====================================================================
   BÙ ÂM THANH BỊ MẤT CHO LỜI THOẠI TRỰC TIẾP (#404). Khi máy bận, Chromium bỏ vài khối âm thanh. File ghi lấy mốc theo đồng hồ nên vẫn đúng, còn lời thoại
   trực tiếp đếm mẫu nên mỗi mẩu bị mất làm mọi câu sau sớm đi. Lớp này so đồng hồ với số mẫu đã nhận (LiveBlock.late) và báo chỗ phải bù.
   Khối tới trễ chưa chắc là mất: luồng âm thanh bị nghẽn rồi Chromium phát bù trong vài mili giây. Khi thấy trễ thì giữ các khối lại tối đa HOLD_MS; độ trễ hết
   thì đưa vào như thường, không hết thì phần còn lại là phần mất. Không có gì bất thường thì khối nào tới đưa vào ngay khối đó: chữ không chậm đi.
   Mẩu mất nhỏ xảy ra giữa lúc đang nói thì chờ tới khoảng nghỉ mới bù, để không chèn im lặng vào giữa chữ. Thuần, không DOM.
   ===================================================================== */
/** Trễ hơn chừng này mili giây mới xét: giờ hệ thống và nhịp của card âm thanh dao động vài chục mili giây */
export const MIN_LOST_MS = 80;
/** Mất từ chừng này mili giây thì bù ngay, kể cả khi đang nói */
export const BIG_LOST_MS = 250;
/** Giữ khối tối đa chừng này mili giây (theo giờ của khối) để biết là trễ hay mất */
export const HOLD_MS = 400;

interface Out {
  feed(mic: Float32Array, sys: Float32Array | null): void;
  /** Bù chừng này giây im lặng trước khối sắp đưa vào */
  skip(seconds: number): void;
  /** Đang có người nói */
  readonly speaking: boolean;
  /** Đang tạm dừng ghi: file ghi không có phần này, nên phần mất lúc đó không tính */
  readonly isPaused: boolean;
}
export class LostSound {
  /** Độ trễ nhỏ nhất từng thấy, theo giờ của worklet và theo lúc khối tới đây; phần đã bù; phần biết là đã mất mà chờ khoảng nghỉ mới bù (mili giây) */
  private base = Infinity; private arrived = Infinity; private filled = 0; private owed = 0;
  private got = 0; private held: { b: LiveBlock; lost: number; at: number }[] = [];
  constructor(private out: Out, private now: () => number = () => performance.now(), private date: () => number = () => Date.now()) {}

  push(b: LiveBlock) {
    const length = b.mic.length / LIVE_RATE * 1000; const before = this.got; this.got += length;
    if (b.late == null || !Number.isFinite(b.late)) { this.out.feed(b.mic, b.sys); return; }
    // Đổi giờ hệ thống sang đồng hồ không bao giờ bị chỉnh, vì người dùng hay máy chủ giờ có thể chỉnh giờ hệ thống; mốc của file ghi cũng theo đồng hồ này
    const stamp = b.late - (this.date() - this.now()); this.base = Math.min(this.base, stamp);
    // Mất mẫu thì khối cũng tới đây trễ đi chừng đó. Trang và worklet đọc giờ hệ thống khác nhau (vừa chỉnh giờ, trang bị đặt giờ giả) thì khối vẫn tới đều: không bù
    const arrival = this.now() - before; this.arrived = Math.min(this.arrived, arrival);
    const late = Math.min(stamp - this.base, arrival - this.arrived);
    // capture.ts gọi end() trước khi tạm dừng, nên lúc này không còn khối nào đang giữ
    if (this.out.isPaused) { this.filled = late - this.owed; this.out.feed(b.mic, b.sys); return; }
    const lost = late - this.filled - this.owed;
    if (!this.held.length && lost < MIN_LOST_MS) { this.give(b); return; }
    this.held.push({ b, lost, at: late + before });
    const low = Math.min(...this.held.map(h => h.lost));
    if (low >= MIN_LOST_MS && late + before - this.held[0].at < HOLD_MS) return;
    this.end();
  }
  /** Đưa hết các khối đang giữ, bù phần còn trễ. Gọi cả khi dừng ghi hay tạm dừng: sau đó LiveSession không nhận gì nữa */
  end() {
    const held = this.held; this.held = []; if (!held.length) return;
    const low = Math.min(...held.map(h => h.lost));
    // Quá MAX_GAP_S: máy ngủ, không phải mất vài khối. File ghi cũng không được chèn phần này (transcript/webm-gaps.ts)
    if (low > MAX_GAP_S * 1000) this.filled += low; else if (low >= MIN_LOST_MS) this.owed += low;
    for (const h of held) this.give(h.b);
  }
  private give(b: LiveBlock) {
    if (this.owed && (this.owed >= BIG_LOST_MS || !this.out.speaking)) { const ms = this.owed; this.owed = 0; this.filled += ms; this.out.skip(ms / 1000); }
    this.out.feed(b.mic, b.sys);
  }
}
