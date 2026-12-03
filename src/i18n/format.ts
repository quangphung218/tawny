/* Định dạng một chuỗi từ điển: nội suy {name} và số nhiều kiểu ICU tối thiểu.
   {count, plural, =0 {...} one {...} other {...}}: chọn nhánh theo Intl.PluralRules của locale, `#` trong nhánh là số đã định dạng.
   Không hỗ trợ dấu nháy kiểu ICU: chữ tiếng Anh có dấu ' (don't) giữ nguyên. Một cặp {…} không đúng cú pháp trên
   (ví dụ khối JSON trong prompt) được giữ nguyên văn. Tham số không có trong params thì giữ nguyên {name} để dễ thấy khi thiếu.
   Không escape tham số: chỗ gọi dựng HTML tự bọc esc() (xem src/i18n/index.ts). */

export type Params = Record<string, string | number>;

const ARG = /^\s*([A-Za-z_][\w]*)\s*$/;
const PLURAL = /^\s*([A-Za-z_][\w]*)\s*,\s*plural\s*,([\s\S]*)$/;

/** Vị trí dấu } khớp với dấu { ở vị trí start, -1 nếu thiếu */
function closing(s: string, start: number): number {
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/** Tách các nhánh `sel {text}` của plural; null nếu sai cú pháp */
function branches(body: string): Map<string, string> | null {
  const out = new Map<string, string>(); let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i++;
    if (i >= body.length) break;
    const m = /^(=\d+|zero|one|two|few|many|other)\s*\{/.exec(body.slice(i));
    if (!m) return null;
    const open = i + m[0].length - 1; const end = closing(body, open);
    if (end < 0) return null;
    out.set(m[1], body.slice(open + 1, end)); i = end + 1;
  }
  return out.has('other') ? out : null;
}

export function formatMessage(msg: string, params: Params | undefined, locale: string): string {
  if (msg.indexOf('{') < 0) return msg;
  let out = ''; let i = 0;
  while (i < msg.length) {
    const open = msg.indexOf('{', i);
    if (open < 0) { out += msg.slice(i); break; }
    out += msg.slice(i, open);
    const end = closing(msg, open);
    if (end < 0) { out += msg.slice(open); break; }
    const inner = msg.slice(open + 1, end);
    out += expand(inner, params, locale) ?? msg.slice(open, end + 1);
    i = end + 1;
  }
  return out;
}

function expand(inner: string, params: Params | undefined, locale: string): string | null {
  const a = ARG.exec(inner);
  if (a) return params && a[1] in params ? String(params[a[1]]) : null;
  const p = PLURAL.exec(inner);
  if (!p) return null;
  const opts = branches(p[2]);
  if (!opts) return null;
  const raw = params?.[p[1]];
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (raw === undefined || !Number.isFinite(n)) return null;
  const branch = opts.get('=' + n) ?? opts.get(pluralRules(locale).select(n)) ?? opts.get('other')!;
  const num = numberFmt(locale).format(n);
  return formatMessage(branch.replace(/#/g, num), params, locale);
}

const plurals = new Map<string, Intl.PluralRules>();
const numbers = new Map<string, Intl.NumberFormat>();
function pluralRules(l: string) { let r = plurals.get(l); if (!r) { r = new Intl.PluralRules(l); plurals.set(l, r); } return r; }
function numberFmt(l: string) { let f = numbers.get(l); if (!f) { f = new Intl.NumberFormat(l); numbers.set(l, f); } return f; }
