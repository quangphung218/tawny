import type { Who } from '../platform/bridge';

/* Ai đang nói, theo mức âm của hai kênh (#328, #329): dùng chung cho cửa sổ nổi và màn đang ghi. Tên và màu sóng trong cửa sổ nổi đi theo tiếng, không chờ chữ.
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

/** Ngừng nói chừng này mà chữ chưa có thì báo "Đang chép…" */
const WRITING_MS = 600;
export interface VoiceNow { mic: number; sys: number; who: Who; writing: boolean }
/** Đo theo nhịp: mức âm hai kênh, tên người đang nói và có đang chờ chữ không */
export class VoiceMeter {
  /** Lần cuối có tiếng (ms), 0 là chưa nghe thấy gì */
  heard = 0;
  private voices = new Voices();
  /** both: bản ghi có hai kênh (một kênh thì không gán tên). pending: còn âm thanh chưa thành chữ */
  step(l: { mic: number; sys: number }, s: { both: boolean; paused: boolean; pending: boolean }, now: number): VoiceNow {
    // Dưới ngưỡng có tiếng là im: nơi vẽ nhận 0 và không vẽ khung nào
    const level = (x: number) => (x >= LOUD ? Math.round(x * 50) / 50 : 0);
    const mic = level(l.mic); const sys = level(l.sys);
    if (mic || sys) this.heard = now;
    return { mic, sys, who: s.both ? this.voices.push(mic, sys, now) : '', writing: !s.paused && this.heard > 0 && now - this.heard >= WRITING_MS && s.pending };
  }
}

/** Không ai nói chừng này: thẻ nổi thu thành viên, cú trên màn đang ghi nhắm mắt */
export const IDLE_MS = 12_000;
/** Mỗi câu đứng ở vùng lớn ít nhất chừng này; nhiều câu cùng chờ thì hiện câu mới nhất */
export const STAY_MS = 1500;
/** Câu đang đứng ở vùng lớn. Đo bằng performance.now(): giờ hệ thống bị chỉnh giữa cuộc họp không giữ câu lại */
export class Hold<T> {
  shown: T | null = null;
  private at = -Infinity;
  /** Còn phải chờ bao lâu mới được đổi câu; 0 là đổi ngay */
  wait(now = performance.now()) { return Math.max(0, this.at + STAY_MS - now); }
  take(line: T | null, now = performance.now()) { this.shown = line; this.at = line ? now : -Infinity; }
}
