import { foldVi, hasDiacritics, sameText, straight } from '../core/fold';
import { allLocales } from '../i18n';
import { cleanName } from './speaker-names';

/** Khoá của một người; cũng là phần sau #/person/ (đã encodeURIComponent). Dấu thanh dời về cuối từng chữ: "Thuý" và "Thúy" là một */
export const personKey = (name: string) => cleanName(name).toLowerCase().normalize('NFD').split(' ')
  .map(w => w.replace(TONE, '') + (w.match(TONE) || []).join('')).join(' ');
const TONE = /[\u0300\u0301\u0303\u0309\u0323]/g;

/* ---------- Tên người trong chữ do model trả (#349) ----------
   Dùng chung cho gán người làm (data/people.ts, ai/), trang của một người và ẩn tên khi chia sẻ (export/share-page.ts).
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
const JOINS = new Set('and or with plus và hoặc hay với cùng lẫn'.split(' '));
const isJoin = (w: string) => JOINS.has(w) || (w.length > 1 && w === w.toUpperCase() && JOINS.has(w.toLowerCase()));
/** Sau tên, từ này mở đầu nơi làm: "Minh bên Acme" */
const PLACES = new Set('from of at in for bên từ của ở tại thuộc phòng'.split(' '));

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’](?!s(?![\p{L}\p{M}\p{N}]))[\p{L}\p{M}]+)*/giu;
interface Word { text: string; at: number }
const wordsOf = (s: string): Word[] => [...s.matchAll(WORD)].map(m => ({ text: m[0], at: m.index }));
const isCap = (w: string) => /^\p{Lu}/u.test(w);
/** Một âm tiết tiếng Việt, không tính dấu */
export const SYLLABLE = /^(?:ngh|[cgknpt]h|ng|tr|gi|qu|[bcdghklmnprstvx])?[aeiouy]{1,3}(?:ch|nh|ng|[cmnpt])?$/i;
const isTitle = (w: string) => TITLES.has(w.toLowerCase());
/** "An", "Ba" viết hoa chữ đầu, không có chữ thường đứng sau, là tên người: "An Vũ" khác "an engineer", "BA" */
const isGiven = (w: string, next = '') => (w === 'An' || w === 'Ba' || (w === 'AN' && isCap(next))) && (!next || isCap(next));
const isLabel = (w: string, next = '') => LABELS.has(w.toLowerCase()) && !isGiven(w, next);
/** Số từ của nhãn chung bắt đầu ở vị trí i, 0 là không phải nhãn */
const labelAt = (ws: string[], i: number) => (i + 1 < ws.length && LABELS.has(`${ws[i]} ${ws[i + 1]}`.toLowerCase()) ? 2 : isLabel(ws[i]!, ws[i + 1]) ? 1 : 0);
/** Từ của một tên có được tìm riêng trong tiêu đề không: "Anh" của "Phạm Lan Anh" thì không, nó cũng là xưng hô */
export const nameWord = (w: string) => isCap(w) && !isTitle(w) && !isLabel(w);

/** Họ hay gặp. Người Việt gọi nhau bằng tên, không bằng họ. Họ trong LAST_TOO đứng cuối cũng là họ ("Lan Phạm"); các họ còn lại
    hay là tên gọi khi đứng cuối ("Thuỳ Dương", "Minh Hoàng") */
const LAST_TOO = 'nguyễn trần lê phạm huỳnh phan võ đặng bùi đỗ hồ ngô'.split(' ');
const FAMILY = new Set([...LAST_TOO, ...'hoàng vũ dương lý đinh trịnh trương đoàn đào cao tạ tô lương'.split(' ')].flatMap(w => [w, foldVi(w)]));
const FAMILY_LAST = new Set(LAST_TOO.flatMap(w => [w, foldVi(w)]));
/** Các từ có thể đứng một mình để gọi người này: từ đầu và từ cuối, bỏ họ. "Trần Văn Minh" là "Minh", "Ben Carter" là "Ben" hay "Carter" */
export function callWords(words: string[]): string[] {
  if (words.length < 2) return words;
  const first = words[0]!; const last = words[words.length - 1]!; const f = FAMILY.has(first.toLowerCase()); const l = FAMILY_LAST.has(last.toLowerCase());
  return f && !l ? [last] : l && !f ? [first] : [first, last];
}
/** Từ ghép có chữ đầu trùng một tên hay gặp: "Thanh toán" đầu câu không phải người tên Thanh. Chỉ ghi cụm không thể là "tên + động từ". */
const COMPOUNDS = new Set(Object.entries({
  an: 'toàn ninh tâm sinh khang', ánh: 'sáng', ba: 'bên ngày tuần tháng năm việc nhóm bản lần người giờ', bảo: 'mật hiểm hành trì vệ đảm', bình: 'thường luận quân đẳng ổn', cao: 'hơn nhất điểm cấp', công: 'ty việc cụ nghệ thức trình nhân suất đoạn văn', cường: 'độ', đông: 'đảo', đức: 'tính',
  dung: 'lượng', dương: 'tính', hai: 'bên ngày tuần tháng năm việc nhóm bản lần người giờ', hải: 'quan sản', hậu: 'quả mãi', hiệp: 'định hội', hoa: 'hồng', hòa: 'giải', hồ: 'sơ', hương: 'vị', khoa: 'học', lan: 'tỏa toả tràn truyền can', linh: 'kiện hoạt', lợi: 'nhuận ích thế', lý: 'do',
  mai: 'sau', minh: 'họa hoạ bạch chứng', mỹ: 'phẩm thuật', nam: 'giới', nhân: 'viên sự lực', phong: 'cách trào', phương: 'án pháp tiện thức hướng', quang: 'cảnh', quý: 'khách vị', sinh: 'viên nhật', tài: 'liệu khoản chính sản nguyên', thái: 'độ', thanh: 'toán lý tra niên khoản', thành: 'công phần viên tích phố quả phẩm',
  thảo: 'luận', thắng: 'lợi', thu: 'nhập hồi thập', thư: 'mời ký viện mục', tiến: 'độ trình hành', toàn: 'bộ cầu diện thể quốc', trí: 'tuệ', trung: 'tâm bình', vi: 'phạm', will: 'we you they it the this that there', may: 'we you they it',
}).flatMap(([w, rest]) => rest.split(' ').map(x => `${w} ${x}`)));
/** Hai từ liền nhau, từ sau viết thường, là một từ ghép thường gặp */
export const isCompound = (w: string, next: string) => !isCap(next) && COMPOUNDS.has(`${w} ${next}`.normalize('NFC').toLowerCase());
/** Vị trí từ đầu tiên sau xưng hô và nhãn chung; title: xưng hô ngay trước đó; group: đoạn mở đầu bằng "nhóm", "phòng"… */
function lead(seg: string[]) {
  let at = 0; let title = ''; let group = false;
  while (at < seg.length) {
    const n = labelAt(seg, at); if (!n && !isTitle(seg[at]!)) break;
    title = n ? '' : seg[at]!.toLowerCase(); group = n > 0 && GROUPS.includes(seg.slice(at, at + n).join(' ').toLowerCase()); at += n || 1;
  }
  return { at, title, group };
}

