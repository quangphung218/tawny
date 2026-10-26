import { rec } from '../core/state';
import { toast } from '../core/toast';
import { bridge } from '../platform/bridge';
import { trayAction } from './menubar';

/* Phím tắt toàn cục (electron/shortcut.ts): mỗi lần bấm đảo trạng thái ghi qua đúng luồng của icon menubar (trayAction:
   recStop, hoặc ghi nhanh rồi recStart), nên kiểm tra chưa onboarding và đang ghi dùng chung với menubar. */

/** Đang ghi thì dừng, chưa ghi thì bắt đầu. Đang chuẩn bị ghi thì chỉ nhắc, không bắt đầu thêm lần nữa */
export function shortcutToggle() {
  if (rec.starting) { toast('Đang chuẩn bị ghi. Chờ một chút nhé.', 'info', 2500); return; }
  trayAction(rec.active ? 'stop' : 'start');
}

let inited = false;
export function initShortcut() {
  const api = bridge()?.shortcut; if (!api || inited) return;
  inited = true;
  api.onToggle(shortcutToggle);
}
