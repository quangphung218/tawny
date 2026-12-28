/* Chữ Nhật viết liền, không có dấu cách giữa các từ: chỗ nào tách chữ theo dấu cách thì đi qua đây (#287). */
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー';
const ONE = new RegExp(`[${CJK}]`, 'u');
/** Kể cả dấu câu toàn bề ngang: "。", "、", "「" */
const EDGE = new RegExp(`[${CJK}\\u3000-\\u303f\\uff00-\\uffef]`, 'u');
const PART = new RegExp(`[${CJK}][^\\p{L}\\p{N}\\s]*|[^\\s${CJK}]+`, 'gu');
export const hasCjk = (s: string) => ONE.test(s);
/** Chỗ nối giữa a và b là chữ Nhật: hai bên không cách nhau bằng dấu cách */
export const cjkEdge = (a: string, b: string) => EDGE.test(a.slice(-1)) || EDGE.test(b.slice(0, 1));
/** Nối hai phần: cạnh chữ Nhật thì viết liền, chữ khác cách nhau một dấu cách */
export function joinText(a: string, b: string): string { const x = a.trim(), y = b.trim(); return !x || !y ? x + y : cjkEdge(x, y) ? x + y : `${x} ${y}`; }
/** Các chữ của câu: từ cách nhau bằng dấu cách, riêng chữ Nhật thì từng chữ một (dấu câu đi cùng chữ trước nó) */
export const splitWords = (s: string): string[] => s.match(PART) || [];
/** Đếm chữ theo nghĩa "câu có đủ dài không": một từ tiếng Nhật dài khoảng hai chữ */
export const wordCount = (s: string) => splitWords(s).reduce((k, w) => k + (hasCjk(w) ? 0.5 : 1), 0);
