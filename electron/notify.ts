import { app, ipcMain, Notification, type BrowserWindow } from 'electron';

/* Thông báo hệ thống khi tạo lời thoại hay tóm tắt xong (hoặc lỗi) lúc cửa sổ đang ẩn hay không focus (#76).
   Renderer soạn chữ theo ngôn ngữ giao diện và gửi qua tawny:notify; ở đây chỉ quyết có hiện không, đếm số trên icon Dock
   và mở đúng ghi chú khi bấm. Thông báo của tiến trình chính: macOS hỏi quyền lần đầu hiện, không hỏi lúc mở app.
   Cửa sổ đang hiện và đang focus thì không báo: toast trong app là đủ. */

export interface DoneNotice { noteId: string; title: string; body: string }
export interface WindowState { visible: boolean; focused: boolean; minimized: boolean }

/** Báo khi người dùng không đang nhìn cửa sổ: ẩn, thu nhỏ, hoặc đang dùng app khác */
export function shouldNotify(w: WindowState | null): boolean {
  return !w || !w.visible || w.minimized || !w.focused;
}

/** Dữ liệu từ renderer: sai kiểu thì bỏ; cắt chữ dài */
export function parseNotice(raw: unknown): DoneNotice | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof r.noteId !== 'string' || !r.noteId || typeof r.title !== 'string' || !r.title.trim() || typeof r.body !== 'string') return null;
  return { noteId: r.noteId.slice(0, 64), title: r.title.slice(0, 120), body: r.body.slice(0, 240) };
}

/** Số trên icon Dock: số lần báo từ lần cuối cửa sổ được focus */
let badge = 0;
const setBadge = (n: number) => { badge = n; try { app.setBadgeCount(n); } catch { /* nền tảng không có badge */ } };
// Giữ tham chiếu tới khi bấm hay đóng: Notification bị thu gom thì không nhận click
const live = new Set<Notification>();

export function setupNotify(o: { isAppUrl: (url: string) => boolean; window: () => BrowserWindow | null; show: () => void }) {
  ipcMain.handle('tawny:notify', (e, raw: unknown) => {
    if (!o.isAppUrl(e.senderFrame?.url || '')) return false;
    const n = parseNotice(raw); if (!n) return false;
    const w = o.window();
    if (!shouldNotify(w && !w.isDestroyed() ? { visible: w.isVisible(), focused: w.isFocused(), minimized: w.isMinimized() } : null)) return false;
    if (!Notification.isSupported()) return false;
    const note = new Notification({ title: n.title, body: n.body });
    live.add(note);
    note.on('click', () => {
      live.delete(note);
      o.show();
      const win = o.window();
      if (win && !win.isDestroyed()) win.webContents.send('tawny:notify-open', n.noteId);
    });
    note.on('close', () => live.delete(note));
    note.show();
    setBadge(badge + 1);
    return true;
  });
}

/** Gọi khi cửa sổ chính được focus: người dùng đã thấy kết quả, xoá số trên Dock */
export function clearNotifyBadge() { if (badge) setBadge(0); }
