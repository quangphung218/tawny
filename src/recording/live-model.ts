/* =====================================================================
   MODEL NHANH CHO LỜI THOẠI TRỰC TIẾP (#330). Model đang chọn quá chậm thì các đoạn chờ nhau và chữ hiện càng lúc càng muộn.
   Khi đó các đoạn sau gửi tới whisper-server thứ hai chạy model nhỏ đã tải (electron/whisper-live.ts), tới hết bản ghi.
   Máy không có model nhỏ, hay server đó lỗi: vẫn dùng model đang chọn như cũ.
   Thuần, không DOM, không gọi mạng: live-tap.ts nối vào whisper-server.
   ===================================================================== */
/** Một request lâu hơn chừng này thì chắc chắn không theo kịp */
export const TOO_SLOW_MS = 4000;
/** Hai request liền nhau lâu hơn chừng này thì chữ không thể hiện trong vài giây */
export const SLOW_MS = 2500;
/** Server model nhanh lỗi chừng này lần thì thôi dùng tới hết bản ghi */
const FAIL_MAX = 2;

export class LiveModel {
  /** Có đoạn đã đóng do model nhanh chép: sau khi dừng phải chép lại cả file bằng model đang chọn */
  used = false;
  private behind = false; private slow = 0; private fails = 0;
  /** fast: địa chỉ server model nhanh (chạy nó nếu chưa chạy), '' khi không có */
  constructor(private fast: () => Promise<string>) {}

  /** Ghi thời gian xử lý một request của model đang chọn. Không tính lúc chờ lượt: lượt chép file của ghi chú khác cũng giữ server,
      dù model đủ nhanh */
  timed(ms: number) {
    this.slow = ms > SLOW_MS ? this.slow + 1 : 0;
    if (ms > TOO_SLOW_MS || this.slow >= 2) this.behind = true;
  }
  /** Gửi một request. `send('')` gửi tới model đang chọn, `send(địa chỉ)` gửi tới model nhanh. final: đoạn đã đóng (không phải xem trước) */
  async run<T>(send: (base: string) => Promise<T>, final: boolean, signal: AbortSignal): Promise<T> {
    if (this.behind && this.fails < FAIL_MAX) {
      const base = await this.fast().catch(() => '');
      if (!base) this.fails = FAIL_MAX;
      else {
        try { const r = await send(base); if (final) this.used = true; return r; }
        catch (e) { if (signal.aborted) throw e; this.fails++; }
      }
    }
    return send('');
  }
}
