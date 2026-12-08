import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { ipcMain, type WebContents } from 'electron';

/* File âm thanh mở từ Finder: thả lên icon Dock, "Mở bằng → Tawny", bấm đúp file đã gắn với app (fileAssociations trong
   electron-builder.yml) (#75). macOS gửi open-file, kể cả trước khi app ready, nên main.ts đăng ký ngay lúc nạp module.
   File đọc ở đây rồi gửi byte cho renderer; renderer nhập như khi chọn file (src/transcript/import.ts importFile).
   File app không nhận hay quá lớn thì không đọc, chỉ gửi tên và cỡ để renderer báo lỗi. */

export interface OpenedFile { name: string; size: number; data?: Uint8Array }
/** Âm thanh, video (#164) và lời thoại .vtt/.srt/.txt: cùng danh sách với src/transcript/import.ts isImportFile */
export const OPEN_IMPORT = /\.(m4a|mp3|wav|webm|ogg|aac|mp4|mov|m4v|vtt|srt|txt)$/i;
const MB = 1024 * 1024;
/** Cùng giới hạn với importMaxBytes (src/transcript/import.ts): âm thanh 500 MB, video 1 GB, lời thoại 20 MB */
export function openMaxBytes(name: string): number { return /\.(mp4|mov|m4v)$/i.test(name) ? 1024 * MB : /\.(vtt|srt|txt)$/i.test(name) ? 20 * MB : 500 * MB; }

export function readOpened(file: string): OpenedFile {
  const name = path.basename(file);
  let size = 0;
  try { const st = statSync(file); if (!st.isFile()) return { name, size: 0 }; size = st.size; } catch { return { name, size: 0 }; }
  // File 0 byte: không gửi byte, renderer báo không đọc được (File rỗng sẽ thành ghi chú không có gì)
  if (!OPEN_IMPORT.test(name) || size > openMaxBytes(name) || size === 0) return { name, size };
  try { return { name, size, data: new Uint8Array(readFileSync(file)) }; } catch { return { name, size }; }
}

let waiting: string[] = [];
let target: WebContents | null = null;
let showWin: (() => void) | null = null;
let isApp: ((url: string) => boolean) | null = null;

function flush() {
  if (!target || target.isDestroyed() || !waiting.length) return;
  const files = waiting.map(readOpened); waiting = [];
  target.send('tawny:open-files', files);
}

/** Đường dẫn từ open-file: hiện cửa sổ, gửi cho renderer khi trang đã sẵn sàng nhận */
export function queueOpenFile(file: string) {
  waiting.push(file);
  showWin?.();
  flush();
}

/** Gọi sau app ready. Trang báo sẵn sàng qua tawny:open-files-ready (preload, khi renderer đăng ký onOpen); tải lại trang thì chờ lần báo mới */
export function setupOpenFiles(o: { isAppUrl: (url: string) => boolean; show: () => void }) {
  showWin = o.show; isApp = o.isAppUrl;
  ipcMain.on('tawny:open-files-ready', e => {
    if (!isApp?.(e.senderFrame?.url || '')) return;
    target = e.sender;
    const wc = e.sender;
    // Trang nạp lại (không tính đổi hash trong trang): trang mới chưa nghe, chờ lần báo sẵn sàng sau
    const onNav = (ev: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
      if (!ev.isMainFrame || ev.isSameDocument) return;
      wc.off('did-start-navigation', onNav);
      if (target === wc) target = null;
    };
    wc.on('did-start-navigation', onNav);
    flush();
  });
}
