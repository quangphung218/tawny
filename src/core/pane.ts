import { $, $$ } from './dom';
import { ui } from './state';

/** Chọn khung ghi chú hay khung bên của màn ghi chú (cửa sổ hẹp chỉ hiện một khung). Vá tại chỗ, không vẽ lại màn. */
export function setEditorPane(pane: 'notes' | 'side') {
  ui.editorPane = pane; const g = $('.editor-grid'); if (g) g.dataset.pane = pane;
  $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === pane)));
}
