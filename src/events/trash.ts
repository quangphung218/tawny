import { forgetDeleted, rememberDeleted } from '../calendar/sync';
import { announce } from '../core/announce';
import { $, $$, esc } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { scrubStorage } from '../data/compact';
import { save, whenSaved } from '../data/save';
import { storeIssue } from '../data/store';
import { dropFromTrash, expired, fixDeletedAt, putInTrash, takeFromTrash, trashed, trashedById } from '../data/trash';
import type { Note, TrashedNote } from '../data/types';
import { t } from '../i18n';
import { gcMedia } from '../media/store';
import { confirmModal } from '../overlays/modal';
import { proc, procEnd } from '../processing';
import { recStop } from '../recording/capture';
import { dropGoneAudio } from '../recording/files';
import { discardHeld } from '../recording/held';
import { relinkNote } from '../reminders/link';
import { askRemoveHtml, keysOf, queueRemove, removeChecked } from '../reminders/sync';
import { go, render, route } from '../router';
import { drainQueue } from '../transcript/queue';
import { whisperCancel } from '../transcript/whisper';

/* =====================================================================
   Hành động của thùng rác (#316). Người dùng xoá ghi chú ở đâu cũng đi qua deleteNote; xoá hẳn (Xoá ngay, Dọn thùng rác, hết 30 ngày)
   đi qua dropForever.
   ===================================================================== */
const recording = (n: Note) => rec.active && rec.noteId === n.id;
/** Xoá ghi chú có phải hỏi trước không: đang ghi, hay có việc đang ở app Lời nhắc. Còn lại thì có Hoàn tác nên không hỏi */
export const asksBeforeDelete = (n: Note) => recording(n) || keysOf([n]).length > 0;

/** Xoá ghi chú: chuyển vào thùng rác, có Hoàn tác */
export function deleteNote(n: Note) {
  if (!asksBeforeDelete(n)) { moveToTrash(n, false); return; }
  confirmModal({ title: t('events.deleteNote.title'), text: t(recording(n) ? 'events.deleteNote.recText' : 'events.deleteNote.text', { title: esc(n.title) }) + askRemoveHtml(keysOf([n]).length), okLabel: t('events.deleteNote.ok'), danger: true,
    onOk(root) { moveToTrash(n, removeChecked(root)); } });
}
function moveToTrash(n: Note, reminders: boolean) {
  if (!state.notes.includes(n)) return; // lịch bỏ ghi chú trong lúc hộp hỏi còn mở
  if (reminders) queueRemove(keysOf([n]));
  // Đang ghi: dừng và lưu bản ghi vào ghi chú, để khôi phục được cả cuộc họp
  if (recording(n)) recStop('user', { toTrash: true });
  stopWork(n.id);
  const at = putInTrash(n);
  if (reminders) (n as TrashedNote).unreminded = true;
  rememberDeleted([n]);
  // Về danh sách ghi chú, không về thùng rác; phiên bản tóm tắt đang xem thử thì thôi
  if (ui.notesFilter === 'trash') ui.notesFilter = 'all';
  ui.viewVer = { ...(ui.viewVer || {}), [n.id]: null };
  save(); go('notes'); if (route().name === 'notes') render();
  undoToasts.set(n, toast(t('events.deleteNote.done'), 'info', 5000, () => { const back = restoreNote(n as TrashedNote, at); if (back && route().name === 'notes') go('note/' + back.id); }));
}
/** Hàm gỡ thông báo Hoàn tác của từng ghi chú. Ghi chú đã khôi phục hay xoá hẳn thì gỡ, vì nút Hoàn tác không còn tác dụng */
const undoToasts = new WeakMap<Note, () => void>();
/** Việc đang chạy cho ghi chú (chép lời, tách người nói, tóm tắt): dừng. Việc không dừng được thì tự bỏ kết quả khi ghi chú không còn ở
    danh sách chính. */
