// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* Hai lớp lỗi làm spec Electron chập chờn trên CI (#195, main 48054135873), quét cả tests/e2e/electron/ và tests/e2e/qa/
   (harness.ts của bộ QA cũng gọi electron.launch):
   1. Xoá thư mục bằng rmSync/rm đệ quy không thử lại: tiến trình con của Chromium còn ghi vào userData sau app.close(), rmdir báo
      ENOTEMPTY. Dùng removeTempDir của launch.ts (maxRetries).
   2. Chờ app mở xong bằng "khoá localStorage đã có": mở lại userData có sẵn thì khoá có từ lần trước, lần chờ xong trước khi app
      đọc kho. Dùng waitBooted hay relaunchApp của launch.ts. Chờ theo giá trị (schemaVersion ≥ n) thì không thuộc lớp này. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIRS = ['tests/e2e/electron', 'tests/e2e/qa'].map(d => path.join(ROOT, d));

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(f => { const p = path.join(dir, f); return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : []; });
}
/** Đoạn lệnh bắt đầu ở dòng i: dòng đó và 3 dòng sau (lệnh dài có thể xuống dòng) */
const stmt = (lines: string[], i: number) => lines.slice(i, i + 4).join('\n');

/** Dòng gọi rmSync/rm/rmdirSync/rmdir (kể cả fs.rmSync, fs.promises.rm) đệ quy mà không có maxRetries */
export function rawRecursiveRm(text: string): number[] {
  const lines = text.split('\n');
  const out: number[] = [];
  lines.forEach((l, i) => {
    if (!/\b(rmSync|rmdirSync|rm|rmdir)\s*\(/.test(l)) return;
    const s = stmt(lines, i);
    if (/\brecursive\b/.test(s) && !/\bmaxRetries\b/.test(s)) out.push(i + 1);
  });
  return out;
}

/** Dòng waitForFunction chỉ chờ một khoá localStorage có mặt (!!getItem, getItem !== null, getItem != null) */
export function existenceBootWaits(text: string): number[] {
  const lines = text.split('\n');
  const out: number[] = [];
  lines.forEach((l, i) => {
    if (!/\bwaitForFunction\s*\(/.test(l)) return;
    const s = stmt(lines, i);
    if (/!!\s*\(?\s*(window\.)?localStorage\.getItem\(/.test(s) || /localStorage\.getItem\([^)]*\)\s*!==?\s*null/.test(s)) out.push(i + 1);
  });
  return out;
}

/** Thân hàm `export … function name(` tới dòng `}` đầu tiên ở đầu dòng; không có hàm thì '' */
export function body(text: string, name: string): string {
  const m = new RegExp(`^export (async )?function ${name}\\(`, 'm').exec(text);
  if (!m) return '';
  const end = text.indexOf('\n}', m.index);
  return text.slice(m.index, end < 0 ? undefined : end);
}

describe('spec Electron: dọn thư mục tạm và chờ app mở theo điều kiện đúng', () => {
  const files = DIRS.flatMap(tsFiles).map(f => [path.relative(ROOT, f), readFileSync(f, 'utf8')] as const);

  it('không chỗ nào xoá thư mục đệ quy mà không thử lại (dùng removeTempDir)', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files.flatMap(([f, t]) => rawRecursiveRm(t).map(l => `${f}:${l}`))).toEqual([]);
    // removeTempDir có mặt và được dùng
    expect(files.filter(([, t]) => /\bremoveTempDir\(/.test(t)).length).toBeGreaterThan(20);
  });
  it('không chỗ nào chờ app mở bằng "khoá localStorage đã có" (dùng waitBooted, relaunchApp)', () => {
    expect(files.flatMap(([f, t]) => existenceBootWaits(t).map(l => `${f}:${l}`))).toEqual([]);
  });
  it('launchApp cho lệnh gửi worklet giờ thật trước khi đặt giờ trang: spec ghi âm thanh của máy không đỏ theo giờ chạy', () => {
    const fn = body(files.find(([p]) => p === 'tests/e2e/electron/launch.ts')?.[1] ?? '', 'launchApp'); const real = fn.indexOf('addInitScript(realSoundClock)');
    expect(real).toBeGreaterThan(0); expect(fn.indexOf('clock.setFixedTime')).toBeGreaterThan(real);
  });
  it('waitBooted chờ #view hay #onboard-root có con; launchApp, relaunchApp và harness QA đều chờ nó', () => {
    const text = (f: string) => files.find(([p]) => p === f)?.[1] ?? '';
    const launch = text('tests/e2e/electron/launch.ts');
    expect(body(launch, 'waitBooted')).toMatch(/waitForFunction\([\s\S]*#view'\)\?\.firstElementChild[\s\S]*#onboard-root'\)\?\.firstElementChild/);
    expect(body(launch, 'waitBooted')).toMatch(/__tawnyReloading/);
    for (const fn of ['launchApp', 'relaunchApp']) expect(body(launch, fn), fn).toMatch(/await waitBooted\(page\)/);
    expect(text('tests/e2e/qa/harness.ts')).toMatch(/await waitBooted\(this\.page\)/);
  });

  it('bộ quét rm bắt mọi cách viết', () => {
    const bad = [
      "rmSync(dir, { recursive: true, force: true });",
      "fs.rmSync(dir, { recursive: true });",
      "rmSync(dir, {\n  recursive: true,\n  force: true,\n});",
      "await rm(dir, { recursive: true, force: true });",
      "await fs.promises.rm(dir, { force: true, recursive: true });",
      "rmdirSync(dir, { recursive: true });",
      "const opts = 1; rmSync(path.join(a, 'notes'), { recursive: true, force: true }); // dọn",
    ];
    for (const b of bad) expect(rawRecursiveRm(b), b).toEqual([1]);
    const ok = [
      "rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });",
      "rmSync(quitLog(userData));",
      "removeTempDir(userData);",
      "rmSync(file, { force: true });",
    ];
    for (const o of ok) expect(rawRecursiveRm(o), o).toEqual([]);
  });
  it('bộ quét chờ khoá bắt mọi cách viết, bỏ qua chờ theo giá trị', () => {
    const bad = [
      "await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);",
      "await page.waitForFunction(() => !!window.localStorage.getItem('tawny-v1'));",
      "await page.waitForFunction(k => localStorage.getItem(k) !== null, STORE_KEY);",
      "await page.waitForFunction(k => localStorage.getItem(k) != null, STORE_KEY);",
      "await page.waitForFunction(\n  k => !!localStorage.getItem(k),\n  STORE_KEY,\n);",
      "await b.page.waitForFunction(k => !!(localStorage.getItem(k)), STORE_KEY, { timeout: 5000 });",
    ];
    for (const b of bad) expect(existenceBootWaits(b), b).toEqual([1]);
    const ok = [
      "await page.waitForFunction(([k, v]) => JSON.parse(localStorage.getItem(k as string) as string).schemaVersion >= (v as number), [STORE_KEY, 2] as const);",
      "await waitBooted(page);",
      "expect(await b.page.evaluate(() => localStorage.getItem('tawny-v1-premigrate') !== null)).toBe(true);",
    ];
    for (const o of ok) expect(existenceBootWaits(o), o).toEqual([]);
  });
});
