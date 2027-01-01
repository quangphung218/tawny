// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* #225: focus do lớp phủ đặt (mở, đóng, trả về nút mở) phải đi qua focusWith/focusBack (src/overlays/focus.ts), để vòng focus
   theo cách người dùng mở lớp phủ (chuột hay phím). Gọi .focus( thẳng thì sau Esc Chromium vẽ vòng dù người dùng dùng chuột.
   Guard quét: (1) mọi file trong src/overlays/; (2) thân mọi hàm tên close…/dismiss… trong src/; (3) các lớp phủ nằm ngoài
   src/overlays/ (đếm ngược trước khi ghi). Chỗ gọi thẳng có lý do thì ghi vào ALLOWED kèm lý do. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const SRC = path.join(ROOT, 'src');

/** Gọi focus thẳng: .focus( , .focus?.( , ?.focus( , ['focus'](  — kể cả xuống dòng giữa tên và ngoặc */
const DIRECT_FOCUS = /(?:\??\.\s*focus\s*(?:\?\.)?\s*\(|\[\s*['"`]focus['"`]\s*\]\s*(?:\?\.)?\s*\()/g;

/** file (tính từ src/) + đoạn mã đứng ngay trước lần gọi → lý do */
const ALLOWED: { file: string; near: string; why: string }[] = [
  { file: 'overlays/focus.ts', near: 'el.focus({ preventScroll: true, focusVisible: ring }', why: 'chính là focusWith' },
  { file: 'overlays/focus.ts', near: "v.focus({ preventScroll: true })", why: '#view: qa-fixes.css:21 luôn tắt outline, không có vòng để ẩn' },
  { file: 'overlays/modal.ts', near: 'field.focus()', why: 'ô nhập đầu của hộp: ô gõ chữ luôn có vòng; select ẩn tự chuyển focus sang .sel-box (core/select.ts)' },
  { file: 'overlays/palette.ts', near: "$('#palette-input').focus()", why: 'ô tìm của bảng lệnh là ô gõ chữ, luôn có vòng' },
  { file: 'overlays/menu.ts', near: 'it.focus({ preventScroll: true })', why: 'onMenuHover: focus theo chuột; Chromium giữ trạng thái vòng của mục trước (mở bằng chuột: không vòng, bằng phím: có vòng)' },
  { file: 'transcript/edit.ts', near: 'b.focus()', why: 'closeFindBar: src/transcript/** thuộc builder #223/#224, brief #225 cấm sửa; đã báo Atlat để sửa sang focusWith' },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(f => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(f) ? [p] : []; });
}
/** Thân hàm bắt đầu ở `start` (vị trí của từ khoá function): đếm ngoặc nhọn từ dấu { đầu tiên */
function bodyAt(src: string, start: number) {
  const open = src.indexOf('{', src.indexOf(')', start)); let depth = 0;
  for (let i = open; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) return { from: open, to: i + 1 }; }
  return { from: open, to: src.length };
}
/** Các đoạn cần quét của một file: cả file (src/overlays/) hoặc thân các hàm close…/dismiss…/countdown */
function scanRanges(rel: string, src: string): { from: number; to: number }[] {
  if (rel.startsWith('overlays/')) return [{ from: 0, to: src.length }];
  const out: { from: number; to: number }[] = [];
  for (const m of src.matchAll(/function\s+(close\w*|dismiss\w*|countdown)\s*\(/g)) out.push(bodyAt(src, m.index!));
  return out;
}
function directFocusCalls(rel: string, src: string) {
  const hits: { file: string; line: number; text: string }[] = [];
  for (const r of scanRanges(rel, src)) {
    const part = src.slice(r.from, r.to);
    for (const m of part.matchAll(DIRECT_FOCUS)) {
      const at = r.from + m.index!;
      const lineStart = src.lastIndexOf('\n', at) + 1;
      hits.push({ file: rel, line: src.slice(0, at).split('\n').length, text: src.slice(Math.max(lineStart, at - 60), at + m[0].length) });
    }
  }
  return hits;
}
/** Ngoại lệ khớp khi đoạn mã ngay trước lần gọi chứa phần đầu của `near` (tới hết chữ focus) */
const key = (near: string) => near.slice(0, near.indexOf('focus') + 'focus'.length);

describe('#225 guard: lớp phủ không gọi .focus( thẳng', () => {
  const files = walk(SRC).map(p => ({ rel: path.relative(SRC, p).split(path.sep).join('/'), src: readFileSync(p, 'utf8') }));
  const hits = files.flatMap(f => directFocusCalls(f.rel, f.src));

  it('mọi lần gọi thẳng đều nằm trong danh sách ngoại lệ có lý do', () => {
    const bad = hits.filter(h => !ALLOWED.some(a => a.file === h.file && h.text.includes(key(a.near))));
    expect(bad.map(h => `${h.file}:${h.line} ${h.text.trim()}`)).toEqual([]);
  });
  it('mỗi ngoại lệ còn khớp đúng một chỗ gọi (ngoại lệ thừa thì xoá)', () => {
    for (const a of ALLOWED) {
      const n = hits.filter(h => h.file === a.file && h.text.includes(key(a.near))).length;
      expect({ near: a.near, n }).toEqual({ near: a.near, n: 1 });
    }
  });
  it('bộ quét bắt mọi cách viết gọi focus thẳng', () => {
    const variants = [
      'el.focus()', 'el.focus({ preventScroll: true })', 'el?.focus()', 'el.focus?.()', "el['focus']()", 'el["focus"]?.()',
      'el\n    .focus()', '(document.activeElement as HTMLElement).focus()', '$(\'#x\').focus()',
    ];
    for (const v of variants) {
      expect(directFocusCalls('overlays/x.ts', `function f() { ${v}; }`), v).toHaveLength(1);
      expect(directFocusCalls('screens/x.ts', `export function closeThing() {\n  ${v};\n}`), 'close…: ' + v).toHaveLength(1);
      expect(directFocusCalls('screens/x.ts', `function dismissX() { if (a) { b(); } ${v}; }`), 'dismiss…: ' + v).toHaveLength(1);
    }
    // Không bắt: focusWith/focusBack, tên khác chứa focus, hàm không phải close…
    for (const ok of ['focusWith(el, true)', 'focusBack(el)', 'el.focused()', 'ui.focusRow = 1', 'obj.focusFirst()']) {
      expect(directFocusCalls('overlays/x.ts', `function f() { ${ok}; }`), ok).toHaveLength(0);
    }
    expect(directFocusCalls('screens/x.ts', 'function openThing() { el.focus(); }')).toHaveLength(0);
  });
});
