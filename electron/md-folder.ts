import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { t } from './i18n.js';
import { MdFolder, type MdSyncNote } from './md-folder-core.js';

/* IPC tawny:md-folder (#165): chọn thư mục bằng hộp native, đồng bộ bản Markdown, xoá khi Xoá toàn bộ dữ liệu.
   Quy tắc ghi file an toàn nằm ở md-folder-core.ts. Chỉ mục ở userData/md-folder.json (không ở localStorage: file sao lưu
   không mang thư mục của máy này sang máy khác). */

let folder: MdFolder | null = null;
const md = () => (folder ||= new MdFolder(path.join(app.getPath('userData'), 'md-folder.json')));

/** Xoá toàn bộ dữ liệu (#93): bỏ chỉ mục. File trong thư mục chỉ bị xoá khi renderer đã gọi 'wipe' với deleteFiles. */
export function resetMdFolder() { md().reset(); }
/** App thoát (#216): lần ghi đang chạy dừng, chỉ mục lưu ngay, file tạm đang ghi bị xoá. Chưa dùng thư mục Markdown thì không làm gì. */
export function flushMdFolder() { folder?.flush(); }

const isStr = (v: unknown): v is string => typeof v === 'string';
/** Chỉ nhận dữ liệu đúng dạng từ renderer */
function notesArg(v: unknown): MdSyncNote[] | null {
  if (!Array.isArray(v)) return null;
  const out: MdSyncNote[] = [];
  for (const x of v as any[]) {
    if (!x || !isStr(x.id) || !x.id || !isStr(x.date) || !isStr(x.title) || !isStr(x.hash)) return null;
    const assets = Array.isArray(x.assets) ? x.assets.filter((a: any) => a && isStr(a.name) && a.data instanceof Uint8Array) : undefined;
    out.push({ id: x.id, date: x.date, title: x.title, hash: x.hash, content: isStr(x.content) ? x.content : undefined, assets });
  }
  return out;
}

export function setupMdFolder(isAppUrl: (url: string) => boolean) {
  ipcMain.handle('tawny:md-folder', async (e, op: unknown, ...args: unknown[]) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    switch (op) {
      case 'pick': {
        const win = BrowserWindow.fromWebContents(e.sender);
        const opts = { title: t('mdFolder.pick'), buttonLabel: t('mdFolder.pickButton'), properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
        const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
        if (r.canceled || !r.filePaths[0]) return null;
        let real: string; try { real = realpathSync(r.filePaths[0]); if (!statSync(real).isDirectory()) return null; } catch { return null; }
        // Không ghi vào thư mục dữ liệu của app
        const ud = realpathSync(app.getPath('userData'));
        if (real === ud || real.startsWith(ud + path.sep) || ud.startsWith(real + path.sep)) return { error: 'app-data' };
        return { dir: md().pick(real) };
      }
      case 'state': return md().state();
      case 'sync': {
        const notes = notesArg(args[1]);
        if (!isStr(args[0]) || !notes) throw new Error('Bad request');
        // async (#216): ghi file không chặn tiến trình chính
        return md().sync(args[0], notes, args[2] === true);
      }
      case 'wipe': return md().wipe(args[0] === true);
      // Tắt (#216): lần ghi đang chạy dừng, không ghi thêm vào thư mục
      case 'stop': md().stop(); return null;
      default: throw new Error('Unknown op');
    }
  });
}
