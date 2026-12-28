import { dateISO, dayOffsetISO, hm, now, nowHM, todayISO } from '../core/clock';
import { rec, state } from '../core/state';
import { PEOPLE } from './sample';
import type { ActionItem, Note } from './types';
import { allLocales, getLocale, t } from '../i18n';
import { pickTemplate } from '../docs/templates';

/* ---------- Tra cứu và sắp xếp dữ liệu ---------- */
/* 'me' là người dùng máy này (whisper gán mọi câu cho 'me'), nên lấy Tên hiển thị trong Cài đặt thay vì tên mẫu.
   Tên trống (ob-finish lưu '' khi người dùng bỏ trống) hay tên tạm cũ 'bạn' của dữ liệu cũ (common.you ở mọi ngôn ngữ)
   không hợp để ghi vào lời thoại hay file xuất: dùng common.me ("Me"/"Tôi") theo ngôn ngữ giao diện. */
export function myName() { const v = String(state.settings?.name || '').trim(); return !v || allLocales('common.you').includes(v.toLowerCase()) ? t('common.me') : v; }
/** Tên dùng để chào (Trang chủ): bỏ trống tên ở phần làm quen thì gọi "you" / "bạn" theo ngôn ngữ đang dùng */
export function greetName() { const v = String(state.settings?.name || '').trim(); return !v || allLocales('common.you').includes(v.toLowerCase()) ? t('common.you') : v; }
export function personName(id) { if (id === 'me') return myName(); return (PEOPLE[id] && PEOPLE[id].name) || id; }
/** Thư mục của người dùng theo id; id rỗng hoặc đã xoá thì undefined (không thư mục). */
export function folderOf(id) { return (state.folders || []).find(f => f.id === id); }
export function templateOf(id) { return state.templates.find(tp => tp.id === id); }
export function noteById(id) { return state.notes.find(n => n.id === id); }
export function uid(prefix) { return prefix + '-' + Math.random().toString(36).slice(2, 8); }
export function minutesOf(hm) { if (!hm) return 0; const [h, m] = hm.split(':').map(Number); return h * 60 + m; }
type Span = Pick<Note, 'date' | 'start' | 'end' | 'endDate'>;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Số phút tròn từ lúc hhmm của ngày iso (cộng thêm plus ngày) tới bây giờ; âm là chưa tới */
function minutesSince(iso: string, hhmm: string, plus = 0): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor((now().getTime() - new Date(y, m - 1, d + plus, 0, minutesOf(hhmm)).getTime()) / 60000);
}
/** Số phút từ giờ bắt đầu của cuộc họp tới bây giờ, tính cả ngày; âm là chưa bắt đầu */
export function minutesPastStart(n: Span): number { return minutesSince(n.date, n.start); }
/** Số phút từ giờ kết thúc của cuộc họp tới bây giờ, tính cả ngày (#304); âm là chưa kết thúc. Mọi chỗ hỏi "đã kết thúc chưa" dùng hàm này:
    end chỉ là HH:MM, cuộc họp có thể kết thúc lúc 00:00, sau 0 giờ hay vài ngày sau. */
export function minutesPastEnd(n: Span): number {
  if (!n.end) return minutesPastStart(n);
  if (n.endDate && DAY_RE.test(n.endDate) && n.endDate > n.date) return minutesSince(n.endDate, n.end);
  return minutesSince(n.date, n.end, minutesOf(n.end) < minutesOf(n.start) ? 1 : 0);
}
/** Sự kiện dài từ 24 giờ (ca trực, hội thảo): không phải "cuộc họp hiện tại" khi có cuộc họp khác, và ghi âm nhanh không ghi vào đó */
export function isLongEvent(n: Span): boolean { return minutesPastStart(n) - minutesPastEnd(n) >= 1440; }
/** Cuộc họp trong lịch bắt đầu từ hôm trước và chưa kết thúc */
const spansToday = (n: Note) => n.calendar && n.date < todayISO() && minutesPastEnd(n) < 0;
/** Ghi chú thuộc hôm nay: của ngày hôm nay, hoặc cuộc họp trong lịch từ hôm trước còn đang diễn ra */
export function inToday(n: Note): boolean { return n.date === todayISO() || spansToday(n); }
/** Giờ của lịch ở lần đồng bộ gần nhất (calendar/sync.ts). Ghi chú đang ghi hay đã ghi giữ giờ của nó, nên giờ của lịch có thể khác.
    Chỉ trong bộ nhớ: app mở lại thì đồng bộ ngay */
