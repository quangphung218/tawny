import { rec, recOpening, state } from '../core/state';
import { hasContent } from '../calendar/sync';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { onModalClosed } from '../overlays/modal';
import { go, route } from '../router';

/* ---------- Ghi chú nháp của Ghi âm ngay (#232) ----------
   Ghi âm ngay (Home, ⌘K, menubar, phím tắt, menu app, thẻ phát hiện) tạo ghi chú trước bước Kiểm tra trước khi ghi, vì luồng
   bắt đầu ghi (quyền, hộp kiểm tra, hộp lỗi micro, Thử lại) cần id ghi chú trên route note/<id>. Ghi chú đó là nháp tới khi
   bắt đầu ghi thật (beginRec). Luồng dừng mà chưa ghi (Huỷ, Esc, đóng hộp, lỗi micro rồi đóng, huỷ đếm ngược) và ghi chú
   vẫn rỗng thì xoá, rồi về trang trước. Chỉ giữ trong bộ nhớ: app tắt giữa chừng thì ghi chú rỗng còn lại như trước. */

type Draft = { title: string; back: string };
const drafts = new Map<string, Draft>();

/** Đánh dấu ghi chú vừa tạo cho Ghi âm ngay. back: route trước đó (không có '#/'), để về lại khi huỷ. */
export function markDraft(n: Pick<Note, 'id' | 'title'>, back: string) {
  /* Ghi âm ngay lần hai (menubar, phím tắt) lúc hộp của nháp trước còn mở: luồng trước bị thay (hộp mới đổi tại chỗ, micro của
     hộp cũ đã trả). Ghi âm ngay bị chặn khi đang ghi hay đang chuẩn bị ghi, nên nháp trước không có lần ghi nào. Xoá nó nếu còn
     rỗng; đang đứng ở nháp đó thì lần huỷ sau về trang trước của nó. */
  for (const [id, d] of drafts) {
    drafts.delete(id);
    const old = state.notes.find(x => x.id === id);
    if (!old || !untouched(old, d)) continue;
    state.notes = state.notes.filter(x => x.id !== id);
    if (back.split('?')[0] === 'note/' + id) back = d.back;
  }
  drafts.set(n.id, { title: n.title, back });
}
/** Route đang mở, dạng cho go(): '#/notes' → 'notes'. */
export function currentPath(): string { return location.hash.replace(/^#\/?/, ''); }
/** Đã bắt đầu ghi vào ghi chú này: không còn là nháp. */
export function keepDraft(id: string) { drafts.delete(id); }
/** Số nháp đang giữ (test). */
export function draftCount(): number { return drafts.size; }

/** Hộp thoại còn mở (hộp đang mờ đi coi như đã đóng). */
function modalOpen(): boolean {
  const scrim = document.getElementById('modal-root')?.firstElementChild;
  return !!scrim && !scrim.classList.contains('is-leaving');
}
/** Ghi chú vẫn như lúc tạo: không chữ, không lời thoại, không file ghi âm, ảnh, nhãn…, tiêu đề chưa đổi. */
function untouched(n: Note, d: Draft): boolean { return !hasContent(n) && n.title === d.title; }

/** Hẹn kiểm sau nhịp hiện tại: nút đi tiếp (Bắt đầu ghi, Tiếp tục, Thử lại, Dùng bản mẫu) đóng hộp rồi bắt đầu ghi
    hoặc mở hộp mới trong cùng nhịp, nên lúc kiểm thì luồng ghi đã chạy hoặc hộp mới đã mở và không xoá gì. */
export function settleDraft() {
  if (drafts.size) window.setTimeout(dropIdle, 0);
}
function dropIdle() {
  // recOpening(): đang chuẩn bị ghi (rec.starting: quyền, micro, đếm ngược) hoặc router chưa xử lý ?rec=1
  if (!drafts.size || rec.active || recOpening() || modalOpen()) return;
  const gone = new Map<string, Draft>();
  for (const [id, d] of drafts) {
    const n = state.notes.find(x => x.id === id);
    drafts.delete(id);
    if (n && untouched(n, d)) gone.set(id, d);
  }
  if (!gone.size) return;
  state.notes = state.notes.filter(n => !gone.has(n.id));
  save();
  // Đang ở ghi chú vừa xoá thì về trang trước (link Đổi đã mở Cài đặt, Lưu bản khôi phục đã mở ghi chú khác: ở lại đó)
  const r = route(); const here = r.name === 'note' ? r.arg.split('?')[0] : '';
  if (gone.has(here)) go(gone.get(here)!.back || 'home');
}

onModalClosed(settleDraft);
