import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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
  it('CI chạy bước đếm trong job check', () => {
    const ci = readFileSync(path.resolve(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const check = ci.slice(ci.indexOf('\n  check:'), ci.indexOf('\n  e2e-web:'));
    expect(check).toContain('npm run typecheck:strict');
  });
});
