import { pickTab } from '../core/pane';
import { LLM_PROVIDERS, aiCfg } from '../config/ai';
import { $, esc, icon } from '../core/dom';
import { download, slug } from '../core/files';
import { state, ui } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { save } from '../data/save';
import type { Note, Template } from '../data/types';
import { t } from '../i18n';
import { closeModal, openModal } from '../overlays/modal';
import { render, route } from '../router';
import { mascot } from '../shell/widgets';
import { llmErrorHtml } from '../ai/providers';
import { needLLMModel } from '../ai/summary';
import { docMarkdown, docPrintHtml } from './export';
import { printImages } from '../media/export';
import { mediaRefs } from '../media/store';
import { builtinDocTemplates, docTemplateOf } from './templates';
import { docByLabel, writeDoc } from './write';

/* ---------- Tab Tài liệu và các hộp của "Viết tài liệu" (#57) ----------
   Tab chỉ có khi ghi chú đã có tài liệu, nên màn ghi chú của dữ liệu mẫu không đổi (ảnh parity giữ nguyên). */

/** Nút tab Tài liệu cho thanh tab của ô ghi chú; rỗng khi ghi chú chưa có tài liệu */
export function docTabButton(n: Note, tab: string) {
  if (!n.doc) return '';
  const on = tab === 'doc';
  return `<button class="tab" role="tab" aria-selected="${esc(on)}" tabindex="${on ? 0 : -1}" data-action="note-tab" data-value="doc">${icon('notes', 'icon icon-sm')}${t('docs.tab')}</button>`;
}

/** Nội dung tab Tài liệu: thanh nút (Xuất .md, In/PDF, Viết lại từ đầu, Xoá) và các mục theo thứ tự của mẫu */
export function docHtml(n: Note) {
  const d = n.doc!; const by = docByLabel(d);
  return `<div class="enhanced doc-view" data-doc="${esc(n.id)}">
    <div class="doc-bar od-row" style="--od-gap:8px"><div class="od-field od-fill"><strong class="od-truncate">${esc(d.name)}</strong>${by ? `<span class="small muted od-truncate">${t('docs.by', { who: esc(by) })}</span>` : ''}</div>
      <span class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="doc-export" data-note="${esc(n.id)}">${icon('download', 'icon icon-sm')}${t('docs.exportMd')}</button><button class="btn btn-sm" data-action="doc-print" data-note="${esc(n.id)}">${icon('notes', 'icon icon-sm')}${t('docs.print')}</button><button class="btn btn-sm" data-action="doc-open" data-note="${esc(n.id)}" aria-haspopup="dialog">${icon('sparkles', 'icon icon-sm')}${t('docs.again')}</button><button class="btn btn-icon btn-sm btn-ghost" data-action="doc-remove" data-note="${esc(n.id)}" aria-label="${t('docs.remove')}" title="${t('docs.remove')}">${icon('trash', 'icon icon-sm')}</button></span></div>
    <p class="small muted enh-hint">${t('docs.hint')}</p>
    ${d.sections.map((s, i) => `<section class="enh-section doc-section ${s.empty ? 'is-empty' : ''}" data-doc-index="${esc(i)}"><div class="od-row" style="--od-gap:8px"><h3 class="od-fill">${esc(s.title)}</h3><button class="btn btn-sm btn-ghost" data-action="doc-regen" data-note="${esc(n.id)}" data-index="${esc(i)}" aria-label="${t('docs.regenLabel', { title: esc(s.title) })}">${icon('refresh', 'icon icon-sm')}${t('docs.regen')}</button></div>
      <div class="doc-body" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="${t('docs.sectionLabel', { title: esc(s.title) })}" data-doc-sec="${esc(i)}" data-note="${esc(n.id)}" spellcheck="false" data-empty="${esc(t('docs.empty'))}">${s.empty ? '' : esc(s.body)}</div></section>`).join('')}
  </div>`;
}

/** Hộp chọn mẫu: mẫu tài liệu có sẵn, rồi mẫu ghi chú của người dùng */
export function docPicker(noteId: string) {
  const n = noteById(noteId); if (!n) return;
  if (!(n.raw.trim() || n.transcript.length)) { toast(t('docs.run.nothing'), 'error'); return; }
  if (needLLMModel()) return;
  const card = (tp: Template) => `<button class="card card-soft card-link option-card" data-action="doc-write" data-note="${esc(n.id)}" data-id="${esc(tp.id)}"><strong>${esc(tp.name)}</strong><span>${esc(tp.sections.join(' · '))}</span></button>`;
  openModal({ title: t('docs.pick.title'), body: `<p class="small muted">${t('docs.pick.intro')}${n.doc ? ' ' + t('docs.pick.replace') : ''}</p>
    <h3 class="small doc-pick-h">${t('docs.pick.builtin')}</h3><div class="od-stack" style="--od-gap:8px">${builtinDocTemplates().map(card).join('')}</div>
    ${state.templates.length ? `<h3 class="small doc-pick-h">${t('docs.pick.mine')}</h3><div class="od-stack" style="--od-gap:8px">${state.templates.map(card).join('')}</div>` : ''}` });
}

