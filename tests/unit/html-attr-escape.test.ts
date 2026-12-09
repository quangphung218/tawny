import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* #135: dữ liệu trong kho (id ghi chú, thư mục, màu, cài đặt) có thể đến từ file sao lưu của người khác. Mọi `${…}` nằm trong
   giá trị thuộc tính HTML của chuỗi template (`attr="…${x}…"`) phải qua esc() (hoặc CSS.escape() trong selector), trừ biểu thức
   chỉ cho ra chữ cố định, true/false hay số. Quét toàn bộ src/: chỗ mới viết thiếu esc() thì đỏ. */
const SRC = path.resolve(import.meta.dirname, '../../src');

/** Biểu thức chỉ cho ra chữ cố định, true/false hay số, dù dữ liệu là gì */
const SAFE: [RegExp, string][] = [
  [/^(esc|CSS\.escape)\(/, 'đã escape'],
  [/^t\(/, 'chuỗi i18n của app, tham số đã esc() ở nơi gọi'],
  // so sánh, không có ?: → true/false
  // (không có || hay &&: `a === b || x` trả x khi so sánh sai)
  [/^(?!.*(\|\||&&|`))[^?]*(===|!==|<=|>=)[^?]*$/, 'so sánh: true/false'],
  // điều kiện ? 'chữ' : 'chữ' (có thể nối nhiều tầng), nhánh là chữ cố định hay số
  [/^(?!.*`)[^?]+\?\s*('[^'"`$]*'|-?\d+)\s*:\s*(('[^'"`$]*'|-?\d+)|[^?]+\?\s*('[^'"`$]*'|-?\d+)\s*:\s*('[^'"`$]*'|-?\d+))$/, 'nhánh là chữ cố định hay số'],
  [/^[A-Z][A-Z0-9_]*$/, 'hằng số của app'],
  [/^[\w.]+\.toFixed\(\d\)$/, 'số'],
  [/^\w+ [+/] \d+$/, 'số'],
  [/^\(\w+ \/ \d+\)\.toFixed\(\d\)$/, 'số'],
];
/** Ngoại lệ còn lại, đúng nguyên văn `<file>|<thuộc tính>|<biểu thức>`, mỗi dòng một lý do */
const ALLOW: Record<string, string> = {
  'ai/versions.ts|title|label(vs.find(v => v.id === cur) || vs[0], Math.max(0, vs.findIndex(v => v.id === cur)))': 'label() trả t() với tham số đã esc(); esc lần nữa sẽ hiện &amp;',
  'screens/ai.ts|placeholder|prof.hasKey ? t(\'aiScreen.key.saved\', { mask: esc(keyMask(aiCfg().profiles, p.id)) }) : t(\'aiScreen.key.paste\', { provider: esc(p.name) })': 'hai nhánh là t() với tham số đã esc()',
  'screens/ai.ts|aria-label|aiKeyVisible[slot] ? t(\'aiScreen.key.hide\') : t(\'aiScreen.key.show\')': 'hai nhánh là t() không tham số',
  'shell/index.ts|aria-label|dark ? t(\'shell.theme.toLight\') : t(\'shell.theme.toDark\')': 'hai nhánh là t() không tham số',
  'shell/index.ts|aria-label|rec.paused ? t(\'shell.recbar.resume\') : t(\'shell.recbar.pause\')': 'hai nhánh là t() không tham số',
  'screens/editor.ts|aria-label|rec.paused ? t(\'shell.recbar.resume\') : t(\'shell.recbar.pause\')': 'hai nhánh là t() không tham số (thanh ghi âm #187)',
  'screens/folders.ts|aria-label|id ? t(\'folders.renameLabel\') : t(\'folders.newLabel\')': 'hai nhánh là t() không tham số',
  'screens/editor.ts|title|canEnhance ? t(\'editor.enhance.title\', { keys: MOD_LABEL }) : t(\'editor.enhance.needContent\')': 'các nhánh là t(), tham số là hằng số',
};

function files(d: string, out: string[] = []) {
  for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) files(p, out); else if (p.endsWith('.ts')) out.push(p); }
  return out;
}
/** Mọi `${…}` (cân ngoặc nhọn) trong chuỗi s */
function interps(s: string) {
  const out: { start: number; expr: string }[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '$' || s[i + 1] !== '{') continue;
    let d = 1; let j = i + 2;
    while (j < s.length && d) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
    out.push({ start: i, expr: s.slice(i + 2, j - 1).trim() });
  }
  return out;
}
/** `${…}` nằm trong giá trị thuộc tính (sau `attr="` trên cùng dòng, chưa đóng ngoặc kép) mà không an toàn */
export function unescapedAttrs(file: string, s: string) {
  const bad: string[] = [];
  for (const x of interps(s)) {
    const before = s.slice(s.lastIndexOf('\n', x.start) + 1, x.start);
    const m = before.match(/([\w:-]+)="[^"]*$/);
    if (!m) continue;
    if (SAFE.some(([re]) => re.test(x.expr))) continue;
    const key = `${file}|${m[1]}|${x.expr}`;
    if (key in ALLOW) continue;
    bad.push(key);
  }
  return bad;
}

