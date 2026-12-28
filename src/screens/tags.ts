import { $$, esc, icon } from '../core/dom';
import { ui } from '../core/state';
import { toast } from '../core/toast';
import { addTag, matchTags, removeTag, restoreTag, TAG_MAX, tagError } from '../data/tags';
import { noteById } from '../data/query';
import { t } from '../i18n';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { closeMenu, inMenu, openMenu } from '../overlays/menu';
import { render } from '../router';

/* =====================================================================
   NHÃN TRONG TRÌNH SOẠN: chip Thêm nhãn đổi thành ô nhập tại chỗ (cùng mẫu với ô tên thư mục ở screens/folders.ts),
   gõ thì menu sổ neo dưới ô gợi ý nhãn đã dùng. Lỗi hiện ngay dưới ô. Không còn hộp thoại Thêm nhãn (P9).
   ui.tagEdit: id ghi chú đang mở ô nhập; ui.tagError: lỗi đang hiện dưới ô (giữ qua mỗi lần vẽ lại).
   ===================================================================== */
const SUGGEST_MAX = 6;

/** Cụm nhãn ở .meta-row: từng nhãn kèm nút bỏ, cuối cùng là chip Thêm nhãn hoặc ô nhập đang mở. */
export function tagClusterHtml(n: Note) {
  const tags = (n.tags || []).map(tg => `<span class="tag" data-part="tags">${esc(tg)}<button class="tag-remove" data-action="remove-tag" data-note="${esc(n.id)}" data-tag="${esc(tg)}" aria-label="${t('tags.removeLabel', { name: esc(tg) })}">${icon('x', 'icon icon-sm')}</button></span>`).join('');
  const tail = ui.tagEdit === n.id ? editHtml(n.id, ui.tagError || '') : `<button class="chip" data-action="add-tag" data-note="${esc(n.id)}">${icon('tag', 'icon icon-sm')}${t('tags.add')}</button>`;
  return `<span class="od-cluster" style="--od-gap:6px">${tags}${tail}</span>`;
}
/* id cố định để lần vẽ lại sau khi thêm nhãn (nhãn mới chen vào trước ô) vẫn giữ đúng node ô đang gõ */
function editHtml(id: string, error: string) {
  return `<span class="tag-edit" id="tag-edit"><input class="folder-inline-input" id="tag-edit-input" type="text" data-tag-edit="${esc(id)}" maxlength="${TAG_MAX}" placeholder="${t('tags.placeholder')}" aria-label="${t('tags.inputLabel')}" aria-haspopup="menu" autocomplete="off" spellcheck="false"${error ? ' aria-invalid="true"' : ''}><span class="folder-inline-error" role="alert" data-tag-error>${errorHtml(error)}</span></span>`;
}
const errorHtml = (err: string) => (err ? `${icon('alert', 'icon icon-sm')}<span>${esc(err)}</span>` : '');

const visible = (sel: string) => { const els = $$(sel) as HTMLElement[]; return els.find(x => x.getClientRects().length) || els[0] || null; };
const tagInput = () => visible('[data-tag-edit]') as HTMLInputElement | null;
function focusChip(noteId: string) { const b = visible(`[data-action="add-tag"][data-note="${CSS.escape(noteId)}"]`); if (b) b.focus({ preventScroll: true }); }

/** Bấm chip Thêm nhãn: chip đổi thành ô nhập, focus vào ô. */
export function startTagEdit(noteId: string) {
  if (!noteById(noteId)) return;
  ui.tagEdit = noteId; ui.tagError = '';
  render();
  const i = tagInput(); if (i) i.focus({ preventScroll: true });
}
/** Đóng ô (Esc, rời ô). focus: 'chip' luôn đưa focus về chip; 'lost' (rời ô): vẽ lại sau khi focus đã sang chỗ mới, để
    không giật focus khỏi chỗ người dùng vừa bấm, và chỉ về chip khi focus không sang chỗ nào. */
function endTagEdit(focus: 'chip' | 'lost') {
  const id = ui.tagEdit; if (!id) return;
  ui.tagEdit = null; ui.tagError = '';
  closeMenu(false);
  if (focus === 'chip') { render(); focusChip(id); return; }
  setTimeout(() => {
    if (ui.tagEdit) return; // đã mở lại ô trước khi kịp vẽ
    render();
    const ae = document.activeElement; if (!ae || ae === document.body || ae.id === 'view') focusChip(id);
  });
}
export const cancelTagEdit = () => endTagEdit('chip');

