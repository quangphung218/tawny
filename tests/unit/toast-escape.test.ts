// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* #80: toast() đặt msg vào innerHTML, nên chỗ gọi phải esc() mọi giá trị đến từ người dùng hay từ máy khác
   (tên file, tên nhãn/thư mục/micro, tên model). Guard quét mọi toast(`…`) trong src/: phần ${…} có chữ
   name/label/file/model/out mà không bọc esc(…) thì đỏ. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });
const RISKY = /\b(name|label|file|model|out)\b/i;

/** Các ${…} của template ngay sau `toast(` chưa bọc esc */
export function unescaped(src: string): string[] {
  const bad: string[] = [];
  for (const m of src.matchAll(/toast\(\s*`((?:[^`\\]|\\.)*)`/g)) {
    for (const e of m[1].matchAll(/\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) {
      const expr = e[1].trim();
      if (RISKY.test(expr) && !/^esc\(/.test(expr)) bad.push(expr);
    }
  }
  return bad;
}

describe('#80: toast không chèn giá trị chưa escape', () => {
  it('mọi toast(`…`) trong src/ bọc esc() quanh tên file, tên model, nhãn', () => {
    const bad = files(path.join(ROOT, 'src')).flatMap(f => unescaped(readFileSync(f, 'utf8')).map(x => `${path.relative(ROOT, f)}: \${${x}}`));
    expect(bad).toEqual([]);
  });
  it('bộ quét bắt được chỗ sai và bỏ qua chỗ đúng', () => {
    expect(unescaped('toast(`Đã tải lên “${file.name}”.`)')).toEqual(['file.name']);
    expect(unescaped('toast(`${out} gửi lời thoại`)')).toEqual(['out']);
    expect(unescaped('toast(`Đã tải lên “${esc(file.name)}”.`)')).toEqual([]);
    expect(unescaped('toast(`Đã tạo ${lines.length} đoạn`)')).toEqual([]);
  });
});
