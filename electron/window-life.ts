import path from 'node:path';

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

/* ---------- Một instance (#81) ---------- */
/** Phần của Electron.App mà claimSingleInstance dùng (unit test truyền app giả) */
export interface LockApp {
  requestSingleInstanceLock(): boolean;
  quit(): void;
  on(event: 'second-instance', listener: () => void): unknown;
}
/** Giữ khoá một instance theo userData (gọi sau app.setPath('userData')). Instance khác đang chạy thì thoát và trả false:
    bản thứ hai chạy trên localStorage trống (instance đầu giữ khoá userData), mọi thứ làm ở đó sẽ mất. */
export function claimSingleInstance(app: LockApp, onSecond: () => void): boolean {
  if (!app.requestSingleInstanceLock()) { app.quit(); return false; }
  app.on('second-instance', onSecond);
  return true;
}
/** Mở lần hai khi instance đầu chưa tạo xong cửa sổ (đang chờ whisper-server): không tạo thêm, cửa sổ sắp tạo sẽ tự hiện */
export function secondInstanceAction(windowCreated: boolean): 'show' | 'wait' {
  return windowCreated ? 'show' : 'wait';
}

/* ---------- Renderer bị crash (#87) ---------- */
/** Crash liên tục: tới lần thứ `limit` trong `windowMs` thì hỏi Tải lại / Thoát thay vì tải lại mãi */
export function crashTracker({ limit = 3, windowMs = 5 * 60_000, now = () => Date.now() } = {}) {
  let times: number[] = [];
  return {
    record(): 'reload' | 'ask' {
      const t = now();
      times = [...times.filter(x => t - x < windowMs), t];
      return times.length >= limit ? 'ask' : 'reload';
    },
    /** Người dùng đã chọn Tải lại ở hộp hỏi: đếm lại từ đầu */
    reset() { times = []; },
  };
}

export interface CrashInfo { recording: boolean }
/** Báo cho trang nạp lại sau crash, đúng một lần: take() trả rồi xoá */
export function crashNotice() {
  let info: CrashInfo | null = null;
  return {
    set(next: CrashInfo) { info = { recording: next.recording || !!info?.recording }; },
    take(): CrashInfo | null { const i = info; info = null; return i; },
  };
}

/** Việc chạy nền khoá theo `${webContents.id}:${id}` (id do renderer cấp). Renderer crash rồi nạp lại thì webContents giữ id
    nhưng renderer mới đếm id lại từ đầu: huỷ hết việc của renderer cũ để kết quả không lẫn vào việc mới cùng khoá.
    Hàm stop tự dọn khoá khỏi jobs (abort → finally, finish của diarize). */
export function stopJobsOf<T>(jobs: Map<string, T>, senderId: number, stop: (job: T) => void) {
  const prefix = `${senderId}:`;
  for (const [key, job] of [...jobs]) if (key.startsWith(prefix)) stop(job);
}

/* ---------- Thư mục dữ liệu khi đổi tên app (Cú Nốt → Tawny) ---------- */
/** Tên thư mục dữ liệu các bản trước, theo thứ tự ưu tiên. Electron đặt userData theo productName, không có thì theo name
    trong package.json: bản Cú Nốt không có productName nên dữ liệu thật nằm ở "hootnote" (đã kiểm trên máy dev 04/12/2026);
    "CuNot" (productName của electron-builder) để phòng bản nào đó đã ghi vào đó. */
export const LEGACY_USER_DATA = ['hootnote', 'CuNot'];
export interface UserDataContext {
  platform: NodeJS.Platform;
  /** app.getPath('appData'): ~/Library/Application Support, %APPDATA%, ~/.config (hay $XDG_CONFIG_HOME) */
  appData: string;
  /** Thư mục userData mặc định của bản mới, tự tính: path.join(appData, app.getName()). Không lấy từ app.getPath('userData'):
      Electron tạo thư mục đó ngay trong lời gọi, nên thư mục mới lúc nào cũng "đã có" (lỗi review 04/12/2026). */
  current: string;
  exists: (dir: string) => boolean;
}
/** Thư mục trang đã dùng thật: Chromium tạo "Local Storage" khi trang ghi localStorage lần đầu (store của app ghi ngay lúc mở).
    Thư mục chỉ có cache GPU, Crashpad… (Electron tạo trước khi trang chạy) thì chưa có dữ liệu. */
export const USER_DATA_MARKER = 'Local Storage';
/** Thư mục userData cũ cần dùng thay cho thư mục mới, hoặc null. Chỉ chọn khi thư mục mới chưa có dữ liệu (không có
    "Local Storage"): lần đầu mở Tawny trên máy đã dùng Cú Nốt thì dùng thẳng thư mục cũ (không chép, không di chuyển),
    localStorage, IndexedDB, file ghi âm và log ở nguyên chỗ. Thư mục mới đã có dữ liệu (cài mới đã dùng, hay đã chạy Tawny
    trước đó) thì giữ thư mục mới, không bao giờ trộn hai thư mục. Thư mục mới chỉ có cache (bản fba6099 hay electron:dev
    đã tạo) thì vẫn chọn thư mục cũ; thư mục mới để nguyên, không xoá. */
export function legacyUserData({ platform, appData, current, exists }: UserDataContext): string | null {
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (exists(p.join(current, USER_DATA_MARKER))) return null;
  for (const name of LEGACY_USER_DATA) {
    const dir = p.join(appData, name);
    // macOS, Windows không phân biệt hoa thường: "Tawny" và "tawny" là một thư mục, đã kiểm ở trên
    if (dir.toLowerCase() === current.toLowerCase()) continue;
    if (exists(dir)) return dir;
  }
  return null;
}
