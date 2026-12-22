import { dayOffsetISO, now } from '../core/clock';
import { pad } from '../core/format';
import { rec, state } from '../core/state';
import { pickTemplate } from '../docs/templates';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { bridge, type CalendarEvent } from '../platform/bridge';
import { t } from '../i18n';

/* =====================================================================
   Lịch trên máy Mac (bản desktop, settings.calendars.macos): sự kiện hôm nay và ngày mai thành ghi chú calendar:true.
   Đồng bộ khi mở app, khi focus cửa sổ và mỗi 10 phút. Ghi chú đã có nội dung không bị sửa hay xoá.
   ===================================================================== */
const EVERY_MS = 10 * 60 * 1000;
const DAYS = 2;

/** idle: đã bật, chưa đồng bộ lần nào; asking: macOS đang hỏi quyền; missing: app không có tawny-helper */
export type CalState = 'off' | 'idle' | 'asking' | 'ok' | 'denied' | 'missing' | 'error';
export const cal: { state: CalState; calendars: number } = { state: 'off', calendars: 0 };

export const macCalendarOn = () => !!(bridge()?.calendar && state.settings.calendars?.macos);

/** FNV-1a 32 bit, base36: id ghi chú cố định cho một lần diễn ra của sự kiện */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d: Date) => pad(d.getHours()) + ':' + pad(d.getMinutes());
/** Theo id sự kiện, ngày và giờ bắt đầu (HH:MM): sự kiện lặp hai lần trong một ngày ra hai ghi chú */
export const calNoteId = (eventId: string, date: string, start: string) => 'cal-' + hash(eventId + '|' + date + '|' + start);
// Id của bản trước, chưa có giờ bắt đầu; ghi chú đã tạo theo id này vẫn được tìm thấy
const oldCalNoteId = (eventId: string, date: string) => 'cal-' + hash(eventId + '|' + date);

/** Người dùng đã viết, ghi, tóm tắt, viết tài liệu, chụp màn hình hay sắp xếp ghi chú này */
export function hasContent(n: Note) {
  return !!((n.raw || '').trim() || n.transcript?.length || n.audio || n.enhanced || n.versions?.length || n.chat?.length || n.marks?.length || n.doc || n.shots?.length || n.folder || n.tags?.length);
}

/**
 * Đưa sự kiện vào ghi chú. `days`: các ngày (YYYY-MM-DD) đã lấy đủ sự kiện. Bỏ sự kiện cả ngày và sự kiện bắt đầu ngoài `days`.
 * Ghi chú có rồi: chỉ cập nhật title/start/end, và chỉ khi chưa có nội dung. Sự kiện không còn: xoá ghi chú chưa có nội dung.
 * Không thấy ghi chú theo id thì tìm ghi chú cũ của sự kiện: id chưa có giờ bắt đầu, hoặc id theo giờ đang lưu ở ghi chú
 * (sự kiện đã đổi giờ). Ghi chú cũ chưa có nội dung được cập nhật thì nhận id mới. Trả true khi có thay đổi.
 */
