import { foldVi, hasDiacritics, hasTerm, matchText, spellings } from '../core/fold';
import { fmtDate, fmtTimer } from '../core/format';
import { allLocales, getLocale, tIn, type Locale } from '../i18n';
import { ownerName } from '../data/people';
import { attendeesOf } from '../data/attendees';
import { whoName } from '../data/query';
import { noteFolds } from '../data/search';
import type { Note } from '../data/types';
import { lineTime } from '../transcript/times';
import { CHARS_PER_TOKEN, PROMPT_CHARS_MAX } from './llm';
import { isLocalSummary } from './local-summary'; import { p } from './prompts';
import { fitScreens, screensOf, wrapScreens } from './screen-text';

/* =====================================================================
   HỎI NHIỀU CUỘC HỌP (#64): chọn ghi chú liên quan tới câu hỏi rồi gói vào ngữ cảnh vừa ngân sách của model.
   Thuần (không gọi model, không đụng DOM) để unit test; screens/ask.ts gọi model và vẽ khung hỏi.
   ===================================================================== */

/** Từ quá phổ biến, không giúp chọn cuộc họp: của mọi ngôn ngữ (từ điển ask.stopwords), vì câu hỏi có thể khác ngôn ngữ giao diện */
let stop: Set<string> | null = null;
const STOP = () => stop || (stop = new Set(allLocales('ask.stopwords').join(' ').split(/\s+/).filter(Boolean)));

/** Như trên, đã gập dấu: câu hỏi gõ không dấu có "la", "cua" thay cho "là", "của" (#308) */
let stopFold: Set<string> | null = null;
const STOP_FOLD = () => stopFold || (stopFold = new Set([...STOP()].map(foldVi)));

/** "bao nhiêu" có trong mọi cuộc họp, và "bao" gõ không dấu trùng "báo". Bỏ cả cụm, không đưa từng từ vào ask.stopwords. */
const STOP_PHRASE = /(?<!\p{L})bao\s+nhi[êe]u(?!\p{L})/giu;

/** Câu hỏi đã tách để so với ghi chú (#308). accented: câu có ít nhất một từ có dấu.
    words: từ khoá (NFC, chữ thường); typed: từ đó có dấu. pairs: hai từ không dấu đứng liền nhau trong câu hỏi, đã gập. */
interface Terms { accented: boolean; words: { low: string; fold: string; typed: boolean }[]; pairs: string[] }
function askTerms(q: string): Terms {
  const src = String(q || '').normalize('NFC'); const accented = hasDiacritics(src); const shout = src === src.toUpperCase();
  const words = new Map<string, Terms['words'][number]>(); const pairs = new Set<string>();
  let prev: { fold: string; vague: boolean } | null = null;
  // Thay bằng một từ phổ biến: bị bỏ, và hai từ hai bên không ghép thành cặp
  src.replace(STOP_PHRASE, ' the ').split(/[^\p{L}\p{N}]+/u).filter(Boolean).forEach((w, i) => {
    const low = w.toLowerCase(); const typed = hasDiacritics(w); const fold = foldVi(low);
    if (low.length < 2 || STOP().has(low)) { prev = null; return; }
    // Xét dấu theo từng từ: "bao gia cho anh Đức la…" vẫn là gõ không dấu. "minh" là "mình"; "Minh" giữa câu, hay đầu câu có dấu, là tên
    const named = low !== w && !shout && (i > 0 || accented);
    const vague = !typed && !named && STOP_FOLD().has(low);
    // Từ mơ hồ không tính một mình, nhưng vẫn ghép cặp: "chi phi" (chị/chi), "ban hang" (bạn/bán)
    if (!vague) words.set(low, { low, fold, typed });
    if (prev && !typed && !(vague && prev.vague)) pairs.add(`${prev.fold} ${fold}`);
    prev = typed ? null : { fold, vague };
  });
  return { accented, words: [...words.values()], pairs: [...pairs] };
}
/** Từ khoá của câu hỏi: chữ thường, bỏ dấu câu và từ phổ biến, không trùng */
export function askKeywords(q: string): string[] { return askTerms(q).words.map(w => w.low); }

