import type { Who } from '../platform/bridge';

/* Ai đang nói, theo mức âm của hai kênh (#328). Tên và màu sóng trong cửa sổ nổi đi theo tiếng, không chờ chữ.
   Đổi tên khi kênh kia (hay cả hai) có đủ 0,3 giây tiếng, và mỗi tên đứng ít nhất 1,2 giây để không nhấp nháy khi hai bên
   nói qua lại nhanh. Im lặng thì giữ tên cuối. Thuần, không DOM. */
/** Mức (0..1, recLevels) từ đây trở lên là có tiếng; cùng ngưỡng với lastVoice của capture.ts */
export const LOUD = 0.08;
/** Hai kênh cùng có tiếng mà không bên nào to gấp chừng này thì là cả hai */
const CHANNEL_RATIO = 1.5;
export const SWITCH_MS = 300;
export const HOLD_MS = 1200;
/** Im lâu hơn chừng này thì tiếng rời rạc trước đó không còn tính vào SWITCH_MS */
const GAP_MS = 500;

/** Kênh to hơn ở thời điểm này; cả hai có tiếng mà không bên nào to gấp CHANNEL_RATIO thì là cả hai */
export function louder(mic: number, sys: number): Who {
  const m = mic >= LOUD; const s = sys >= LOUD;
  if (m && s && Math.max(mic, sys) < Math.min(mic, sys) * CHANNEL_RATIO) return 'both';
  return m || s ? (mic >= sys ? 'me' : 'them') : '';
}

export class Voices {
  who: Who = '';
  private since = -Infinity; private last = 0; private quiet = 0;
  private heard = { me: 0, them: 0, both: 0 };

  push(mic: number, sys: number, now: number): Who {
    // Một nhịp trễ (máy bận) không được tính thành nhiều tiếng
    const dt = Math.min(200, Math.max(0, now - this.last)); this.last = now;
    const v = louder(mic, sys);
    if (!v) { this.quiet += dt; if (this.quiet >= GAP_MS) this.forget(); return this.who; }
    this.quiet = 0;
    if (v === this.who) { this.forget(); return this.who; }
    this.heard[v] += dt;
    if (this.heard[v] >= SWITCH_MS && now - this.since >= HOLD_MS) { this.who = v; this.since = now; this.forget(); }
    return this.who;
  }
  private forget() { this.heard = { me: 0, them: 0, both: 0 }; }
}
