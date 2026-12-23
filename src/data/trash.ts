import { now } from '../core/clock';
import { state } from '../core/state';
import { freeId } from './note-check';
import { noteById } from './query';
import type { Note, TrashedNote } from './types';

/* =====================================================================
   Thùng rác (#316). Ghi chú đã xoá nằm trong state.trash, một danh sách riêng: mọi màn đọc state.notes nên không thấy chúng.
   Chỗ nào giữ hay xoá file (ghi âm, ảnh) phải tính cả hai danh sách: allNotes().
   File này chỉ đọc và sửa state, nơi gọi tự save(). Hành động của người dùng nằm ở events/trash.ts.
   ===================================================================== */
export const TRASH_DAYS = 30;
/** Còn từng này ngày trở xuống thì tô vàng */
export const TRASH_SOON = 3;
const DAY = 864e5;

/** Ghi chú đang ở trong thùng rác: vẽ dạng chỉ đọc */
export const inTrash = (n: Note | null | undefined) => typeof n?.deletedAt === 'number';
export const trashed = (): TrashedNote[] => state.trash || [];
export const trashedById = (id: string | undefined) => trashed().find(n => n.id === id);
/** Ghi chú theo id ở danh sách chính hay trong thùng rác: chỉ cho chỗ đọc (nghe lại, chép lời thoại, cuộn lời thoại) */
export const anyNote = (id: string | undefined): Note | undefined => noteById(id) || trashedById(id);
export const allNotes = (): Note[] => [...state.notes, ...trashed()];
/** Vừa xoá xếp trước */
export const sortedTrash = () => [...trashed()].sort((a, b) => b.deletedAt - a.deletedAt);

/** Thời điểm at sớm hơn ngày của ghi chú: đồng hồ máy lúc đó sai (ví dụ về năm 2020). Ghi chú lịch được tạo trước cuộc họp vài ngày,
    nên chừa một tuần. */
const wrongClock = (n: TrashedNote, at: number) => at < new Date(`${n.date}T00:00:00`).getTime() - 7 * DAY;
/** Số ngày còn lại, làm tròn lên, từ 1 tới TRASH_DAYS. Đồng hồ lùi về trước lúc xoá thì vẫn là TRASH_DAYS. */
export const daysLeft = (n: TrashedNote, at = now().getTime()) => wrongClock(n, n.deletedAt) ? TRASH_DAYS : Math.min(TRASH_DAYS, Math.max(1, Math.ceil((n.deletedAt + TRASH_DAYS * DAY - at) / DAY)));
/** Đã đủ 30 ngày kể từ lúc xoá. Đồng hồ lùi thì số ngày âm, không hết hạn sớm. Ngày xoá ghi lúc đồng hồ sai thì chưa tính được. */
export const expired = (n: TrashedNote, at = now().getTime()) => !wrongClock(n, n.deletedAt) && at - n.deletedAt >= TRASH_DAYS * DAY;
/** Ngày xoá ghi lúc đồng hồ sai: đếm 30 ngày từ lần đầu thấy đồng hồ đúng. Trả true khi có sửa. */
export function fixDeletedAt(at = now().getTime()): boolean {
  const bad = trashed().filter(n => wrongClock(n, n.deletedAt) && !wrongClock(n, at));
  bad.forEach(n => { n.deletedAt = at; });
  return bad.length > 0;
}

/** Chuyển ghi chú vào thùng rác. Giữ nguyên object: việc đang chạy cho ghi chú này kiểm noteById(n.id) === n rồi mới ghi kết quả.
    Trả vị trí cũ để Hoàn tác, -1 khi ghi chú không ở danh sách chính. */
export function putInTrash(n: Note, at = now().getTime()): number {
  const i = state.notes.indexOf(n); if (i < 0) return -1;
  state.notes = state.notes.filter(x => x !== n);
  state.trash = [Object.assign(n, { deletedAt: at }), ...trashed()];
  return i;
}
/** Đưa ghi chú về danh sách chính. Thư mục không còn thì về không thư mục; id đã có ghi chú khác dùng thì nhận id mới. */
export function takeFromTrash(n: TrashedNote, index = 0): Note {
  state.trash = trashed().filter(x => x !== n);
  const back: Note = n; delete back.deletedAt;
  if (back.folder && !(state.folders || []).some(f => f.id === back.folder)) back.folder = '';
  if (state.notes.some(x => x.id === back.id)) back.id = freeId(back.id, id => state.notes.some(x => x.id === id));
  state.notes = [...state.notes.slice(0, index), back, ...state.notes.slice(index)];
  return back;
}
/** Bỏ hẳn các ghi chú khỏi thùng rác */
export function dropFromTrash(gone: TrashedNote[]) { state.trash = trashed().filter(n => !gone.includes(n)); }
