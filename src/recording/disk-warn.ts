import { $, esc, icon } from '../core/dom';
import { rec } from '../core/state';
import { toast } from '../core/toast';
import type { Note } from '../data/types';
import { anyUnsaved, diskWarn, noteUnsaved, onUnsaved, recSaving } from '../data/unsaved';
import { bridge } from '../platform/bridge';
import { render } from '../router';
import { placeGrid } from '../screens/note-strip';
import { t } from '../i18n';

/* Cảnh báo chưa lưu được xuống đĩa (#405). Không có nút đóng: hết khi mọi thứ đã lưu, hay đĩa có thêm chỗ. */
export function diskWarnHtml(where: 'pane' | 'bar') {
  const w = rec.active ? diskWarn() : ''; if (!w) return '';
  const fail = w === 'fail';
  return `<div class="mic-warn is-disk${fail ? '' : ' is-quiet'} is-${esc(where)}" role="${fail ? 'alert' : 'status'}" data-disk-warn="${esc(w)}">${icon('alert', 'icon icon-sm')}<div class="od-field od-fill"><strong>${t(fail ? 'recording.disk.failTitle' : 'recording.disk.lowTitle')}</strong><span class="small">${t(fail ? 'recording.disk.failBody' : 'recording.disk.lowBody')}</span></div></div>`;
}
/** Dấu hiệu trong ghi chú, trên cả hai khung nên tab nào ở cửa sổ hẹp cũng thấy. Luôn có trong trang, chỉ đổi `hidden`: hiện hay ẩn không dời ô đang gõ */
export function noteUnsavedHtml(n: Note) {
  return `<div class="t-only-you note-unsaved" id="note-unsaved" role="status" data-note="${esc(n.id)}"${noteUnsaved(n.id) ? '' : ' hidden'}>${icon('alert', 'icon icon-sm')}<span class="od-fill">${t('editor.unsaved')}</span></div>`;
}
const tellMain = () => bridge()?.unsaved?.(anyUnsaved(), recSaving());
/** File tải về bị lỗi giữa chừng (bản desktop): không thì người dùng tưởng đã có file */
export function initDownloads() {
  // Trang vừa nạp lại sau crash: tiến trình chính còn nhớ trạng thái của trang cũ
  tellMain();
  bridge()?.onDownloadFailed?.(name => toast(t('core.download.failed', { name: esc(name) }), 'error', 8000));
}
onUnsaved(() => {
  const el = $('#note-unsaved') as HTMLElement | null; if (el) { el.hidden = !noteUnsaved(el.dataset.note || ''); placeGrid(); }
  if (rec.active) render();
  tellMain();
});