export function upsertEvents(notes: Note[], events: CalendarEvent[], days: string[], keep: (id: string) => boolean = () => false): boolean {
  let changed = false;
  const seen = new Set<string>();
  const items: { ev: CalendarEvent; id: string; date: string; fields: Pick<Note, 'title' | 'start' | 'end' | 'endDate'> }[] = [];
  for (const ev of events) {
    if (ev.allDay) continue;
    const start = new Date(ev.start), end = new Date(ev.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    const date = isoDay(start);
    if (!days.includes(date)) continue;
    const fields = { title: ev.title.trim() || t('calendar.untitledMeeting'), start: hm(start), end: hm(end), endDate: isoDay(end) === date ? undefined : isoDay(end) };
    items.push({ ev, id: calNoteId(ev.id, date, fields.start), date, fields });
  }
  const update = (n: Note, it: (typeof items)[number]) => {
    // Ghi chú tạo trước khi có Note.series (#276): ghi thêm id sự kiện, kể cả khi đã có nội dung
    if (!n.series) { n.series = it.ev.id; changed = true; }
    // Ghi chú tạo trước khi có Note.endDate (#304): ghi thêm ngày kết thúc khi giờ vẫn khớp, kể cả khi đã có nội dung hay đang ghi
    if (n.date === it.date && n.start === it.fields.start && n.end === it.fields.end && n.endDate !== it.fields.endDate) { n.endDate = it.fields.endDate; changed = true; }
    if (hasContent(n) || keep(n.id) || (n.title === it.fields.title && n.start === it.fields.start && n.end === it.fields.end)) return;
    Object.assign(n, it.fields, { id: it.id });
    changed = true;
  };
  // Ghi chú đúng id trước, để một lần lặp không lấy ghi chú của lần lặp khác
  const rest = items.filter(it => {
    const n = notes.find(x => x.id === it.id);
    if (!n) return true;
    seen.add(n.id); update(n, it); return false;
  });
  for (const it of rest) {
    if (seen.has(it.id)) continue;
    const old = notes.filter(x => x.calendar && x.date === it.date && !seen.has(x.id) && (x.id === oldCalNoteId(it.ev.id, it.date) || x.id === calNoteId(it.ev.id, it.date, x.start)));
    const n = old.find(x => x.start === it.fields.start) || old[0];
    if (n) { update(n, it); seen.add(n.id); continue; }
    // Mẫu theo tiêu đề sự kiện (luật của mẫu, cuộc họp lặp), không thì mặc định (#159)
    const tpl = pickTemplate(it.fields.title);
    notes.unshift({ id: it.id, ...it.fields, date: it.date, calendar: true, series: it.ev.id, attendees: ['me', ...new Set(it.ev.attendees)], folder: '', tags: [], template: tpl.id, tplBy: tpl.by, duration: 0, raw: '', transcript: [], enhanced: null });
    seen.add(it.id);
    changed = true;
  }
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (n.calendar && n.id.startsWith('cal-') && days.includes(n.date) && !seen.has(n.id) && !hasContent(n) && !keep(n.id)) { notes.splice(i, 1); changed = true; }
  }
  return changed;
}

let onChange: () => void = () => {};
let running: Promise<void> | null = null;

function setState(s: CalState, calendars = cal.calendars) {
  if (cal.state === s && cal.calendars === calendars) return;
  cal.state = s; cal.calendars = calendars; onChange();
}

/** Một lần đồng bộ; đang chạy thì dùng lại lần đó. */
export function syncCalendar(): Promise<void> {
  if (!macCalendarOn()) { setState('off', 0); return Promise.resolve(); }
  if (!running) running = run().catch(() => { setState('error', 0); }).finally(() => { running = null; });
  return running;
}

async function run() {
  const api = bridge()!.calendar!;
  if (cal.state === 'off') setState('idle');
  const st = await api.status();
  if ('kind' in st) { setState(st.kind, 0); return; }
  if (st.status === 'denied') { setState('denied', 0); return; }
  if (st.status === 'prompt') setState('asking');
  const from = new Date(now()); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + DAYS);
  const res = await api.fetch(from.toISOString(), to.toISOString());
  // Người dùng tắt giữa chừng thì bỏ kết quả
  if (!macCalendarOn()) { setState('off', 0); return; }
  if ('kind' in res) { setState(res.kind, 0); return; }
  const days = Array.from({ length: DAYS }, (_, i) => dayOffsetISO(i));
  const changed = upsertEvents(state.notes, res.events, days, id => rec.noteId === id);
  if (changed) save();
  if (changed && cal.state === 'ok' && cal.calendars === res.calendars) onChange();
  else setState('ok', res.calendars);
}

/** Bản desktop: đồng bộ ngay, khi focus cửa sổ, mỗi 10 phút và khi bật/tắt công tắc Lịch trên máy Mac. `changed` vẽ lại màn. */
export function startCalendarSync(changed: () => void) {
  if (!bridge()?.calendar) return;
  onChange = changed;
  window.addEventListener('focus', () => { void syncCalendar(); });
  setInterval(() => { void syncCalendar(); }, EVERY_MS);
  // Công tắc dùng setting-toggle chung (events/forms.ts) để lưu; đồng bộ sau khi lưu xong
  document.addEventListener('change', e => {
    const el = e.target as HTMLInputElement;
    if (el?.dataset?.key === 'calendars.macos') setTimeout(() => { void syncCalendar(); }, 0);
  });
  setTimeout(() => { void syncCalendar(); }, 0);
}
