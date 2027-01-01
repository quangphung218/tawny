/* Nội dung biên bản gửi tới Slack, Notion (#155). Renderer dựng SendDoc theo lựa chọn của bảng Chọn phần (src/export/send-doc.ts, cùng
   kiểu ở src/platform/bridge.ts); từng nơi đổi nó ra dạng riêng (send-slack.ts, send-notion.ts). Module thuần, không import 'electron'. */

/** same: băm chữ gốc của việc, không kèm người làm và hạn. Giữ nguyên khi ẩn tên, để nhận ra đúng việc đó ở lần gửi sau. */
export interface SendTask { same?: string; text: string; owner: string; due: string; done: boolean }
export interface SendLine { time: string; who: string; text: string }
export type SendSection =
  | { kind: 'text' | 'bullets'; title: string; items: string[]; /** câu gốc của từng item, cùng thứ tự (#394) */ quotes?: (SendLine | null)[] }
  | { kind: 'tasks'; title: string; tasks: SendTask[] }
  | { kind: 'lines'; title: string; lines: SendLine[] };
/** Ngày giờ họp cho cột ngày của database Notion: YYYY-MM-DD hay YYYY-MM-DDTHH:mm:00, zone là múi giờ IANA */
export interface SendWhen { start: string; end?: string; zone?: string }
/** meta: các dòng dưới tiêu đề (ngày giờ, người dự, thư mục và nhãn) */
export interface SendDoc { title: string; meta: string[]; people: string[]; when: SendWhen | null; sections: SendSection[] }

const str = (v: unknown): v is string => typeof v === 'string';
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(str);
const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/;

const line = (x: unknown): x is SendLine => obj(x) && str(x.time) && str(x.who) && str(x.text);
function parseSection(s: unknown): SendSection | null {
  if (!obj(s) || !str(s.title)) return null;
  const { title } = s;
  if ((s.kind === 'text' || s.kind === 'bullets') && strs(s.items)) {
    const { items, quotes } = s; const at = items.map((_, i) => i).filter(i => items[i].trim()); const out = { kind: s.kind, title, items: at.map(i => items[i]) };
    if (quotes === undefined) return out;
    if (!Array.isArray(quotes) || quotes.length !== items.length || !quotes.every(q => q === null || line(q))) return null;
    return { ...out, quotes: at.map(i => quotes[i] && { time: quotes[i].time, who: quotes[i].who, text: quotes[i].text }) };
  }
  if (s.kind === 'tasks' && Array.isArray(s.tasks) && s.tasks.every(x => obj(x) && str(x.text) && str(x.owner) && str(x.due))) return { kind: 'tasks', title, tasks: s.tasks.map(x => ({ ...(str(x.same) && /^[\w:-]{1,64}$/.test(x.same) ? { same: x.same } : {}), text: x.text, owner: x.owner, due: x.due, done: x.done === true })) };
  if (s.kind === 'lines' && Array.isArray(s.lines) && s.lines.every(line)) return { kind: 'lines', title, lines: s.lines.map(x => ({ time: x.time, who: x.who, text: x.text })) };
  return null;
}
/** Kiểm dữ liệu từ renderer; sai dạng thì null */
export function parseSendDoc(raw: unknown): SendDoc | null {
  if (!obj(raw) || !str(raw.title) || !strs(raw.meta) || !strs(raw.people) || !Array.isArray(raw.sections)) return null;
  const sections = raw.sections.map(parseSection); if (sections.some(s => !s)) return null;
  const w = raw.when; const day = (v: unknown): v is string => str(v) && DATE.test(v);
  const when = obj(w) && day(w.start) ? { start: w.start, ...(day(w.end) ? { end: w.end } : {}), ...(str(w.zone) && w.zone ? { zone: w.zone } : {}) } : null;
  return { title: raw.title.replace(/\s+/g, ' ').trim(), meta: raw.meta.filter(x => x.trim()), people: raw.people.filter(x => x.trim()), when, sections: sections as SendSection[] };
}

/** Cắt chữ thành các đoạn có size() không quá max. Cắt ở khoảng trắng gần cuối nếu có, không cắt giữa một ký tự (cặp surrogate).
    Ghép các đoạn lại đúng bằng chữ gốc. */
export function pieces(text: string, max: number, size: (ch: string) => number = ch => ch.length): string[] {
  const out: string[] = []; let cur = ''; let used = 0;
  for (const ch of text) {
    const n = size(ch);
    if (used + n > max) {
      const at = Math.max(cur.lastIndexOf(' '), cur.lastIndexOf('\n')) + 1; const cut = at > cur.length / 2 ? at : cur.length;
      out.push(cur.slice(0, cut)); cur = cur.slice(cut); used = 0; for (const c of cur) used += size(c);
    }
    cur += ch; used += n;
  }
  if (cur) out.push(cur);
  return out;
}