const COUNT_MAX = 20;
const count = (hay: string, kw: string) => { let k = 0; let i = hay.indexOf(kw); while (i >= 0 && k < COUNT_MAX) { k++; i = hay.indexOf(kw, i + kw.length); } return k; };
/** Cộng mọi cách viết: "thuỳ" và "thùy" là một từ (#396) */
const countAll = (hay: string, kw: string) => Math.min(COUNT_MAX, spellings(kw).reduce((k, x) => k + count(hay, x), 0));
const WORD_CHAR = /[\p{L}\p{N}]/u;
/** Như count nhưng chỉ tính nguyên từ. Dùng cho chữ đã gập: "gia" (giá) không khớp "gian", "giao". */
function countWord(hay: string, kw: string, max = COUNT_MAX) {
  let k = 0;
  for (let i = hay.indexOf(kw); i >= 0 && k < max; i = hay.indexOf(kw, i + kw.length)) {
    const end = i + kw.length;
    if (!(i > 0 && WORD_CHAR.test(hay[i - 1])) && !(end < hay.length && WORD_CHAR.test(hay[end]))) k++;
  }
  return k;
}
const daysBetween = (a: string, b: string) => Math.abs((Date.parse(a) - Date.parse(b)) / 86400000) || 0;

/** Chữ để so: nfc (matchText: NFC, chữ thường, còn dấu) và folded (đã gập dấu) */
interface Folds { nfc: string; folded: string }
const foldsOf = (s: unknown): Folds => { const nfc = matchText(String(s || ''), false); return { nfc, folded: foldVi(nfc) }; };
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** Số lần khớp đúng như câu hỏi đã gõ. Câu hỏi không có dấu nào thì không cho biết dấu nào đúng, nên khớp nguyên từ sau khi gập cũng là
    đúng. Gập dấu làm "giá" trùng "gia", "già"; hai từ liền nhau ("bao gia" → "báo giá") mới chắc, nên một cặp nặng
    hơn một từ lặp tới COUNT_MAX lần. */
function exactHits(f: Folds, q: Terms): number {
  return total(q.words.map(w => (q.accented ? countAll(f.nfc, w.low) : Math.max(count(f.nfc, w.low), countWord(f.folded, w.fold)))))
    + 2 * COUNT_MAX * total(q.pairs.map(p => countWord(f.folded, p) + countWord(f.nfc, p)));
}
/** Số lần khớp nguyên từ sau khi gập dấu: ghi chú gõ không dấu, hay khác dấu với câu hỏi */
const looseHits = (f: Folds, q: Terms) => total(q.words.map(w => countWord(f.folded, w.fold)));

/** Điểm nền của ghi chú khớp đúng dấu, và trần của ghi chú chỉ khớp sau khi gập: trần cộng điểm gần đây (≤ 1) vẫn dưới điểm nền */
const EXACT_BASE = 10;
const LOOSE_MAX = 8;
export interface Ranked { note: Note; score: number; hits: number }
/** Xếp ghi chú theo câu hỏi: khớp từ khoá (tên cuộc họp nặng gấp 3) cộng điểm gần đây. Khớp đúng dấu đứng trước, rồi tới khớp chỉ
    sau khi gập dấu (#308). Không khớp từ nào vẫn xếp theo ngày, sau mọi ghi chú có khớp ("Tuần này tôi bỏ lỡ gì?" không có từ khoá
    nào trong ghi chú nhưng vẫn cần cuộc họp gần nhất). */
export function rankNotes(notes: Note[], q: string, today: string): Ranked[] {
  const terms = askTerms(q);
  return notes.map(note => {
    let exact = 0, loose = 0;
    if (terms.words.length || terms.pairs.length) {
      const text = noteFolds(note), title = foldsOf(note.title);
      exact = exactHits(text, terms) + 2 * exactHits(title, terms);
      if (!exact) loose = looseHits(text, terms) + 2 * looseHits(title, terms);
    }
    const recency = 1 / (1 + daysBetween(today, note.date) / 14);
    const match = exact ? EXACT_BASE + Math.log2(1 + exact) * 4 : loose ? Math.min(LOOSE_MAX, 2 + Math.log2(1 + loose)) : 0;
    return { note, hits: exact || loose, score: match + recency };
  }).sort((a, b) => b.score - a.score || (b.note.date + (b.note.start || '')).localeCompare(a.note.date + (a.note.start || '')));
}

/** Chỉ số các dòng khớp, nhóm chắc trước. strong: có từ khớp đúng dấu, hay có hai từ liền nhau. rest: khớp một từ không dấu.
    Câu hỏi có dấu: dòng chỉ khớp sau khi gập dấu chỉ được lấy khi không còn dòng nào khác. */
function matchLines(lines: string[], q: Terms): number[][] {
  const strong: number[] = [], plain: number[] = [], loose: number[] = [];
  if (q.words.length || q.pairs.length) lines.forEach((line, i) => {
    const f = foldsOf(line);
    if (q.words.some(w => w.typed && hasTerm(f.nfc, w.low)) || q.pairs.some(p => countWord(f.folded, p, 1))) strong.push(i);
    else if (q.words.some(w => hasTerm(f.nfc, w.low))) plain.push(i);
    else if (q.words.some(w => countWord(f.folded, w.fold, 1))) loose.push(i);
  });
  if (!q.accented) return [strong, [...plain, ...loose].sort((a, b) => a - b)];
  return strong.length || plain.length ? [strong, plain] : [loose];
}

