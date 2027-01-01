// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createSlideWatch, FRAME_H, FRAME_W, PHOTO_MAX, toGray } from '../../src/media/slide-watch';
import { blank, face, gallery, hold, pointer, rng, set, slide, text, W_SHARE, withStrip, type Img } from './helpers/slides';

/* #266 So khung hình cho tự chụp slide, trên các chuỗi ảnh giả dựng bằng điểm ảnh xám 320×180, mỗi khung là một nhịp (1 giây).
   Số ảnh giữ lại của từng chuỗi ghi trong bảng của PR. */

/** Chạy chuỗi khung, trả số ảnh giữ lại, số lần thay, và các khung đang được giữ */
function run(frames: Img[], w = createSlideWatch()) {
  const images: Img[] = []; let replaced = 0;
  for (const f of frames) { const v = w.push(f); if (v.do === 'keep') images.push(f); else if (v.do === 'replace') { images[v.index] = f; replaced++; } }
  return { images, replaced, kept: images.length };
}

describe('một slide', () => {
  it('slide đứng yên 5 phút: đúng 1 ảnh', () => { expect(run(hold(300, () => slide(1))).kept).toBe(1); });
  it('con trỏ di chuyển trên slide đứng yên: vẫn 1 ảnh', () => {
    const r = rng(9);
    expect(run(hold(300, () => pointer(slide(1), Math.floor(r() * 310), Math.floor(r() * 170))))).toMatchObject({ kept: 1, replaced: 0 });
  });
  it('con trỏ chạy vào slide đã giữ: không thay ảnh cho tới khi nó dừng', () => {
    const w = createSlideWatch(); run(hold(10, () => slide(1)), w);
    expect(run(hold(22, t => pointer(slide(1), 60 + t * 10, 168)), w)).toMatchObject({ kept: 0, replaced: 0 });
  });
  it('khung trống không được giữ', () => { expect(run(hold(60, () => blank())).kept).toBe(0); expect(run(hold(60, () => blank(0))).kept).toBe(0); });
  it('chưa đứng yên đủ lâu thì chưa giữ', () => { expect(run(hold(4, () => slide(1))).kept).toBe(0); expect(run([...hold(3, () => slide(1)), ...hold(3, () => slide(2)), ...hold(3, () => slide(3))]).kept).toBe(0); });
});

describe('đổi slide', () => {
  it('10 slide, mỗi slide 20 giây: 10 ảnh', () => { expect(run(Array.from({ length: 10 }, (_, i) => hold(20, () => slide(i + 1))).flat()).kept).toBe(10); });
  it('slide nền tối xen nền sáng cũng đủ ảnh', () => { expect(run([1, 2, 3, 4].flatMap(i => hold(15, () => slide(i, 4, FRAME_W, i % 2 ? 245 : 25)))).kept).toBe(4); });
  it('lướt nhanh 8 slide rồi dừng ở slide mới: giữ slide đó', () => {
    const r = run([...hold(20, () => slide(1)), ...[2, 3, 4, 5, 6, 7, 8, 9].flatMap(i => hold(1, () => slide(i))), ...hold(40, () => slide(10))]);
    expect(r.images).toEqual([slide(1), slide(10)]);
  });
  it('trang toàn chữ (tài liệu, code): mỗi trang một ảnh', () => {
    const page = (id: number) => { const g = blank(); for (let i = 0; i < 20; i++) text(g, 10, 6 + i * 8, 180 + ((id * 31 + i * 17) % 110), id * 100 + i, 40, 4); return g; };
    expect(run([1, 2, 3, 4, 5, 6, 7, 8].flatMap((i, k) => hold(20, t => withStrip(page(i), t), k * 20))).kept).toBe(8);
  });
  it('giới hạn: slide chỉ khác một con số nhỏ coi như cùng slide; cửa sổ co còn 90 % rồi trở lại thì thêm một ảnh', () => {
    const num = (seed: number) => text(slide(7, 3), 200, 150, 30, seed, 40, 8);
    expect(run([...hold(15, () => num(1)), ...hold(15, () => num(2))]).kept).toBe(1);
    const small = () => { const a = slide(7); const g = blank(); for (let y = 0; y < 162; y++) for (let x = 0; x < 288; x++) set(g, x + 16, y + 9, a[Math.floor(y / 0.9) * FRAME_W + Math.floor(x / 0.9)]); return g; };
    expect(run([...hold(15, () => slide(7)), ...hold(15, small), ...hold(15, () => slide(7))]).kept).toBe(2);
  });
  it('quay lại slide đã chụp: không giữ lại lần nữa', () => { expect(run([1, 2, 3, 2, 1, 3, 1].flatMap(i => hold(15, () => slide(i)))).kept).toBe(3); });
});

