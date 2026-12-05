import { $$, esc, icon } from '../core/dom';
import { state, ui } from '../core/state';
import { t } from '../i18n';
import { openModal } from '../overlays/modal';
import { parseSectionLines, sectionLines } from '../docs/templates';

/* =====================================================================
   TEMPLATES
   ===================================================================== */
export function renderTemplates() {
  return `<section class="screen" aria-labelledby="tpl-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${t('templates.count', { count: state.templates.length })}</span><h1 id="tpl-title">${t('templates.title')}</h1><p class="muted">${t('templates.lead')}</p></div><button class="btn btn-primary" data-action="tpl-new" aria-haspopup="dialog">${icon('plus')}${t('templates.create')}</button></div>
    <h2 class="sr-only" id="tpl-grid-title">${t('templates.gridLabel')}</h2><div class="template-grid stagger" role="list" aria-labelledby="tpl-grid-title">${state.templates.map(tp => `<div class="card template-card ${tp.id === state.settings.defaultTemplate ? 'card-yellow' : ''}" role="listitem" data-tpl-card data-id="${esc(tp.id)}" tabindex="${tp.id === tplRovingId() ? '0' : '-1'}" aria-labelledby="tpl-h-${esc(tp.id)}">
      <div class="od-row-top" style="justify-content:space-between"><div class="od-field od-fill"><h3 id="tpl-h-${esc(tp.id)}">${esc(tp.name)}</h3><span class="small muted">${esc(tp.desc || '')}</span></div>${tp.id === state.settings.defaultTemplate ? `<span class="badge badge-soon">${icon('star', 'icon icon-sm')}${t('templates.default')}</span>` : ''}</div>
      <ul class="sections">${tp.sections.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
      <div class="od-cluster" style="--od-gap:8px;margin-top:auto">
        ${tp.id !== state.settings.defaultTemplate ? `<button class="btn btn-sm" data-action="tpl-default" data-id="${esc(tp.id)}">${icon('star', 'icon icon-sm')}${t('templates.setDefault')}<span class="sr-only">: ${esc(tp.name)}</span></button>` : ''}
        <button class="btn btn-sm" data-action="tpl-edit" data-id="${esc(tp.id)}" aria-haspopup="dialog">${icon('edit', 'icon icon-sm')}${t('common.edit')}<span class="sr-only">${t('templates.srName', { name: esc(tp.name) })}</span></button>
        ${tp.builtin ? '' : `<button class="btn btn-sm btn-ghost" data-action="tpl-delete" data-id="${esc(tp.id)}">${icon('trash', 'icon icon-sm')}${t('common.delete')}<span class="sr-only">${t('templates.srName', { name: esc(tp.name) })}</span></button>`}
      </div>
    </div>`).join('')}</div>
  </section>`;
}
/* Thẻ mẫu: một thẻ duy nhất nằm trong thứ tự Tab; mũi tên trái/phải đi từng thẻ, lên/xuống đi theo hàng của lưới, Home/End về đầu/cuối, Enter mở Sửa */
function tplRovingId() { const ids = state.templates.map(x => x.id); return ids.includes(ui.tplFocus) ? ui.tplFocus : ids[0]; }
export function focusTplCard(card) {
  if (!card) return;
  ui.tplFocus = card.dataset.id;
  $$('[data-tpl-card]').forEach(c => c.setAttribute('tabindex', c === card ? '0' : '-1'));
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
export function tplCols(cards) { if (!cards.length) return 1; const top = cards[0].offsetTop; const n = cards.filter(c => c.offsetTop === top).length; return Math.max(1, n); }
export function templateForm(tp) {
  const isNew = !tp;
  tp = tp || { id: '', name: '', desc: '', sections: [] };
  openModal({ title: isNew ? t('templates.form.titleNew') : t('templates.form.titleEdit'), body: `<form class="od-stack" style="--od-gap:16px" data-form="template" data-id="${esc(tp.id)}" novalidate>
      <div class="field" data-field="name"><label for="tpl-name">${t('templates.form.name')}<span class="req" aria-hidden="true">*</span></label><input class="input" id="tpl-name" name="name" value="${esc(tp.name)}" maxlength="40" placeholder="${t('templates.form.namePlaceholder')}" required><span class="hint">${t('templates.form.nameHint')}</span><span class="error">${icon('alert', 'icon icon-sm')}<span>${t('templates.form.nameError')}</span></span></div>
      <div class="field"><label for="tpl-desc">${t('templates.form.desc')}</label><input class="input" id="tpl-desc" name="desc" value="${esc(tp.desc || '')}" maxlength="60" placeholder="${t('templates.form.descPlaceholder')}"></div>
      <div class="field" data-field="sections"><label for="tpl-sections">${t('templates.form.sections')}<span class="req" aria-hidden="true">*</span></label><textarea class="input" id="tpl-sections" name="sections" placeholder="${t('templates.form.sectionsPlaceholder')}" required>${esc(sectionLines(tp))}</textarea><span class="hint">${t('docs.tpl.guideHint')}</span><span class="error">${icon('alert', 'icon icon-sm')}<span>${t('templates.form.sectionsError')}</span></span></div>
      <div class="field"><label for="tpl-style">${t('docs.tpl.style')}</label><textarea class="input" id="tpl-style" name="style" rows="2" maxlength="400" placeholder="${t('docs.tpl.stylePlaceholder')}">${esc(tp.style || '')}</textarea><span class="hint">${t('docs.tpl.styleHint')}</span></div>
    </form>`, foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" data-action="tpl-save" data-id="${esc(tp.id)}">${icon('check')}${isNew ? t('templates.form.create') : t('templates.form.save')}</button>` });
}
export function validateTemplateForm(form) {
  const name = form.name.value.trim(); const { sections, guide } = parseSectionLines(form.sections.value);
  form.querySelector('[data-field="name"]').classList.toggle('has-error', !name);
  form.querySelector('[data-field="sections"]').classList.toggle('has-error', !sections.length);
  // Hướng dẫn từng mục và văn phong cho Viết tài liệu (#57); form cũ không có ô style thì bỏ qua
  const styleEl = form.elements.namedItem('style') as HTMLTextAreaElement | null; const style = styleEl ? styleEl.value.trim() : '';
  return name && sections.length ? { name, desc: form.desc.value.trim(), sections, guide, style } : null;
}
