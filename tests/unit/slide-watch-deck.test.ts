// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { createSlideWatch, PHOTO_MAX } from '../../src/media/slide-watch';
import { besideFaces, blank, face, gallery, hold, PAIRS, real, rng, type Img } from './helpers/slides';

/* #266 So slide trên ảnh vẽ bằng Chromium thật: cặp slide ít khác nhau, lướt nhanh rồi dừng, slide nền chuyển màu cạnh khung mặt người.
   Mỗi đoạn là một slide có tên; kết quả là tên các slide còn ảnh ở cuối. */

type Part = { name: string; secs: number; at: (t: number) => Img };
/** faces: bố cục có dải mặt người; trả tư thế ở giây t */
type Faces = ((t: number) => number) | null;
const always: Faces = t => t;
function watchParts(parts: Part[], w = createSlideWatch()) {
  const left: string[] = []; let t = 0; const replaced: string[] = [];
  for (const p of parts) for (let i = 0; i < p.secs; i++, t++) {
    const v = w.push(p.at(t));
    if (v.do === 'keep') left.push(p.name); else if (v.do === 'replace') { replaced.push(`${left[v.index]}>${p.name}`); left[v.index] = p.name; }
  }
  return { left, replaced, w };
}
// Chuỗi khung chạy đồng bộ: nhường lượt giữa các test để vitest còn báo tiến độ được
beforeEach(() => new Promise(r => { setImmediate(r); }));

const show = (name: string, secs: number, faces: Faces, as = name): Part => { const g = real(name); return { name: as, secs, at: t => (faces ? besideFaces(g, faces(t)) : g) }; };
const uniq = (l: string[]) => [...new Set(l)];

// 26 ca: 13 cặp × toàn khung, cạnh dải mặt người
describe('slide mới khác ít', { timeout: 30_000 }, () => {
  for (const name of PAIRS) for (const mode of ['full', 'meet'] as const) {
    it(`${name} (${mode === 'full' ? 'toàn khung' : 'cạnh dải mặt người'}): đủ 2 ảnh`, () => {
      const faces = mode === 'meet' ? always : null; const of = (x: string, as: string) => show(`${mode}/${name}/${x}`, 25, faces, as);
      expect(watchParts([of('A', 'A'), of('B', 'B'), of('A', 'A')]).left).toEqual(['A', 'B']);
    });
  }
});

describe('lướt nhanh rồi dừng', { timeout: 60_000 }, () => {
  const skim = (n: number, secs: number, faces: Faces) => Array.from({ length: n }, (_, i) => show(`deck/${2 + i % 8}`, secs, faces));
  for (const faces of [null, always]) for (const secs of [1, 2]) {
    it(`lưới số dòng A × số dòng B × số slide lướt (${secs} giây mỗi slide, ${faces ? 'có' : 'không có'} dải mặt người): A và B luôn còn`, () => {
      const bad: string[] = [];
      for (const a of [1, 3, 5]) for (const b of [1, 4, 6]) for (const n of [1, 4, 5, 8, 12]) {
        const { left } = watchParts([show(`deck/0/${a}`, 20, faces, 'A'), ...skim(n, secs, faces), show(`deck/1/${b}`, 40, faces, 'B')]);
        if (left.filter(x => x === 'A').length !== 1 || left.filter(x => x === 'B').length !== 1) bad.push(`A${a} B${b} lướt ${n}: ${left.join(',')}`);
      }
      expect(bad).toEqual([]);
    });
    it(`5 slide sau khi lướt đều được giữ, slide trước khi lướt không mất (${secs} giây, ${faces ? 'có' : 'không có'} dải mặt người)`, () => {
      for (const n of [4, 5, 8, 12]) {
        const after = [10, 11, 12, 13, 14].map(i => show(`deck/${i}`, 20, faces));
        const { left } = watchParts([show('deck/0/3', 20, faces, 'A'), ...skim(n, secs, faces), ...after]);
        expect(uniq(left), `lướt ${n}`).toEqual(expect.arrayContaining(['A', ...after.map(p => p.name)]));
        expect(left.length, `lướt ${n}`).toBeLessThanOrEqual(8);
      }
    });
  }
});

/** Tư thế theo giây của một người cử động từng đợt rồi ngồi yên tối đa rest giây */
function bursts(secs: number, rest: number, seed = 5) {
  const r = rng(seed); const out: number[] = []; let x = 0;
  while (out.length < secs) { for (let i = 2 + Math.floor(r() * 4); i > 0; i--) out.push(++x); for (let i = 1 + Math.floor(r() * rest); i > 0; i--) out.push(x); }
  return out;
}

describe('người ngồi cạnh slide', { timeout: 60_000 }, () => {
  it.each([10, 30])('cử động từng đợt, ngồi yên tới %i giây: 6 slide vẫn đủ, dư có giới hạn', rest => {
    const pose = bursts(400, rest); const seq = [2, 3, 4, 5, 6, 7].map(i => show(`deck/${i}`, 40, t => pose[t]));
    const { left } = watchParts(seq); expect(uniq(left)).toEqual(seq.map(p => p.name)); expect(left.length).toBeLessThanOrEqual(9);
  });
  it('slide hiện từng dòng, người ngồi cạnh luôn động: một ảnh, đủ dòng', () => {
    expect(watchParts([1, 2, 3, 4, 5, 6].map(n => show(`deck/0/${n}`, 12, always))).left).toEqual(['deck/0/6']);
  });
  it('12 slide nền chuyển màu: đủ 12 ảnh, có hay không có người ngồi cạnh', () => {
    const names = Array.from({ length: 12 }, (_, i) => `grad/${i}`);
    for (const faces of [null, always]) { const { left, w } = watchParts(names.map(n => show(n, 25, faces))); expect(left).toEqual(names); expect(w.limited()).toBe(false); }
  });
});

describe('hết lượt ảnh giống hình camera', { timeout: 60_000 }, () => {
  // Người ngồi yên tới 90 giây: lần cử động trước đã lâu, vẫn phải nhận ra hình camera
  it('4 người, mỗi người ngồi yên tới 90 giây, trong 30 phút: số ảnh có giới hạn chặt', () => {
    const pose = [0, 1, 2, 3].map(k => bursts(1800, 90, 70 + k)); const w = createSlideWatch(); let kept = 0;
    let g = blank(32);
    for (let t = 0; t < 1800; t++) {
      if (!t || pose.some(p => p[t] !== p[t - 1])) { g = blank(32); pose.forEach((p, k) => face(g, (k % 2) * 160 + 2, Math.floor(k / 2) * 90 + 2, 156, 86, k + 1, p[t])); }
      if (w.push(g).do === 'keep') kept++;
    }
    expect(kept).toBeLessThanOrEqual(PHOTO_MAX + 4);
  });
  it('báo limited() khi bỏ ảnh vì đủ PHOTO_MAX; có slide thì thôi báo và vẫn giữ slide', () => {
    const w = createSlideWatch(); let kept = 0; const feed = (g: Img) => { if (w.push(g).do === 'keep') kept++; };
    // Mọi người đổi tư thế 5 giây rồi ngồi yên 25 giây
    for (let t = 0; t < 600; t++) feed(gallery(Math.floor(t / 30) * 6 + Math.min(t % 30, 5)));
    expect(kept).toBeGreaterThanOrEqual(PHOTO_MAX); expect(kept).toBeLessThanOrEqual(PHOTO_MAX + 1); expect(w.limited()).toBe(true);
    const was = kept; for (const g of hold(40, () => real('deck/3'))) feed(g);
    expect(kept).toBe(was + 1); expect(w.limited()).toBe(false);
  });
});