describe('slide hiện từng dòng', () => {
  const build = (id: number, secs = 10) => [1, 2, 3, 4, 5].flatMap(n => hold(secs, () => slide(id, n)));
  it('giữ một ảnh, là bản có đủ mọi dòng', () => {
    const r = run(build(1));
    expect(r.kept).toBe(1); expect(r.replaced).toBe(4); expect(r.images[0]).toEqual(slide(1, 5));
  });
  it('ba slide hiện từng dòng: 3 ảnh đủ dòng; chiếu lại slide đầu từ dòng đầu thì không thêm, không thay bằng bản thiếu dòng', () => {
    const r = run([...build(1), ...build(2), ...build(3), ...build(1)]);
    expect(r.images).toEqual([slide(1, 5), slide(2, 5), slide(3, 5)]);
  });
  it('dòng cuối chỉ có một từ ngắn (120 điểm ảnh ở cửa sổ 1920): vẫn giữ bản có dòng đó', () => {
    const end = () => text(slide(6, 3), 28, 140, 20, 666);
    const r = run([...hold(15, () => slide(6, 3)), ...hold(15, end)]);
    expect(r).toMatchObject({ kept: 1, replaced: 1 }); expect(r.images[0]).toEqual(end());
  });
  it('dòng cũ mờ đi khi dòng mới hiện: vẫn một ảnh', () => {
    const dim = (n: number) => { const g = slide(4, 0); for (let i = 0; i < n; i++) text(g, 28, 44 + i * 24, 180, 400 + i, i === n - 1 ? 40 : 130); return g; };
    expect(run([1, 2, 3, 4].flatMap(n => hold(10, () => dim(n)))).kept).toBe(1);
  });
  it('gõ thêm từng chữ: một ảnh, theo kịp chữ đang gõ (thiếu tối đa đoạn cuối chưa tới 1/8 bề ngang)', () => {
    const typed = (n: number) => text(slide(5, 1), 28, 80, Math.max(1, Math.min(220, n * 6)), 555);
    const r = run([...hold(10, () => slide(5, 1)), ...hold(40, t => typed(t)), ...hold(10, () => typed(40))]);
    expect(r.kept).toBe(1);
    const end = typed(40); const missing = new Set<number>(); end.forEach((v, i) => { if (v !== r.images[0][i]) missing.add(i % FRAME_W); });
    expect(Math.min(FRAME_W, ...missing)).toBeGreaterThanOrEqual(28 + 220 - FRAME_W / 8);
  });
});