/** Viết tài liệu (only rỗng) hoặc viết lại một số mục (only), có hộp tiến trình và nút Huỷ như Tóm tắt */
export async function runDoc(noteId: string, tplId: string, only?: number[]) {
  const n = noteById(noteId); if (!n) return;
  const tpl = docTemplateOf(only && n.doc ? n.doc.tpl : tplId) || (only && n.doc ? { id: n.doc.tpl, name: n.doc.name, desc: '', sections: n.doc.sections.map(s => s.title) } : null);
  if (!tpl) return;
  if (needLLMModel()) return;
  const use = aiCfg().llm; const pname = (LLM_PROVIDERS.find(x => x.id === use.provider) || {} as any).name || use.provider;
  const titles = only && n.doc ? n.doc.sections.map(s => s.title) : tpl.sections;
  const steps = only ? only : titles.map((_, i) => i);
  const ctrl = new AbortController(); let done = false;
  closeModal(true);
  openModal({ title: t('docs.run.title'), body: `<div class="process-card">${mascot('processing')}<div class="od-stack" style="--od-gap:4px"><strong id="process-title">${t('docs.run.writing', { model: esc(`${pname} · ${use.model}`), name: esc(only && n.doc ? n.doc.name : tpl.name) })}</strong><span class="small muted" id="llm-progress"></span></div>
      <ol class="chunk-steps" aria-label="${t('docs.run.progress')}">${steps.map(i => `<li id="ds-${esc(i)}">${esc(titles[i])}</li>`).join('')}</ol></div>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button>`, onClose() { if (!done) ctrl.abort(); } });
  const setS = (i: number, st: string) => { const el = $('#ds-' + i); if (!el) return; el.classList.toggle('is-active', st === 'active'); if (st === 'done') el.classList.add('is-done'); };
  const setP = (i: number, count: number) => { const el = $('#llm-progress'); if (el) el.textContent = t('docs.run.received', { i: steps.indexOf(i) + 1, total: steps.length, count }); };
  try {
    const doc = await writeDoc(n, tpl, { use, signal: ctrl.signal, prev: n.doc, only, onSection: setS, onToken: setP });
    if (noteById(n.id) !== n) { done = true; closeModal(true); return; } // đã vào thùng rác (#316)
    n.doc = doc; save(); done = true; closeModal(true);
    pickTab('doc');
    if (route().name === 'note' && route().arg.split('?')[0] === n.id) render();
    const empty = doc.sections.filter(s => s.empty).length;
    toast(only ? t('docs.run.sectionDone', { title: esc(titles[only[0]]) }) : t('docs.run.done', { count: doc.sections.length, empty }), 'success', 4500);
  } catch (err) {
    done = true;
    if (ctrl.signal.aborted) { toast(t('docs.run.cancelled'), 'info', 3000); return; }
    openModal({ title: t('docs.run.failTitle'), body: llmErrorHtml(err), foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a><button class="btn btn-primary" data-action="close-modal">${t('common.close')}</button>` });
  }
}

/** Sửa tay nội dung một mục: ghi vào n.doc ngay, lưu gộp */
let saveTimer: ReturnType<typeof setTimeout> | null = null;
export function onDocInput(el: HTMLElement) {
  const n = noteById(el.dataset.note || ''); const i = Number(el.dataset.docSec);
  if (!n || !n.doc || !n.doc.sections[i]) return;
  const body = (el.innerText || '').replace(/\n$/, '');
  n.doc.sections[i].body = body; n.doc.sections[i].empty = !body.trim();
  el.closest('.doc-section')?.classList.toggle('is-empty', !body.trim());
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; save(); }, 400);
}
export function flushDocInput() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; save(); } }

export function exportDoc(n: Note) { download(`${slug(n.title)}-${t('docs.file.suffix')}.md`, docMarkdown(n)); toast(t('docs.exported')); }

/** In hay lưu PDF: trang HTML của tài liệu trong iframe ẩn, gọi print() của iframe (trình duyệt và Electron đều có hộp in, lưu PDF).
    Ảnh của mục và ảnh chụp màn hình (#58) nhúng bằng data URL; chờ mọi ảnh giải mã xong rồi mới in để PDF không có ô trống. */
export async function printDoc(n: Note) {
  const imgs = await printImages([...n.doc!.sections.flatMap(s => mediaRefs(s.body).map(r => r.id)), ...(n.shots || []).map(s => s.id)]).catch(() => ({}));
  const old = $('#doc-print-frame'); if (old) old.remove();
  const f = document.createElement('iframe'); f.id = 'doc-print-frame'; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const w = f.contentWindow; if (!w) return;
  w.document.open(); w.document.write(docPrintHtml(n, imgs)); w.document.close();
  await Promise.all([...w.document.images].map(i => i.decode().catch(() => {})));
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* trình duyệt chặn in: bỏ qua */ } }, 50);
}

export function removeDoc(n: Note) { n.doc = null; if (ui.noteTab === 'doc') ui.noteTab = 'mine'; save(); render(); toast(t('docs.removed'), 'info'); }