describe('#135 thuộc tính HTML chèn dữ liệu đều qua esc()', () => {
  it('quét src/: không còn ${…} chưa escape trong giá trị thuộc tính', () => {
    const bad = files(SRC).flatMap(f => unescapedAttrs(path.relative(SRC, f).split(path.sep).join('/'), readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
  it('ngoại lệ trong ALLOW vẫn còn trong mã (bỏ dòng thừa khi mã đổi)', () => {
    const all = files(SRC).map(f => [path.relative(SRC, f).split(path.sep).join('/'), readFileSync(f, 'utf8')] as const);
    for (const key of Object.keys(ALLOW)) {
      const [file, , expr] = key.split('|');
      const src = all.find(([p]) => p === file);
      expect(src && src[1].includes(expr), key).toBeTruthy();
    }
  });
  /* Đột biến của bộ quét: mỗi cách viết thiếu esc() đều bị bắt */
  const cases: [string, string][] = [
    ['id ghi chú', 'x = `<a data-note="${n.id}">`;'],
    ['biến trần', 'x = `<button data-value="${id}">`;'],
    ['phần tử mảng', 'x = `<label for="spk-${x[0]}">`;'],
    ['màu trong style', 'x = `<span class="dot" style="background:${color}"></span>`;'],
    ['màu qua điều kiện', 'x = `<span style="background:${f ? f.color : \'#EAE5F1\'}">`;'],
    ['href', 'x = `<a href="#/note/${n.id}">`;'],
    ['xuống dòng giữa thuộc tính', 'x = `<a\n  data-folder="${f.id}">`;'],
    ['gọi hàm khác esc', 'x = `<a data-id="${String(v.id)}">`;'],
    ['chuỗi lồng', 'x = `<a data-id="${`a${v.id}`}">`;'],
    ['so sánh nối ||', 'x = `<a data-id="${a === b || v.id}">`;'],
    ['điều kiện ? chữ : dữ liệu', 'x = `<a class="${on ? \'is-on\' : v.id}">`;'],
  ];
  for (const [name, code] of cases) it(`bắt: ${name}`, () => { expect(unescapedAttrs('x.ts', code).length).toBeGreaterThan(0); });
  const ok: [string, string][] = [
    ['esc', 'x = `<a data-note="${esc(n.id)}">`;'],
    ['CSS.escape', 'x = $(`[data-note="${CSS.escape(n.id)}"]`);'],
    ['so sánh', 'x = `<b aria-pressed="${ui.notesFilter === id}">`;'],
    ['nhánh chữ cố định', 'x = `<b class="chip ${a.done ? \'is-done\' : \'\'}">`;'],
    ['điều kiện có chữ, nhánh số', 'x = `<b tabindex="${tab === \'mine\' ? 0 : -1}">`;'],
    ['ngoài thuộc tính', 'x = `<span>${esc(name)}</span>`;'],
  ];
  for (const [name, code] of ok) it(`cho qua: ${name}`, () => { expect(unescapedAttrs('x.ts', code)).toEqual([]); });
});
