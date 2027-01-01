// @vitest-environment node
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASELINE, compare, countByFolder, folderOf, parseTsc } from '../../scripts/ts-strict.mjs';

/* #100: số lỗi `tsc --strict` của renderer chỉ được giảm. CI chạy `npm run typecheck:strict`. */
const OUT = [
  "src/ai/llm.ts(39,7): error TS2532: Object is possibly 'undefined'.",
  "src/core/select.ts(12,3): error TS2322: Type 'string | undefined' is not assignable to type 'string'.",
  "  Type 'undefined' is not assignable to type 'string'.",
  'src/main.ts(69,31): error TS2774: This condition will always return true since this function is always defined.',
  'src\\core\\select.ts(40,1): error TS18048: \'x\' is possibly \'undefined\'.',
  'Found 4 errors in 3 files.',
].join('\n');

describe('ts-strict: đọc output tsc', () => {
  it('mỗi lỗi một mục, bỏ dòng giải thích thụt vào và dòng tổng kết', () => {
    const errors = parseTsc(OUT);
    expect(errors.map(e => `${e.file}:${e.line} ${e.code}`)).toEqual([
      'src/ai/llm.ts:39 TS2532', 'src/core/select.ts:12 TS2322', 'src/main.ts:69 TS2774', 'src/core/select.ts:40 TS18048',
    ]);
  });
  it('gom theo hai đoạn đầu đường dẫn, khoá xếp theo tên', () => {
    expect(folderOf('src/ai/llm.ts')).toBe('src/ai');
    expect(folderOf('tests/unit/x/y.test.ts')).toBe('tests/unit');
    expect(folderOf('src/main.ts')).toBe('src/main.ts');
    const c = countByFolder(parseTsc(OUT));
    expect(c).toEqual({ total: 4, folders: { 'src/ai': 1, 'src/core': 2, 'src/main.ts': 1 } });
    expect(Object.keys(c.folders)).toEqual(['src/ai', 'src/core', 'src/main.ts']);
  });
});

describe('ts-strict: so với mốc', () => {
  const base = { total: 10, folders: { 'src/core': 8, 'src/ai': 2 } };
  it('bằng mốc: không tăng, không giảm', () => {
    expect(compare(base, { total: 10, folders: { 'src/ai': 2, 'src/core': 8 } })).toEqual({ grown: [], shrunk: [] });
  });
  it('một thư mục tăng là đỏ, kể cả khi tổng không đổi (lỗi dời từ thư mục này sang thư mục khác)', () => {
    const r = compare(base, { total: 10, folders: { 'src/core': 7, 'src/ai': 3 } });
    expect(r.grown).toEqual([{ key: 'src/ai', was: 2, now: 3 }]);
    expect(r.shrunk).toEqual([{ key: 'src/core', was: 8, now: 7 }]);
  });
  it('thư mục không có trong mốc là thư mục sạch: một lỗi ở đó là đỏ', () => {
    const r = compare(base, { total: 10, folders: { 'src/core': 7, 'src/ai': 2, 'src/data': 1 } });
    expect(r.grown).toEqual([{ key: 'src/data', was: 0, now: 1 }]);
  });
  it('tổng tăng là đỏ', () => {
    expect(compare(base, { total: 11, folders: { 'src/core': 9, 'src/ai': 2 } }).grown.map(x => x.key)).toEqual(['total', 'src/core']);
  });
  it('giảm thì không đỏ, chỉ báo để ghi mốc mới', () => {
    const r = compare(base, { total: 8, folders: { 'src/core': 8 } });
    expect(r.grown).toEqual([]);
    expect(r.shrunk.map(x => x.key)).toEqual(['total', 'src/ai']);
  });
});

describe('ts-strict: mốc đã commit', () => {
  const b = JSON.parse(readFileSync(BASELINE, 'utf8'));
  it('tổng bằng cộng các thư mục, không thư mục nào ghi 0', () => {
    expect(Object.values(b.folders as Record<string, number>).reduce((s, n) => s + n, 0)).toBe(b.total);
    expect(Object.values(b.folders).every(n => typeof n === 'number' && n > 0)).toBe(true);
  });
  it('src/data, src/ai, src/config, src/router sạch strict (#100: ít nhất một thư mục qua strictNullChecks)', () => {
    expect(b.folders['src/data']).toBeUndefined();
    expect(b.folders['src/ai']).toBeUndefined();
    expect(b.folders['src/config']).toBeUndefined();
    expect(b.folders['src/router']).toBeUndefined();
  });
  it('CI chạy bước đếm trong job static; job check (bắt buộc để merge) đỏ khi static đỏ', () => {
    const ci = readFileSync(path.resolve(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const job = (name: string) => ci.slice(ci.indexOf(`\n  ${name}:\n`)).split(/\n {2}(?=\S)/)[1]!;
    expect(job('static')).toContain('npm run typecheck:strict'); expect(job('check')).toContain('needs: [static, unit]');
  });
});

/* Chạy thật script như CI (`npm run typecheck:strict`): mã thoát là thứ làm job static, rồi check, đỏ. Mỗi lần chạy gọi tsc thật (~20 s). */
describe('ts-strict: chạy như tiến trình con', () => {
  const SCRIPT = path.resolve(import.meta.dirname, '../../scripts/ts-strict.mjs');
  const committed = JSON.parse(readFileSync(BASELINE, 'utf8')) as { total: number; folders: Record<string, number> };
  let dir = '';
  beforeAll(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'ts-strict-')); });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); });
  const run = (script: string, baseline: object | null) => new Promise<{ code: number; out: string }>(resolve => {
    const args = [script];
    if (baseline) { const f = path.join(dir, `base-${Math.random().toString(36).slice(2)}.json`); writeFileSync(f, JSON.stringify(baseline)); args.push('--baseline', f); }
    execFile(process.execPath, args, { cwd: path.resolve(import.meta.dirname, '../..') }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: `${stdout}${stderr}` });
    });
  });

  it('mốc nhỏ hơn số lỗi thật: thoát 1 và in thư mục tăng (gọi qua symlink như /tmp trên macOS)', async () => {
    const link = path.join(dir, 'ts-strict.mjs'); symlinkSync(SCRIPT, link);
    const r = await run(link, { total: 0, folders: {} });
    expect(r.code).toBe(1);
    expect(r.out).toContain('Lỗi strict tăng so với mốc');
    expect(r.out).toMatch(/total: 0 → [1-9]\d*/);
  }, 120_000);
  it('mốc đã commit (bằng số lỗi thật): thoát 0', async () => {
    const r = await run(SCRIPT, null);
    expect(r.out).toContain(`mốc ${committed.total}`);
    expect(r.code).toBe(0);
  }, 120_000);
  it('mốc lớn hơn: thoát 0, nhắc ghi mốc mới, không ghi đè file mốc', async () => {
    const bigger = { total: committed.total + 5, folders: Object.fromEntries(Object.entries(committed.folders).map(([k, n]) => [k, n + 1])) };
    const r = await run(SCRIPT, bigger);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Ít lỗi hơn mốc');
    expect(JSON.parse(readFileSync(BASELINE, 'utf8'))).toEqual(committed);
  }, 120_000);
});
