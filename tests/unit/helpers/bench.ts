/* So tốc độ hai cài đặt trong test đơn vị (cài mới với cài cũ). Runner CI dùng chung: máy bận theo từng quãng (GC, tiến trình khác).
   Đo cả loạt cài mới rồi mới đo cả loạt cài cũ thì một quãng máy bận rơi trọn vào một loạt và lệch tỉ lệ (#162: 2,89 < 3 trên CI,
   4–5 ở máy dev). Ở đây hai cài đặt chạy xen kẽ từng vòng, đổi thứ tự mỗi vòng; tỉ lệ là median của tỉ lệ từng vòng, nên quãng bận
   chỉ làm lệch vài vòng và median bỏ qua chúng. */

export const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

export interface SpeedResult {
  /** median thời gian mỗi lần của cài nhanh và cài chậm (ms) */
  fast: number; slow: number;
  /** median của (chậm / nhanh) từng vòng */
  ratio: number;
}

/** Làm ấm mỗi cài đặt `warm` lần, rồi đo `rounds` vòng; mỗi vòng chạy cả hai, vòng chẵn cài nhanh trước, vòng lẻ cài chậm trước.
    now: đồng hồ, mặc định performance.now (test của chính hàm này truyền đồng hồ giả). */
export function compareSpeed(fast: () => void, slow: () => void, opts: { rounds?: number; warm?: number; now?: () => number } = {}): SpeedResult {
  const { rounds = 15, warm = 2, now = () => performance.now() } = opts;
  for (let i = 0; i < warm; i++) { fast(); slow(); }
  const time = (f: () => void) => { const t0 = now(); f(); return now() - t0; };
  const f: number[] = []; const s: number[] = []; const r: number[] = [];
  for (let i = 0; i < rounds; i++) {
    let a: number; let b: number;
    if (i % 2 === 0) { a = time(fast); b = time(slow); } else { b = time(slow); a = time(fast); }
    f.push(a); s.push(b); r.push(b / a);
  }
  return { fast: median(f), slow: median(s), ratio: median(r) };
}
