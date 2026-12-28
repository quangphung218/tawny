import { recCfg } from '../config/recording';
import { state } from '../core/state';
import { hasCjk } from '../core/cjk';
import { allLocales } from '../i18n';
import { kanaNames } from './kana';
import { isCompound } from './owner-names';
import { whoName } from './query';
import { isSpeakerId, placeholderTest } from './speaker-names';
import type { Note } from './types';

/* =====================================================================
   TÊN VÀ THUẬT NGỮ CỦA MỘT CUỘC HỌP (#287 mục 4): các từ phải giữ nguyên khi dịch, dùng cho cả dịch trực tiếp lẫn dịch sau cuộc họp.
   App tự lấy từ người dự, tiêu đề và Ghi chú của tôi mỗi lần đọc, nên danh sách theo kịp khi người dùng sửa ghi chú. Ghi chú chỉ lưu phần
   người dùng đổi: từ thêm (terms.add) và từ đã bỏ (terms.del).
   Từ điển riêng (Cài đặt) là danh sách từ khác, cho phần chép lời của mọi cuộc họp: không hiện ở đây nhưng vẫn được giữ nguyên khi dịch.
   ===================================================================== */
export const MAX_TERMS = 60;
export const TERM_MAX = 60;
export const cleanTerm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, TERM_MAX).trim();
const key = (s: string) => cleanTerm(s).toLowerCase();

/** Từ thường hay viết hoa trong tiêu đề và đầu câu: không phải tên */
const COMMON = new Set(('a an and the of for to in on at with my our your new old q1 q2 q3 q4 am pm ok todo tbd fyi '
  + 'meeting meetings sync standup daily weekly monthly quarterly annual review reviews planning plan plans kickoff call calls demo retro retrospective interview onboarding training workshop session agenda notes note update updates status report reports project projects team teams product design sales marketing budget finance roadmap launch release sprint strategy discussion follow follow-up catch-up checkin check-in customer client partner internal external general action actions items decision decisions question questions next steps goal goals summary overview '
  + 'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december').split(' '));
/** Từ tiếng Việt thường gặp. Đứng sau một tên thì là phần của tên đó ("Lan Anh") */
const COMMON_VI = new Set(('họp buổi cuộc giao ban báo cáo kế hoạch trao đổi phỏng vấn đánh giá tổng kết tuần tháng năm quý ngày dự án nhóm phòng công ty khách hàng thứ hai ba tư sáu bảy chủ nhật mục tiêu nội dung quyết định việc cần làm câu hỏi ghi chú tôi mình anh chị em bạn').split(' '));
const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’&+-]*/gu;
/** Viết tắt, tên có chữ hoa ở giữa hay kèm số: API, GitHub, iOS, GPT-5 */
const strong = (w: string) => (w.match(/\p{Lu}/gu) || []).length > 1 || (/\p{Lu}/u.test(w) && /\d/.test(w));
const capital = (w: string) => /^\p{Lu}[\p{Ll}\p{M}]/u.test(w);


/** Tên và từ riêng trong chữ người dùng gõ. Từ viết hoa ở đầu câu không tính, vì từ nào đứng đầu câu cũng viết hoa; title: ở tiêu đề thì
    tính khi là chữ không dấu và không phải từ thường gặp ("Contour weekly") */
