import { $, IS_MAC } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { overlayState } from '../overlays/focus';
import { bridge, type MenuAction } from '../platform/bridge';
import { recStart, recStop, recTogglePause } from '../recording/capture';
import { askLater } from '../recording/live-stage';
import { addMark } from '../recording/live';
import { noteById } from '../data/query';
import { go, render, route } from '../router';
import { shortcutsModal } from '../screens/settings';
import { pickAudioFile } from '../transcript/import';
import { openFindBar } from '../transcript/edit';
import { t } from '../i18n';
import { toggleTheme } from '../core/theme';
import { trayAction } from './menubar';

/* Menu ứng dụng của bản desktop (electron/app-menu.ts, #73): tiến trình chính gửi lệnh, ở đây làm như bấm nút hay phím tắt trong trang.
   Lệnh trùng phím tắt có Ctrl/⌘ của trang (⌘K, ⌘↩, ⌘J, ⌘Z) gửi lại đúng phím đó cho src/events/keys.ts, để chỉ có một chỗ xử lý. */

const GO: Partial<Record<MenuAction, string>> = { 'go-home': 'home', 'go-notes': 'notes', 'go-tasks': 'tasks', 'go-ai': 'settings#ai', settings: 'settings' };
const KEY: Partial<Record<MenuAction, string>> = { palette: 'k', summarize: 'Enter', jump: 'j', 'undo-delete': 'z' };

/** Ghi chú đang mở (màn note), hoặc null */
function openNoteId(): string | null { const r = route(); return r.name === 'note' ? r.arg.split('?')[0] : null; }

/** Gửi phím Ctrl/⌘ + key cho bộ phím tắt của trang, từ body (không phải ô đang gõ: ⌘Z trong ô nhập là hoàn tác chữ) */
function pressMod(key: string) {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, [IS_MAC ? 'metaKey' : 'ctrlKey']: true }));
}

/** Bấm một nút data-action của ghi chú (xuất file): dùng lại nhánh có sẵn trong events/click.ts */
function clickAction(action: string, noteId: string) {
  const b = document.createElement('button'); b.hidden = true; b.dataset.action = action; b.dataset.note = noteId;
  document.body.appendChild(b); b.click(); b.remove();
}

/** Lệnh menu có chạy được không, theo đúng luật phím tắt của trang (src/events/keys.ts):
    chưa qua làm quen thì nghỉ; đang có hộp thoại, menu kéo hay đếm ngược thì mọi lệnh nghỉ (đóng hộp sẽ mất chữ đang gõ, huỷ việc đang chạy);
    bảng lệnh đang mở thì chỉ ⌘K (đóng nó) chạy. Trả lý do khi bị chặn. */
export function menuBlocked(a: MenuAction): 'onboarding' | 'overlay' | null {
  if (!state.settings.onboarded) return 'onboarding';
  const ov = overlayState();
  if (ov.modal || ov.drawer || ov.cd) return 'overlay';
  if (ov.pal && a !== 'palette') return 'overlay';
  return null;
}

export function menuAction(a: MenuAction) {
  const blocked = menuBlocked(a);
  if (blocked === 'onboarding') { toast(t('desktop.finishOnboarding'), 'info', 3500); return; }
  // Không đóng hộp thoại hộ người dùng: chỉ nhắc, chữ đang gõ trong hộp giữ nguyên
  if (blocked) { toast(t('desktop.menu.closeDialogFirst'), 'info', 3000); return; }
  if (KEY[a]) {
    if ((a === 'summarize' || a === 'jump') && !openNoteId()) { toast(t('desktop.menu.openNoteFirst'), 'info', 3000); return; }
    pressMod(KEY[a]!); return;
  }
  const note = openNoteId();
  if (GO[a]) { go(GO[a]!); return; }
  switch (a) {
    case 'new-note': go('new'); return;
    case 'new-recording': trayAction('start'); return;
    case 'import': pickAudioFile(null); return;
    case 'back': history.back(); return;
    case 'forward': history.forward(); return;
    case 'find': {
      // Màn ghi chú có lời thoại: thanh tìm và thay của lời thoại (#153)
      if (note && noteById(note)?.transcript.length) { openFindBar(note); return; }
      if (route().name !== 'notes') { pressMod('k'); return; }
      const s = $('#notes-search') as HTMLInputElement | null; if (s) { s.focus(); s.select(); }
      return;
    }
    case 'export-md': case 'export-txt': case 'export-srt':
      if (note) clickAction(a, note); else toast(t('desktop.menu.openNoteFirst'), 'info', 3000);
      return;
    case 'rec-toggle':
      if (rec.active) recStop('user');
      else if (note) recStart(note);
      else trayAction('start');
      return;
    case 'rec-pause': if (rec.active) recTogglePause(); return;
    case 'rec-mark': if (rec.active && !rec.paused) addMark(); return;
    case 'chat':
      if (!note) { toast(t('desktop.menu.openNoteFirst'), 'info', 3000); return; }
      if (askLater()) return;
      ui.chatOpen = !ui.chatOpen; if (ui.chatOpen) ui.editorPane = 'side'; render();
      if (ui.chatOpen) ($('#chat-input') as HTMLElement | null)?.focus();
      return;
    case 'shortcuts': shortcutsModal(); return;
    case 'toggle-theme': toggleTheme(); return;
  }
}

let lastNote: boolean | null = null;
/** Báo tiến trình chính có đang mở ghi chú không (#177), chỉ khi đổi. Gọi lúc khởi động (cả sau khi trang nạp lại) và mỗi lần đổi màn. */
export function syncMenuContext() {
  const api = bridge()?.menu; if (!api?.context) return;
  const id = openNoteId(); const note = !!id && !!noteById(id);
  if (note === lastNote) return;
  lastNote = note; api.context({ note });
}

export function initAppMenu() {
  bridge()?.menu?.onAction(a => menuAction(a));
  lastNote = null; syncMenuContext();
  window.addEventListener('hashchange', syncMenuContext);
}