const calTimes = new WeakMap<Note, Span>();
export function setCalendarTimes(n: Note, at: Span) { calTimes.set(n, at); }
/** Bản ghi đã dài seconds giây của ghi chú gắn lịch: đã quá giờ kết thúc hơn 5 phút. Lịch đã dời giờ kết thúc ra sau thì tính
    theo lịch (#359). Ghi chú của ngày khác chỉ tính khi bắt đầu ghi trước giờ kết thúc (ghi qua 0 giờ); ghi thêm vào ghi chú cũ thì không. */
export function recPastCalendarEnd(n: Note, seconds: number): boolean {
  if (!n.calendar || !n.end) return false;
  const at = calTimes.get(n);
  const past = Math.min(minutesPastEnd(n), at ? minutesPastEnd(at) : Infinity);
  return past > 5 && (n.date === todayISO() || seconds >= past * 60);
}
export function dateGroup(iso) {
  const today = todayISO();
  if (iso === today) return t('data.date.today'); if (iso === dayOffsetISO(-1)) return t('data.date.yesterday');
  const diff = ((new Date(today) as any) - (new Date(iso) as any)) / 86400000;
  if (diff <= 7) return t('data.date.thisWeek'); if (diff <= 30) return t('data.date.thisMonth'); return t('data.date.earlier');
}
export function meetingStatus(n) {
  /* Đang ghi đúng ghi chú này thì luôn 'live', kể cả ghi chú không gắn lịch hay của ngày khác (#215) */
  if (rec.active && rec.noteId === n.id) return 'live';
  if (!n.calendar || !inToday(n)) return n.enhanced ? 'done' : (n.raw || n.transcript.length ? 'raw' : 'empty');
  if (minutesPastEnd(n) >= 0) return n.enhanced ? 'done' : 'raw';
  const past = minutesPastStart(n);
  /* Đã tới giờ bắt đầu, chưa tới giờ kết thúc, chưa ghi: 'ongoing' (#168), để "Sắp bắt đầu" không đếm ngược ra số âm */
  if (past >= 0) return 'ongoing';
  if (past >= -20) return 'soon';
  return 'later';
}
/** Mới nhất lên đầu. Khoá ngày + giờ ghép một lần cho mỗi ghi chú thay vì mỗi lần so (ô tìm gọi mỗi phím, #152); sort ổn định nên thứ tự như cũ. */
export function sortedNotes() {
  const keyed = state.notes.map(n => ({ n, k: n.date + (n.start || '00:00') }));
  return keyed.sort((a, b) => b.k.localeCompare(a.k)).map(x => x.n);
}
export function allActions() { const out: { note: Note; action: ActionItem; index: number }[] = []; sortedNotes().forEach(n => (n.enhanced ? n.enhanced.actions : []).forEach((a, i) => out.push({ note: n, action: a, index: i }))); return out; }
export function openActions() { return allActions().filter(x => !x.action.done); }
/** Số việc đang mở, không sắp xếp ghi chú: thanh bên, Trang chủ và màn Việc cần làm gọi mỗi lần vẽ (#138). */
export function openActionCount() { let c = 0; for (const n of state.notes) if (n.enhanced) for (const a of n.enhanced.actions) if (!a.done) c++; return c; }
/** Lời chào theo giờ. Tiếng Việt có "buổi trưa" từ 11 giờ; tiếng Anh không có, nên "Good morning" tới 12 giờ (#236). */
export function greeting() { const h = now().getHours(); const noon = getLocale() === 'vi' ? 11 : 12; return h < noon ? t('data.greet.morning') : h < 14 ? t('data.greet.noon') : h < 18 ? t('data.greet.afternoon') : t('data.greet.evening'); }
export function whoName(n, id) { return (n && n.speakers && n.speakers[id]) || personName(id); }
/* Chuỗi để tìm ghi chú (ô tìm ở Ghi chú, bảng lệnh ⌘K, Hỏi nhiều cuộc họp). Lời thoại có thể dài nên chỉ gọi khi đã có từ khoá. */
function buildSearchText(n: any): string {
  const e = n.enhanced || {};
  return [n.title, n.raw, e.summary, ...(e.points || []), ...(e.decisions || []), ...(e.actions || []).map((a: any) => a.text), ...(e.questions || []),
    n.tags.join(' '), n.attendees.map((id: string) => whoName(n, id)).join(' '), ...(n.shots || []).map((s: any) => s.text), ...(n.transcript || []).map((l: any) => l[1])].filter(Boolean).join(' ').toLowerCase();
}
/** Đi qua mọi giá trị (trừ lời thoại) mà chuỗi tìm phụ thuộc, theo thứ tự; f trả false thì dừng (#152). Chuỗi tìm chỉ phụ thuộc
    dãy giá trị này (ghép bằng dấu cách, bỏ giá trị rỗng), nên cùng dãy và cùng số phần tử thì cùng chuỗi. */
