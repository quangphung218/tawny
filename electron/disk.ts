import { statfs } from 'node:fs/promises';
import { ipcMain, type Session } from 'electron';
import type { MainKey } from './i18n.js';

/* Ổ đĩa đầy (#405), phần tiến trình chính: số byte còn trống, còn thứ chưa lưu lúc thoát, và file tải về bị lỗi giữa chừng. */

/** Byte còn trống cho người dùng thường ở ổ chứa thư mục này; null khi không đọc được */
export async function freeBytes(dir: string): Promise<number | null> {
  try { const s = await statfs(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}

let unsaved = false;
/** Còn thứ chưa lưu: không khởi động lại để cập nhật */
export const hasUnsaved = () => unsaved;
/** Renderer đã mất thì trạng thái nó báo cũng hết */
export const forgetUnsaved = () => { unsaved = false; };
/** Hộp hỏi lúc đóng: đang ghi, chưa lưu được, hay cả hai */
export function closeQuestion(recording: boolean, notSaved = unsaved): { message: MainKey; detail: MainKey[] } {
  if (!recording) return { message: 'closeUnsaved.message', detail: ['closeUnsaved.detail'] };
  return { message: 'closeRec.message', detail: notSaved ? ['closeRec.detail', 'closeUnsaved.detail'] : ['closeRec.detail'] };
}

export function setupDisk(o: { dir: string; session: Session; allowed: (url: string) => boolean }) {
  ipcMain.handle('tawny:disk-free', e => {
    if (!o.allowed(e.senderFrame?.url || '')) throw new Error('Not allowed');
    return freeBytes(o.dir);
  });
  ipcMain.on('tawny:unsaved', (e, on: unknown) => { if (o.allowed(e.senderFrame?.url || '')) unsaved = on === true; });
  // 'cancelled' là người dùng bấm Huỷ ở hộp Lưu
  o.session.on('will-download', (_e, item, page) => {
    item.once('done', (_x, state) => { if (state === 'interrupted' && !page.isDestroyed()) page.send('tawny:download-failed', item.getFilename()); });
  });
}
