import { BrowserWindow, ipcMain, session, type Session } from 'electron';
import { footerTemplate } from './share-pdf-footer.js';

/* IPC tawny:share-pdf (#158): nhận trang chia sẻ dạng HTML tự chứa (src/export/share-page.ts), trả byte của file PDF.
   Trang nạp trong cửa sổ ẩn có sandbox, không preload, tắt JavaScript, ở session riêng chỉ nằm trong bộ nhớ. Session đó chỉ phục vụ
   trang này và data:, mọi request khác bị huỷ. HTML đi qua protocol riêng nên không có file tạm trên đĩa. */

const SCHEME = 'tawny-share';
/** Trang không in xong trong hạn này thì báo lỗi và đóng cửa sổ */
export const PDF_LIMIT_MS = 120_000;
/** Trang lớn hơn thì từ chối (ảnh nhúng base64 nằm trong chuỗi này) */
const MAX_CHARS = 300_000_000;

const pages = new Map<string, string>();
const open = new Set<BrowserWindow>();
let seq = 0;
let ses: Session | null = null;
function shareSession(): Session {
  if (ses) return ses;
  ses = session.fromPartition('share-pdf', { cache: false });
  ses.protocol.handle(SCHEME, req => {
    const html = pages.get(new URL(req.url).hostname);
    return html === undefined ? new Response('Not found', { status: 404 }) : new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  });
  ses.webRequest.onBeforeRequest((d, done) => done({ cancel: !allowedUrl(d.url) }));
  return ses;
}
export const allowedUrl = (url: string) => url.startsWith(`${SCHEME}://`) || url.startsWith('data:');

export async function htmlToPdf(html: string, limit = PDF_LIMIT_MS): Promise<Uint8Array> {
  const id = `page-${++seq}`; pages.set(id, html); const footer = footerTemplate(html);
  let win: BrowserWindow | null = null; let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const w = win = new BrowserWindow({
      show: false,
      webPreferences: { session: shareSession(), sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
    });
    open.add(w);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const failed = new Promise<never>((_res, rej) => {
      timer = setTimeout(() => rej(new Error('PDF timed out')), limit);
      w.once('closed', () => rej(new Error('PDF window closed')));
      w.webContents.once('render-process-gone', (_e, d) => rej(new Error(`PDF page gone: ${d.reason}`)));
    });
    const print = async () => { await w.loadURL(`${SCHEME}://${id}/`); return w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, ...(footer ? { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer } : {}) }); };
    return await Promise.race([print(), failed]);
  } finally {
    clearTimeout(timer);
    pages.delete(id);
    if (win) { open.delete(win); if (!win.isDestroyed()) win.destroy(); }
  }
}
/** Cửa sổ chính đóng thì đóng luôn cửa sổ đang in: còn một cửa sổ thì Windows, Linux không báo window-all-closed và app chưa thoát */
export function closeSharePdf(destroying?: () => void) { for (const w of open) if (!w.isDestroyed()) { destroying?.(); w.destroy(); } }

export function setupSharePdf(isAppUrl: (url: string) => boolean) {
  ipcMain.handle('tawny:share-pdf', (e, html: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (typeof html !== 'string' || !html || html.length > MAX_CHARS) throw new Error('Bad request');
    return htmlToPdf(html);
  });
}