/** Tên app tự đặt ("Người nói 1", "Other side"): một người, nhưng không phải tên người */
let defaults: RegExp | null = null;
const defaultNames = () => defaults || (defaults = new RegExp(`(?<![\\p{L}\\p{N}])(?:${(['transcript.otherSideN', 'common.speakerN', 'transcript.otherSide', 'transcript.import.unknownSpeaker', 'recording.other.others'] as const)
  .flatMap(k => allLocales(k)).flatMap(s => [s, s.toLowerCase()]).map(s => s.split('{n}').join('\\d+')).join('|')})(?!\\s+\\p{Lu}|[\\p{L}\\p{N}])`, 'gu'));

interface Seg { words: Word[]; /** nằm trong ngoặc */ paren: boolean; /** tên app tự đặt */ auto?: boolean }
/** Các đoạn của chuỗi, mỗi đoạn là một dãy từ liền nhau, đã bỏ nơi làm. Vị trí tính trong chuỗi NFC. */
function segments(raw: string): Seg[] {
  const s = raw.normalize('NFC'); const out: Seg[] = []; let seg: Word[] = []; let end = 0; let skip = false;
  const inside = (at: number) => s.lastIndexOf('(', at) > s.lastIndexOf(')', at);
  const close = () => { if (seg.length) out.push({ words: seg, paren: inside(seg[0]!.at) }); seg = []; };
  const autos = [...s.matchAll(defaultNames())].map(m => ({ text: m[0], at: m.index })); const ws = wordsOf(s);
  ws.forEach((w, i) => {
    const auto = autos.find(x => w.at >= x.at && w.at < x.at + x.text.length);
    if (auto) { if (w.at === auto.at) { close(); skip = false; out.push({ words: [auto], paren: inside(auto.at), auto: true }); } end = w.at + w.text.length; return; }
    const gap = s.slice(end, w.at); const next = ws[i + 1]; const prev = seg[seg.length - 1];
    // "Nguyễn Lan-Carlos Vega", "Nguyễn Lan. Carlos Vega": hai bên đều đủ họ tên là hai người, khác "Jean-Pierre Dubois", "J. Smith"
    const two = /^(?:-|\.\s+)$/.test(gap) && seg.length > 1 && prev!.text.length > 2 && [seg[seg.length - 2]!, prev!, w].every(x => isCap(x.text)) && !!next && isCap(next.text) && s.slice(w.at + w.text.length, next.at) === ' ';
    if (end && (two || !/^(?:[^\S\n]+|-|\.\s*)$/.test(gap))) { close(); skip = false; }
    end = w.at + w.text.length;
    if (isJoin(w.text)) { close(); skip = false; } else if (PLACES.has(w.text)) { skip = skip || lead(seg.map(x => x.text)).at < seg.length; close(); } else if (!skip) seg.push(w);
  });
  close(); return out;
}

