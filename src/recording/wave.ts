import type { Who } from '../platform/bridge';

/* Sóng trên hàng chấm, dùng chung cho cửa sổ nổi (#328) và màn đang ghi (#329). Nơi gọi chỉ gọi beat() khi có nhịp đo mới (tối đa
   10 lần mỗi giây), không có requestAnimationFrame: im lặng, tạm dừng hay Giảm chuyển động thì không có khung vẽ nào. */
interface Beat { up: number; down: number }
export interface WaveSize { step: number; dot: number; height: number }
const SMALL: WaveSize = { step: 8, dot: 4, height: 28 };
/** Các cột của một hàng rộng `width` px: số cột và x của cột đầu. Dùng chung với dải cuộc họp (screens/note-strip.ts, #351) */
export function waveColumns(width: number, { step }: Pick<WaveSize, 'step'>): { count: number; x0: number } {
  const count = Math.max(0, Math.floor((width - 16) / step)); return { count, x0: (width - (count - 1) * step) / 2 };
}
/** Nửa cột cao bao nhiêu px kể từ hàng chấm khi mức là v (0 tới 1). Mức 0 là nửa chấm. */
export const waveReach = (v: number, { dot, height }: WaveSize): number => dot / 2 + Math.min(1, v) * (height / 2 - dot);
export interface WaveLive { mic: number; sys: number; who: Who; paused: boolean }
/** Một canvas: mỗi nhịp một chấm kéo dài theo mức âm. Hai kênh cùng nói: nửa trên là người khác, nửa dưới là bạn. */
export class Wave {
  /** Số khung đã vẽ, để kiểm ngân sách: im lặng thì đứng yên */
  frames = 0;
  private beats: Beat[] = [];
  private flat = true;
  constructor(private size = SMALL) {}
  /** Trả true khi có vẽ */
  beat(cv: HTMLCanvasElement | null, live: WaveLive, still: boolean): boolean {
    const mic = live.paused || still ? 0 : live.mic; const sys = live.paused || still ? 0 : live.sys;
    if (!mic && !sys) return this.rest(cv, live.who);
    const one = Math.max(mic, sys);
    this.beats.push(live.who === 'both' ? { up: sys, down: mic } : { up: one, down: one }); if (this.beats.length > 240) this.beats.shift();
    this.flat = false; this.draw(cv, live.who); return true;
  }
  /** Hàng chấm phẳng: vẽ một lần rồi thôi */
  rest(cv: HTMLCanvasElement | null, who: Who, force = false): boolean {
    if (this.flat && !force) return false;
    this.beats = []; this.flat = true; this.draw(cv, who); return true;
  }
  private draw(cv: HTMLCanvasElement | null, who: Who) {
    const g = cv?.getContext?.('2d'); if (!cv || !g) return;
    const { step: STEP, dot: DOT, height: WAVE_H } = this.size; const dpr = devicePixelRatio || 1; const w = cv.clientWidth;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(WAVE_H * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(WAVE_H * dpr); }
    const css = getComputedStyle(cv); const color = (name: string) => css.getPropertyValue(name).trim() || '#77579A';
    const me = color('--voice-me-line'); const them = color('--voice-them-line');
    const [up, down] = this.flat ? [color('--ink-3'), color('--ink-3')] : who === 'both' ? [them, me] : who === 'me' ? [me, me] : who === 'them' ? [them, them] : [color('--brand'), color('--brand')];
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, WAVE_H); this.frames++;
    const { count: n, x0 } = waveColumns(w, this.size); const mid = WAVE_H / 2;
    for (let i = 0; i < n; i++) {
      const b = this.beats[this.beats.length - n + i]; const x = x0 + i * STEP;
      for (const [v, c, dir] of [[b?.up || 0, up, -1], [b?.down || 0, down, 1]] as const) {
        g.fillStyle = c; g.beginPath(); const h = waveReach(v, this.size);
        g.roundRect(x - DOT / 2, dir < 0 ? mid - h : mid, DOT, h, dir < 0 ? [DOT / 2, DOT / 2, 0, 0] : [0, 0, DOT / 2, DOT / 2]); g.fill();
      }
    }
  }
}
