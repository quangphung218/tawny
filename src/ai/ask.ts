import { fmtDate, fmtTimer } from '../core/format';
import { allLocales, getLocale, type Locale } from '../i18n';
import { noteSearchText, whoName } from '../data/query';
import type { Note } from '../data/types';
import { lineTime } from '../transcript/times';
import { CHARS_PER_TOKEN, PROMPT_CHARS_MAX } from './llm';
import { p } from './prompts';
import { fitScreens, screensOf, wrapScreens } from './screen-text';

/* =====================================================================
   HỎI NHIỀU CUỘC HỌP (#64): chọn ghi chú liên quan tới câu hỏi rồi gói vào ngữ cảnh vừa ngân sách của model.
   Thuần (không gọi model, không đụng DOM) để unit test; screens/ask.ts gọi model và vẽ khung hỏi.
   ===================================================================== */

/** Từ quá phổ biến, không giúp chọn cuộc họp: của mọi ngôn ngữ (từ điển ask.stopwords), vì câu hỏi có thể khác ngôn ngữ giao diện */
let stop: Set<string> | null = null;
const STOP = () => stop || (stop = new Set(allLocales('ask.stopwords').join(' ').split(/\s+/).filter(Boolean)));

/** Từ khoá của câu hỏi: chữ thường, bỏ dấu câu và từ phổ biến, không trùng */
export function askKeywords(q: string): string[] {
  const words = String(q || '').normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2 && !STOP().has(w));
  return [...new Set(words)];
}

const count = (hay: string, kw: string) => { let k = 0; let i = hay.indexOf(kw); while (i >= 0 && k < 20) { k++; i = hay.indexOf(kw, i + kw.length); } return k; };
const daysBetween = (a: string, b: string) => Math.abs((Date.parse(a) - Date.parse(b)) / 86400000) || 0;

export interface Ranked { note: Note; score: number; hits: number }
/** Xếp ghi chú theo câu hỏi: khớp từ khoá (tên cuộc họp nặng gấp 3) cộng điểm gần đây. Không khớp từ nào vẫn xếp theo ngày,
    sau mọi ghi chú có khớp ("Tuần này tôi bỏ lỡ gì?" không có từ khoá nào trong ghi chú nhưng vẫn cần cuộc họp gần nhất). */
export function rankNotes(notes: Note[], q: string, today: string): Ranked[] {
  const kws = askKeywords(q);
  return notes.map(note => {
    const text = kws.length ? noteSearchText(note) : ''; const title = String(note.title || '').toLowerCase();
    let hits = 0; for (const kw of kws) hits += count(text, kw) + 2 * count(title, kw);
    const recency = 1 / (1 + daysBetween(today, note.date) / 14);
    return { note, hits, score: (hits ? 10 + Math.log2(1 + hits) * 4 : 0) + recency };
  }).sort((a, b) => b.score - a.score || (b.note.date + (b.note.start || '')).localeCompare(a.note.date + (a.note.start || '')));
}

