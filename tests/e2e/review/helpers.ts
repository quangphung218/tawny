import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type Locator, type Page } from '@playwright/test';
import { ROOT } from '../electron/launch';
import { around, mark, RED, type Mark } from '../evidence/mark';

/* Dùng chung cho spec thăm dò P28 (docs/reports/p28/): ảnh khoanh lỗi và số đo ghi vào docs/reports/p28/evidence/. */
export const EVIDENCE = path.join(ROOT, 'docs', 'reports', 'p28', 'evidence');
export const METRICS = path.join(EVIDENCE, 'metrics.json');
const LOCK = path.join(tmpdir(), 'cu-not-p28-metrics.lock');

export type Theme = 'light' | 'dark';
export const themeName = (t: Theme) => (t === 'dark' ? 'toi' : 'sang');

/** Ghi lại một phát hiện vào báo cáo Playwright, không làm test đỏ */
export function note(description: string) {
  test.info().annotations.push({ type: 'p28', description });
  console.log(`[P28] ${test.info().title}: ${description}`);
}

/** Gộp số đo vào metrics.json theo key. Các file spec chạy song song nên khoá bằng thư mục tạm. */
export function putMetric(key: string, value: Record<string, unknown>) {
  mkdirSync(EVIDENCE, { recursive: true });
  const until = Date.now() + 10_000;
  for (;;) {
    try { mkdirSync(LOCK); break; } catch {
      if (Date.now() > until) break; // khoá mồ côi từ lần chạy trước: ghi luôn
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    let cur: Record<string, unknown> = {};
    if (existsSync(METRICS)) { try { cur = JSON.parse(readFileSync(METRICS, 'utf8')); } catch { cur = {}; } }
    cur[key] = { ...value, at: new Date().toISOString() };
    writeFileSync(METRICS, JSON.stringify(cur, null, 2) + '\n');
  } finally { rmSync(LOCK, { recursive: true, force: true }); }
}

export function median(xs: number[]) {
  const v = xs.filter(x => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
export const round = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

export type Target = { el: Locator; text: string; below?: boolean; color?: string };

/** Khoanh từng phần tử (đỏ, hoặc `color` cho ca đạt; bỏ qua và ghi chú phần tử không thấy) rồi chụp khung nhìn vào EVIDENCE/<file> */
export async function markShot(page: Page, file: string, targets: Target[]) {
  const marks: Mark[] = [];
  for (const t of targets) {
    const el = t.el.first();
    const seen = await el.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false);
    if (!seen) { note(`${file}: không thấy phần tử cho "${t.text}", ảnh không có khung này`); continue; }
    await el.scrollIntoViewIfNeeded().catch(() => {});
    marks.push(await around(el, t.color ?? RED, t.text, 4, t.below));
  }
  if (!marks.length && targets.length) await mark(page, [{ x: 8, y: 8, w: 24, h: 24, color: RED, text: `${targets[0].text} (không thấy phần tử)`, below: true }]);
  else await mark(page, marks);
  mkdirSync(EVIDENCE, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCE, file), caret: 'hide' });
}

/** Màn trắng không có phần tử nào để khoanh: khoanh cả khung nhìn rồi chụp vào EVIDENCE/<file> */
export async function markBlank(page: Page, file: string, text: string) {
  const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  await mark(page, [{ x: 24, y: 48, w: w - 48, h: h - 96, color: RED, text }]);
  mkdirSync(EVIDENCE, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCE, file), caret: 'hide' });
}

/** File .wav 16 kHz mono 16 bit, sóng sin 440 Hz, dài `sec` giây */
export function wavBuffer(sec = 1) {
  const rate = 16000; const n = rate * sec; const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(0.3 * 32767 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2);
  return buf;
}

/** Chạy trong trang: nhân ghi chú mẫu thành `count` ghi chú (id n-p28-<i>, ngày lùi dần, không có file ghi âm, không phải lịch) và lưu.
    Trả kích thước JSON và lỗi nếu localStorage đầy. */
export function seedNotes({ k, count }: { k: string; count: number }) {
  const s = JSON.parse(localStorage.getItem(k) as string);
  const base = s.notes.filter((n: any) => !n.calendar || (n.transcript && n.transcript.length));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const notes = [];
  for (let i = 0; i < count; i++) {
    const src = base[i % base.length];
    const c = JSON.parse(JSON.stringify(src));
    const d = new Date(); d.setDate(d.getDate() - 1 - Math.floor(i / 3));
    Object.assign(c, { id: `n-p28-${i}`, title: `${src.title} #${i + 1}`, date: iso(d), calendar: false });
    delete c.audio;
    notes.push(c);
  }
  s.notes = notes;
  const json = JSON.stringify(s);
  try { localStorage.setItem(k, json); return { chars: json.length, error: null as string | null }; } catch (e) { return { chars: json.length, error: String((e as Error).name || e) }; }
}
