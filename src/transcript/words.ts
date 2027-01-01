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

/* ---------- Số trong quyết định mà câu gốc không có (#394) ----------
   Chỉ so chữ: app không biết số nào đúng. Chỉ xét số viết bằng chữ số. Ngày "24/02" và giờ "15:30" là một số, mọi phần đều phải có trong câu. */
const FIGURE = /(\d{1,2})(?::|\s?(?:h|giờ)\s?)(\d{2})(?!\d)|(\d{1,2})(?=\s?(?:h|giờ)(?!\p{L}))|\d+(?:[.,/-]\d+)*/giu;
/** Các số nghe được trong câu: thêm "hai tư" là 24, cách nói tắt mà wordsOf đọc thành 2 và 4 */
type Heard = (v: number, /** Phần của một ngày: "March" cũng là tháng 3 */ month?: boolean) => boolean;
function heardIn(said: string): Heard {
  const words = wordsOf(said); const named = (w: Word) => MONTHS.includes(w.keys[0]!); const heard = new Set(words.filter(w => !named(w)).flatMap(w => w.keys)); const months = new Set(words.filter(named).map(w => w.keys[1]!)); const unit = (w?: Word) => { const k = w && !w.digits ? w.keys[w.keys.length - 1]! : ''; return /^[1-9]$/.test(k) ? +k : 0; };
  words.forEach((w, i) => { const [a, b] = [unit(w), unit(words[i + 1])]; if (a && b) heard.add(String(a * 10 + b)); });
  const half = /rưỡi|half/iu.test(said);
  return (v, month = false) => heard.has(String(v)) || (month && months.has(String(v))) || (!Number.isInteger(v) && heard.has(String(Math.floor(v))) && ((v % 1 === 0.5 && half) || heard.has(String(v).split('.')[1]!)));
}
function timeHeard(h: number, m: number, has: Heard, said: string): boolean {
  const hour = (x: number) => has(x) || has((x + 12) % 24) || (x % 12 === 0 && has(12));
  return (hour(h) && (!m || has(m) || (m === 30 && /rưỡi|half/iu.test(said)) || (m === 15 && /quarter/i.test(said)))) || (m > 30 && /kém|\bto\b/iu.test(said) && hour(h + 1) && (has(60 - m) || (m === 45 && /quarter/i.test(said))));
}
function numberHeard(s: string, has: Heard): boolean {
  // Ngày và khoảng: năm của ngày thường không được nói ra
  if (/[/-]/.test(s)) { const all = s.split(/[/-]/); const parts = all.length === 3 ? all.filter((p, i) => !(p.length === 4 || (i === 2 && all[0]!.length < 4))) : all; return parts.every(p => numberHeard(p, v => has(v, true))); }
  if (/^\d{1,2}\.\d{1,2}\.(\d{2}|\d{4})$/.test(s)) return s.split('.').slice(0, 2).every(p => has(+p, true));
  const thousands = /^\d{1,3}([.,]\d{3})+$/.test(s); const v = thousands ? +s.replace(/\D/g, '') : +s.replace(',', '.'); if (!Number.isFinite(v)) return s.split(/[.,]/).every(p => has(+p));
  if ([1, 1e3, 1e6, 1e9].some(k => v / k >= 1 && has(v / k)) || has(v)) return true;
  // "1.200.000" nói là "một triệu hai trăm"; "2027" nói là "hai nghìn không trăm hai mươi bảy"
  if (thousands) return s.split(/[.,]/).filter(g => +g).every(g => has(+g)); return /^(19|20)\d\d$/.test(s) && v % 100 > 0 && has(v % 100);
}
/** Vị trí các số trong `text` mà câu `said` không có */
export function unheard(text: string, said: string): { from: number; to: number; text: string }[] {
  const has = heardIn(said); const out: { from: number; to: number; text: string }[] = [];
  for (const m of text.matchAll(FIGURE)) {
    const [s, h, min, only] = m; const ok = h !== undefined ? timeHeard(+h, +min!, has, said) : only !== undefined ? timeHeard(+only, 0, has, said) : numberHeard(s, has);
    if (!ok) out.push({ from: m.index, to: m.index + s.length, text: s });
  }
  return out;
}