function stopWork(id: string) {
  void whisperCancel(id);
  if (proc.noteId === id) { if (proc.ctrl) proc.ctrl.abort(); procEnd(); }
}
/** Khôi phục. index: vị trí cũ (Hoàn tác). Trả ghi chú đã về, null khi không còn trong thùng rác */
function restoreNote(n: TrashedNote, index = 0): Note | null {
  if (!trashed().includes(n)) return null;
  const { id, unreminded } = n; delete n.unreminded;
  const back = takeFromTrash(n, index); forgetDeleted(id); undoToasts.get(n)?.();
  // Lúc xoá đã chọn xoá lời nhắc: tạo lại như khi hoàn tác xoá một việc
  if (unreminded) relinkNote(back);
  save();
  // Đang đọc đúng ghi chú này trong thùng rác: mở ghi chú. Vẽ lại trước thì trang đó không còn ghi chú để hiện
  const r = route(); if (r.name === 'trash' && r.arg.split('?')[0] === id) go('note/' + back.id); else render();
  // Ghi chú đang chờ chép lời: chờ tiếp. Lượt chép bị dừng lúc xoá có thể chưa thoát hẳn (đang giải mã), mà hàng chờ bỏ qua ghi chú đang có
  // lượt chạy: đợi nó thoát rồi mới gọi hàng chờ
  if (back.whisperQueue) void whisperCancel(back.id).then(() => drainQueue());
  return back;
}
/** Xoá hẳn: ghi chú, rồi file ghi âm và ảnh khi ghi chú đã rời khỏi đĩa, rồi viết lại Local Storage (#136) */
function dropForever(gone: TrashedNote[]) {
  gone.forEach(n => discardHeld(n.id)); dropFromTrash(gone); gone.forEach(n => undoToasts.get(n)?.());
  save(); void scrubStorage();
  whenSaved(() => { gone.forEach(dropGoneAudio); void gcMedia(); });
}
/** Vẽ lại sau khi thùng rác bớt ghi chú. Đang mở đúng ghi chú vừa xoá thì về danh sách */
function refresh() {
  const r = route();
  if (r.name === 'trash' && !trashedById(r.arg.split('?')[0])) { ui.notesFilter = 'trash'; go('notes'); } else if (r.name === 'notes' || r.name === 'trash') render();
}
/** Nút vừa bấm mất theo dòng: focus nút cùng loại của dòng giờ ở vị trí đó. Thùng rác trống thì focus bộ lọc đang chọn. Luôn đặt lại focus:
    lần vẽ lại có thể đã dùng node của nút vừa bấm cho chip nhãn, và focus đi theo node. */
function focusRow(i: number, action: string) {
  if (route().name !== 'notes') return;
  const all = rowButtons(action); (all[i] || all[all.length - 1] || $('#view [data-action="notes-filter"].is-active') as HTMLElement | null)?.focus();
}
const rowButtons = (action: string) => ($$('.trash-row:not(.is-row-leaving) .trash-acts > .btn') as HTMLElement[]).filter(b => b.dataset.action === action);

export function onTrashClick(btn: HTMLElement) {
  const a = btn.dataset.action!; const n = trashedById(btn.dataset.note);
  if (a === 'trash-back') { ui.notesFilter = 'trash'; return; }
  if (a === 'trash-empty') {
    const all = [...trashed()]; if (!all.length) return;
    // Chỉ xoá các ghi chú đã đếm trong câu hỏi
    confirmModal({ title: t('notes.trash.emptyTitle'), text: t('notes.trash.emptyText', { count: all.length }), okLabel: t('notes.trash.empty'), danger: true, onOk() { dropForever(all); refresh(); focusRow(0, a); announce(t('notes.trash.emptied')); } });
    return;
  }
  if (!n) return;
  const i = rowButtons(a).indexOf(btn);
  if (a === 'trash-restore') {
    const title = n.title; const back = restoreNote(n); if (!back) return;
    focusRow(i, a);
    announce(t('notes.trash.restored', { title }));
    return;
  }
  confirmModal({ title: t('notes.trash.deleteTitle'), text: t('notes.trash.deleteText', { title: esc(n.title) }), okLabel: t('notes.trash.deleteNow'), danger: true, onOk() { dropForever([n]); refresh(); focusRow(i, a); announce(t('notes.trash.deleted', { title: n.title })); } });
}

/** Xoá hẳn ghi chú đã ở thùng rác đủ 30 ngày: lúc mở app và mỗi giờ. Dữ liệu chưa đọc được thì save() bị chặn, chưa xoá gì */
export function purgeTrash() {
  if (storeIssue.kind === 'blocked') return;
  if (fixDeletedAt()) save();
  const gone = trashed().filter(n => expired(n)); if (!gone.length) return;
  dropForever(gone); refresh();
}
const EVERY_MS = 3600e3;
export function initTrash() { purgeTrash(); setInterval(purgeTrash, EVERY_MS); }
