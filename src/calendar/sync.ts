import { dayOffsetISO, now } from '../core/clock';
import { pad } from '../core/format';
import { rec, state } from '../core/state';
import { pickTemplate } from '../docs/templates';
import { save } from '../data/save';
import { trashed } from '../data/trash';
import type { CalDeleted, Note } from '../data/types';
import { bridge, type CalendarEvent } from '../platform/bridge';
import { t } from '../i18n';
import { calNoteId, matchPlaces, type Slot } from './match';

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

const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d: Date) => pad(d.getHours()) + ':' + pad(d.getMinutes());
export { calNoteId };

/** Người dùng đã viết, ghi, tóm tắt, viết tài liệu, chụp màn hình hay sắp xếp ghi chú này */
export function hasContent(n: Note) {
  return !!((n.raw || '').trim() || n.transcript?.length || n.audio || n.enhanced || n.versions?.length || n.chat?.length || n.marks?.length || n.doc || n.shots?.length || n.folder || n.tags?.length);
}

/** Người dùng đã đổi tên ghi chú lịch này (#306). Ghi chú cũ chưa có calTitle thì không biết, coi như chưa đổi */
const titleEdited = (n: Note) => n.calTitle !== undefined && n.title !== n.calTitle;

/** Các lần họp đã xoá còn trong kho; mục sai dạng (file sao lưu sửa tay) bỏ qua */
function calDeleted(): CalDeleted[] {
  const list: unknown = state.settings.calDeleted;
  return Array.isArray(list) ? list.filter(x => x && typeof x.id === 'string' && typeof x.date === 'string' && typeof x.start === 'string') : [];
}
/** Gọi khi người dùng xoá ghi chú, ở mọi đường xoá (tests/unit/calendar-keep.test.ts kiểm), trước save(): lần đồng bộ sau không tạo lại
    ghi chú của đúng lần họp đó (#307). Ghi chú không từ lịch và ngày đã qua thì không cần nhớ. */
export function rememberDeleted(gone: Note[]) {
  const today = dayOffsetISO(0); const had = new Set(calDeleted().map(x => x.id));
  const list = gone.filter(n => n.calendar && n.id.startsWith('cal-') && n.date >= today && !had.has(n.id));
  if (list.length) state.settings.calDeleted = [...calDeleted(), ...list.map(({ id, date, start, series, occurrence }) => ({ id, date, start, series, occurrence }))];
}

/** Khôi phục ghi chú từ thùng rác (#316): lần đồng bộ sau lại coi nó là ghi chú của lần họp đó */
export function forgetDeleted(id: string) {
  const left = calDeleted().filter(x => x.id !== id);
  state.settings.calDeleted = left.length ? left : undefined;
}

/**
 * Đưa sự kiện vào ghi chú. `days`: các ngày (YYYY-MM-DD) đã lấy đủ sự kiện. Bỏ sự kiện cả ngày và sự kiện bắt đầu ngoài `days`.
 * Ghi chú có rồi (calendar/match.ts): giữ id, chỉ cập nhật title/start/end, và chỉ khi chưa có nội dung; tên người dùng đã đổi thì giữ. Sự kiện
 * không còn: xoá ghi chú chưa có nội dung và chưa đổi tên. `moved` nhận id các ghi chú đã đổi giờ.
 * `deleted`: các lần họp đã xoá, không tạo lại; mục của ngày đã qua bị bỏ khỏi mảng này.
 * `taken`: id của ghi chú trong thùng rác, ghi chú mới không dùng lại.
 * `open`: ghi chú đang mở, sự kiện không còn trong `days` thì chưa xoá; lần đồng bộ sau khi rời ghi chú mới xoá. Trả true khi có thay đổi.
 */
