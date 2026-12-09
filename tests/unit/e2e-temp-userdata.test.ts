// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { insideTmp } from '../e2e/electron/launch';

/* Spec Electron chạy từ mã nguồn dùng thư mục dữ liệu mặc định ~/Library/Application Support/Tawny khi thiếu TAWNY_USER_DATA:
   đó là dữ liệu thật của người dùng, và wipe.spec.ts bấm Xoá toàn bộ. Mọi chỗ tự gọi electron.launch phải gọi
   assertTempUserData ngay sau đó (tests/e2e/electron/launch.ts). */

const ROOT = path.resolve(import.meta.dirname, '../..');

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(f => { const p = path.join(dir, f); return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : []; });
}

/** Chỗ gọi electron.launch( mà từ dòng đó tới 8 dòng sau không có assertTempUserData( */
export function unguardedLaunches(text: string): number[] {
  const lines = text.split('\n');
  const out: number[] = [];
  lines.forEach((l, i) => {
    if (!/\belectron\.launch\(/.test(l)) return;
    // câu lệnh launch có thể dài nhiều dòng: tìm trong 8 dòng sau
    if (!lines.slice(i, i + 9).some(x => /\bassertTempUserData\(/.test(x))) out.push(i + 1);
  });
  return out;
}

describe('spec Electron không chạy trên dữ liệu thật', () => {
  it('mọi electron.launch trong tests/e2e đi kèm assertTempUserData', () => {
    const files = tsFiles(path.join(ROOT, 'tests/e2e')).map(f => path.relative(ROOT, f));
    const launches = files.filter(f => /\belectron\.launch\(/.test(readFileSync(path.join(ROOT, f), 'utf8')));
    // Đếm chỗ gọi, không đếm file: spec Electron mở app qua launchApp, relaunchApp của launch.ts
    const calls = launches.reduce((k, f) => k + (readFileSync(path.join(ROOT, f), 'utf8').match(/\belectron\.launch\(/g) || []).length, 0);
    expect(calls).toBeGreaterThanOrEqual(3);
    const bad = launches.flatMap(f => unguardedLaunches(readFileSync(path.join(ROOT, f), 'utf8')).map(l => `${f}:${l}`));
    expect(bad).toEqual([]);
  });

  it('bộ quét bắt launch thiếu chốt', () => {
    expect(unguardedLaunches("const app = await electron.launch({ args: [ROOT] });\nconst page = await app.firstWindow();")).toEqual([1]);
    expect(unguardedLaunches("const app = await electron.launch({ args: [ROOT] });\nawait assertTempUserData(app);")).toEqual([]);
  });

  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-insidetmp-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  it('insideTmp: thư mục tạm thì đúng, thư mục dữ liệu thật hay chính tmpdir thì sai', () => {
    expect(insideTmp(tmp)).toBe(true);
    expect(insideTmp(path.join(homedir(), 'Library', 'Application Support', 'Tawny'))).toBe(false);
    expect(insideTmp(tmpdir())).toBe(false);
    expect(insideTmp(path.join(tmpdir(), '..', 'x'))).toBe(false);
  });
  it('insideTmp: symlink trong tmp trỏ ra ngoài thì sai', () => {
    const link = path.join(tmp, 'ra-ngoai');
    symlinkSync(homedir(), link);
    expect(insideTmp(link)).toBe(false);
  });
});
