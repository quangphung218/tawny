import { $, $$ } from './dom';
import { ui } from './state';

/** Chọn khung ghi chú hay khung bên của màn ghi chú (cửa sổ hẹp chỉ hiện một khung). Vá tại chỗ, không vẽ lại màn. */
export function setEditorPane(pane: 'notes' | 'side') {
  ui.editorPane = pane; const g = $('.editor-grid'); if (g) g.dataset.pane = pane;
  // Cửa sổ hẹp của ghi chú cuộc họp (#351): Biên bản, Lời thoại, Ghi chú của tôi nằm chung một hàng
  const tab = $('.pane-notes [role="tab"][aria-selected="true"]')?.dataset.value;
  $$('[data-action="mt-tab"]').forEach(b => b.setAttribute('aria-pressed', String(pane === 'notes' && b.dataset.value === tab)));
  $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === pane)));
}
