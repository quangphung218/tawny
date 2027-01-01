import { $, $$ } from './dom';
import { ui } from './state';

/** Màn ghi chú chỉ hiện một khung một lúc: cửa sổ hẹp, hay ghi chú cuộc họp đã có biên bản, nơi Lời thoại là một tab (#394) */
export const onePane = (): boolean => innerWidth < 768 || !!$('.is-paged');
/** Chọn khung ghi chú hay khung bên của màn ghi chú (khi chỉ hiện một khung). Vá tại chỗ, không vẽ lại màn. */
export function setEditorPane(pane: 'notes' | 'side') {
  ui.editorPane = pane; const g = $('.editor-grid'); if (g) g.dataset.pane = pane;
  // Ghi chú cuộc họp (#351, #394): Biên bản, Lời thoại, Ghi chú của tôi nằm chung một hàng. data-tab: tab đang mở trong khung ghi chú
  const now = pane === 'side' ? 'side' : g?.dataset.tab;
  $$('.pane-switch [data-action]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === (g?.dataset.tab ? now : pane))));
  $$('.mt-tabs [role="tab"]').forEach(b => { const on = b.dataset.value === now; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
}
/** Chọn một tab của ghi chú. Mọi nơi đổi tab đi qua đây: đổi noteTab mà quên khung thì tab mới nằm sau khung Lời thoại (#394). Nơi gọi tự vẽ lại */
export function pickTab(tab = 'mine') { if (tab === 'side') { ui.editorPane = 'side'; return; } ui.noteTab = tab; ui.editorPane = 'notes'; }
/** Nút Hỏi đáp và phím C: mở khung Hỏi đáp trong tab Lời thoại, hay đóng nó. Đang mở mà nằm sau tab khác thì hiện nó ra, không đóng (#394). Nơi gọi tự vẽ lại */
export function flipChat() { ui.chatOpen = !ui.chatOpen || (onePane() && ui.editorPane !== 'side'); if (ui.chatOpen) ui.editorPane = 'side'; }
