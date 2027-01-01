import { overlayState } from '../overlays/focus';
import { isTyping } from './morph';

/* Việc chờ lâu (đọc file nhập, #403) xong thì chỉ được đổi màn hay mở hộp khi người dùng vẫn ở chỗ cũ và rảnh tay.
   Ô chữ chỉ tính khi được chạm tới sau lúc bắt đầu chờ: focus còn lại từ trước không phải đang gõ. */
let touched = 0; let last = 0;
/** Ngừng gõ chừng này thì coi là xong: con trỏ vẫn nằm trong ô, đợi rời ô thì có thể không bao giờ tới */
const IDLE_MS = 2000;
for (const ev of ['focusin', 'keydown', 'input']) document.addEventListener(ev, e => { if (e.target instanceof Element && isTyping(e.target)) { touched++; last = Date.now(); } }, true);
const overlay = () => { const o = overlayState(); return o.modal || o.pal || o.drawer || o.cd; };

export interface Stay {
  /** Đang gõ, hoặc có hộp, bảng lệnh, ngăn kéo hay đếm ngược đang mở */
  busy(): boolean;
  /** Vẫn ở màn lúc bắt đầu và không bận */
  here(): boolean;
  /** Xong khi không còn hộp nào mở và người dùng ngừng gõ IDLE_MS */
  free(): Promise<void>;
}
/** typing: tính cả lần gõ trước lúc gọi (free chờ tới khi ngừng gõ IDLE_MS). Dùng khi việc chờ không do người dùng bấm, như app tự dừng ghi */
export function stay({ typing = false } = {}): Stay {
  const hash = location.hash; const at = typing ? -1 : touched;
  const busy = () => overlay() || (touched !== at && isTyping(document.activeElement || document.body));
  return { busy, here: () => location.hash === hash && !busy(), async free() { while (overlay() || (busy() && Date.now() - last < IDLE_MS)) await new Promise(r => setTimeout(r, 200)); } };
}