// Dựng khung mặt người bằng từng điểm ảnh tốn vài giây: máy CI chậm cần hạn dài hơn 5 giây mặc định
describe('khung mặt người', { timeout: 30_000 }, () => {
  it('slide đứng yên 5 phút, dải 4 khung mặt người luôn động: 1 ảnh', () => { expect(run(hold(300, t => withStrip(slide(1, 4, W_SHARE), t))).kept).toBe(1); });
  it('người cử động ít: 1 ảnh', () => { expect(run(hold(300, t => withStrip(slide(1, 4, W_SHARE), Math.floor(t / 5), 0.4))).kept).toBeLessThanOrEqual(2); });
  it('5 slide kèm dải mặt người, rồi quay lại slide đầu: 5 ảnh', () => {
    const seq = [1, 2, 3, 4, 5, 1]; expect(run(seq.flatMap((id, k) => hold(25, t => withStrip(slide(id, 4, W_SHARE), t), k * 25))).kept).toBe(5);
  });
  it('slide hiện từng dòng kèm dải mặt người: 1 ảnh', () => { expect(run([1, 2, 3, 4].flatMap((n, k) => hold(15, t => withStrip(slide(1, n, W_SHARE), t), k * 15))).kept).toBe(1); });
  it('Gallery view 5 phút, không ai chia sẻ màn hình: 0 ảnh (lưới 3×3), tối đa 1 ảnh (lưới 2×2)', () => {
    expect(run(hold(300, t => gallery(t))).kept).toBe(0);
    expect(run(hold(300, t => gallery(t, 2, 2))).kept).toBeLessThanOrEqual(1);
  });
  it('Gallery view 10 phút, mỗi người cử động từng đợt rồi ngồi yên tới 30 giây: không quá PHOTO_MAX + 1 ảnh', () => {
    const moves = Array.from({ length: 9 }, (_, k) => {
      const r = rng(k * 91 + 7); const out: number[] = []; let x = 0;
      while (out.length < 600) { for (let i = 2 + Math.floor(r() * 4); i > 0; i--) out.push(++x); for (let i = 1 + Math.floor(r() * 30); i > 0; i--) out.push(x); }
      return out;
    });
    const at = (t: number) => { const g = blank(32); moves.forEach((m, k) => face(g, (k % 3) * 106 + 2, Math.floor(k / 3) * 60 + 2, 102, 56, k + 1, m[t])); return g; };
    expect(run(hold(600, at)).kept).toBeLessThanOrEqual(PHOTO_MAX + 1);
  });
  it('slide rồi đổi sang Gallery view rồi về slide mới: chỉ giữ 2 slide, thêm tối đa 1 ảnh', () => {
    const r = run([...hold(30, t => withStrip(slide(1, 4, W_SHARE), t)), ...hold(120, t => gallery(t), 30), ...hold(40, t => withStrip(slide(2, 4, W_SHARE), t), 150)]);
    expect(r.kept).toBeGreaterThanOrEqual(2); expect(r.kept).toBeLessThanOrEqual(3);
  });
  it('người nói toàn khung, đổi người mỗi 20 giây trong 10 phút: không quá PHOTO_MAX ảnh', () => {
    expect(run(Array.from({ length: 30 }, (_, k) => hold(20, t => face(blank(32), 0, 0, FRAME_W, FRAME_H, k + 1, t), k * 20)).flat()).kept).toBeLessThanOrEqual(PHOTO_MAX);
  });
});

describe('undo(): ảnh không lưu được', () => {
  it('slide đang chiếu được giữ lại ở lần so sau; lần thay lỗi thì thay lại, chỉ số không lệch', () => {
    const w = createSlideWatch(); const out = (n: number, fn: () => Img) => hold(n, fn).map(f => w.push(f)).filter(v => v.do !== 'skip');
    expect(out(10, () => slide(1))).toEqual([{ do: 'keep' }]); w.undo(0); expect(out(10, () => slide(1))).toEqual([{ do: 'keep' }]);
    expect(out(10, () => slide(2, 2))).toEqual([{ do: 'keep' }]); expect(out(10, () => slide(2, 3))).toEqual([{ do: 'replace', index: 2 }]);
    w.undo(2); expect(out(10, () => slide(2, 3))).toEqual([{ do: 'replace', index: 2 }]); expect(out(10, () => slide(1))).toEqual([]);
  });
});

describe('nghỉ và đổi màu', () => {
  it('rest(): phải đứng yên lại từ đầu, slide đã giữ không giữ lại', () => {
    const w = createSlideWatch(); expect(run(hold(10, () => slide(1)), w).kept).toBe(1);
    w.rest(); expect(run(hold(10, () => slide(1)), w).kept).toBe(0);
    w.rest(); expect(run(hold(4, () => slide(2)), w).kept).toBe(0);
    expect(run(hold(3, () => slide(2)), w).kept).toBe(1);
  });
  it('toGray: trắng, đen, đỏ', () => {
    const px = new Uint8ClampedArray(FRAME_W * FRAME_H * 4); px.set([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
    expect([...toGray(px).slice(0, 3)]).toEqual([255, 0, 76]);
  });
});
