import { foldVi, hasDiacritics } from '../core/fold';
import { personKey } from '../data/people';

/* ---------- Tên người trong chữ do model trả (#349) ----------
   Người làm ngoài danh sách người dự là chữ tự do: "Mr. Carlos Vega", "Anh Minh bên Acme", "Carlos Vega and Dana Cole", "khách hàng".
   Ẩn tên cần tìm người đó trong câu chữ. Mọi so sánh đi theo từng từ:
   1. Cắt chuỗi thành các đoạn ở dấu câu và từ nối, bỏ xưng hô và nhãn chung ở đầu đoạn.
   2. Mỗi cụm từ 2 từ trở lên trong đoạn là một cách gọi. Một từ chỉ tính khi đoạn chỉ còn một tên.
   3. Quét câu chữ từ trái sang phải, thử cụm dài trước; cụm dài không phải thì thử cụm ngắn hơn ở cùng chỗ. */

/** Từ đứng trước tên */
const TITLES = new Set('anh chị ông bà cô chú bác em thầy bạn sếp mr mrs ms miss mx dr prof sir madam bs ths ts gs pgs ks'.split(' '));
/** Từ hay gặp trong nhãn chung ("Marketing", "Khách Hàng", "Sales Team"): tự nó không phải tên người */
const LABELS = new Set(('khách hàng cả nhóm đội team phòng ban bộ phận công ty đối tác mọi người tất toàn ai đó bên phía họ chúng ta quản lý giám đốc trưởng phó kế toán nhân sự kỹ thuật kinh doanh thiết dự án ' +
  'everyone everybody someone anyone all the a an our we they client clients customer customers partner partners vendor vendors supplier staff group department company office board management manager director lead owner admin user users host speaker project ' +
  'sales marketing finance legal hr it qa pm po ba ceo cto cfo coo ops operations design product engineering dev developer developers support security data accounting procurement logistics research tbd').split(' '));
/** Từ viết thường ở giữa một tên: "Ludwig van Dyke" */
const PARTICLES = new Set('van von der den ter ten de da do dos das del della di du la le el al bin ibn y'.split(' '));
/** Sau từ này là một người khác */
const JOINS = new Set('and or with và hoặc với cùng'.split(' '));
/** Sau tên, từ này mở đầu nơi làm: "Minh bên Acme" */
const PLACES = new Set('from of at in for bên từ của ở tại thuộc phòng'.split(' '));

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’](?!s(?![\p{L}\p{M}\p{N}]))[\p{L}\p{M}]+)*/giu;
interface Word { text: string; at: number }
const wordsOf = (s: string): Word[] => [...s.matchAll(WORD)].map(m => ({ text: m[0], at: m.index }));
const isCap = (w: string) => /^\p{Lu}/u.test(w);
const isPrefix = (w: string) => TITLES.has(w.toLowerCase()) || LABELS.has(w.toLowerCase());
/** Từ của một tên có được tìm riêng trong tiêu đề không: "Anh" của "Phạm Lan Anh" thì không, nó cũng là xưng hô */
export const nameWord = (w: string) => isCap(w) && !isPrefix(w);

/** Các đoạn của chuỗi, mỗi đoạn là một dãy từ liền nhau, đã bỏ nơi làm */
function segments(raw: string): string[][] {
  const s = raw.normalize('NFC'); const out: string[][] = []; let seg: string[] = []; let end = 0; let skip = false;
  const close = () => { if (seg.length) out.push(seg); seg = []; };
  for (const w of wordsOf(s)) {
    if (end && !/^(?:[^\S\n]+|-|\.\s*)$/.test(s.slice(end, w.at))) { close(); skip = false; }
    end = w.at + w.text.length;
    if (JOINS.has(w.text)) { close(); skip = false; } else if (PLACES.has(w.text)) { skip = skip || seg.some(x => !isPrefix(x)); close(); } else if (!skip) seg.push(w.text);
  }
  close(); return out;
}

/** Tên đầy đủ (main) của từng người trong chuỗi, và mọi cụm từ gọi người đó. Nhãn chung thì không có. */
export function ownerNames(raw: string): { main: string; calls: string[][] }[] {
  return segments(raw).flatMap(seg => {
    let from = 0; while (from < seg.length && isPrefix(seg[from]!)) from++;
    const titled = from > 0 && TITLES.has(seg[from - 1]!.toLowerCase()); const all = seg.slice(from);
    // Chữ sau tên viết thường ("Minh phụ trách") hay là nhãn ("Minh team") không thuộc tên; cả chuỗi viết thường thì giữ
    const caps = all.some(isCap); let to = all.length;
    while (to > 1 && (LABELS.has(all[to - 1]!.toLowerCase()) && !isCap(all[to - 1]!) || caps && !isCap(all[to - 1]!))) to--;
    const words = all.slice(0, to); if (!words.length) return [];
    if (words.length === 1) return words[0]!.length > 1 && (caps || titled) ? [{ main: words[0]!, calls: [words] }] : [];
    const calls: string[][] = [];
    for (let i = 0; i < words.length; i++) for (let j = i + 2; j <= words.length; j++) {
      const c = words.slice(i, j); if (!isPrefix(c[0]!) && !PARTICLES.has(c[0]!) && !PARTICLES.has(c[c.length - 1]!)) calls.push(c);
    }
    return calls.length ? [{ main: words.join(' '), calls }] : [];
  });
}

/** Hàm thay mọi cách gọi trong câu chữ bằng tên thay thế. "Thuý" là "Thúy"; tên nhiều từ viết không dấu vẫn khớp; khác dấu là người khác. */
export function nameReplacer(list: { calls: string[][]; person: string }[]): (s: string) => string {
  const byFold = new Map<string, { words: string[]; person: string }[]>(); let longest = 0;
  for (const { calls, person } of list) for (const words of calls) {
    const k = foldVi(words.join(' ')); byFold.set(k, [...(byFold.get(k) || []), { words, person }]); longest = Math.max(longest, words.length);
  }
  if (!longest) return s => s;
  const named = (ws: string[]) => ws.every(w => isCap(w) || PARTICLES.has(w));
  const find = (ws: string[]) => {
    const hits = byFold.get(foldVi(ws.join(' '))); if (!hits) return undefined; const text = ws.join(' ');
    const same = hits.find(h => personKey(h.words.join(' ')) === personKey(text) && (named(ws) || (ws.length > 1 && named(h.words))));
    // Một từ không dấu ("Hai bên") không đủ để là "Hải"; chữ thường không dấu cũng vậy
    return same || (ws.length > 1 && named(ws) ? hits.find(h => !hasDiacritics(text) || !hasDiacritics(h.words.join(' '))) : undefined);
  };
  return raw => {
    const s = raw.normalize('NFC'); const ws = wordsOf(s); let out = ''; let end = 0; let hit = false;
    for (let i = 0; i < ws.length; i++) {
      let run = 1; while (run < longest && i + run < ws.length && /^(?:\s+|-|\.\s*)$/.test(s.slice(ws[i + run - 1]!.at + ws[i + run - 1]!.text.length, ws[i + run]!.at))) run++;
      for (; run > 0; run--) {
        const got = find(ws.slice(i, i + run).map(w => w.text)); if (!got) continue;
        out += s.slice(end, ws[i]!.at) + got.person; i += run - 1; end = ws[i]!.at + ws[i]!.text.length; hit = true; break;
      }
    }
    return hit ? out + s.slice(end) : raw;
  };
}