/** Phần tóm tắt của một ghi chú: bản AI nếu có, không thì ghi chú tay */
function summaryPart(n: Note, l: Locale) {
  const e = n.enhanced;
  if (e) {
    const list = (label: string, xs: string[]) => xs && xs.length ? `\n${label}:\n${xs.map(x => `- ${x}`).join('\n')}` : '';
    return `${p(l, 'prompts.askSummary')}: ${e.summary || ''}${list(p(l, 'prompts.askPoints'), e.points)}${list(p(l, 'prompts.askDecisions'), e.decisions)}${list(p(l, 'prompts.askActions'), (e.actions || []).map(a => `${a.text} (${whoName(n, a.owner)})${a.done ? ' ✓' : ''}`))}`;
  }
  const raw = String(n.raw || '').trim();
  return raw ? `${p(l, 'prompts.askNotes')}: ${raw.slice(0, 1200)}` : '';
}
/** Đoạn lời thoại quanh chỗ khớp từ khoá (một dòng trước, một dòng sau); không khớp mà chưa có tóm tắt thì lấy các dòng cuối */
function excerptPart(n: Note, kws: string[], max: number, l: Locale) {
  const tr = n.transcript || []; if (!tr.length || max <= 0) return '';
  const fmt = (i: number) => `[${fmtTimer(lineTime(tr[i], i))}] ${whoName(n, tr[i][0])}: ${tr[i][1]}`;
  const pick = new Set<number>();
  if (kws.length) tr.forEach((line, i) => { const s = String(line[1] || '').toLowerCase(); if (kws.some(k => s.includes(k))) { pick.add(i - 1); pick.add(i); pick.add(i + 1); } });
  if (!pick.size && !n.enhanced) for (let i = Math.max(0, tr.length - 12); i < tr.length; i++) pick.add(i);
  const idx = [...pick].filter(i => i >= 0 && i < tr.length).sort((a, b) => a - b);
  let out = ''; let prev = -2;
  for (const i of idx) { const s = (i !== prev + 1 && out ? '…\n' : '') + fmt(i) + '\n'; if (out.length + s.length > max) break; out += s; prev = i; }
  return out ? `${p(l, 'prompts.askExcerpts')}:\n${out.trimEnd()}` : '';
}
/** Chữ trên ảnh chụp màn hình có từ khoá của câu hỏi (#265), trong khối có ranh giới (screen-text.ts) */
function screenPart(n: Note, kws: string[], max: number, l: Locale) {
  const label = `${p(l, 'prompts.askScreens')}:\n`;
  const hits = screensOf(n).filter(s => s.lines.some(x => { const low = x.toLowerCase(); return kws.some(k => low.includes(k)); }));
  // 40: hai thẻ của khối
  const body = wrapScreens(fitScreens(hits, Math.max(0, max - label.length - 40)));
  return body && label + body;
}
const hasScreens = (n: Note) => (n.shots || []).some(s => s.text);
/** Đầu khối của cuộc họp thứ k: số trích dẫn, tên, ngày giờ, người dự */
function headPart(n: Note, k: number) {
  return `[${k}] ${n.title} · ${fmtDate(n.date, false)}${n.start ? ' ' + n.start : ''} · ${(n.attendees || []).map(id => whoName(n, id)).join(', ')}`;
}

export interface Packed { ctx: string; used: Note[]; searched: number; total: number }
/** Mỗi cuộc họp tối đa chừng này ký tự, để một cuộc họp dài không chiếm hết ngân sách */
const NOTE_MAX = 6000;
/** Còn ít hơn chừng này ký tự thì thôi thêm cuộc họp */
const BLOCK_MIN = 300;
/** Gói ngữ cảnh: lượt 1 thêm đầu khối và tóm tắt của từng cuộc họp theo thứ hạng tới khi hết ngân sách; lượt 2 dùng phần còn lại
    cho đoạn lời thoại quanh chỗ khớp, cũng theo thứ hạng. Không bao giờ vượt `budget` ký tự. */
export function packContext(ranked: Ranked[], q: string, budget: number, l: Locale = getLocale()): Packed {
  const kws = askKeywords(q);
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
    const own = (summaryPart(r.note, l) || excerptPart(r.note, kws, Math.min(1500, room), l)).slice(0, Math.max(0, room));
    const sum = own || screenPart(r.note, kws, Math.min(1500, room), l);
    if (!sum) continue;
    const size = head.length + 1 + sum.length + 2;
    if (used + size > budget) break;
    parts.push({ n: r.note, head, sum, ex: '', scr: '', screenOnly: !own }); used += size;
  }
  for (const part of parts) {
    const left = () => Math.min(NOTE_MAX - part.sum.length - part.ex.length, budget - used) - 2;
    // Đã dùng lời thoại làm nội dung ở lượt 1 thì không thêm lần nữa
    if ((part.n.enhanced || String(part.n.raw || '').trim()) && left() >= 80) {
      part.ex = excerptPart(part.n, kws, left() - 40, l);
      if (part.ex) used += part.ex.length + 1;
    }
    if (part.screenOnly || left() < 80) continue;
    part.scr = screenPart(part.n, kws, left(), l);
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
