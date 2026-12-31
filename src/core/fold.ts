/* ---------- Đưa chữ về một dạng để so (#74, #396) ----------
   Mọi chỗ tìm (ô tìm ở Ghi chú, ⌘K, thanh Tìm của lời thoại, Hỏi Tawny, gợi ý nhãn) và ẩn tên dùng chung các hàm này.
   Tìm: chữ của ghi chú qua matchText, từ khoá thành mọi cách viết của nó (spellings). Không dời dấu thanh trong chữ của ghi chú: "hoạt" mà
   thành "họat" thì "họ" sẽ khớp nửa chữ, và Thay tất cả sửa nhầm.
   Trang chia sẻ chạy ngoài app nên có bản riêng trong SCRIPT (export/share-page.ts); tests/unit/fold-search.test.ts giữ hai bản cho cùng kết quả. */

/** "O’Brien" và "O'Brien" là một: macOS, Word, Google Docs tự đổi dấu nháy thẳng thành dấu nháy cong */
export const straight = (s: string) => s.replace(/[\u2018\u2019\u02BC]/g, "'");

/** "Phỏng vấn" → "phong van", "Đồng bộ" → "dong bo". Viết thường, tách dấu (NFD), bỏ mọi dấu kết hợp (\p{M}), đ → d.
    Chuỗi vào dạng NFC hay NFD đều ra cùng kết quả. */
export function foldVi(s: string): string {
  return String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

/** Từ khoá có dấu (kể cả đ/Đ) thì tìm đúng dấu; không dấu thì tìm theo chữ đã gấp. */
export function hasDiacritics(s: string): boolean {
  return /[\p{M}đĐ]/u.test(String(s).normalize('NFD'));
}
/** Chữ để tìm trong đó. folded: từ khoá không có dấu. */
export const matchText = (s: string, folded: boolean) => (folded ? foldVi(straight(String(s))) : straight(String(s).normalize('NFC')).toLowerCase());

/** oa, oe, uy có dấu thanh: "hoà" và "hòa", "thuỳ" và "thùy" là một chữ, khác nhau do bộ gõ */
const PAIR = /[oòóỏõọ][aeàáảãạèéẻẽẹ]|[uùúủũụ][yỳýỷỹỵ]/g;
const TONE = /[\u0300\u0301\u0303\u0309\u0323]/;
/** Hai cách viết của một cặp nguyên âm; không có dấu thanh, hay mỗi nguyên âm một dấu, thì chỉ có một */
function pairForms(pair: string): string[] {
  const m = /^(.)([\u0300-\u0323]?)(.)([\u0300-\u0323]?)$/.exec(pair.normalize('NFD')); const tone = m && (m[2] || m[4]);
  return !m || !tone || (m[2] && m[4]) || !TONE.test(tone) ? [pair] : [`${m[1]}${tone}${m[3]}`, `${m[1]}${m[3]}${tone}`].map(x => x.normalize('NFC'));
}
/** Quá số cặp này trong một cụm thì các cặp sau chỉ tìm đúng cách đã gõ (2 cách mỗi cặp) */
const PAIRS_MAX = 5;
const spelled = new Map<string, string[]>();
/** Mọi cách viết của một từ khoá đã qua matchText: "thùy trang" → "thùy trang", "thuỳ trang". Các cách dài bằng nhau. */
export function spellings(term: string): string[] {
  let out = spelled.get(term); if (out) return out;
  out = ['']; let at = 0; let pairs = 0;
  for (const m of term.matchAll(PAIR)) {
    const forms = pairForms(m[0]); if (forms.length < 2 || ++pairs > PAIRS_MAX) continue;
    const before = term.slice(at, m.index); out = out.flatMap(x => forms.map(f => x + before + f)); at = m.index + m[0].length;
  }
  out = out.map(x => x + term.slice(at));
  if (spelled.size > 500) spelled.clear(); spelled.set(term, out); return out;
}
/** Chữ đã qua matchText có từ khoá không, theo bất kỳ cách viết nào */
export const hasTerm = (hay: string, term: string) => spellings(term).some(x => hay.includes(x));
/** Hai chữ là một: "Thuỳ" là "Thùy", khác "Thúy". Dùng để so cả chữ, không dùng để tìm bên trong chữ khác. */
export const sameText = (s: string) => matchText(s, false).replace(PAIR, p => pairForms(p)[0]!);