/** Phần tóm tắt của một ghi chú: bản AI nếu có, không thì ghi chú tay */
function summaryPart(n: Note, l: Locale) {
  const e = n.enhanced;
  if (e) {
    const list = (label: string, xs: string[]) => xs && xs.length ? `\n${label}:\n${xs.map(x => `- ${x}`).join('\n')}` : '';
    return `${p(l, 'prompts.askSummary')}: ${e.summary || ''}${list(p(l, 'prompts.askPoints'), e.points)}${list(isLocalSummary(e) ? tIn(l, 'editor.quote.maybeTitle') : p(l, 'prompts.askDecisions'), e.decisions)}${list(p(l, 'prompts.askActions'), (e.actions || []).map(a => { const o = ownerName(n, a); return `${a.text}${o ? ` (${o})` : ''}${a.done ? ' ✓' : ''}`; }))}`;
  }
  const raw = String(n.raw || '').trim();
  return raw ? `${p(l, 'prompts.askNotes')}: ${raw.slice(0, 1200)}` : '';
}
/** Đoạn lời thoại quanh chỗ khớp từ khoá (một dòng trước, một dòng sau), luôn là chữ gốc; không khớp mà chưa có tóm tắt thì lấy các
    dòng cuối. Dòng khớp chắc vào trước, dòng khớp một từ lấp phần còn lại, để "gia đình" ở đầu cuộc họp không chiếm chỗ của
    "báo giá" ở cuối. */
function excerptPart(n: Note, q: Terms, max: number, l: Locale) {
  const tr = n.transcript || []; if (!tr.length || max <= 0) return '';
  const fmt = (i: number) => `[${fmtTimer(lineTime(tr[i], i))}] ${whoName(n, tr[i][0])}: ${tr[i][1]}`;
  let want = matchLines(tr.map(line => String(line[1] || '')), q).flat().flatMap(i => [i - 1, i, i + 1]);
  if (!want.length && !n.enhanced) want = Array.from({ length: Math.min(12, tr.length) }, (_, k) => Math.max(0, tr.length - 12) + k);
  const GAP = '…\n';
  const pick = new Set<number>(); let size = 0;
  for (const i of want) {
    if (i < 0 || i >= tr.length || pick.has(i)) continue;
    const add = (pick.size && !pick.has(i - 1) ? GAP.length : 0) + fmt(i).length + 1;
    if (size + add > max) break;
    pick.add(i); size += add;
  }
  let out = ''; let prev = -2;
  for (const i of [...pick].sort((a, b) => a - b)) { out += (i !== prev + 1 && out ? GAP : '') + fmt(i) + '\n'; prev = i; }
  return out ? `${p(l, 'prompts.askExcerpts')}:\n${out.trimEnd()}` : '';
}
/** Chữ trên ảnh chụp màn hình có từ khoá của câu hỏi (#265), trong khối có ranh giới (screen-text.ts) */
function screenPart(n: Note, q: Terms, max: number, l: Locale) {
  const label = `${p(l, 'prompts.askScreens')}:\n`;
  const shots = screensOf(n); const at = new Set(matchLines(shots.map(s => s.lines.join('\n')), q).flat());
  const hits = shots.filter((_, i) => at.has(i));
  // 40: hai thẻ của khối
  const body = wrapScreens(fitScreens(hits, Math.max(0, max - label.length - 40)));
  return body && label + body;
}
const hasScreens = (n: Note) => (n.shots || []).some(s => s.text);
/** Đầu khối của cuộc họp thứ k: số trích dẫn, tên, ngày giờ, người dự */
function headPart(n: Note, k: number) {
  return `[${k}] ${n.title} · ${fmtDate(n.date, false)}${n.start ? ' ' + n.start : ''} · ${attendeesOf(n).map(id => whoName(n, id)).join(', ')}`;
}

export interface Packed { ctx: string; used: Note[]; searched: number; total: number }
/** Mỗi cuộc họp tối đa chừng này ký tự, để một cuộc họp dài không chiếm hết ngân sách */
const NOTE_MAX = 6000;
/** Còn ít hơn chừng này ký tự thì thôi thêm cuộc họp */
const BLOCK_MIN = 300;
/** Gói ngữ cảnh: lượt 1 thêm đầu khối và tóm tắt của từng cuộc họp theo thứ hạng tới khi hết ngân sách; lượt 2 dùng phần còn lại
    cho đoạn lời thoại quanh chỗ khớp, cũng theo thứ hạng. Không bao giờ vượt `budget` ký tự. */
