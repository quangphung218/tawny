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

/* i18n: chữ giao diện đi qua t('key', { tham số }) và t() không escape tham số (src/i18n/index.ts), nên mọi tham số
   của t() trong src/ có chữ name/label/file/model/out phải bọc esc(…), trừ chỗ chuỗi không vào HTML (T_TEXT_ONLY, kèm lý do). */
/** Các object tham số `{ … }` của mọi lời gọi t('…', { … }) / tIn(l, '…', { … }) */
function tParams(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\bt(?:In)?\(\s*(?:[\w.]+\s*,\s*)?(['"`])[\w.]+\1\s*,\s*\{/g)) {
    let i = m.index + m[0].length, depth = 1; const start = i;
    for (; i < src.length && depth; i++) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; }
    out.push(src.slice(start, i - 1));
  }
  return out;
}
/** Tách các thuộc tính cấp ngoài cùng của object literal: [key, expr]; viết tắt { name } cho expr = key */
function props(body: string): [string, string][] {
  const parts: string[] = []; let depth = 0, cur = '', q = '';
  for (const ch of body) {
    if (q) { cur += ch; if (ch === q) q = ''; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map(p => p.trim()).filter(Boolean).map(p => { const i = p.indexOf(':'); return i < 0 ? [p, p] : [p.slice(0, i).trim(), p.slice(i + 1).trim()]; });
}
/** Tham số của t() chưa bọc esc, dạng `key: expr` */
export function unescapedT(src: string): string[] {
  return tParams(src).flatMap(b => props(b)).filter(([k, e]) => (RISKY.test(k) || RISKY.test(e)) &&!/^esc\(/.test(e)).map(([k, e]) => `${k}: ${e}`);
}
/** Chỗ tham số của t() không vào HTML (textContent, aria qua setAttribute, prompt, tên file): [file, `key: expr`, lý do] */
const T_TEXT_ONLY: [string, string, string][] = [
  ['src/data/folders.ts', 'folder: dup.name', 'folderNameError trả chữ thường; nơi hiện tự esc (errorHtml, toast(esc(err)) ở screens/folders.ts)'],
  ['src/events/click.ts', "names: stale.map(x => esc(x.folder.name)).join(', ')", 'Mỗi tên thư mục đã bọc esc() trước khi nối'],
  ['src/screens/ai.ts', 'provider: p.name', 'keyError gán textContent, không vào HTML'],
  ['src/screens/folder-suggest.ts', 'name: f ? f.name : n.folderSuggest!.name.trim()', 'folderSuggestAnnounce đi qua announce(), gán textContent'],
  ['src/screens/folders.ts', 'name: f.name', 'Nhãn menu đi vào aria-label qua setAttribute'],
  ['src/screens/home.ts', 'name: greetName()', 'Lời chào cũng đổi bằng setText mỗi phút (home-day.ts minuteTick), nên t() trả chữ thường; trong HTML cả câu đi qua esc()'],
  ['src/transcript/edit.ts', 'name: whoName(n, line[0])', 'Nhãn mục menu: overlays/menu.ts itemHtml tự esc(it.label), bọc thêm thì hiện &amp;'],
];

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
  it('mọi tham số name/label/file/model/out của t() trong src/ bọc esc()', () => {
    const bad = files(path.join(ROOT, 'src')).flatMap(f => {
      const rel = path.relative(ROOT, f).split(path.sep).join('/');
      return unescapedT(readFileSync(f, 'utf8')).filter(x => !T_TEXT_ONLY.some(([af, ax]) => af === rel && ax === x)).map(x => `${rel}: ${x}`);
    });
    expect(bad).toEqual([]);
  });
  it('bộ quét t() bắt mọi cách viết tham số', () => {
    expect(unescapedT("toast(t('folders.saved', { name: f.name }))")).toEqual(['name: f.name']);
    expect(unescapedT("t('x.y', { name })")).toEqual(['name: name']);
    expect(unescapedT('t("x.y", { count: 2, label: lbl(a, b) })')).toEqual(['label: lbl(a, b)']);
    expect(unescapedT("tIn(l, 'x.y', {\n  file: file.name,\n})")).toEqual(['file: file.name']);
    expect(unescapedT("t('x.y', { name: esc(f.name), n: 2 })")).toEqual([]);
    expect(unescapedT("t('x.y', { what: `${model}` })")).toEqual(['what: `${model}`']);
    expect(unescapedT("t('x.y')")).toEqual([]);
  });
  it('mỗi dòng T_TEXT_ONLY còn khớp và có lý do', () => {
    for (const [f, x, why] of T_TEXT_ONLY) {
      expect(why.length, f).toBeGreaterThan(10);
      expect(unescapedT(readFileSync(path.join(ROOT, f), 'utf8')), f).toContain(x);
    }
  });
});