export interface Call { words: string[]; /** cả tên, không phải một phần */ full: boolean }
export interface OwnerName { main: string; title: string; calls: Call[] }
/** Tên trong một đoạn, kèm vị trí từ đầu và số từ của tên. Nhãn chung, tên app tự đặt thì null. */
function nameIn(seg: Seg): (OwnerName & { from: number; count: number }) | null {
  if (seg.auto) return null;
  const ws = seg.words.map(w => w.text); const { at, title, group } = lead(ws); const all = ws.slice(at);
  // Chữ sau tên viết thường ("Minh phụ trách") hay là nhãn ("Minh team") không thuộc tên; cả chuỗi viết thường thì giữ
  const caps = all.some(isCap); let to = all.length;
  while (to > 1 && (caps ? !isCap(all[to - 1]!) : labelAt(all, to - 1))) to--;
  // "Đội Vận hành", "đội triển khai": tên của nhóm, không phải tên người
  if (group && (!caps || to < all.length)) return null;
  const words = all.slice(0, to); if (!words.length) return null; const pos = { from: at, count: to };
  if (words.length === 1) return words[0]!.length > 1 && (caps || title) ? { main: words[0]!, title, calls: [{ words, full: true }], ...pos } : null;
  const calls = phrases(words); return calls.length ? { main: words.join(' '), title, calls, ...pos } : null;
}
/** Mọi cụm từ 2 từ trở lên của một tên */
function phrases(words: string[]): Call[] {
  const calls: Call[] = [];
  for (let i = 0; i < words.length; i++) for (let j = i + 2; j <= words.length; j++) {
    const c = words.slice(i, j); if (!isTitle(c[0]!) && !PARTICLES.has(c[0]!) && !PARTICLES.has(c[c.length - 1]!)) calls.push({ words: c, full: c.length === words.length });
  }
  return calls;
}
/** Tên đầy đủ (main) của từng người trong chuỗi, và mọi cụm từ gọi người đó. Nhãn chung thì không có. */
export function ownerNames(raw: string): OwnerName[] { return segments(raw).flatMap(seg => nameIn(seg) || []); }
const sexOf = (title: string) => (MALE.includes(title) ? 'm' : FEMALE.includes(title) ? 'f' : '');
/** Người duy nhất trong chuỗi, không kể phần trong ngoặc: "Mr. Carlos Vega (Acme)" → "Carlos Vega"; nhiều người hay nhãn chung thì null */
export function soleName(raw: string): { main: string; sex: string } | null {
  const l = ownerNames(raw.replace(/\([^)]*\)/g, '')); if (l.length !== 1) return null;
  const { main, title } = l[0]!; return { main, sex: sexOf(title) };
}

/* ---------- Tên của người app đã biết (người dự, người nói, người dùng) ---------- */
/** Tên gõ toàn chữ thường, hay là email: viết hoa chữ đầu từng từ để đọc như một tên */
function asName(raw: string): string {
  const s = raw.normalize('NFC').trim().replace(/^([^\s@]+)@\S+$/, '$1').replace(/_/g, ' ');
  return /\p{Lu}/u.test(s) ? s : s.replace(WORD, w => w[0]!.toUpperCase() + w.slice(1));
}
/** Tên của một người app đã biết, không kể nơi làm: luôn là một người, dù tên trong lịch có dấu phẩy hay gạch ngang. "Smith, John" (họ viết
    trước) là John Smith; "Nguyễn Lan - Acme", "[NTQ] Nguyễn Lan" là Nguyễn Lan. Nhiều cụm cùng đủ họ tên thì trả hết. */
function knownSegs(raw: string): Word[][] {
  const s = asName(raw); const segs = segments(s).filter(x => !x.auto && !x.paren); if (segs.length < 2) return segs.map(x => x.words);
  const [a, b] = [segs[0]!, segs[1]!]; const end = a.words[0]!.at + a.words[0]!.text.length;
  if (a.words.length === 1 && /^\s*,\s*$/.test(s.slice(end, b.words[0]!.at)) && nameIn(a) && nameIn(b)) return [[...b.words, ...a.words]];
  const named = segs.filter(x => nameIn(x)); const full = named.filter(x => nameIn(x)!.count > 1); return (full.length ? full : named).map(x => x.words);
}
/** Mọi cách gọi một người app đã biết trong câu chữ (#357): cả tên, cụm từ của tên, tên đảo thứ tự, tên gọi một từ. Từ thường hay nhãn
    chung thì không đứng một mình. */
export function knownCalls(raw: string): Call[] {
  const out: Call[] = [];
  for (const seg of knownSegs(raw)) {
    const all = seg.map(w => w.text); let at = 0; while (at < all.length - 1 && isTitle(all[at]!)) at++;
    const words = all.slice(at); if (all.length > 1) out.push({ words: all, full: true });
    const one = (w: string, full: boolean) => { if (w.length > 1 && !isTitle(w) && !isLabel(w)) out.push({ words: [w], full }); };
    if (words.length < 2) { if (words[0]) one(words[0], true); continue; }
    const first = words[0]!; const last = words[words.length - 1]!; const turned = [[last, ...words.slice(0, -1)], [...words.slice(1), first], [last, first], [first, last]];
    out.push(...phrases(words), ...turned.filter(x => !isTitle(x[0]!)).map(x => ({ words: x, full: false })));
    // Bỏ bớt từ ở giữa hay ở đầu, giữ thứ tự: "Phạm Thu Hoa" của Phạm Thị Thu Hoa (luật gán cũng coi là cùng người)
    if (words.length > 2 && words.length < 8) for (let bits = 1; bits < 1 << (words.length - 1); bits++) {
      const some = words.filter((_, i) => i === words.length - 1 || bits & (1 << i)); if (!isTitle(some[0]!) && !PARTICLES.has(some[0]!)) out.push({ words: some, full: false });
    }
    callWords(words).forEach(w => one(w, false));
  }
  return out;
}

export interface Known { id: string; name: string }
interface Form { id: string; key: string; names: string[][]; sex: string }
const keysOf = (words: string[]) => words.map(w => personKey(straight(w)));
function formOf({ id, name }: Known): Form {
  const segs = knownSegs(name).map(words => ({ words, o: nameIn({ words, paren: false }) }));
  const names = segs.map(({ words, o }) => (o ? o.main.split(' ') : words.length === 1 ? [words[0]!.text] : [])).filter(x => x.length);
  return { id, key: personKey(name), names, sex: sexOf(segs[0]?.o?.title || '') };
}
const sameWords = (a: string[], b: string[]) => a.length === b.length && a.every(w => b.includes(w)) && b.every(w => a.includes(w));
/** Hai tên là một người không, luật chắc trước: đủ từ (kể cả đảo thứ tự); đủ từ khi một bên viết không dấu; tên ngắn nằm trọn trong tên
    dài. Tên một từ phải là từ dùng để gọi người kia: "Minh" là Trần Minh, "Văn" không phải Trần Văn Minh. */
