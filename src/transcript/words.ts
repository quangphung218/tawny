import { sameText } from '../core/fold';
import { NUMBERS } from './figures';

/* ---------- Từ và số trong một câu, để so quyết định với lời thoại (#394) ----------
   "hai mươi bốn", "24", "24th" và "twenty-four" là một số; "tháng hai", "tháng 2", "02" và "February" cũng vậy. */

export interface Word {
  /** Các cách viết được coi là một: "bảy" có ["bảy", "7"]. Hai từ là một khi có chung một cách */
  keys: string[];
  /** Chắc chắn là số. "năm", "tư", "không", "một", "ba", "one" có nghĩa khác nên không chắc */
  num: boolean;
  /** Viết bằng chữ số */
  digits: boolean;
  /** Vị trí trong chuỗi vào */
  from: number; to: number;
}

/** Chữ số tiếng Việt ghép được với "mươi", "mười", "trăm"; giá trị lấy ở figures.ts */
const VI_UNITS = new Set(['không', 'một', 'mốt', 'hai', 'ba', 'bốn', 'tư', 'năm', 'lăm', 'sáu', 'bảy', 'tám', 'chín']);
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30 };
/** Số tiếng Anh viết bằng chữ, cả số thứ tự; -1 là không phải số */
const enNumber = (w: string) => (Object.hasOwn(ORDINALS, w) ? ORDINALS[w]! : Object.hasOwn(NUMBERS, w) ? +NUMBERS[w]! : -1);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** Từ có nghĩa khác ngoài số */
const VAGUE = new Set(['không', 'một', 'mốt', 'ba', 'tư', 'năm', 'chín', 'one', 'first', 'second', 'march', 'mar', 'may']);
const SAME: Record<string, string> = { million: 'triệu', millions: 'triệu', tr: 'triệu', thousand: 'nghìn', ngàn: 'nghìn', k: 'nghìn', billion: 'tỷ', tỉ: 'tỷ', pct: 'percent' };
const ONLY_ENDING = new Set(['th', 'st', 'nd', 'rd']);
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
/** NFC, chữ thường, dấu thanh một kiểu, chữ số toàn khối thành chữ số thường. Giữ nguyên độ dài của chuỗi NFC */
const plain = (s: string) => { const x = sameText(s).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); return x.length === s.length ? x : s.toLowerCase(); };

/** Các giá trị của một số viết bằng chữ số: "02" là 2, "10.000.000" là 10000000 và 10 (triệu) */
function digitKeys(s: string): string[] {
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) { const v = +s.replace(/\D/g, ''); return [String(v), ...(v >= 1e6 ? [String(v / 1e6)] : []), ...(v >= 1000 ? [String(v / 1000)] : [])]; }
  return [String(+s.replace(',', '.'))];
}
const token = /\d+(?:[.,]\d+)*|[\p{L}\p{M}]+/gu;

export function wordsOf(text: string): Word[] {
  const s = plain(text.normalize('NFC')); const raw: { w: string; from: number; to: number }[] = [];
  for (const m of s.matchAll(token)) {
    if (!CJK.test(m[0])) { raw.push({ w: m[0], from: m.index, to: m.index + m[0].length }); continue; }
    // Tiếng Nhật không có dấu cách: từng cặp chữ
    const c = [...m[0]]; for (let i = 0; i < Math.max(1, c.length - 1); i++) raw.push({ w: c.slice(i, i + 2).join(''), from: m.index + i, to: m.index + Math.min(c.length, i + 2) });
  }
  const out: Word[] = []; const at = (i: number) => raw[i]?.w ?? ''; const vi = (i: number) => (VI_UNITS.has(at(i)) ? +NUMBERS[at(i)]! : -1);
  /** Hai chữ đứng cạnh nhau, chỉ cách bằng dấu cách hay gạch nối */
  const near = (i: number) => !!raw[i] && !!raw[i - 1] && /^[\s-]+$/.test(s.slice(raw[i - 1]!.to, raw[i]!.from));
  const add = (i: number, n: number, keys: string[], num = false, digits = false) => { out.push({ keys, num, digits, from: raw[i]!.from, to: raw[i + n - 1]!.to }); return n; };
  /** Số tiếng Việt dưới 100 bắt đầu ở i: [giá trị, số chữ] */
  const under100 = (i: number): [number, number] | null => {
    if (vi(i) > 0 && near(i + 1) && at(i + 1) === 'mươi') { const u = near(i + 2) ? vi(i + 2) : -1; return u > 0 ? [vi(i) * 10 + u, 3] : [vi(i) * 10, 2]; }
    if (at(i) === 'mười') { const u = near(i + 1) ? vi(i + 1) : -1; return u > 0 ? [10 + u, 2] : [10, 1]; }
    return vi(i) >= 0 ? [vi(i), 1] : null;
  };
  for (let i = 0; i < raw.length;) {
    const w = at(i);
    if (/^\d/.test(w)) { i += add(i, 1, digitKeys(w), true, true); continue; }
    if (ONLY_ENDING.has(w) && raw[i - 1] && raw[i - 1]!.to === raw[i]!.from) { i++; continue; } // "24th"
    if (vi(i) > 0 && near(i + 1) && at(i + 1) === 'trăm') {
      const odd = near(i + 2) && /^(linh|lẻ)$/.test(at(i + 2)) ? 1 : 0; const rest = near(i + 2 + odd) ? under100(i + 2 + odd) : null;
      i += add(i, rest ? 2 + odd + rest[1] : 2, [String(vi(i) * 100 + (rest ? rest[0] : 0))], true); continue;
    }
    const small = under100(i); if (small) { const one = small[1] === 1; i += add(i, small[1], one ? [w, String(small[0])] : [String(small[0])], !(one && VAGUE.has(w))); continue; }
    const en = enNumber(w);
    if (en >= 20 && en % 10 === 0) { const u = near(i + 1) ? enNumber(at(i + 1)) : -1; const both = u > 0 && u < 10; i += add(i, both ? 2 : 1, [String(en + (both ? u : 0))], true); continue; }
    if (en >= 0) { i += add(i, 1, [w, String(en)], !VAGUE.has(w)); continue; }
    const month = w.length >= 3 ? MONTHS.findIndex(m => m === w || (w.length <= 4 && m.startsWith(w))) : -1;
    if (month >= 0) { i += add(i, 1, [MONTHS[month]!, String(month + 1)], !VAGUE.has(w)); continue; }
    i += add(i, 1, [Object.hasOwn(SAME, w) ? SAME[w]! : w]);
  }
  return out;
}

/** Từ đệm và từ nối: có mặt ở mọi câu nên không cho biết hai câu nói cùng một chuyện */
const FILLER = new Set(('à ạ ơi ừ ờ vâng dạ nhé nha nhỉ thì là mà và với của cho các những cái này đó kia ấy để có được sẽ đã đang rồi ở trong ngoài khi nếu vì nên cũng rất lại mình em anh chị bạn tôi chúng ta họ như vậy thế cứ hay hoặc một ra vào lên xuống từ đến tới theo về bằng chỉ còn đi làm phải cần xong luôn'
  + ' the a an to of and or in on at for from with by we i you he she they it its is are was be been will would can could should that this these those there our us so do does have has had not just then ok okay yeah yes all as if but about into let s ll re ve t m').split(' '));
export const isFiller = (w: Word) => !w.num && w.keys.some(k => FILLER.has(k));
