import { nowHM } from '../core/clock';
import { rec, state } from '../core/state';
import { blankNote, noteById } from '../data/query';
import { save } from '../data/save';
import { ongoingCalNote } from '../detect';
import { bridge, type TrayAction, type TrayRecState } from '../platform/bridge';
import { recStop } from '../recording/capture';
import { go } from '../router';

/* Icon menubar của bản desktop (electron/tray.ts): báo trạng thái ghi, nhận Bắt đầu/Dừng ghi.
   Đọc rec mỗi giây thay vì móc vào luồng ghi, nên bắt đầu/tạm dừng/dừng hiện trên menubar chậm nhất 1 giây. */

let last = '';
/** Gửi trạng thái ghi khi đổi (đang ghi thì đổi mỗi giây theo đồng hồ) */
export function syncTray() {
  const api = bridge()?.tray; if (!api) return;
  const s: TrayRecState = rec.active
    ? { active: true, paused: !!rec.paused, seconds: rec.seconds, title: noteById(rec.noteId)?.title || '' }
    : { active: false, paused: false, seconds: 0, title: '' };
  const key = JSON.stringify(s); if (key === last) return;
  last = key; api.state(s);
}

/** Bắt đầu ghi như bấm Ghi âm ở thẻ phát hiện (detectRec): vào cuộc họp trong lịch đang diễn ra, không có thì tạo ghi chú mới */
export function trayAction(a: TrayAction) {
  if (a === 'stop') { if (rec.active) recStop(); }
  else if (a === 'start' && !rec.active && state.settings.onboarded) {
    let id = ongoingCalNote()?.id;
    if (!id) { const nn = blankNote(`Ghi nhanh ${nowHM()}`); state.notes.unshift(nn); save(); id = nn.id; }
    go('note/' + id + '?rec=1');
  }
  syncTray();
}

let timer: ReturnType<typeof setInterval> | null = null;
export function initMenubar() {
  const api = bridge()?.tray; if (!api || timer) return;
  api.onAction(trayAction);
  syncTray();
  timer = setInterval(syncTray, 1000);
}
