import { foldVi, hasDiacritics } from '../core/fold';
import { personKey } from '../data/people';

/* ---------- Tên người trong chữ do model trả (#349) ----------
   Người làm ngoài danh sách người dự là chữ tự do: "Mr. Carlos Vega", "Anh Minh bên Acme", "Carlos Vega and Dana Cole", "khách hàng".
   Ẩn tên cần tìm người đó trong câu chữ. Mọi so sánh đi theo từng từ:
   1. Cắt chuỗi thành các đoạn ở dấu câu và từ nối, bỏ xưng hô và nhãn chung ở đầu đoạn.
   2. Mỗi cụm từ 2 từ trở lên trong đoạn là một cách gọi. Một từ chỉ tính khi đoạn chỉ còn một tên.
   3. Cụm chỉ là một phần của tên không được thay khi đứng cạnh từ viết hoa khác: "Nguyễn Văn Nam" không phải "Nguyễn Văn Minh".
   4. Quét câu chữ từ trái sang phải, thử cụm dài trước; cụm dài không phải thì thử cụm ngắn hơn ở cùng chỗ. */

/** Từ đứng trước tên. Anh Minh và Chị Minh là hai người, nên giữ cả nam hay nữ khi biết */
const MALE = 'anh ông chú mr sir'.split(' '); const FEMALE = 'chị bà cô mrs ms miss madam'.split(' ');
const TITLES = new Set([...MALE, ...FEMALE, ...'bác em thầy bạn sếp mx dr prof bs ths ts gs pgs ks'.split(' ')]);
/** Tên bộ phận đứng sau các từ này: "Đội Vận hành" không phải người tên Vận */
const GROUPS = ['nhóm', 'đội', 'phòng', 'ban', 'bộ phận'];
/** Nhãn chung ("Marketing", "Khách Hàng", "Sales Team"), không phải tên người. Nhãn tiếng Việt ghi cả cụm: "nhân", "toàn", "công" đứng riêng là tên người */
const LABELS = new Set([...GROUPS, ...'khách hàng,khách,cả nhóm,cả,công ty,đối tác,mọi người,tất cả,toàn bộ,ai đó,bên,phía,họ,chúng ta,quản lý,giám đốc,trưởng,trưởng phòng,trưởng nhóm,phó,phó phòng,kế toán,nhân sự,kỹ thuật,kinh doanh,thiết kế,dự án,kiểm thử'.split(','),
  ...('team everyone everybody someone anyone all the a an our we they client clients customer customers partner partners vendor vendors supplier staff group department company office board management manager director lead owner admin user users host speaker project ' +
  'backend frontend mobile web app sales marketing finance legal hr it qa pm po ba ceo cto cfo coo ops operations design product engineering dev developer developers support security data accounting procurement logistics research tbd').split(' ')]);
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
const isTitle = (w: string) => TITLES.has(w.toLowerCase());
/** Số từ của nhãn chung bắt đầu ở vị trí i, 0 là không phải nhãn */
const labelAt = (ws: string[], i: number) => (i + 1 < ws.length && LABELS.has(`${ws[i]} ${ws[i + 1]}`.toLowerCase()) ? 2 : LABELS.has(ws[i]!.toLowerCase()) ? 1 : 0);
/** Từ của một tên có được tìm riêng trong tiêu đề không: "Anh" của "Phạm Lan Anh" thì không, nó cũng là xưng hô */
export const nameWord = (w: string) => isCap(w) && !isTitle(w) && !LABELS.has(w.toLowerCase());
/** Vị trí từ đầu tiên sau xưng hô và nhãn chung; title: xưng hô ngay trước đó; group: đoạn mở đầu bằng "nhóm", "phòng"… */
function lead(seg: string[]) {
  let at = 0; let title = ''; let group = false;
  while (at < seg.length) {
    const n = labelAt(seg, at); if (!n && !isTitle(seg[at]!)) break;
    title = n ? '' : seg[at]!.toLowerCase(); group = n > 0 && GROUPS.includes(seg.slice(at, at + n).join(' ').toLowerCase()); at += n || 1;
  }
  return { at, title, group };
}

/** Các đoạn của chuỗi, mỗi đoạn là một dãy từ liền nhau, đã bỏ nơi làm */
function segments(raw: string): string[][] {
  const s = raw.normalize('NFC'); const out: string[][] = []; let seg: string[] = []; let end = 0; let skip = false;
  const close = () => { if (seg.length) out.push(seg); seg = []; };
  for (const w of wordsOf(s)) {
    if (end && !/^(?:[^\S\n]+|-|\.\s*)$/.test(s.slice(end, w.at))) { close(); skip = false; }
    end = w.at + w.text.length;
    if (JOINS.has(w.text)) { close(); skip = false; } else if (PLACES.has(w.text)) { skip = skip || lead(seg).at < seg.length; close(); } else if (!skip) seg.push(w.text);
  }
  close(); return out;
}

