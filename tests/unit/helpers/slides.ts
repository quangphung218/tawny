import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { FRAME_H, FRAME_W } from '../../../src/media/slide-watch';

/* Khung giả cho test so slide (#266): slide và khung mặt người dựng bằng điểm ảnh, cùng slide vẽ bằng Chromium thật (fixtures/slides). */

export type Img = Uint8Array;
export const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
export const blank = (level = 245): Img => new Uint8Array(FRAME_W * FRAME_H).fill(level);
export const set = (g: Img, x: number, y: number, v: number) => { if (x >= 0 && y >= 0 && x < FRAME_W && y < FRAME_H) g[y * FRAME_W + x] = Math.max(0, Math.min(255, v)); };
export function rect(g: Img, x: number, y: number, w: number, h: number, v: number) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(g, i, j, v); return g; }
/** Một dòng chữ: nét đậm nhạt theo từng ký tự, cao h điểm ảnh. Cùng seed là cùng chữ. */
export function text(g: Img, x: number, y: number, w: number, seed: number, ink = 40, h = 5) {
  const r = rng(seed); const bg = g[y * FRAME_W + x];
  for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) if (r() < 0.45) set(g, i, j, Math.round(bg + (ink - bg) * (0.6 + 0.4 * r())));
  return g;
}
/** Slide: tiêu đề và các dòng, vùng slide rộng W (chừa dải khung mặt người khi W < FRAME_W) */
export function slide(id: number, lines = 4, W = FRAME_W, level = 245) {
  const g = blank(level); const ink = level > 128 ? 40 : 230;
  text(g, 20, 14, Math.round(W * 0.6), id * 100 + 1, ink, 9);
  for (let i = 0; i < lines; i++) text(g, 28, 44 + i * 24, Math.round(W * (0.5 + ((id + i) % 3) * 0.1)), id * 100 + 10 + i, ink);
  return g;
}
/** Khung mặt người: nền phòng đứng yên, đầu và vai dịch chỗ và đổi sáng mỗi nhịp */
export function face(g: Img, x: number, y: number, w: number, h: number, who: number, t: number, move = 1) {
  const room = rng(who * 7 + 3); const m = rng(who * 1000 + t * 17 + 5);
  const base = 70 + room() * 80;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(g, x + i, y + j, base + (i / w) * 50 + (j / h) * 20 + m() * 3);
  const cx = x + w / 2 + (m() - 0.5) * w * 0.22 * move; const cy = y + h * 0.42 + (m() - 0.5) * h * 0.14 * move; const rx = w * 0.17; const ry = h * 0.27; const skin = 150 + room() * 60;
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
    if (((i - cx) / rx) ** 2 + ((j - cy) / ry) ** 2 < 1) set(g, i, j, skin + Math.sin(i * 0.9) * 14 + Math.cos(j * 0.8) * 14);
    else if (j > cy + ry && Math.abs(i - cx) < w * 0.32) set(g, i, j, 60 + (who * 37) % 90);
  }
  return g;
}
export const STRIP = 64;
export const W_SHARE = FRAME_W - STRIP;
export function withStrip(g: Img, t: number, move = 1) { for (let k = 0; k < 4; k++) face(g, W_SHARE + 2, 2 + k * 45, STRIP - 4, 41, k + 1, t, move); return g; }
export function gallery(t: number, cols = 3, rows = 3, move = 1) {
  const g = blank(32); const w = Math.floor(FRAME_W / cols); const h = Math.floor(FRAME_H / rows);
  for (let k = 0; k < cols * rows; k++) face(g, (k % cols) * w + 2, Math.floor(k / cols) * h + 2, w - 4, h - 4, k + 1, t, move);
  return g;
}
export const pointer = (g: Img, x: number, y: number) => { rect(g, x, y, 3, 4, 10); return g; };

export const hold = (n: number, fn: (t: number) => Img, from = 0) => Array.from({ length: n }, (_, i) => fn(from + i));

/* ---------- Slide vẽ bằng Chromium thật (fixtures/slides/render.mjs) ---------- */
const DIR = path.join(import.meta.dirname, '../fixtures/slides');
const NAMES: string[] = JSON.parse(readFileSync(path.join(DIR, 'names.json'), 'utf8'));
const FRAMES = gunzipSync(readFileSync(path.join(DIR, 'frames.bin.gz')));
const SIZE = FRAME_W * FRAME_H;
export const PAIRS = NAMES.filter(n => n.startsWith('full/') && n.endsWith('/A')).map(n => n.slice(5, -2));
export function real(name: string): Img {
  const i = NAMES.indexOf(name); if (i < 0) throw new Error('không có slide ' + name);
  return new Uint8Array(FRAMES.subarray(i * SIZE, (i + 1) * SIZE));
}
/** Dải 4 khung mặt người ở chỗ trống bên phải của cửa sổ họp (khung meet). pose: tư thế, cùng số là ngồi yên. */
export function besideFaces(g: Img, pose: number): Img {
  let strip = strips.get(pose);
  if (!strip) { strip = blank(0); for (let k = 0; k < 4; k++) face(strip, 267, 12 + k * 37, 50, 35, k + 1, pose); strips.set(pose, strip); }
  const out = g.slice();
  for (let k = 0; k < 4; k++) for (let y = 12 + k * 37; y < 47 + k * 37; y++) out.set(strip.subarray(y * FRAME_W + 267, y * FRAME_W + 317), y * FRAME_W + 267);
  return out;
}
const strips = new Map<number, Img>();
