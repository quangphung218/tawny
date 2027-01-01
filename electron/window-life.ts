import type { QuitGuard } from './quit-guard.js';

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

/** URL thuộc cửa sổ chính của app (app://tawny, hay Vite dev server khi có devUrl); trang popup bị loại để không gọi được http, secret, quyền micro… */
export function isAppUrl(url: string, { scheme, host, devUrl }: AppOrigin): boolean {
  // URL của Node coi app: là scheme không chuẩn (origin luôn là "null"), nên so scheme và host.
  try {
    const u = new URL(url);
    const same = devUrl ? u.origin === new URL(devUrl).origin : u.protocol === `${scheme}:` && u.host === host;
    return same && u.pathname !== POPUP_PATH;
  } catch { return false; }
}

/* ---------- Hạn chót khi thoát (#137) ---------- */
/** Thoát (⌘Q, Thoát, app.quit()) đi qua before-quit → đóng cửa sổ (renderer chạy beforeunload) → will-quit → thoát. Bước nào không
    xong (renderer không trả lời beforeunload, listener will-quit chặn mà không gọi lại quit) thì tiến trình chạy mãi. Đo trên
    Electron 44: renderer bận thì app.quit() chờ quá 20 giây vẫn không thoát. Hạn chót đếm từ before-quit đầu tiên; quá hạn thì ghi
    bước đang dừng rồi buộc thoát. disarm khi lần thoát bị huỷ (Ở lại ở hộp hỏi khi đang ghi); arm lại thì đếm lại đủ hạn.
    Luồng chính đứng thì hẹn giờ này không chạy: guard (quit-guard.ts) là tiến trình riêng, hạn dài hơn, chạy và dừng cùng hẹn giờ này. */
export interface QuitDeadlineDeps {
  ms: number;
  /** Ghi bước đang dừng (log file, stderr); ném lỗi thì vẫn thoát */
  log(stage: string, ms: number): void;
  /** Ghi Local Storage xuống đĩa trước khi buộc thoát; ném lỗi (chưa ready) thì vẫn thoát */
  flush(): void;
  /** app.exit(0): không chạy will-quit; các hàm dọn tiến trình con đã đăng ký process.on('exit') */
  exit(): void;
  /** Hạn chót ngoài tiến trình chính; null khi không có (Windows) */
  guard?: (stage: string) => QuitGuard | null;
  now?: () => number;
}
export function createQuitDeadline(d: QuitDeadlineDeps) {
  const now = d.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let at = '';
  let since = 0;
  let guard: QuitGuard | null = null;
  const fire = () => {
    timer = null;
    try { d.log(at, now() - since); } catch { /* không ghi được log: vẫn thoát */ }
    try { d.flush(); } catch { /* chưa có session: vẫn thoát */ } finally { d.exit(); }
  };
  return {
    /** Bắt đầu đếm nếu chưa đếm; đang đếm thì chỉ ghi bước */
    arm(stage: string) {
      if (timer) { this.stage(stage); return; }
      at = stage;
      since = now();
      timer = setTimeout(fire, d.ms);
      guard?.stop(); guard = d.guard?.(stage) ?? null;
    },
    /** Ghi bước đang tới, chỉ khi đang đếm */
    stage(stage: string) { if (timer) { at = stage; guard?.stage(stage); } },
    disarm() { if (timer) { clearTimeout(timer); timer = null; } guard?.stop(); guard = null; },
    /** Sự kiện 'quit', chạy trước listener của electron-updater. installing: bản mới đang được chép đè lên bản cũ ngay sau đây, bị dừng giữa chừng
        thì không còn bản nào mở được, nên bỏ hạn chót */
    quit(installing: boolean) { if (installing) this.disarm(); else this.stage('Chromium shutdown (after quit)'); },
    /** Ghi ghi chú xuống đĩa (đồng bộ): guard không buộc thoát khi fn chưa xong */
    saving<T>(fn: () => T): T { guard?.hold(true); try { return fn(); } finally { guard?.hold(false); } },
    armed: () => timer !== null,
  };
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
