import { hasContent } from '../calendar/sync';
import { rec, state } from '../core/state';
import { blankNote, noteById } from '../data/query';
import { save } from '../data/save';
import { route } from '../router';

/* #232: ghi nhanh (Ghi âm ngay ở Trang chủ và ⌘K, thẻ app họp, menubar, phím tắt toàn cục) tạo ghi chú mới trước bước kiểm tra
   trước khi ghi, vì bước đó mở trên màn của ghi chú (note/<id>?rec=1). Ghi chú này được nhớ là "ghi nhanh chưa bắt đầu":
   1. Bắt đầu ghi thật (beginRec): ghi chú được giữ, thôi nhớ.
   2. Huỷ bước kiểm tra (Huỷ, Esc, nút đóng, bấm ra ngoài) hay huỷ đếm ngược: ghi chú bị xoá nếu vẫn rỗng (hasContent của lịch,
      tiêu đề chưa đổi) và quay lại màn trước đó. Ghi chú rỗng chưa có âm thanh hay ảnh nên không có gì trong IndexedDB. */
let quick: { id: string; title: string; back: string } | null = null;

/** Tạo ghi chú mới cho ghi nhanh và nhớ nó. Trả id. */
export function quickNote(title: string): string {
  const nn = blankNote(title); state.notes.unshift(nn); save();
  // Màn đang mở trước khi chuyển sang ghi chú mới: huỷ thì quay về đây
  const back = location.hash.replace(/^#\/?/, '');
  quick = { id: nn.id, title, back: back.startsWith('note/' + nn.id) ? '' : back };
  return nn.id;
}
/** Ghi chú đã bắt đầu ghi: giữ lại. */
export function keepQuickNote(id: string) { if (quick && quick.id === id) quick = null; }
/** Huỷ trước khi ghi: xoá ghi chú ghi nhanh còn rỗng. true khi đã xoá. */
export function dropQuickNote(id: string | null | undefined): boolean {
  if (!id || !quick || quick.id !== id) return false;
  const q = quick; quick = null;
  if (rec.active && rec.noteId === id) return false;
  const n = noteById(id);
  if (!n || hasContent(n) || n.title !== q.title) return false;
  state.notes = state.notes.filter(x => x !== n); save();
  // Thay mục lịch sử của ghi chú đã xoá, để nút Quay lại không mở một ghi chú không còn
  const r = route();
  if (r.name === 'note' && r.arg.split('?')[0] === id) location.replace('#/' + (q.back || 'home'));
  return true;
}
