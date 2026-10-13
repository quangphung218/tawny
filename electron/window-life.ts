/* Vòng đời cửa sổ chính: bấm đóng (nút đỏ, ⌘W) trên macOS chỉ ẩn cửa sổ để renderer (ghi âm, phát hiện app họp) chạy tiếp.
   Thoát hẳn (⌘Q, Thoát trên menubar, app.quit()) thì quitting = true và cửa sổ đóng bình thường. */

export interface CloseContext { quitting: boolean; platform: NodeJS.Platform }

/** true: chặn sự kiện close và ẩn cửa sổ; false: cho đóng. Ngoài macOS đóng cửa sổ cuối là thoát app nên không ẩn. */
export function shouldHideOnClose({ quitting, platform }: CloseContext): boolean {
  return !quitting && platform === 'darwin';
}

export interface AppOrigin { scheme: string; host: string; devUrl?: string }
/** Trang popup họp (electron/meeting-popup.ts) cùng origin với app nhưng chỉ dùng IPC riêng của popup */
export const POPUP_PATH = '/popup.html';

/** URL thuộc cửa sổ chính của app (app://cu-not, hay Vite dev server khi có devUrl); trang popup bị loại để không gọi được http, secret, quyền micro… */
export function isAppUrl(url: string, { scheme, host, devUrl }: AppOrigin): boolean {
  // URL của Node coi app: là scheme không chuẩn (origin luôn là "null"), nên so scheme và host.
  try {
    const u = new URL(url);
    const same = devUrl ? u.origin === new URL(devUrl).origin : u.protocol === `${scheme}:` && u.host === host;
    return same && u.pathname !== POPUP_PATH;
  } catch { return false; }
}