export function properWords(text: string, title = false): string[] {
  const out: string[] = [];
  for (const line of text.normalize('NFC').split('\n')) {
    let run: string[] = []; let end = -1;
    const flush = () => { if (run.length) out.push(run.join(' ')); run = []; };
    for (const m of line.matchAll(TOKEN)) {
      const w = m[0].replace(/['’&+-]+$/, ''); const gap = line.slice(end < 0 ? 0 : end, m.index); const first = end < 0 || /[.!?:;]\s*$/.test(gap);
      const low = w.toLowerCase(); const joined = run.length > 0 && gap === ' ';
      const ok = !COMMON.has(low) && (joined || !COMMON_VI.has(low)) && w.length > 1 && (strong(w) || (capital(w) && (!first || (title && /^[A-Za-z]+$/.test(w)))));
      if (!ok || gap !== ' ') flush();
      if (ok) run.push(w);
      end = m.index + m[0].length;
    }
    flush();
  }
  return [...new Set(out)];
}

/** Tên người dự, kể cả người dùng khi đã đặt Tên hiển thị */
function people(n: Note): string[] {
  const skip = placeholderTest();
  return [...(n.attendees || []).filter(id => id !== 'me' && !(isSpeakerId(id) && whoName(n, id) === id)).map(id => cleanTerm(String(whoName(n, id)))).filter(x => x && !skip(x.toLowerCase())), cleanTerm(String(state.settings.name || ''))].filter(Boolean);
}
/** Tiêu đề do người dùng hay lịch đặt; bỏ phần app tự đặt cho bản ghi nhanh ("Recording 21:54 Dec 28") và file tải lên */
function ownTitle(n: Note): string {
  if (allLocales('transcript.import.defaultTitle').includes(n.title)) return '';
  for (const s of allLocales('recording.quickTitle')) {
    const head = s.split('{')[0]!; if (!n.title.startsWith(head)) continue;
    const rest = n.title.slice(head.length); const cut = rest.replace(/^\d{1,2}[:.]\d{2}(\s[AP]M)?\s+(\p{L}+ \d{1,2}|\d{1,2}[^\s\d]\d{1,2}|\d{1,2} \p{L}+( \d{1,2})?)/u, ''); if (cut !== rest) return cut;
  }
  return n.title;
}
/** Danh sách hiện ở hộp Tên và thuật ngữ */
export function termsOf(n: Note): string[] {
  const del = new Set((n.terms?.del || []).map(key)); const out = new Map<string, string>();
  const put = (x: string) => { const k = key(x); if (k && !out.has(k)) out.set(k, cleanTerm(x)); };
  for (const x of n.terms?.add || []) put(x);
  for (const x of [...people(n), ...properWords(ownTitle(n), true), ...properWords(n.raw || '')]) if (!del.has(key(x))) put(x);
  return [...out.values()].slice(0, MAX_TERMS);
}
/** Trả false khi từ đã có hay rỗng */
export function addTerm(n: Note, raw: string): boolean {
  const w = cleanTerm(raw); const k = key(w); if (!w || termsOf(n).some(x => key(x) === k)) return false;
  n.terms = { add: [w, ...(n.terms?.add || [])], del: (n.terms?.del || []).filter(x => key(x) !== k) }; return true;
}
export function removeTerm(n: Note, w: string) {
  const k = key(w); n.terms = { add: (n.terms?.add || []).filter(x => key(x) !== k), del: [...(n.terms?.del || []).filter(x => key(x) !== k), w] };
}

/** Mọi cách gọi phải giữ nguyên: cả cụm, và từng phần viết hoa của tên. Lời mời lịch ghi họ tên đầy đủ, người họp gọi nhau bằng một phần của tên */
export function keepWords(n: Note): string[] {
  const del = new Set((n.terms?.del || []).map(key));
  const all = [...termsOf(n), ...String(recCfg().vocab || '').split('\n').map(cleanTerm).filter(x => x && !del.has(key(x)))];
  return [...new Set(all.flatMap(x => [x, ...x.split(/\s+/).filter(w => /^\p{Lu}/u.test(w) && !del.has(key(w)))]))].filter(x => x.length > 1);
}
/** Từ có mặt trong câu, đứng riêng. Chữ Nhật viết liền nên chữ kề bên là chữ Nhật thì vẫn là đứng riêng ("Lanさん") */
export function namesIn(text: string, all: string[]): string[] {
  const inWord = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c) && !hasCjk(c);
  const has = (x: string) => { for (let i = text.indexOf(x); i >= 0; i = text.indexOf(x, i + 1)) if (!inWord(text[i - 1]) && !inWord(text[i + x.length])) return true; return false; };
  return [...new Set(all.map(x => x.trim()).filter(x => x.length > 1))].filter(has);
}
/** "Mai gặp nhau nhé": ngày mai, không phải người tên Mai */
const TOMORROW = /^mai (mình|gặp|họp|em|anh|chị|chúng|ta|tôi|là|nhé|nha|lại|tiếp)$/;
/** Mọi chỗ có chữ này trong câu đều là chữ đầu câu của một từ khác ("Phương án này ổn"): không phải tên, phải dịch */
function onlyCompound(text: string, name: string): boolean {
  if (/\s/.test(name) || !/^\p{Lu}/u.test(name)) return false;
  let seen = false;
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) {
    if (/[\p{L}\p{N}]$/u.test(text.slice(0, i)) || /^[\p{L}\p{N}]/u.test(text.slice(i + name.length))) continue;
    const next = /^\s+(\p{Ll}[\p{L}\p{M}]*)/u.exec(text.slice(i + name.length))?.[1]; if (!next || !/(^|[.!?…]\s*)$/.test(text.slice(0, i)) || !(isCompound(name, next) || TOMORROW.test(`${name.toLowerCase()} ${next}`))) return false;
    seen = true;
  }
  return seen;
}
export interface AskWords { names: string[]; alias?: [from: string, name: string, read: string][] }
/** Phần tên gửi kèm một câu. all: keepWords(n), tính một lần cho cả lượt dịch */
export function wordsFor(text: string, all: string[]): AskWords {
  const alias = kanaNames(text, all); return { names: namesIn(text, all).filter(x => !onlyCompound(text, x)), ...(alias.length ? { alias } : {}) };
}
