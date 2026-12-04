import { captureAccelerator, defaultShortcut } from '../config/shortcut';
import { IS_MAC } from '../core/dom';
import { rec, recOpening, state } from '../core/state';
import { toast } from '../core/toast';
import { save } from '../data/save';
import type { ShortcutSettings } from '../data/types';
import { bridge } from '../platform/bridge';
import { render } from '../router';
import { trayAction } from './menubar';
import { onDesktopShot } from '../media/view';
import { t } from '../i18n';

/* Phím tắt toàn cục (electron/shortcut.ts): mỗi lần bấm đảo trạng thái ghi qua đúng luồng của icon menubar (trayAction:
   recStop, hoặc ghi nhanh rồi recStart), nên kiểm tra chưa onboarding và đang ghi dùng chung với menubar. */

/** Đang ghi thì dừng, chưa ghi thì bắt đầu. Đang chuẩn bị ghi thì chỉ nhắc, không bắt đầu thêm lần nữa.
    Xét đang ghi trước: lúc đang ghi địa chỉ vẫn có thể còn ?rec=1 (router không xoá khi rec.active), recOpening() không được chặn nhánh dừng. */
export function shortcutToggle() {
  if (rec.active) { trayAction('stop'); return; }
  if (recOpening()) { toast(t('desktop.preparingRec'), 'info', 2500); return; }
  trayAction('start');
}

let inited = false;
export function initShortcut() {
  const api = bridge()?.shortcut; if (!api || inited) return;
  inited = true;
  api.onToggle(shortcutToggle);
  api.onShot?.(r => { void onDesktopShot(r); });
  void applySavedShortcut();
}

/* ---------- Cài đặt phím tắt (screens/settings.ts): lưu cục bộ rồi áp qua IPC của tiến trình chính ---------- */
/** error: lỗi của lần đổi gần nhất, hiện dưới dòng phím tắt; capturing: đang chờ người dùng bấm tổ hợp mới */
export const shortcutUi = { capturing: false, busy: false, error: '' };

export function shortcutCfg(): ShortcutSettings {
  const s = state.settings; if (!s.shortcut) s.shortcut = defaultShortcut();
  return s.shortcut;
}

const failMsg = () => t('desktop.shortcutFailed');

/** Áp `next` (bật thì accelerator, tắt thì null) lên tiến trình chính. Thành công thì lưu `next`. Thất bại thì toast và dòng lỗi
    tiếng Việt, còn cấu hình quay về phím vẫn đang hoạt động (phím cũ không mất). Trả true khi áp được. */
export async function applyShortcut(next: ShortcutSettings): Promise<boolean> {
  const api = bridge()?.shortcut; if (!api) return false;
  const cfg = shortcutCfg();
  shortcutUi.busy = true;
  let ok = false, error = '';
  try {
    const r = await api.set(next.enabled ? next.accelerator : null);
    if (r.ok) { cfg.enabled = next.enabled; cfg.accelerator = next.accelerator; ok = true; }
    else {
      error = (r as { error?: string }).error || failMsg();
      cfg.enabled = r.accelerator !== null;
      if (r.accelerator !== null) cfg.accelerator = r.accelerator;
    }
  } catch {
    error = failMsg();
    try { const g = await api.get(); cfg.enabled = g.accelerator !== null; if (g.accelerator !== null) cfg.accelerator = g.accelerator; } catch { /* giữ cấu hình đang lưu */ }
  }
  shortcutUi.busy = false; shortcutUi.error = error;
  save();
  if (error) toast(error, 'error', 4500);
  render();
  return ok;
}

/** Lúc mở app: áp phím đã lưu (tiến trình chính mới đăng ký phím mặc định); đã lưu là tắt thì gửi null */
export function applySavedShortcut() { return applyShortcut({ ...shortcutCfg() }); }

/** Ghi tổ hợp phím: bắt ở pha capture để không kích các phím tắt khác trong app */
export function startShortcutCapture() {
  if (shortcutUi.capturing || shortcutUi.busy) return;
  shortcutUi.capturing = true; shortcutUi.error = '';
  document.addEventListener('keydown', onCaptureKey, true);
  render();
}
export function stopShortcutCapture() {
  document.removeEventListener('keydown', onCaptureKey, true);
  if (shortcutUi.capturing) { shortcutUi.capturing = false; render(); }
}
function onCaptureKey(e: KeyboardEvent) {
  e.preventDefault(); e.stopPropagation();
  const r = captureAccelerator(e, IS_MAC);
  if (r.kind === 'wait') return;
  if (r.kind === 'invalid') { shortcutUi.error = r.error; render(); return; }
  stopShortcutCapture();
  if (r.kind === 'ok') void applyShortcut({ enabled: true, accelerator: r.accelerator });
}
export const resetShortcut = () => applyShortcut(defaultShortcut());
export const toggleShortcut = (on: boolean) => applyShortcut({ ...shortcutCfg(), enabled: on });
