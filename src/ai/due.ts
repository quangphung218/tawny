import type { Locale } from '../i18n';

/* =====================================================================
   Hạn của việc cần làm (#156): chữ tự do model trả ("thứ Sáu", "10/12", "2026-12-10") thành ngày YYYY-MM-DD, tính từ ngày họp.
   Chỉ nhận khi đọc hết được câu và ra đúng một ngày; còn chữ lạ, khoảng ngày, hay nhiều cách hiểu thì trả '' (không đoán).
   Giờ trong câu bị bỏ: hạn là cả ngày, không có múi giờ.
   ===================================================================== */

const DAY = 86400000;
/** Ngày dương lịch tính bằng UTC để cộng trừ ngày không lệch khi đổi giờ mùa hè */
const utc = (y: number, m: number, d: number): number | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1970 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() : null;
};
/** YYYY-MM-DD của một ngày có thật */
export function isDay(v: unknown): v is string { const m = typeof v === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return !!m && utc(+m[1], +m[2], +m[3]) !== null; }
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const MONTHS = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sept?(?:ember)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];
const MONTH = `(${MONTHS.join('|')})`;
const monthOf = (s: string) => MONTHS.findIndex(m => new RegExp(`^${m}$`).test(s)) + 1;
/** Thứ Hai = 1 … Chủ nhật = 7 */
const WEEKDAYS: [RegExp, number][] = [
  [/\b(?:thu (?:hai|2)|t2|monday|mon)\b/, 1], [/\b(?:thu (?:ba|3)|t3|tuesday|tues?)\b/, 2], [/\b(?:thu (?:tu|4)|t4|wednesday|wed)\b/, 3],
  [/\b(?:thu (?:nam|5)|t5|thursday|thu(?:rs?)?(?! \w))\b/, 4], [/\b(?:thu (?:sau|6)|t6|friday|fri)\b/, 5], [/\b(?:thu (?:bay|7)|t7|saturday|sat)\b/, 6],
  [/\b(?:chu nhat|cn|sunday|sun)\b/, 7],
];
const COUNT: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5, one: 1, a: 1, two: 2, three: 3, four: 4, five: 5 };
const N = `(\\d{1,3}|${Object.keys(COUNT).join('|')})`;
const num = (s: string) => COUNT[s] ?? +s;

/** Chữ thường, bỏ dấu tiếng Việt. "tới" đổi trước thành "sap toi" để không lẫn với "tối". */
function plain(s: string) {
  return s.normalize('NFC').toLowerCase().replace(/(?<!\p{L})tới(?!\p{L})/gu, 'sap_toi').replace(/đ/g, 'd').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
}

/**
 * Ngày của câu hạn `raw`. date: ngày họp YYYY-MM-DD; lang: ngôn ngữ cuộc họp, quyết định 10/12 là ngày/tháng (vi) hay tháng/ngày (en).
 * Không chắc thì ''.
 */
