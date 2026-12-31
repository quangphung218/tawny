import { state } from '../core/state';
import { titleKey } from '../docs/templates';
import { allLocales, t } from '../i18n';
import { attendeesOf } from './attendees';
import { ownerName } from './people';
import { whoName } from './query';
import type { ActionItem, Note } from './types';

/* =====================================================================
   Việc còn mở từ lần trước (#276). Họp lặp: Trang chủ hiện việc còn mở của buổi trước ở thẻ "Còn mở từ lần trước",
   và khi bắt đầu ghi buổi này thì thêm các việc đó vào ghi chú mới, dưới mục "Từ lần trước".
   Buổi trước: ghi chú đã tóm tắt, trước buổi này, cùng chuỗi lịch (Note.series), hoặc cùng tiêu đề (như isRecurring ở
   docs/templates.ts) và phần lớn người dự trùng. Lấy buổi gần nhất; buổi đó không còn việc mở thì không có gì.
   ===================================================================== */

/** Số việc còn mở hiện ở Trang chủ; ghi chú mới nhận đủ mọi việc còn mở */
export const LAST_TIME_MAX = 3;

/** Người dự trừ chính mình, theo tên đã chuẩn hoá (ghi chú từ lịch lưu tên, dữ liệu mẫu lưu id) */
function people(n: Note): Set<string> {
  return new Set(attendeesOf(n).filter(id => id !== 'me').map(id => titleKey(whoName(n, id))).filter(Boolean));
}

/** Hai ghi chú là hai buổi của cùng một cuộc họp: cùng chuỗi lịch, hoặc cùng tiêu đề và hơn nửa người dự trùng */
export function sameMeeting(a: Note, b: Note): boolean {
  if (a.series && a.series === b.series) return true;
  const key = titleKey(a.title);
  if (!key || key !== titleKey(b.title)) return false;
  // Tiêu đề mặc định của ghi chú mới không nói lên cuộc họp nào
  if (allLocales('editor.newNoteTitle').some(x => titleKey(x) === key)) return false;
  const pa = people(a), pb = people(b);
  if (!pa.size && !pb.size) return true;
  let both = 0;
  for (const p of pa) if (pb.has(p)) both++;
  return both * 2 > Math.max(pa.size, pb.size);
}

const when = (n: Note) => (n.date || '') + ' ' + (n.start || '00:00');

/** Buổi trước gần nhất của cuộc họp này: ghi chú đã tóm tắt, bắt đầu trước n, không phải chính n. Không có thì null. */
export function lastMatching(n: Note, notes: Note[] = state.notes): Note | null {
  const at = when(n);
  let best: Note | null = null;
  for (const x of notes) {
    // Chỉ ghi chú bắt đầu trước n: chính n (cùng giờ) và buổi sau không tính
    if (!x.enhanced || when(x) >= at || !sameMeeting(n, x)) continue;
    if (!best || when(x) > when(best)) best = x;
  }
  return best;
}

export interface OpenFromLast { prev: Note; items: { action: ActionItem; index: number }[] }
/** Việc còn mở của buổi trước. Không có buổi trước, hoặc buổi đó không còn việc mở: null. keep: việc đã xong mà vẫn giữ (vừa tích ở Trang chủ). */
export function openFromLast(n: Note, notes: Note[] = state.notes, keep: (prev: Note, a: ActionItem) => boolean = () => false): OpenFromLast | null {
  const prev = lastMatching(n, notes);
  if (!prev) return null;
  const items = (prev.enhanced?.actions || []).map((action, index) => ({ action, index })).filter(x => !x.action.done || keep(prev, x.action));
  return items.length ? { prev, items } : null;
}

/**
 * Thêm việc còn mở của buổi trước vào cuối ghi chú tay của n, dưới mục "Từ lần trước". Chỉ một lần cho mỗi ghi chú
 * (Note.fromLast giữ id buổi trước): dừng rồi ghi tiếp, hay ghi lại, không thêm lần nữa. Ghi chú đã tóm tắt thì không thêm.
 * Ô ghi chú tay là chữ thường: tiêu đề và gạch đầu dòng viết như khung mẫu, không dùng ký hiệu Markdown ## hay [ ] (#294).
 * Trả phần chữ đã nối vào n.raw ('' khi không thêm), để ô ghi chú đang mở nối đúng phần đó.
 */
export function addFromLast(n: Note, notes: Note[] = state.notes): string {
  if (n.fromLast || n.enhanced) return '';
  const o = openFromLast(n, notes);
  if (!o) return '';
  const raw = n.raw || '';
  const gap = !raw.trim() ? '' : raw.endsWith('\n\n') ? '' : raw.endsWith('\n') ? '\n' : '\n\n';
  // Việc của chính người dùng không ghi tên
  const who = (a: ActionItem) => ownerName(o.prev, a, id => (id === 'me' ? '' : String(whoName(o.prev, id))));
  const lines = o.items.map(({ action }) => { const name = who(action); return `- ${action.text}${name ? ` (${name})` : ''}`; });
  const add = `${gap}${t('data.lastTime.heading')}\n${lines.join('\n')}\n`;
  n.raw = raw + add;
  n.fromLast = o.prev.id;
  return add;
}