export function upsertEvents(notes: Note[], events: CalendarEvent[], days: string[], keep: (id: string) => boolean = () => false, { moved = [], deleted = [], open = '', taken = [] }: { moved?: string[]; deleted?: CalDeleted[]; open?: string; taken?: string[] } = {}): boolean {
  let changed = false;
  for (let i = deleted.length - 1; i >= 0; i--) if (deleted[i].date < days[0]) { deleted.splice(i, 1); changed = true; }
  const items: (Slot & { fields: Pick<Note, 'title' | 'date' | 'start' | 'end' | 'endDate'> })[] = [];
  for (const ev of events) {
    if (ev.allDay) continue;
    const start = new Date(ev.start), end = new Date(ev.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    const date = isoDay(start);
    if (!days.includes(date)) continue;
    // Cùng cuộc họp nằm trong hai lịch: một ghi chú
    if (items.some(x => x.ev.id === ev.id && x.date === date && x.start === hm(start))) continue;
    const fields = { title: ev.title.trim() || t('calendar.untitledMeeting'), date, start: hm(start), end: hm(end), endDate: isoDay(end) === date ? undefined : isoDay(end) };
    items.push({ ev, date, start: fields.start, fields });
  }
  const set = (n: Note, patch: Partial<Note>) => {
    for (const k of Object.keys(patch)) if (n[k] !== patch[k]) { n[k] = patch[k]; changed = true; }
  };
  const update = (n: Note, { ev, fields }: (typeof items)[number]) => {
    // Khoá của sự kiện, ghi cả khi đã có nội dung. Ghi chú cũ chưa có series (#276), occurrence (#309)
    set(n, { ...(n.series ? {} : { series: ev.id }), ...(ev.occurrence ? { occurrence: ev.occurrence } : {}) });
    // App họp theo link của sự kiện (#288): không phải nội dung người dùng viết nên luôn theo lịch
    if (ev.meetApp) set(n, { meetApp: ev.meetApp }); else if (n.meetApp) { delete n.meetApp; changed = true; }
    // Ghi chú tạo trước khi có Note.endDate (#304): ghi thêm ngày kết thúc khi giờ vẫn khớp, kể cả khi đã có nội dung hay đang ghi
    if (n.date === fields.date && n.start === fields.start && n.end === fields.end) set(n, { endDate: fields.endDate });
    if (hasContent(n) || keep(n.id)) { if (n.calTitle === undefined) set(n, { calTitle: fields.title }); return; }
    if (n.date !== fields.date || n.start !== fields.start) moved.push(n.id);
    set(n, { ...fields, ...(titleEdited(n) ? { title: n.title } : {}), calTitle: fields.title });
  };
  const calNotes = notes.filter(n => n.calendar && n.id.startsWith('cal-'));
  // Ghi chú đứng trước lần họp đã xoá: khôi phục bản sao lưu có ghi chú đó thì ghi chú ở lại
  const gone = new Set<Note | CalDeleted>(deleted);
  const found = matchPlaces<(typeof items)[number], Note | CalDeleted>(items, [...calNotes, ...deleted], days, p => gone.has(p) || (!hasContent(p as Note) && !keep(p.id)));
  const seen = new Set<string>();
  for (const it of items) {
    const p = found.get(it);
    if (p && gone.has(p)) {
      // Lần họp đã xoá dời giờ: vẫn là lần đó
      if (p.date !== it.date || p.start !== it.start) { p.date = it.date; p.start = it.start; changed = true; }
      continue;
    }
    if (p) { update(p as Note, it); seen.add(p.id); continue; }
    // Ghi chú khác đã dời giờ có thể còn giữ id của giờ này
    let id = calNoteId(it.ev.id, it.date, it.start);
    for (let i = 2; notes.some(x => x.id === id) || taken.includes(id); i++) id = calNoteId(it.ev.id, it.date, it.start + '#' + i);
    // Mẫu theo tiêu đề sự kiện (luật của mẫu, cuộc họp lặp), không thì mặc định (#159)
    const tpl = pickTemplate(it.fields.title);
    notes.unshift({ id, ...it.fields, calTitle: it.fields.title, calendar: true, series: it.ev.id, ...(it.ev.meetApp ? { meetApp: it.ev.meetApp } : {}), ...(it.ev.occurrence ? { occurrence: it.ev.occurrence } : {}), attendees: ['me', ...new Set(it.ev.attendees)], folder: '', tags: [], template: tpl.id, tplBy: tpl.by, duration: 0, raw: '', transcript: [], enhanced: null });
    seen.add(id);
    changed = true;
  }
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (n.calendar && n.id.startsWith('cal-') && days.includes(n.date) && !seen.has(n.id) && !hasContent(n) && !titleEdited(n) && !keep(n.id) && n.id !== open) { notes.splice(i, 1); changed = true; }
  }
  return changed;
}

/** moved: id các ghi chú lịch vừa đổi giờ */
let onChange: (moved: string[]) => void = () => {};
let running: Promise<void> | null = null;

function setState(s: CalState, calendars = cal.calendars, moved: string[] = []) {
  if (cal.state === s && cal.calendars === calendars) return;
  cal.state = s; cal.calendars = calendars; onChange(moved);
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
  const days = Array.from({ length: DAYS }, (_, i) => dayOffsetISO(i));
  const res = await api.fetch(from.toISOString(), to.toISOString());
  // Người dùng tắt giữa chừng thì bỏ kết quả
  if (!macCalendarOn()) { setState('off', 0); return; }
  if ('kind' in res) { setState(res.kind, 0); return; }
  // Danh sách nằm trong localStorage, thùng rác nằm trong file: app bị tắt ngang giữa hai lần ghi thì chỉ còn thùng rác (#316)
  rememberDeleted(trashed());
  const moved: string[] = []; const deleted = calDeleted();
  const changed = upsertEvents(state.notes, res.events, days, id => rec.noteId === id, { moved, deleted, open: /^#\/note\/([^?]+)/.exec(location.hash)?.[1], taken: trashed().map(n => n.id) });
  if (deleted.length) state.settings.calDeleted = deleted; else delete state.settings.calDeleted;
  if (changed) save();
  if (changed && cal.state === 'ok' && cal.calendars === res.calendars) onChange(moved);
  else setState('ok', res.calendars, moved);
}

/** Bản desktop: đồng bộ ngay, khi focus cửa sổ, mỗi 10 phút và khi bật/tắt công tắc Lịch trên máy Mac. `changed` vẽ lại màn. */
export function startCalendarSync(changed: (moved: string[]) => void) {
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
