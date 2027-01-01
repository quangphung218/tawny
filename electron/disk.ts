import { statfs } from 'node:fs/promises';
import { ipcMain, type Session } from 'electron';
import type { MainKey } from './i18n.js';

/* Ổ đĩa đầy (#405), phần tiến trình chính: số byte còn trống, còn thứ chưa lưu lúc thoát, và file tải về bị lỗi giữa chừng. */

/** Byte còn trống cho người dùng thường ở ổ chứa thư mục này; null khi không đọc được */
export async function freeBytes(dir: string): Promise<number | null> {
  try { const s = await statfs(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}

let unsaved = false; let saving = false;
/** Còn thứ chưa lưu: không khởi động lại để cập nhật */
export const hasUnsaved = () => unsaved;
/** Bản ghi vừa dừng đang được lưu */
export const isSaving = () => saving;
/** Renderer đã mất thì trạng thái nó báo cũng hết */
export const forgetUnsaved = () => { unsaved = saving = false; };
/** Hộp hỏi lúc đóng: đang lưu bản ghi vừa dừng, đang ghi, hay chưa lưu được. Đang lưu xét trước: `recording` tới trễ tối đa 1 giây sau khi dừng */
export function closeQuestion(recording: boolean, notSaved = unsaved, savingRec = saving): { message: MainKey; detail: MainKey[] } {
  const now = savingRec ? 'closeSaving' : recording ? 'closeRec' : '';
  if (!now) return { message: 'closeUnsaved.message', detail: ['closeUnsaved.detail'] };
  return { message: `${now}.message`, detail: notSaved ? [`${now}.detail`, 'closeUnsaved.detail'] : [`${now}.detail`] };
}

export function setupDisk(o: { dir: string; session: Session; allowed: (url: string) => boolean }) {
  ipcMain.handle('tawny:disk-free', e => {
    if (!o.allowed(e.senderFrame?.url || '')) throw new Error('Not allowed');
    return freeBytes(o.dir);
  });
  ipcMain.on('tawny:unsaved', (e, on: unknown, rec: unknown) => { if (o.allowed(e.senderFrame?.url || '')) { unsaved = on === true; saving = rec === true; } });
  // 'cancelled' là người dùng bấm Huỷ ở hộp Lưu
  o.session.on('will-download', (_e, item, page) => {
    item.once('done', (_x, state) => { if (state === 'interrupted' && !page.isDestroyed()) page.send('tawny:download-failed', item.getFilename()); });
  });
}
