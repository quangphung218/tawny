import { $ } from '../core/dom';
import { rec, state } from '../core/state';
import { applyTheme } from '../core/theme';
import { toast } from '../core/toast';
import { readBackup, restoreBackup } from '../data/backup';
import { applySavedShortcut } from '../desktop/shortcut';
import { confirmModal } from '../overlays/modal';
import { proc } from '../processing';
import { go, render } from '../router';

/* ---------- Cài đặt › Dữ liệu › Khôi phục (#91): chọn file sao lưu, kiểm, hỏi trước khi thay dữ liệu ---------- */

/** Đang ghi âm hay đang xử lý (lời thoại, tóm tắt, tách người nói) thì không khôi phục: tác vụ đó sẽ ghi vào dữ liệu vừa khôi phục.
    Trả câu báo người dùng, rỗng là khôi phục được. */
export function restoreBlocked(): string {
  if (rec.active || rec.starting) return 'Đang ghi âm. Dừng ghi rồi khôi phục.';
  if (proc.noteId) return 'Cú Nốt đang xử lý một ghi chú. Đợi xử lý xong rồi khôi phục.';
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
  try { text = await file.text(); } catch (e) { toast('Không đọc được file này. Dữ liệu hiện có giữ nguyên.', 'error', 6000); return; }
  const r = readBackup(text);
  if (r.ok === false) { toast(r.msg, 'error', 6000); return; }
  const data = r.data;
  confirmModal({
    title: 'Khôi phục bản sao lưu?',
    text: `Bản sao lưu có ${r.notes} ghi chú. ${state.notes.length} ghi chú, thư mục, mẫu và cài đặt hiện có sẽ bị thay bằng bản này.</p><p>File ghi âm không nằm trong bản sao lưu: ghi chú nào có file trên máy này thì vẫn nghe được.`,
    okLabel: 'Khôi phục', danger: true,
    onOk() {
      const busy = restoreBlocked(); if (busy) { toast(busy, 'info', 4000); return; }
      const res = restoreBackup(data);
      if (res === 'failed') { toast('Không khôi phục được bản sao lưu này. Dữ liệu hiện có giữ nguyên.', 'error', 6000); return; }
      applyTheme(); go('home'); render();
      // Phím tắt đang đăng ký theo cài đặt cũ: áp theo cài đặt vừa khôi phục (#82)
      void applySavedShortcut();
      if (res === 'saved') toast(`Đã khôi phục ${state.notes.length} ghi chú.`, 'success');
      else toast('Đã khôi phục nhưng chưa lưu được vì bộ nhớ ghi chú đã đầy. Xoá bớt file ghi âm rồi khôi phục lại.', 'error', 8000);
    },
  });
}
