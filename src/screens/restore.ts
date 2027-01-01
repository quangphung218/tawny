import { allNotes } from '../data/trash';
import { $ } from '../core/dom';
import { rec, state } from '../core/state';
import { applyTheme } from '../core/theme';
import { toast } from '../core/toast';
import { readBackup, restoreBackup, restoreMedia } from '../data/backup';
import { saved } from '../data/save';
import { recSaving } from '../data/unsaved';
import { applySavedShortcut } from '../desktop/shortcut';
import { sendingNow } from '../export/send-to';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { proc } from '../processing';
import { go, render } from '../router';

/* ---------- Cài đặt › Dữ liệu › Khôi phục (#91): chọn file sao lưu, kiểm, hỏi trước khi thay dữ liệu ---------- */

/** Đang ghi âm, đang lưu bản ghi hay đang xử lý (lời thoại, tóm tắt, tách người nói) thì không khôi phục: tác vụ đó sẽ ghi vào dữ liệu vừa khôi phục.
    Trả câu báo người dùng, rỗng là khôi phục được. */
export function restoreBlocked(): string {
  if (rec.active || rec.starting) return t('restore.busyRec');
  if (recSaving()) return t('recording.savingWait');
  if (proc.noteId) return t('restore.busyProc');
  if (sendingNow()) return t('send.fail.running');
  return '';
}

export function pickBackupFile() {
  const busy = restoreBlocked(); if (busy) { toast(busy, 'info', 4000); return; }
  let inp = $('#backup-import') as HTMLInputElement;
  if (!inp) { inp = Object.assign(document.createElement('input'), { type: 'file', id: 'backup-import', accept: '.json,application/json', hidden: true }); inp.dataset.action = 'backup-import'; document.body.appendChild(inp); }
  // Chọn lại đúng file vừa chọn (sau một lần lỗi hay Huỷ) vẫn phát sự kiện change
  inp.value = ''; inp.click();
}

/** Đọc file đã chọn; hợp lệ thì hỏi trước khi thay dữ liệu, hỏng thì báo và không đổi gì */
export async function restoreFromFile(file: File | null | undefined) {
  if (!file) return;
  let text: string;
  try { text = await file.text(); } catch (e) { toast(t('restore.readFailed'), 'error', 6000); return; }
  const r = readBackup(text);
  if (r.ok === false) { toast(r.msg, 'error', 6000); return; }
  const data = r.data;
  confirmModal({
    title: t('restore.title'),
    text: t('restore.text', { backup: r.notes, count: allNotes().length }),
    okLabel: t('restore.ok'), danger: true,
    async onOk() {
      const busy = restoreBlocked(); if (busy) { toast(busy, 'info', 4000); return; }
      const res = restoreBackup(data);
      if (res === 'failed') { toast(t('restore.failed'), 'error', 6000); return; }
      // Ảnh, clip (#58) ghi vào kho trước khi vẽ: khung xem trước điền ảnh một lần, vẽ trước thì ảnh hiện "không tìm thấy".
      // File không kèm media (sao lưu cũ) thì vẽ ngay, chỉ dọn ảnh không ai dùng ở nền.
      if (Array.isArray(data.media) && data.media.length) {
        const lost = await restoreMedia(data, res).catch(() => -1);
        if (lost) toast(t('restore.mediaFailed'), 'error', 6000);
      } else void restoreMedia(data, res).catch(() => 0);
      applyTheme(); go('home'); render();
      // Phím tắt đang đăng ký theo cài đặt cũ: áp theo cài đặt vừa khôi phục (#82)
      void applySavedShortcut();
      // Bản desktop (#160): ghi chú ghi xuống file sau khi gửi; báo đã khôi phục khi đã tới đĩa
      if (res === 'saved' && await saved()) toast(t('restore.done', { count: state.notes.length }), 'success');
      else toast(t('restore.notSaved'), 'error', 8000);
    },
  });
}
