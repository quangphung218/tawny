import { $$, esc, icon } from '../core/dom';
import { state, ui } from '../core/state';
import { openModal } from '../overlays/modal';

/* =====================================================================
   TEMPLATES
   ===================================================================== */
export function renderTemplates() {
  return `<section class="screen" aria-labelledby="tpl-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${state.templates.length} mẫu</span><h1 id="tpl-title">Mẫu ghi chú</h1><p class="muted">Bộ mục có sẵn để gõ nhanh khi họp.</p></div><button class="btn btn-primary" data-action="tpl-new" aria-haspopup="dialog">${icon('plus')}Tạo mẫu</button></div>
    <div class="template-grid stagger" role="list" aria-label="Mẫu ghi chú. Mũi tên để đi giữa các mẫu, Enter để sửa, Delete để xoá">${state.templates.map(t => `<article class="card template-card ${t.id === state.settings.defaultTemplate ? 'card-yellow' : ''}" role="listitem" data-tpl-card data-id="${t.id}" tabindex="${t.id === tplRovingId() ? '0' : '-1'}" aria-labelledby="tpl-h-${t.id}">
      <div class="od-row-top" style="justify-content:space-between"><div class="od-field od-fill"><h3 id="tpl-h-${t.id}">${esc(t.name)}</h3><span class="small muted">${esc(t.desc || '')}</span></div>${t.id === state.settings.defaultTemplate ? `<span class="badge badge-soon">${icon('star', 'icon icon-sm')}Mặc định</span>` : ''}</div>
      <ul class="sections">${t.sections.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
      <div class="od-cluster" style="--od-gap:8px;margin-top:auto">
        ${t.id !== state.settings.defaultTemplate ? `<button class="btn btn-sm" data-action="tpl-default" data-id="${t.id}">${icon('star', 'icon icon-sm')}Đặt mặc định<span class="sr-only">: ${esc(t.name)}</span></button>` : ''}
        <button class="btn btn-sm" data-action="tpl-edit" data-id="${t.id}" aria-haspopup="dialog">${icon('edit', 'icon icon-sm')}Sửa<span class="sr-only"> mẫu ${esc(t.name)}</span></button>
        ${t.builtin ? '' : `<button class="btn btn-sm btn-ghost" data-action="tpl-delete" data-id="${t.id}">${icon('trash', 'icon icon-sm')}Xoá<span class="sr-only"> mẫu ${esc(t.name)}</span></button>`}
      </div>
    </article>`).join('')}</div>
  </section>`;
}
/* Thẻ mẫu: một thẻ duy nhất nằm trong thứ tự Tab; mũi tên trái/phải đi từng thẻ, lên/xuống đi theo hàng của lưới, Home/End về đầu/cuối, Enter mở Sửa */
function tplRovingId() { const ids = state.templates.map(t => t.id); return ids.includes(ui.tplFocus) ? ui.tplFocus : ids[0]; }
export function focusTplCard(card) {
  if (!card) return;
  ui.tplFocus = card.dataset.id;
  $$('[data-tpl-card]').forEach(c => c.setAttribute('tabindex', c === card ? '0' : '-1'));
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
export function tplCols(cards) { if (!cards.length) return 1; const top = cards[0].offsetTop; const n = cards.filter(c => c.offsetTop === top).length; return Math.max(1, n); }
export function templateForm(t) {
  const isNew = !t;
  t = t || { id: '', name: '', desc: '', sections: [] };
  openModal({ title: isNew ? 'Tạo mẫu mới' : 'Sửa mẫu', body: `<form class="od-stack" style="--od-gap:16px" data-form="template" data-id="${t.id}" novalidate>
      <div class="field" data-field="name"><label for="tpl-name">Tên mẫu<span class="req" aria-hidden="true">*</span></label><input class="input" id="tpl-name" name="name" value="${esc(t.name)}" maxlength="40" placeholder="Ví dụ: Họp khách hàng" required><span class="hint">Tối đa 40 ký tự.</span><span class="error">${icon('alert', 'icon icon-sm')}<span>Bạn chưa đặt tên mẫu.</span></span></div>
      <div class="field"><label for="tpl-desc">Mô tả ngắn</label><input class="input" id="tpl-desc" name="desc" value="${esc(t.desc || '')}" maxlength="60" placeholder="Dùng khi nào?"></div>
      <div class="field" data-field="sections"><label for="tpl-sections">Các mục<span class="req" aria-hidden="true">*</span></label><textarea class="input" id="tpl-sections" name="sections" placeholder="Mỗi dòng là một mục, ví dụ:&#10;Bối cảnh&#10;Quyết định&#10;Việc cần làm" required>${esc(t.sections.join('\n'))}</textarea><span class="hint">Mỗi dòng một mục.</span><span class="error">${icon('alert', 'icon icon-sm')}<span>Cần ít nhất một mục, ví dụ “Nội dung chính”.</span></span></div>
    </form>`, foot: `<button class="btn" data-action="close-modal">Huỷ</button><button class="btn btn-primary" data-action="tpl-save" data-id="${t.id}">${icon('check')}${isNew ? 'Tạo mẫu' : 'Lưu thay đổi'}</button>` });
}
export function validateTemplateForm(form) {
  const name = form.name.value.trim(); const sections = form.sections.value.split('\n').map(s => s.trim()).filter(Boolean);
  form.querySelector('[data-field="name"]').classList.toggle('has-error', !name);
  form.querySelector('[data-field="sections"]').classList.toggle('has-error', !sections.length);
  return name && sections.length ? { name, desc: form.desc.value.trim(), sections } : null;
}