export function parseDue(raw: unknown, date: string, lang: Locale): string {
  if (typeof raw !== 'string') return '';
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const base = b && utc(+b[1], +b[2], +b[3]);
  if (base === null) return '';
  const later = (t: number | null) => (t !== null && t >= base ? t : null);

  // Mốc thời gian ISO có múi giờ: ngày theo múi giờ của máy
  const stamp = /^\s*(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})\s*$/i.exec(raw);
  if (stamp) {
    const [y, m, d] = stamp[1].split('-').map(Number); const at = new Date(raw.trim().replace(' ', 'T'));
    return utc(y, m, d) !== null && !Number.isNaN(at.getTime()) && localISO(at) >= date ? localISO(at) : '';
  }

  let s = plain(raw);
  const found: (number | null)[] = [];
  /** Lấy mẫu `re` ra khỏi câu; f trả ngày, null là mẫu đúng dạng nhưng không ra ngày chắc chắn */
  const take = (re: RegExp, f: (m: RegExpExecArray) => number | null) => {
    for (let m = re.exec(s); m; m = re.exec(s)) { found.push(f(m)); s = `${s.slice(0, m.index)} ; ${s.slice(m.index + m[0].length)}`; }
  };
  /** Ngày/tháng không có năm: năm họp; đã qua thì năm sau, chỉ khi còn trong 180 ngày */
  const noYear = (m: number, d: number) => {
    const y = new Date(base).getUTCFullYear(); const same = later(utc(y, m, d));
    if (same !== null) return same;
    const next = utc(y + 1, m, d);
    return utc(y, m, d) !== null && next !== null && next - base <= 180 * DAY ? next : null;
  };
  const withYear = (y: number, m: number, d: number) => later(utc(y < 100 ? 2000 + y : y, m, d));
  const numeric = (a: number, c: number, y?: number) => {
    const [d, m] = lang === 'vi' ? [a, c] : [c, a];
    const ok = m >= 1 && m <= 12; // Tháng > 12: chỉ còn một cách đọc là đảo lại
    const [dd, mm] = ok ? [d, m] : [m, d];
    return y === undefined ? noYear(mm, dd) : withYear(y, mm, dd);
  };

  take(/(?<![\d/.-])(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:t\d{2}:\d{2}(?::\d{2})?)?(?![\d/.-])/, m => withYear(+m[1], +m[2], +m[3]));
  take(/(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/.-])/, m => numeric(+m[1], +m[3], +m[4]));
  take(/(?<![\d/.-])(\d{1,2})\/(\d{1,2})(?![\d/.-])/, m => numeric(+m[1], +m[2]));
  take(/(?<![\d-])(?:(?:ngay|mung|mong) )?(\d{1,2}) thang (\d{1,2})(?:(?:,)? (?:nam )?(\d{4}))?(?!\d)/, m => (m[3] ? withYear(+m[3], +m[2], +m[1]) : noYear(+m[2], +m[1])));
  take(new RegExp(`\\b${MONTH}\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?(?![\\d-])`), m => (m[3] ? withYear(+m[3], monthOf(m[1]), +m[2]) : noYear(monthOf(m[1]), +m[2])));
  take(new RegExp(`(?<![\\d-])(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}\\b\\.?(?:,? (\\d{4}))?(?!\\d)`), m => (m[3] ? withYear(+m[3], monthOf(m[2]), +m[1]) : noYear(monthOf(m[2]), +m[1])));
  // Ngày cuối tháng, hết tháng: ngày cuối cùng. "cuối tháng", "end of month" không rõ ngày nào nên không nhận
  take(/\b(?:ngay cuoi(?: cung(?: cua)?)? thang|het thang|last day of (?:the |this )?month|eom)(?: nay)?\b/, () => { const d = new Date(base); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0); });
  // "ngày 20", "the 20th": tháng này, đã qua thì tháng sau
  take(/\b(?:ngay|mung|mong) (\d{1,2})(?![\d/.-])(?! (?:nua|toi|tiep))|\bthe (\d{1,2})(?:st|nd|rd|th)\b/, m => {
    const d = new Date(base); const day = +(m[1] || m[2]); const y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1;
    return later(utc(y, mo, day)) ?? (day < d.getUTCDate() ? (mo === 12 ? utc(y + 1, 1, day) : utc(y, mo + 1, day)) : null);
  });
  take(/\b(?:ngay kia|ngay mot|the day after tomorrow|day after tomorrow)\b/, () => base + 2 * DAY);
  take(/\b(?:ngay mai|mai|tomorrow|tmr)\b/, () => base + DAY);
  take(/\b(?:hom nay|trong ngay|(?:sang|trua|chieu|toi) nay|today|tonight|this (?:morning|afternoon|evening))\b/, () => base);
  take(new RegExp(`\\b(?:(?:trong|sau|within|in)(?: vong)? )${N} (ngay|days?|tuan|weeks?)\\b(?: (?:nua|toi|sap_toi))?|\\b${N} (ngay|tuan) nua\\b`), m => base + num(m[1] || m[3]) * (/^(?:tuan|week)/.test(m[2] || m[4]) ? 7 : 1) * DAY);

  const today = new Date(base).getUTCDay() || 7;
  const wdays: number[] = [];
  for (const [re, wd] of WEEKDAYS) {
    const m = re.exec(s); if (!m) continue;
    // Tiền tố, hậu tố tiếng Anh và tiếng Việt quanh tên thứ
    const around = new RegExp(`(?:\\b(next|this|coming) )?${re.source}(?: (tuan sau|tuan sap_toi|tuan nay|next week|this week|sap_toi|nay))?`).exec(s)!;
    const mod = around[2] || around[1] || '';
    s = `${s.slice(0, around.index)} ; ${s.slice(around.index + around[0].length)}`;
    wdays.push(wd);
    const ahead = (wd - today + 7) % 7;
    let at: number | null;
    if (/^tuan s|^next week$/.test(mod)) at = mod === 'next week' && wd === 7 ? null : base + (7 - today + wd) * DAY; // tuần bắt đầu thứ Hai; Sunday next week tuỳ nước
    else if (mod === 'next') at = null; // "next Friday": tuần này hay tuần sau đều có người dùng
    else if (/^(?:tuan nay|this week|this|nay)$/.test(mod)) at = wd > today ? base + ahead * DAY : null;
    else if (mod === 'sap_toi' || mod === 'coming') at = base + (ahead || 7) * DAY;
    else at = ahead ? base + ahead * DAY : null; // đúng thứ của ngày họp: hôm nay hay tuần sau, không rõ
    // Thứ đi kèm ngày cụ thể ("thứ Sáu 18/12") chỉ để đối chiếu
    if (!found.length) found.push(at);
  }

  // Phần còn lại chỉ được là giờ và từ đệm; còn chữ khác ("sau khi ký", "hoặc", "-") thì không chắc
  const rest = s
    .replace(/\b\d{1,2}(?::\d{2}| ?h ?(?:\d{2})?| gio(?: \d{1,2}(?: phut)?)?)(?: ?(?:am|pm))?(?![\d\w])|\b\d{1,2} ?(?:am|pm)\b/g, ' ')
    .replace(/\b(?:end of (?:the )?day|close of business|cuoi ngay|het ngay|eod|cob)\b/g, ' ')
    .replace(/\b(?:truoc|trong|cham nhat|muon nhat|han chot|han|vao|luc|ngay|den|la|buoi|sang|trua|chieu|toi|by|before|due|on|at|until|no later than|deadline|noon|morning|afternoon|evening|the)\b/g, ' ')
    .replace(/[\s;:,.()[\]]+/g, '');
  if (rest || !found.length || found.some(f => f === null)) return '';
  const at = found[0] as number;
  if (found.some(f => f !== at) || wdays.some(wd => (new Date(at).getUTCDay() || 7) !== wd)) return '';
  return iso(at);
}

/** Câu hạn ở cuối chữ của việc, như prompts.due ghi: "Gửi báo cáo (hạn: thứ Sáu)" */
const DUE_TAIL = /\s*\((hạn|due)\s*:?\s+((?:[^()]|\([^()]*\))+)\)\s*$/iu;
export function dueTail(text: string): string | null { const m = DUE_TAIL.exec(text.normalize('NFC')); return m ? m[2].trim() : null; }
/** Hạn đọc từ cuối chữ của việc. Chữ "hạn" hay "due" cho biết ngôn ngữ cuộc họp lúc ghi câu đó. */
export function tailDue(text: string, date: string): string {
  const m = DUE_TAIL.exec(text.normalize('NFC')); return m ? parseDue(m[2], date, m[1].toLowerCase() === 'due' ? 'en' : 'vi') : '';
}
/** Đúng đoạn chữ ghi hạn ở cuối, kèm khoảng trắng đứng trước; '' khi không có */
export function rawDueTail(text: string): string { return DUE_TAIL.exec(text.normalize('NFC'))?.[0] || ''; }
export function withoutDueTail(text: string): string { return text.normalize('NFC').replace(DUE_TAIL, '').trim(); }