export interface Call { words: string[]; /** cả tên, không phải một phần */ full: boolean }
/** Tên đầy đủ (main) của từng người trong chuỗi, và mọi cụm từ gọi người đó. Nhãn chung thì không có. */
export function ownerNames(raw: string): { main: string; title: string; calls: Call[] }[] {
  return segments(raw).flatMap(seg => {
    const { at, title, group } = lead(seg); const all = seg.slice(at);
    // Chữ sau tên viết thường ("Minh phụ trách") hay là nhãn ("Minh team") không thuộc tên; cả chuỗi viết thường thì giữ
    const caps = all.some(isCap); let to = all.length;
    while (to > 1 && (caps ? !isCap(all[to - 1]!) : labelAt(all, to - 1))) to--;
    // "Đội Vận hành", "đội triển khai": tên của nhóm, không phải tên người
    if (group && (!caps || to < all.length)) return [];
    const words = all.slice(0, to); if (!words.length) return [];
    if (words.length === 1) return words[0]!.length > 1 && (caps || title) ? [{ main: words[0]!, title, calls: [{ words, full: true }] }] : [];
    const calls: Call[] = [];
    for (let i = 0; i < words.length; i++) for (let j = i + 2; j <= words.length; j++) {
      const c = words.slice(i, j); if (!isTitle(c[0]!) && !PARTICLES.has(c[0]!) && !PARTICLES.has(c[c.length - 1]!)) calls.push({ words: c, full: c.length === words.length });
    }
    return calls.length ? [{ main: words.join(' '), title, calls }] : [];
  });
}
/** Người duy nhất trong chuỗi, không kể phần trong ngoặc: "Mr. Carlos Vega (Acme)" → "Carlos Vega"; nhiều người hay nhãn chung thì null */
export function soleName(raw: string): { main: string; sex: string } | null {
  const l = ownerNames(raw.replace(/\([^)]*\)/g, '')); if (l.length !== 1) return null;
  const { main, title } = l[0]!; return { main, sex: MALE.includes(title) ? 'm' : FEMALE.includes(title) ? 'f' : '' };
}

/** Hàm thay mọi cách gọi trong câu chữ bằng tên thay thế. "Thuý" là "Thúy"; tên nhiều từ viết không dấu vẫn khớp; khác dấu là người khác. */
export function nameReplacer(list: { calls: Call[]; person: string }[]): (s: string) => string {
  const byFold = new Map<string, (Call & { text: string; person: string })[]>(); const starts = new Set<string>(); let longest = 0;
  for (const { calls, person } of list) for (const c of calls) {
    const text = c.words.join(' '); const k = foldVi(text); byFold.set(k, [...(byFold.get(k) || []), { ...c, text, person }]);
    starts.add(foldVi(c.words[0]!)); longest = Math.max(longest, c.words.length);
  }
  if (!longest) return s => s;
  const named = (ws: string[]) => ws.every(w => isCap(w) || PARTICLES.has(w));
  const find = (ws: string[], beside: boolean) => {
    const text = ws.join(' '); const cap = named(ws); const many = ws.length > 1;
    const hits = byFold.get(foldVi(text))?.filter(h => h.full || (cap && !beside)); if (!hits?.length) return undefined;
    // Chữ thường chỉ tính khi model viết hoa tên. Một từ không dấu ("Hai bên") không đủ để là "Hải"; chữ thường có dấu ("thanh toán") không phải "Thanh Toan"
    return hits.find(h => personKey(h.text) === personKey(text) && (cap || (many && named(h.words))))
      || (many ? hits.find(h => (cap || named(h.words)) && (!hasDiacritics(text) || (cap && !hasDiacritics(h.text)))) : undefined);
  };
  return raw => {
    const s = raw.normalize('NFC'); const ws = wordsOf(s); let out = ''; let end = 0;
    const gap = (i: number) => s.slice(ws[i]!.at + ws[i]!.text.length, ws[i + 1]!.at);
    const near = (i: number) => /^\s+$/.test(gap(i));
    // Từ viết hoa đứng cạnh thuộc một tên khác, trừ từ đầu câu ("Gặp Văn Minh")
    const capBefore = (i: number) => i > 1 && isCap(ws[i - 1]!.text) && near(i - 1) && near(i - 2);
    const capAfter = (i: number) => i + 1 < ws.length && isCap(ws[i + 1]!.text) && near(i);
    for (let i = 0; i < ws.length; i++) {
      if (!starts.has(foldVi(ws[i]!.text))) continue;
      let run = 1; while (run < longest && i + run < ws.length && /^(?:\s+|-|\.\s*)$/.test(gap(i + run - 1))) run++;
      for (; run > 0; run--) {
        const last = i + run - 1; const got = find(ws.slice(i, last + 1).map(w => w.text), capBefore(i) || capAfter(last)); if (!got) continue;
        out += s.slice(end, ws[i]!.at) + got.person; i = last; end = ws[i]!.at + ws[i]!.text.length; break;
      }
    }
    return end ? out + s.slice(end) : raw;
  };
}