const RULES: ((a: string[], b: string[]) => boolean)[] = [
  (a, b) => sameWords(keysOf(a), keysOf(b)),
  (a, b) => a.length > 1 && hasDiacritics(a.join(' ')) !== hasDiacritics(b.join(' ')) && sameWords(a.map(foldVi), b.map(foldVi)),
  (a, b) => { const [short, long] = a.length <= b.length ? [a, b] : [b, a]; const l = keysOf(short.length === 1 ? callWords(long) : long); return short.length > 0 && keysOf(short).every(w => l.includes(w)); },
];
/** Cùng một người ghi hai lần (hai id cùng tên, bản không dấu của lịch, người dùng có trong lịch) thì còn một */
function merged(hits: Form[]): Form[] {
  const out: Form[] = [];
  for (const h of [...hits].sort((a, b) => Number(b.id === 'me') - Number(a.id === 'me') || Number(hasDiacritics(b.key)) - Number(hasDiacritics(a.key)))) {
    const twin = out.filter(o => o.key === h.key || (foldVi(o.key) === foldVi(h.key) && (o.id === 'me' || !hasDiacritics(h.key)))); if (twin.length !== 1) out.push(h);
  }
  return out;
}
/** Id của người đã biết mang tên này. Không ai, hay hai người cùng hợp: undefined, không đoán. */
function whoIs(text: string, words: string[], sex: string, people: Form[]): string | undefined {
  const same = people.filter(p => p.key && p.key === personKey(text)); if (same.length) return (same.find(p => p.id === 'me') || same[0]!).id;
  for (const rule of RULES) {
    const hits = merged(people.filter(p => words.length && (!sex || !p.sex || sex === p.sex) && p.names.some(x => rule(words, x))));
    if (hits.length) return hits.length === 1 ? hits[0]!.id : undefined;
  }
  return undefined;
}

/** Một người trong chuỗi người làm. id: người đã biết. text: cách viết trong chuỗi, kèm xưng hô khi chỉ có tên gọi. named: là tên người.
    within: mọi từ trong chuỗi đều có trong tên đã biết ("chị Lan" của Nguyễn Lan). "John Carter" khớp người tên "John" nhưng dài hơn: có thể gán,
    không được ghi đè. at, end: vị trí của tên (không kể xưng hô) trong chuỗi NFC; from: vị trí tính cả xưng hô. */
export interface OwnerPart { id?: string; within: boolean; text: string; main: string; /** 'm', 'f' theo xưng hô, '' khi không biết */ sex: string; named: boolean; from: number; at: number; end: number }
/** Từng người trong chuỗi người làm model trả (#355, #356). Nhãn chung ("khách hàng") bị bỏ. Chữ trong ngoặc chỉ tính khi là người đã biết hay đủ họ tên:
    "Lan (Acme)" là một người. Phần không hiểu ("gấp") vẫn là một mục không có id, để nơi gọi giữ nguyên chữ. */
export function splitOwner(raw: string, people: Known[]): OwnerPart[] {
  const forms = people.map(formOf); const me = new Set(['i', ...allLocales('common.me'), ...allLocales('common.you')].map(personKey));
  return segments(raw).flatMap((seg): OwnerPart[] => {
    const ws = seg.words; const o = nameIn(seg); const texts = ws.map(w => w.text); const whole = texts.join(' '); const last = ws[ws.length - 1]!;
    const { at } = lead(texts); const label = !seg.auto && !o && at >= ws.length && texts.some((_, i) => labelAt(texts, i) > 0);
    const first = o ? ws[o.from]! : ws[0]!; const stop = o ? ws[o.from + o.count - 1]! : last; const main = o ? o.main : whole;
    const titled = o && o.from > 0 && isTitle(texts[o.from - 1]!) ? ws[o.from - 1]! : first;
    const mine = me.has(personKey(main)) || me.has(personKey(whole));
    // Không có tên rõ ràng: "minh", hay chỉ có chữ trùng xưng hô ("Anh", "chị Anh")
    const words = o ? o.main.split(' ') : seg.auto || label ? [] : ws.length === 1 || at >= ws.length ? [last.text] : [];
    const text = o && o.count === 1 && titled !== first ? `${titled.text} ${main}` : main;
    const id = mine ? 'me' : whoIs(whole, words, sexOf(o ? o.title : ''), forms) || (o ? forms.find(f => f.key === personKey(text))?.id : undefined);
    if (!id && (label || (seg.paren && !(o && o.count > 1 && isCap(o.main))))) return [];
    const known = forms.find(f => f.id === id);
    const within = !!id && (mine || [whole, text].some(x => personKey(x) === known?.key) || !!known?.names.some(x => words.length > 0 && words.length <= x.length && RULES.some(rule => rule(words, x))));
    return [{ ...(id ? { id } : {}), within, text, main, sex: sexOf(o ? o.title : ''), named: !!o || !!seg.auto, from: titled.at, at: first.at, end: stop.at + stop.text.length }];
  });
}