/** Thêm nhãn t vào ghi chú, báo, ô vẫn mở và trống để thêm tiếp. */
function added(n: Note, tg: string) {
  save(); ui.tagError = ''; closeMenu(false);
  const i = tagInput(); if (i) { i.value = ''; i.removeAttribute('aria-invalid'); }
  render();
  const again = tagInput(); if (again) again.focus({ preventScroll: true });
  toast(t('tags.added', { name: esc(tg) }));
}
/** Enter trong ô (viaBlur = false) hoặc rời ô (true). Rời ô: chữ hợp lệ thì vẫn thêm rồi đóng; lỗi thì đóng, nhãn trùng có báo. */
export function commitTagEdit(input: HTMLInputElement, viaBlur = false) {
  const id = input.dataset.tagEdit; if (!id || ui.tagEdit !== id) return;
  const n = noteById(id); if (!n) { endTagEdit('lost'); return; }
  const v = input.value; const err = tagError(n, v);
  if (err) {
    if (!viaBlur) { showTagError(input, err); return; }
    endTagEdit('lost');
    if (v.trim()) toast(esc(err), 'error', 3000);
    return;
  }
  const tg = addTag(n, v);
  if (!viaBlur) { added(n, tg); return; }
  save(); endTagEdit('lost');
  toast(t('tags.added', { name: esc(tg) }));
}
/** Chọn một nhãn trong menu gợi ý (Enter hoặc bấm). Menu đã tự đóng và trả focus về ô. */
export function pickTag(btn: HTMLElement) {
  const n = noteById(btn.dataset.note); const tg = btn.dataset.tag || ''; if (!n || ui.tagEdit !== n.id) return;
  if (!addTag(n, tg)) { const i = tagInput(); if (i) showTagError(i, tagError(n, tg)); return; }
  added(n, tg);
}
/** Focus rời ô: sang menu gợi ý (ArrowDown) thì ô vẫn mở, đi chỗ khác thì lưu như Enter nhưng không giữ ô lại. */
export function tagEditFocusOut(input: HTMLInputElement, to: Element | null) {
  if (to && inMenu(to)) return;
  commitTagEdit(input, true);
}
/** Focus rời menu gợi ý mà không về ô (bấm ra ngoài sau khi ArrowDown vào menu): coi như rời ô. */
export function tagMenuFocusOut(to: Element | null) {
  const i = tagInput(); if (!i || (to && (to === i || inMenu(to)))) return;
  commitTagEdit(i, true);
}

function showTagError(input: HTMLInputElement, err: string) {
  ui.tagError = err;
  input.setAttribute('aria-invalid', 'true');
  const m = input.parentElement && input.parentElement.querySelector('[data-tag-error]'); if (m) m.innerHTML = errorHtml(err);
  closeMenu(false);
  input.focus({ preventScroll: true }); input.select();
}
/** Gõ trong ô: bỏ lỗi đang hiện và cập nhật gợi ý. */
export function tagEditInput(input: HTMLInputElement) {
  if (input.getAttribute('aria-invalid') === 'true') {
    ui.tagError = ''; input.removeAttribute('aria-invalid');
    const m = input.parentElement && input.parentElement.querySelector('[data-tag-error]'); if (m) m.textContent = '';
  }
  suggest(input, false);
}
/** ArrowDown trong ô: mở gợi ý (ô trống thì mọi nhãn đã dùng) và đưa focus vào mục đầu. */
export function tagEditArrowDown(input: HTMLInputElement) {
  const menu = suggest(input, true); if (!menu) return;
  const first = menu.querySelector<HTMLElement>('[role^="menuitem"]'); if (first) first.focus({ preventScroll: true });
}

/* Menu gợi ý neo dưới ô: tối đa SUGGEST_MAX nhãn đã dùng khớp chữ đang gõ, bỏ nhãn ghi chú đã có. Không có gì khớp thì đóng.
   Danh sách không đổi thì giữ menu đang mở; đổi thì thay menu mới ngay chỗ cũ, không mờ ra mờ vào theo từng phím. */
let shownKey = '';
function suggest(input: HTMLInputElement, all: boolean): HTMLElement | null {
  const n = noteById(input.dataset.tagEdit); if (!n) return null;
  const hits = input.value.trim() || all ? matchTags(input.value, n.tags || [], SUGGEST_MAX) : [];
  const open = input.getAttribute('aria-expanded') === 'true';
  if (!hits.length) { if (open) closeMenu(false); return null; }
  const key = hits.join('\n');
  if (open && key === shownKey) return document.getElementById(input.getAttribute('aria-controls') || '');
  openMenu(input, hits.map(h => ({ label: h, icon: 'tag', action: 'tag-pick', data: { note: n.id, tag: h } })), { label: t('tags.suggestions'), focus: false });
  shownKey = key;
  const menu = document.getElementById(input.getAttribute('aria-controls') || '');
  if (open && menu) { menu.style.animation = 'none'; $$('.menu.is-leaving').forEach(el => el.remove()); }
  return menu;
}

/* Focus nút bỏ của nhãn t; không thấy (nhãn không hiện trên màn) thì về chip Thêm nhãn */
function focusTag(noteId: string, tg: string | undefined) {
  const b = tg !== undefined ? visible(`[data-action="remove-tag"][data-note="${CSS.escape(noteId)}"][data-tag="${CSS.escape(tg)}"]`) : null;
  if (b) b.focus({ preventScroll: true }); else focusChip(noteId);
}
/** Bỏ nhãn, Hoàn tác trên thông báo trả lại đúng chỗ (đã thêm lại nhãn đó thì không thêm lần nữa) và focus nút bỏ của nhãn.
    Focus sang nhãn kế bên, hết nhãn phía sau thì về chip Thêm nhãn. */
export function removeNoteTag(n: Note, tg: string) {
  const i = removeTag(n, tg); if (i < 0) return;
  save(); render();
  focusTag(n.id, n.tags[i]);
  toast(t('tags.removed', { name: esc(tg) }), 'info', 5000, () => { if (restoreTag(n, tg, i)) save(); render(); focusTag(n.id, tg); });
}
