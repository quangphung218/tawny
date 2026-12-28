import { dateISO } from '../core/clock';
import { minutesOf } from '../data/query';
import type { CalendarEvent } from '../platform/bridge';

/* =====================================================================
   Khớp sự kiện của lịch với ghi chú đã có và với các lần họp người dùng đã xoá (calendar/sync.ts).
   Khoá của sự kiện là id của nó, dùng chung cho mọi lần của một cuộc họp lặp. Lần họp nhận ra bằng occurrence (giờ gốc của lần đó,
   không đổi khi lần đó dời giờ), rồi tới ngày và giờ. Id ghi chú không tham gia: ghi chú giữ id khi sự kiện đổi giờ (#309).
   ===================================================================== */

/** FNV-1a 32 bit, base36 */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
/** Id của ghi chú mới, theo id sự kiện, ngày và giờ bắt đầu lúc tạo */
export const calNoteId = (eventId: string, date: string, start: string) => 'cal-' + hash(eventId + '|' + date + '|' + start);
// Id của bản trước, chưa có giờ bắt đầu
const oldCalNoteId = (eventId: string, date: string) => 'cal-' + hash(eventId + '|' + date);

/** Một lần họp đã biết: ghi chú, hoặc lần họp đã xoá (settings.calDeleted) */
export interface Place { id: string; date: string; start: string; series?: string; occurrence?: string }
/** Sự kiện trong khung đồng bộ, ngày và giờ theo giờ máy */
export interface Slot { ev: CalendarEvent; date: string; start: string }

// Lịch Exchange thêm "/RID=<giây>" vào id của lần họp đã dời khỏi chuỗi; bỏ đi thì lần đó vẫn cùng id với chuỗi
const seriesKey = (id: string) => id.replace(/\/RID=\d+$/, '');
/** Chỗ này là của sự kiện ev. Ghi chú tạo trước khi có Note.series (#276): nhận ra bằng id băm từ sự kiện */
const ofEvent = (p: Place, ev: CalendarEvent) => p.series ? seriesKey(p.series) === seriesKey(ev.id)
  : p.id === calNoteId(ev.id, p.date, p.start) || p.id === oldCalNoteId(ev.id, p.date);

/** Hai chỗ của cùng một lần họp trong chuỗi */
export const sameMeeting = (a: Place, b: Place) => !!a.occurrence && a.occurrence === b.occurrence && !!a.series && !!b.series && seriesKey(a.series) === seriesKey(b.series);

/** Không phải hai lần khác nhau của chuỗi. Cả chuỗi đổi giờ thì giờ gốc cũng đổi, nên hai giờ gốc khác nhau trong cùng ngày của sự kiện vẫn
    được; lần từ ngày khác dời tới thì không nhận chỗ của lần vốn ở ngày đó */
const sameOccurrence = (s: Slot, p: Place) => !s.ev.occurrence || !p.occurrence || s.ev.occurrence === p.occurrence
  || [s.ev.occurrence, p.occurrence].every(x => dateISO(new Date(x)) === s.date);

/**
 * Mỗi sự kiện khớp nhiều nhất một chỗ, mỗi chỗ nhiều nhất một sự kiện. `places` xếp theo ưu tiên khi bằng nhau.
 * `days`: các ngày đã lấy đủ sự kiện; chỗ ngoài các ngày này không khớp. `movable`: chỗ được phép sang ngày khác.
 */
export function matchPlaces<S extends Slot, P extends Place>(slots: S[], places: P[], days: string[], movable: (p: P) => boolean): Map<S, P> {
  const out = new Map<S, P>(); const used = new Set<P>();
  const here = places.filter(p => days.includes(p.date));
  const pair = (s: S, p: P) => { out.set(s, p); used.add(p); };
  const pass = (ok: (s: S, p: P) => boolean) => {
    for (const s of slots) if (!out.has(s)) { const p = here.find(x => !used.has(x) && ofEvent(x, s.ev) && ok(s, x)); if (p) pair(s, p); }
  };
  /** Lần họp từ ngày khác dời tới */
  const moved = (s: S) => !!s.ev.occurrence && dateISO(new Date(s.ev.occurrence)) !== s.date;
  // 1. Đúng lần họp của chuỗi, kể cả khi đã dời giờ
  pass((s, p) => !!s.ev.occurrence && p.occurrence === s.ev.occurrence && (p.date === s.date || movable(p)));
  // 2. Đúng ngày và giờ
  pass((s, p) => p.date === s.date && p.start === s.start && sameOccurrence(s, p));
  // 3. Cùng ngày, đã đổi giờ. Cùng số lượng thì ghép theo thứ tự giờ, không thì ghép cặp gần giờ nhất trước
  for (const s0 of slots) {
    if (out.has(s0)) continue;
    const ss = slots.filter(s => !out.has(s) && s.date === s0.date && moved(s) === moved(s0) && seriesKey(s.ev.id) === seriesKey(s0.ev.id));
    const ps = here.filter(p => !used.has(p) && p.date === s0.date && ofEvent(p, s0.ev) && ss.every(s => sameOccurrence(s, p)));
    const at = (x: { start: string }) => minutesOf(x.start);
    if (ss.length === ps.length) { ss.sort((a, b) => at(a) - at(b)); ps.sort((a, b) => at(a) - at(b)); ss.forEach((s, i) => pair(s, ps[i])); continue; }
    const pairs = ss.flatMap(s => ps.map(p => ({ s, p, gap: Math.abs(at(s) - at(p)) }))).sort((a, b) => a.gap - b.gap);
    for (const { s, p } of pairs) if (!out.has(s) && !used.has(p)) pair(s, p);
  }
  // 4. Sang ngày khác: chỉ sự kiện không lặp. Có hơn một sự kiện hay hơn một chỗ cùng khoá trong các ngày này thì hai lần họp không nhập làm một.
  //    Không đếm chỗ của ngày đã qua: sự kiện đơn dời ngày lần thứ hai vẫn còn ghi chú cũ. Lần của chuỗi lặp luôn có occurrence
  pass((s, p) => !s.ev.occurrence && !p.occurrence && movable(p)
    && slots.filter(x => seriesKey(x.ev.id) === seriesKey(s.ev.id)).length === 1 && here.filter(x => ofEvent(x, s.ev)).length === 1);
  return out;
}
