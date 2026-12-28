import { nowHM } from '../core/clock';
import { rec, recOpening, state } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { noteForQuickRec, popupAction } from '../detect';
import { companionAction, trayCompanion } from '../detect/companion';
import { bridge, type TrayAction, type TrayRecState } from '../platform/bridge';
import { recStop, recTogglePause } from '../recording/capture';
import { go } from '../router';
import { t } from '../i18n';

/* Icon menubar của bản desktop (electron/tray.ts): báo trạng thái ghi, nhận Bắt đầu/Dừng ghi.
   Đọc rec mỗi giây thay vì móc vào luồng ghi, nên bắt đầu/tạm dừng/dừng hiện trên menubar chậm nhất 1 giây. */

let last = '';
/** Gửi trạng thái ghi khi đổi (đang ghi thì đổi mỗi giây theo đồng hồ) */
export function syncTray() {
  const api = bridge()?.tray; if (!api) return;
  const s: TrayRecState = rec.active
    ? { active: true, paused: !!rec.paused, seconds: rec.seconds, title: noteById(rec.noteId)?.title || '', companion: trayCompanion() }
    : { active: false, paused: false, seconds: 0, title: '', companion: trayCompanion() };
  const key = JSON.stringify(s); if (key === last) return;
  last = key; api.state(s);
}

/** Bắt đầu ghi như bấm Ghi âm ở thẻ phát hiện (detectRec): vào cuộc họp trong lịch đang diễn ra, không có thì tạo ghi chú mới.
    Chưa qua onboarding thì nhắc (tiến trình chính đã hiện cửa sổ chính). */
export function trayAction(a: TrayAction) {
  if (a === 'stop') { if (rec.active) recStop('user'); }
  // Tạm dừng/Ghi tiếp (#176): menu có thể dựng theo trạng thái cũ tới 1 giây, nên chỉ đảo khi trạng thái hiện tại khác trạng thái muốn có.
  // Như Dừng ghi: không chặn khi có hộp thoại (không mở hộp nào, không mất chữ đang gõ)
  else if (a === 'pause' || a === 'resume') { if (rec.active && !!rec.paused !== (a === 'pause')) recTogglePause(); }
  else if (a === 'start' && !rec.active && !recOpening()) {
    if (!state.settings.onboarded) toast(t('desktop.finishOnboarding'), 'info', 3500);
    else go('note/' + noteForQuickRec(t('desktop.quickNote', { time: nowHM() })) + '?rec=1');
  }
  // Còn lại là các nút của cửa sổ nổi, cửa sổ đó không nhận bàn phím (#328)
  else if (a === 'show') companionAction(a);
  else if (a !== 'start') popupAction(a);
  syncTray();
}

let timer: ReturnType<typeof setInterval> | null = null;
export function initMenubar() {
  const api = bridge()?.tray; if (!api || timer) return;
  api.onAction(trayAction);
  syncTray();
  timer = setInterval(syncTray, 1000);
}
