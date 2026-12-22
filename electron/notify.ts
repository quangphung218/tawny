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

/* ---------- Thông báo khi vào họp (#288): thay cho thẻ nổi khi người dùng chọn thông báo macOS ---------- */
export interface MeetingNotice { title: string; body: string; record: string; dismiss: string }
export function parseMeetingNotice(raw: unknown): MeetingNotice | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const n = { title: text(r.title, 120), body: text(r.body, 240), record: text(r.record, 40), dismiss: text(r.dismiss, 40) };
  return n.title && n.record && n.dismiss ? n : null;
}
type NoticeAnswer = 'rec' | 'dismiss' | 'timeout' | 'fallback';
let meeting: Notification | null = null;
/** Cuộc họp mới hay đã bắt đầu ghi: gỡ thông báo cũ, không báo gì cho renderer */
export function closeMeetingNotice() { const n = meeting; meeting = null; n?.close(); }
/** macOS coi nút đầu là nút chính nên Ghi lại đứng trước; nút chỉ hiện khi Info.plist có NSUserNotificationAlertStyle: alert.
    Nút Ghi lại và Bỏ qua đi cùng đường với nút trên thẻ nổi; bấm vào thân thông báo thì chỉ mở cửa sổ chính */
export function showMeetingNotice(raw: unknown, o: { act: (a: NoticeAnswer) => void; open: () => void }): boolean {
  closeMeetingNotice();
  const n = parseMeetingNotice(raw); if (!n) return false;
  if (!Notification.isSupported()) { o.act('fallback'); return false; }
  const note = new Notification({ title: n.title, body: n.body, actions: [{ type: 'button', text: n.record }, { type: 'button', text: n.dismiss }] });
  meeting = note;
  // Tin đến sau khi đã gỡ hay đã trả lời thì bỏ: không ghi nhầm cho cuộc họp khác
  const answer = (a: NoticeAnswer) => { if (meeting !== note) return false; meeting = null; o.act(a); return true; };
  note.on('action', (e, index) => { answer((e.actionIndex ?? index) === 0 ? 'rec' : 'dismiss'); });
  note.on('click', () => { if (answer('timeout')) o.open(); });
  note.on('close', () => { answer('timeout'); });
  // macOS từ chối (chưa cho phép thông báo, app chưa ký): hỏi bằng thẻ nổi
  note.on('failed', () => { answer('fallback'); });
  note.show();
  return true;
}