function eachSearchPart(n: any, f: (v: unknown) => boolean): boolean {
  const e = n.enhanced || {};
  if (!f(n.title) || !f(n.raw) || !f(e.summary)) return false;
  const list = (xs: any, g?: (x: any) => unknown) => { const a = xs || []; for (let i = 0; i < a.length; i++) if (!f(g ? g(a[i]) : a[i])) return false; return true; };
  return list(e.points) && list(e.decisions) && list(e.actions, (a: any) => a && a.text) && list(e.questions)
    && list(n.tags) && list(n.attendees, (id: string) => whoName(n, id)) && list(n.shots, (s: any) => s && s.text);
}
/** Chữ từng dòng lời thoại (lời thoại có thể hàng nghìn dòng nên đi bằng vòng riêng, không gọi hàm cho từng dòng) */
function lineTexts(tr: any): unknown[] { const a = tr || []; const out = new Array(a.length); for (let i = 0; i < a.length; i++) { const l = a[i]; out[i] = l && l[1]; } return out; }
function sameLines(tr: any, old: unknown[]): boolean {
  const a = tr || []; if (a.length !== old.length) return false;
  for (let i = 0; i < a.length; i++) { const l = a[i]; if (old[i] !== (l && l[1])) return false; }
  return true;
}
/* #152: ghi chú bị sửa tại chỗ ở nhiều nơi (ô nhập, lời thoại trực tiếp, tách người nói, xoá lời thoại, đổi tên người nói,
   Tên hiển thị, ngôn ngữ). Không gắn việc huỷ cache vào từng đường ghi mà so lại từng giá trị lá với lần trước: chuỗi JS bất biến,
   chuỗi không đổi là cùng một chuỗi nên so === gần như chỉ so con trỏ, không ghép hay viết thường lại cả lời thoại.
   Giá trị nào khác thì ghép lại. */
const searchCache = new WeakMap<object, { parts: unknown[]; lines: unknown[]; text: string }>();
export function noteSearchText(n: any): string {
  const c = searchCache.get(n);
  if (c && sameLines(n.transcript, c.lines)) { const old = c.parts; let k = 0; if (eachSearchPart(n, v => old[k++] === v) && k === old.length) return c.text; }
  const parts: unknown[] = []; eachSearchPart(n, v => { parts.push(v); return true; });
  const text = buildSearchText(n); searchCache.set(n, { parts, lines: lineTexts(n.transcript), text }); return text;
}

/* ---------- Ghi chú trống cho ghi âm mới, file tải lên, bản khôi phục ---------- */
/** at: lúc ghi của file nhập từ thư mục nhập tự động (#157); mặc định là bây giờ */
export function blankNote(title, at: Date = now()) {
  // Mẫu theo luật của mẫu, cuộc họp lặp, rồi mặc định (#159)
  const tpl = pickTemplate(title);
  return { id: uid('n'), title, date: dateISO(at), start: hm(at), end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: tpl.id, tplBy: tpl.by, duration: 0, raw: '', transcript: [], enhanced: null };
}