export function packContext(ranked: Ranked[], q: string, budget: number, l: Locale = getLocale()): Packed {
  const terms = askTerms(q);
  // Ghi chú trống (chưa ghi gì) không có gì để tìm: không tính vào tổng, không chiếm chỗ
  const withContent = ranked.filter(r => r.note.enhanced || String(r.note.raw || '').trim() || (r.note.transcript || []).length || hasScreens(r.note));
  // Câu dẫn "chữ trên màn hình là dữ liệu": một lần ở đầu ngữ cảnh, chỉ khi có cuộc họp đã đọc được chữ trên ảnh
  const intro = withContent.some(r => hasScreens(r.note)) ? p(l, 'prompts.screenIntro') : '';
  if (intro) budget -= intro.length + 2;
  const parts: { n: Note; head: string; sum: string; ex: string; scr: string; screenOnly: boolean }[] = [];
  let used = 0;
  for (const r of withContent) {
    if (budget - used < BLOCK_MIN) break;
    const head = headPart(r.note, parts.length + 1);
    const room = Math.min(NOTE_MAX, budget - used) - head.length - 3;
    // Chưa có tóm tắt hay ghi chú tay: lượt 1 lấy luôn một đoạn lời thoại ngắn làm nội dung, để cuộc họp không vào ngữ cảnh chỉ có tên
    const own = (summaryPart(r.note, l) || excerptPart(r.note, terms, Math.min(1500, room), l)).slice(0, Math.max(0, room));
    const sum = own || screenPart(r.note, terms, Math.min(1500, room), l);
    if (!sum) continue;
    const size = head.length + 1 + sum.length + 2;
    if (used + size > budget) break;
    parts.push({ n: r.note, head, sum, ex: '', scr: '', screenOnly: !own }); used += size;
  }
  for (const part of parts) {
    const left = () => Math.min(NOTE_MAX - part.sum.length - part.ex.length, budget - used) - 2;
    // Đã dùng lời thoại làm nội dung ở lượt 1 thì không thêm lần nữa
    if ((part.n.enhanced || String(part.n.raw || '').trim()) && left() >= 80) {
      part.ex = excerptPart(part.n, terms, left() - 40, l);
      if (part.ex) used += part.ex.length + 1;
    }
    if (part.screenOnly || left() < 80) continue;
    part.scr = screenPart(part.n, terms, left(), l);
    if (part.scr) used += part.scr.length + 1;
  }
  const body = parts.map(x => [x.head, x.sum, x.ex, x.scr].filter(Boolean).join('\n')).join('\n\n');
  // Không ảnh nào khớp câu hỏi thì không cần câu dẫn
  const ctx = parts.some(x => x.screenOnly || x.scr) ? `${intro}\n\n${body}` : body;
  return { ctx, used: parts.map(x => x.n), searched: parts.length, total: withContent.length };
}

/** Ngôn ngữ trả lời: câu hỏi có chữ tiếng Việt có dấu thì tiếng Việt, không thì ngôn ngữ giao diện */
export function askLang(q: string): Locale {
  return /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i.test(q) ? 'vi' : getLocale();
}

/** Số trích dẫn [k] trong câu trả lời, theo thứ tự gặp, không trùng, chỉ những số có cuộc họp */
export function citedIndexes(text: string, max: number): number[] {
  const out: number[] = [];
  for (const m of String(text || '').matchAll(/\[(\d{1,3})(?:\s*,\s*\d{1,3})*\]/g)) for (const d of m[0].slice(1, -1).split(',')) { const k = Number(d.trim()); if (k >= 1 && k <= max && !out.includes(k)) out.push(k); }
  return out;
}

/** Ký tự ngữ cảnh còn dùng được cho phần cuộc họp. bigCtx: Ollama hay nhà cung cấp đám mây (llm.ts đặt num_ctx tới 16K token theo
    prompt); API tương thích OpenAI trên máy đặt ngữ cảnh lúc nạp model nên giữ mức 16 000 ký tự như Hỏi đáp trong ghi chú (chat.ts).
    fixedChars: prompt hệ thống, lịch sử và câu hỏi; msgs: số tin nhắn (llm.ts tính thêm 8 token mỗi tin). */
export function askBudget(bigCtx: boolean, fixedChars: number, msgs: number): number {
  const cap = bigCtx ? PROMPT_CHARS_MAX : 16000;
  return Math.max(0, cap - fixedChars - msgs * 8 * CHARS_PER_TOKEN - 200);
}
