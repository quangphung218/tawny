import { LLM_PROVIDERS } from '../config/ai';
import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { acceptFolderSuggest, undoAcceptFolderSuggest } from '../data/folders';
import { folderOf } from '../data/query';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { render } from '../router';

/* =====================================================================
   GỢI Ý THƯ MỤC TRONG TRÌNH SOẠN: dải nhỏ ngay sau ô Thư mục ở .meta-row khi AI đã gợi ý (note.folderSuggest)
   mà ghi chú chưa thuộc thư mục nào. Nhận hoặc Bỏ ngay tại chỗ, không hộp thoại (P9). Dữ liệu ở data/folders.ts.
   ===================================================================== */
/** Thư mục đang gợi ý: thư mục đã có, hoặc null khi là thư mục mới (kể cả thư mục gợi ý đã bị xoá: coi như mới cùng tên). */
const targetOf = (n: Note) => (n.folderSuggest && n.folderSuggest.folderId ? folderOf(n.folderSuggest.folderId) || null : null);
const showSuggest = (n: Note) => !!(n.folderSuggest && !n.folder);

export function folderSuggestHtml(n: Note) {
  if (!showSuggest(n)) return '';
  const s = n.folderSuggest!; const f = targetOf(n);
  const name = f ? f.name : s.name.trim();
  const by = s.by ? `${(LLM_PROVIDERS.find(p => p.id === s.by!.provider) || {} as any).name || s.by.provider} · ${s.by.model}` : '';
  const what = f ? `<span class="dot" style="background:${esc(f.color)}" aria-hidden="true"></span><strong class="od-truncate">${esc(name)}</strong>` : `<strong class="od-truncate">${t('folderSuggest.newFolder', { name: esc(name) })}</strong>`;
  return `<span class="folder-suggest" data-folder-suggest="${esc(n.id)}"${by ? ` title="${t('folderSuggest.by', { by: esc(by) })}"` : ''}>${icon('sparkles', 'icon icon-sm')}<span class="folder-suggest-text"><span class="muted">${t('folderSuggest.label')}</span>${what}</span><span class="folder-suggest-acts"><button class="btn btn-sm" type="button" data-action="folder-suggest-accept" data-note="${esc(n.id)}">${icon('check', 'icon icon-sm')}${t('folderSuggest.accept')}</button><button class="btn btn-sm btn-ghost" type="button" data-action="folder-suggest-dismiss" data-note="${esc(n.id)}" aria-label="${t('folderSuggest.dismissLabel', { name: esc(name) })}">${t('folderSuggest.dismiss')}</button></span></span>`;
}

/* Ô chọn thư mục là select gốc đã ẩn kèm combobox tự vẽ (core/select.ts) ngay sau nó: focus vào ô đang hiện */
function focusFolderSelect() { const el = ($('#folder-select-cb') || $('#folder-select')) as HTMLElement | null; if (el) el.focus({ preventScroll: true }); }

/** Nhận gợi ý: chuyển (tạo thư mục khi cần) rồi báo kèm Hoàn tác trả lại thư mục cũ và gợi ý. */
export function acceptNoteFolderSuggest(n: Note) {
  const r = acceptFolderSuggest(n); if (!r) return;
  const f = folderOf(n.folder); const name = f ? f.name : r.suggest.name.trim();
  save(); render(); focusFolderSelect();
  toast(r.created ? t('folderSuggest.createdMoved', { name: esc(name) }) : t('folderSuggest.moved', { name: esc(name) }), 'success', 5000, () => {
    undoAcceptFolderSuggest(n, r); save(); render();
    const b = $(`[data-action="folder-suggest-accept"][data-note="${CSS.escape(n.id)}"]`) as HTMLElement | null;
    if (b) b.focus({ preventScroll: true }); else focusFolderSelect();
  });
}
/** Bỏ gợi ý: dải mất, focus về ô Thư mục, không báo. */
export function dismissNoteFolderSuggest(n: Note) {
  n.folderSuggest = null; save(); render(); focusFolderSelect();
}
/** Câu đọc cho trình đọc màn hình sau khi tóm tắt xong và đã vẽ lại; rỗng khi dải không hiện trên màn. */
export function folderSuggestAnnounce(n: Note) {
  if (!showSuggest(n) || !$(`[data-folder-suggest="${CSS.escape(n.id)}"]`)) return '';
  const f = targetOf(n);
  return t('folderSuggest.announce', { name: f ? f.name : n.folderSuggest!.name.trim() });
}