/** "anh Minh" và "chị Minh" là hai người, dù tên giống nhau */
export const otherSex = (a: OwnerPart, b: OwnerPart) => !!a.sex && !!b.sex && a.sex !== b.sex;
/** Bỏ đoạn [from, end) khỏi chuỗi người làm cùng một dấu nối cạnh nó, phần còn lại giữ nguyên chữ: "Lan, Hoa và khách hàng" bỏ Hoa còn "Lan và khách hàng" */
export function cutOwner(s: string, from: number, end: number): string {
  // Có thể vài từ nối liền nhau: "cùng với", "và/hoặc", ", và"
  const sep = `(?:[\\s,;/&+-]|(?<![\\p{L}\\p{N}])(?:${[...JOINS].join('|')})(?![\\p{L}\\p{N}]))`;
  const a = s.slice(0, from); const b = s.slice(end); const left = a.replace(new RegExp(`${sep}+$`, 'iu'), '');
  return (left !== a ? left + b : a + b.replace(new RegExp(`^${sep}+`, 'iu'), '')).replace(/\s*\(\s*\)/g, '').trim();
}

/** Thứ, tháng, quý, địa danh kết thúc bằng một tên gọi, viết hoa đứng cạnh tên không thuộc tên đó: "Thứ Hai Lan sẽ gửi", "On Monday Lan replies". April, May, June cũng là tên
    người, nên tháng tiếng Anh chỉ tính khi có giới từ đứng trước. */
const NUM = 'một|hai|ba|bốn|tư|năm|sáu|bảy|tám|chín|mười(?:\\s+(?:một|hai))?|\\d+';
const DATES = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:hồ\\s+chí\\s+minh|(?:thái|ninh|quảng|hoà|hòa)\\s+bình|thái\\s+nguyên|thứ\\s+(?:hai|ba|tư|năm|sáu|bảy)|chủ\\s+nhật|tháng\\s+(?:giêng|chạp|${NUM})|quý\\s+(?:${NUM})|t[2-7]|cn|q[1-4]|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|(?<=(?:in|on|by|since|until|till|before|after|from|last|next|this|early|mid|late)\\s+)(?:january|february|march|april|may|june|july|august|september|october|november|december))(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
const MONTH_NAMES = new Set('april may june august'.split(' '));
/** Buổi viết hoa. Cũng là tên người ("Sáng"), nên chỉ dùng khi xét từ đứng cạnh một tên khác */
const DAYPARTS = new Set('sáng trưa chiều tối morning afternoon evening'.split(' '));
/** Từ này thuộc một cụm chỉ thứ, tháng, quý trong câu s không */
function datesIn(s: string): (w: Word) => boolean {
  let at: [number, number][] | null = null;
  return w => (at ||= [...s.matchAll(DATES)].map(m => [m.index, m.index + m[0].length])).some(([a, b]) => w.at >= a && w.at < b);
}
/** Họ và tên đệm hay đứng đầu một tên, ngoài FAMILY: "Kiều Lan", "Thu Lan" là một người khác Nguyễn Lan. Không ghi từ hay mở đầu câu. */
const FIRSTS = new Set('kiều lâm tống hà phùng quách châu lưu nghiêm vương triệu đàm bạch chu doãn khổng mạc thạch giang minh thu ngọc phương hồng kim thanh tuyết bích mỹ xuân tú tuấn đức quang hữu văn thị thuý thúy thuỳ thùy hải bảo gia khánh diệu mộng ánh yến trúc tường nhật quỳnh quốc công duy trí tiến đăng bình thảo linh hoài cẩm khôi trung thành việt hùng mạnh trọng đình thái thiên vân lệ khắc nguyên phúc vĩnh trâm hạnh nhã'.split(' '));
/** Từ viết hoa đầu câu đứng trước tên mà không thuộc tên: "Nhờ Lan gửi…" */
const OPENERS = new Set('cần còn có là rồi vậy chắc nếu khi sau need can could should would please also next now today tomorrow okay ok yes well nhờ giao gặp gọi hỏi gửi báo nhắc mời cho để và với của thì theo hôm nay mai sáng chiều tối tuần ask call email remind tell meet let have assign ping then and but so if when maybe'.split(' '));
/** Người đầu tiên trong câu được gọi bằng một từ của `people`, lấy cả cụm tên viết hoa quanh từ đó và các tên nối bằng "và", "and", "&":
    "Phạm Lan sẽ gửi" là "Phạm Lan", không phải "Lan". Không có ai thì ''. */
export function mentionedNames(raw: string, people: string[]): string {
  const s = raw.normalize('NFC'); const ws = wordsOf(s); const names = people.flatMap(p => formOf({ id: '', name: p }).names); const date = datesIn(s);
  const calls = new Set(names.flatMap(x => [...callWords(x), ...x.slice(x.length > 2 ? 1 : 0)]).map(personKey)); const known = (i: number) => calls.has(personKey(ws[i]!.text));
  const family = (i: number) => FAMILY.has(ws[i]!.text.toLowerCase());
  // Họ kiểu phương Tây ("Smith" của John Smith): từ đứng trước không có chữ riêng của tiếng Việt là tên của một người khác ("Anna Smith", "José Smith")
  const surnames = new Set(names.filter(x => x.length > 1 && callWords(x).length > 1).map(x => personKey(x[x.length - 1]!)));
  const gap = (i: number) => s.slice(ws[i]!.at + ws[i]!.text.length, ws[i + 1]!.at); const near = (i: number) => i >= 0 && i + 1 < ws.length && /^\s+$/.test(gap(i));
  const starts = (i: number) => i === 0 || /[.!?:…]\s*["“(]*$/.test(gap(i - 1));
  const compound = (i: number) => near(i) && isCompound(ws[i]!.text, ws[i + 1]!.text);
  // Từ đầu câu luôn viết hoa ("Cần Lan gửi"), nên chỉ là một phần của tên khi có dấu hiệu khác
  const opener = (a: number, b: number) => {
    const w = ws[a]!.text; if (isTitle(w) || known(a) || family(a) || FIRSTS.has(w.toLowerCase())) return false;
    if (isTitle(ws[a + 1]!.text)) return true;
    if (family(a + 1)) return b > a + 1;
    if (b === a + 1 && /^[\u0000-\u00ff]+$/.test(w) && surnames.has(personKey(ws[b]!.text))) return false;
    return ws.slice(a + 1, b + 1).every((_, k) => known(a + 1 + k));
  };
  const run = (i: number): [number, number] => {
    let a = i; let b = i; while (near(a - 1) && isCap(ws[a - 1]!.text) && !date(ws[a - 1]!)) a--; while (near(b) && isCap(ws[b + 1]!.text) && !compound(b + 1) && !date(ws[b + 1]!)) b++;
    while (a < b && starts(a) && OPENERS.has(ws[a]!.text.toLowerCase())) a++;
    return [a < b && starts(a) && opener(a, b) ? a + 1 : a, b];
  };
  // Tên nối liền ở bên trái (step -1) hay bên phải (1); không có thì null
  const joined = (i: number, step: 1 | -1): [number, number] | null => {
    const j = i + step; const k = j + step; const amp = step > 0 ? i : j;
    if (ws[j] && /^\s*[&/,]\s*$/.test(gap(amp)) && isCap(ws[j]!.text)) {
      // Dấu phẩy còn ngăn các ý khác ("Thứ Hai, Lan sẽ…"): chỉ nối khi bên kia cũng là người đã biết
      const [a, b] = run(j); return !gap(amp).includes(',') || ws.slice(a, b + 1).some(w => calls.has(personKey(w.text))) ? [a, b] : null;
    }
    return ws[k] && near(Math.min(i, j)) && near(Math.min(j, k)) && /^(?:và|and)$/i.test(ws[j]!.text) && isCap(ws[k]!.text) && !compound(k) ? run(k) : null;
  };
  for (let i = 0; i < ws.length; i++) {
    if (!isCap(ws[i]!.text) || !known(i) || compound(i) || date(ws[i]!)) continue;
    let [a, b] = run(i); if (i < a || b - a > 4) continue;
    for (let l = joined(a, -1); l; l = joined(a, -1)) a = l[0];
    for (let r = joined(b, 1); r; r = joined(b, 1)) b = r[1];
    return s.slice(ws[a]!.at, ws[b]!.at + ws[b]!.text.length);
  }
  return '';
}

/* ---------- Tên viết liền trong link, email, tên tài khoản (#397) ----------
   "carlosvega", "thuypham", "lan.pham@acme.com", "Carlos%20Vega". Mỗi cụm từ của tên thành một chuỗi chữ và số không dấu, viết liền,
   gồm cả tên đảo thứ tự. Một phần của tên phải có từ dùng để gọi người đó: "nguyenvan" không cho biết là ai.
   Tên chưa có họ ("Lan Anh") thì tính cả dạng kèm một họ: "lananhpham". nameReplacer thử theo thứ tự whole, inside, single. */
/** Tên ngắn viết liền có thể trùng một từ khác (Lê An: "lean", Đỗ An: "doan"). Số ký tự ít nhất: ở link, email, chuỗi có "_" hay viết hoa
    giữa chữ ("LeAn"); ở câu thường và đường dẫn không có tên miền ("drive/thuypham"), và không được là một âm tiết; ở trong một chuỗi dài hơn. */
const JOIN_LINK = 4; const JOIN_TEXT = 5; const JOIN_PART = 8;
const bare = (s: string) => foldVi(s).replace(/[^\p{L}\p{N}]/gu, '');
const LINK = /@|:\/\/|[\p{L}\p{N}-]\.[a-z]{2,}(?:[/?#:]|$)/iu;
const CLOSING = new Set('.,;:!?)]}>"\'”’');
/** Chuỗi gồm toàn âm tiết tiếng Việt. Đi từng ký tự, không dùng một regex lặp: regex đó thử mọi cách chia. Quá 40 ký tự thì không phải tên. */
function syllables(s: string): boolean {
  if (!s || s.length > 40) return false;
  const ok = [true]; for (let to = 1; to <= s.length; to++) { ok[to] = false; for (let at = Math.max(0, to - 8); at < to && !ok[to]; at++) ok[to] = ok[at]! && SYLLABLE.test(s.slice(at, to)); }
  return ok[s.length]!;
}
type Joined = { person: string; exact: string; /** cả tên */ full: boolean; /** gồm toàn âm tiết tiếng Việt */ viet: boolean };
/** Tên tìm được ở một vị trí: số từ đã dùng và chữ thay */
type Swap = { count: number; text: string };
/** Đoạn không có khoảng trắng quanh một từ. path: từ sau vị trí này là phần sau tên miền của link */
type Chunk = { link: boolean; slash: boolean; path: number };
/** Đoạn của từng từ. Đọc chữ một lượt: ghi chú có thể có một đoạn rất dài không có khoảng trắng. */
function chunksOf(s: string, ws: Word[]): Chunk[] {
  const out: Chunk[] = [];
  for (const m of s.matchAll(/\S+/g)) {
    const to = m.index + m[0].length; if (out.length >= ws.length) break; if (ws[out.length]!.at >= to) continue;
    let end = m[0].length; while (end && CLOSING.has(m[0][end - 1]!)) end--;
    const chunk = m[0].slice(0, end); const host = /:\/\/|\.[a-z]{2,}\//i.exec(chunk);
    const c = { link: LINK.test(chunk), slash: chunk.includes('/'), path: host ? m.index + host.index + host[0].length : Infinity };
    while (out.length < ws.length && ws[out.length]!.at < to) out.push(c);
  }
  return out;
}
function joinedNames(list: { calls: Call[]; person: string }[]) {
  const names = new Map<string, Joined>(); const singles = new Map<string, Joined>(); let longest = 1;
  const add = (to: Map<string, Joined>, words: string[], person: string, full: boolean) => {
    const k = bare(words.join('')); if (!k || to.has(k)) return;
    to.set(k, { person, full, exact: sameText(words.join('')).replace(/[^\p{L}]/gu, ''), viet: words.every(w => SYLLABLE.test(bare(w))) }); longest = Math.max(longest, words.length);
  };
  // Cùng một chuỗi thì tên thêm trước được giữ: cả tên, rồi một phần của tên, rồi tên kèm họ
  const fulls = list.flatMap(({ calls, person }) => calls.filter(c => c.full).map(c => ({ ws: c.words, person })));
  for (const { ws, person } of fulls) {
    const first = ws[0]!; const last = ws[ws.length - 1]!; if (ws.length < 2) { add(singles, ws, person, true); continue; }
    for (const x of [ws, [last, ...ws.slice(0, -1)], [...ws.slice(1), first], [last, first], [first, last]]) add(names, x, person, true);
  }
  for (const { calls, person } of list) {
    const called = new Set(calls.filter(c => c.full).flatMap(c => callWords(c.words)));
    for (const c of calls) if (!c.full && c.words.some(w => called.has(w))) add(c.words.length < 2 ? singles : names, c.words, person, false);
  }
  for (const { ws, person } of fulls) {
    if (ws.length < 2 || FAMILY.has(ws[0]!.toLowerCase()) || FAMILY_LAST.has(ws[ws.length - 1]!.toLowerCase()) || !ws.every(w => SYLLABLE.test(bare(w)))) continue;
    for (const f of FAMILY) { add(names, [f, ...ws], person, false); add(names, [...ws, f], person, false); }
  }
  const long = [...names].filter(([k, j]) => j.full && k.length >= JOIN_PART).map(([k]) => k).sort((a, b) => b.length - a.length); const part = long.length ? new RegExp(long.join('|'), 'gu') : null;
  // Chữ có dấu phải đúng dấu của tên; chữ không dấu, hay tên trong lịch không dấu, thì so chữ đã gấp
  const same = (text: string, j: Joined) => !hasDiacritics(text) || !hasDiacritics(j.exact) || sameText(text).replace(/[^\p{L}]/gu, '') === j.exact;
  return (s: string, ws: Word[]) => {
    const chunks = chunksOf(s, ws); const end = (i: number) => ws[i]!.at + ws[i]!.text.length;
    /** Cả cụm từ thứ i là một tên nhiều từ: "carlosvega", "lan.pham" */
    const whole = (i: number): Swap | null => {
      const { link, slash } = chunks[i]!; let count = 1; while (count < longest && i + count < ws.length && /^[-._+]$/.test(s.slice(end(i + count - 1), ws[i + count]!.at))) count++;
      for (; count > 0; count--) {
        const text = s.slice(ws[i]!.at, end(i + count - 1)); const key = bare(text).replace(/^\d+|\d+$/g, ''); const j = names.get(key); if (!j || !same(text, j)) continue;
        const account = link || text.includes('_') || (count === 1 && /\p{Ll}\p{Lu}/u.test(text));
        if (account ? key.length >= JOIN_LINK : (slash || count === 1) && key.length >= JOIN_TEXT && !SYLLABLE.test(key)) return { count, text: j.person };
      }
      return null;
    };
    /** Từ thứ i dài hơn và có cả tên ở trong: "carlosvegadev". Tên tiếng Việt mà phần còn lại cũng là âm tiết thì là người khác: "nguyenlananh" không phải Nguyễn Lan. */
    const inside = (i: number): Swap | null => {
      const { text } = ws[i]!; const key = bare(text); const hits = part ? [...key.matchAll(part)] : []; if (!hits.length) return null;
      // Gấp chữ làm đổi độ dài (hiếm) thì không biết vị trí: thay cả từ
      if (key.length !== text.length) return { count: 1, text: names.get(hits[0]![0])!.person };
      let out = ''; let at = 0;
      for (const m of hits) {
        const to = m.index + m[0].length; const j = names.get(m[0])!; if (!same(text.slice(m.index, to), j)) continue;
        if (j.viet && (syllables(key.slice(0, m.index)) || syllables(key.slice(to)))) continue;
        out += text.slice(at, m.index) + j.person; at = to;
      }
      return at ? { count: 1, text: out + text.slice(at) } : null;
    };
    /** Tên một từ, chỉ khi là cả tên tài khoản: "lan@acme.com", "@lan", "github.com/lan" */
    const single = (i: number): Swap | null => {
      const { at, text } = ws[i]!; const j = singles.get(bare(text).replace(/\d+$/, '')); if (!j || !same(text, j)) return null;
      const before = s[at - 1] || ''; const after = s.slice(end(i), end(i) + 2);
      if (after[0] === '@') return /[\p{L}\p{N}._%+-]/u.test(before) ? null : { count: 1, text: j.person };
      if (!(before === '@' || (before === '/' && at >= chunks[i]!.path)) || /^(?:[\p{L}\p{N}_@+-]|\.[\p{L}\p{N}])/u.test(after)) return null;
      // "@Nam Trần" là họ tên viết rời: tính như trong câu thường
      const next = ws[i + 1]; return next && isCap(text) && isCap(next.text) && /^[^\S\n]+$/.test(s.slice(end(i), next.at)) ? null : { count: 1, text: j.person };
    };
    return { whole, inside, single };
  };
}

/** Hàm thay mọi cách gọi trong câu chữ bằng tên thay thế. "Thuý" là "Thúy"; tên nhiều từ viết không dấu vẫn khớp; khác dấu là người khác. */
export function nameReplacer(list: { calls: Call[]; person: string }[]): (s: string) => string {
  const byFold = new Map<string, (Call & { text: string; person: string })[]>(); const starts = new Set<string>(); let longest = 0;
  for (const { calls, person } of list) for (const c of calls) {
    const text = straight(c.words.join(' ')); const k = foldVi(text); byFold.set(k, [...(byFold.get(k) || []), { ...c, text, person }]);
    starts.add(foldVi(straight(c.words[0]!))); longest = Math.max(longest, c.words.length);
  }
  // Cùng cách viết: cả tên của một người đứng trước một phần tên của người khác
  for (const l of byFold.values()) l.sort((a, b) => Number(b.full) - Number(a.full));
  if (!longest) return s => s;
  const joined = joinedNames(list);
  const named = (ws: string[]) => ws.every(w => isCap(w) || PARTICLES.has(w));
  const find = (ws: string[], beside: boolean) => {
    const text = straight(ws.join(' ')); const cap = named(ws); const many = ws.length > 1;
    const hits = byFold.get(foldVi(text))?.filter(h => h.full || (cap && !beside)); if (!hits?.length) return undefined;
    // Chữ thường chỉ tính khi model viết hoa tên. Một từ không dấu ("Hai bên") không đủ để là "Hải"; chữ thường có dấu ("thanh toán") không phải "Thanh Toan"
    return hits.find(h => personKey(h.text) === personKey(text) && (cap || (many && named(h.words))))
      || (many ? hits.find(h => (cap || named(h.words)) && (!hasDiacritics(text) || (cap && !hasDiacritics(h.text)))) : undefined);
  };
  const swap = (raw: string): string => {
    const s = raw.normalize('NFC'); const ws = wordsOf(s); let out = ''; let end = 0;
    const gap = (i: number) => s.slice(ws[i]!.at + ws[i]!.text.length, ws[i + 1]!.at);
    // Xuống dòng thì không còn là đứng cạnh: danh sách người dự hay ghi mỗi dòng một tên
    const near = (i: number) => /^[^\S\n]+$/.test(gap(i));
    // Từ viết hoa đứng cạnh thuộc một tên khác, trừ từ đầu câu ("Gặp Văn Minh") và thứ, tháng, buổi ("Đến Thứ Hai Lan gửi")
    const date = datesIn(s); const other = (j: number, i: number) => isCap(ws[j]!.text) && !isLabel(ws[j]!.text) && !DAYPARTS.has(ws[j]!.text.toLowerCase()) && (!date(ws[j]!) || date(ws[i]!));
    const capBefore = (i: number) => i > 1 && other(i - 1, i) && !isTitle(ws[i - 1]!.text) && near(i - 1) && near(i - 2);
    const capAfter = (i: number) => i + 1 < ws.length && other(i + 1, i) && near(i);
    // Tên gọi một từ: chỉ họ hay tên đệm đứng cạnh mới cho biết đó là người khác. "Ở Hà Nội Lan ký", "Họp Zoom Lan trình bày" vẫn là Lan
    const kin = (j: number) => { const w = ws[j]!.text.toLowerCase(); return FAMILY.has(w) || FIRSTS.has(w) || w === 'anh'; };
    // Câu viết toàn chữ hoa thì chữ hoa bên cạnh không cho biết gì: thà ẩn dư
    const shout = s === s.toUpperCase();
    const compound = (i: number, run: number) => run < 3 && i + 1 < ws.length && near(i) && isCompound(ws[i]!.text, ws[i + 1]!.text);
    /** Tên viết rời như trong câu, bắt đầu ở từ thứ i và dài từ min tới max từ */
    const spelled = (i: number, min: number, max: number): Swap | null => {
      if (!starts.has(foldVi(straight(ws[i]!.text)))) return null;
      let run = 1; while (run < max && i + run < ws.length && /^(?:\s+|-|\.\s*)$/.test(gap(i + run - 1))) run++;
      for (; run >= min; run--) {
        // "Thứ Hai" không phải người tên Hai; "from April" thì có thể là người
        if (compound(i, run) || (run === 1 && date(ws[i]!) && !MONTH_NAMES.has(ws[i]!.text.toLowerCase()))) return null;
        const last = i + run - 1; const got = find(ws.slice(i, last + 1).map(w => w.text), run > 1 ? capBefore(i) || capAfter(last) : !shout && ((capBefore(i) && kin(i - 1)) || (capAfter(i) && kin(i + 1)))); if (got) return { count: run, text: got.person };
      }
      return null;
    };
    // Tên nhiều từ trước, tên một từ sau: "@Minh Thu" là Minh Thu, không phải Minh
    const { whole, inside, single } = joined(s, ws);
    for (let i = 0; i < ws.length; i++) {
      const got = whole(i) || spelled(i, 2, longest) || inside(i) || single(i) || spelled(i, 1, 1); if (!got) continue;
      out += s.slice(end, ws[i]!.at) + got.text; i += got.count - 1; end = ws[i]!.at + ws[i]!.text.length;
    }
    return end ? out + s.slice(end) : raw;
  };
  // Link mã hoá ("Carlos%20Vega", "Thu%C3%BD"): thay trên chữ đã giải mã; không có tên nào thì giữ link như cũ
  const encoded = (link: string) => { try { const plain = decodeURIComponent(link); const hidden = swap(plain); return hidden === plain ? link : hidden; } catch { return link; } };
  return raw => swap(raw.includes('%') ? raw.replace(/\S+/g, x => (/%[0-9a-f]{2}/i.test(x) ? encoded(x) : x)) : raw);
}
