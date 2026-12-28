import { announce } from '../core/announce';
import { $, esc, icon, setText } from '../core/dom';
import { rec, ui } from '../core/state';
import { save } from '../data/save';
import { addTerm, removeTerm, TERM_MAX, termsOf } from '../data/terms';
import { inTrash } from '../data/trash';
import type { Note, TranscriptLine } from '../data/types';
import { t } from '../i18n';
import { openMenu, type MenuItem } from '../overlays/menu';
import { openModal } from '../overlays/modal';
import { render } from '../router';
import { canTranslateNotes, kickTranslate, termChanged, trState } from '../transcript/translate-note';
import { changedLines, lineTranslation, needsTranslation, shownLine, targetOf, trReady, trView, type TrView } from '../transcript/translated';
import { keepReading } from '../transcript/window';
import { tLine } from './editor';

/* =====================================================================
   BẢN DỊCH Ở KHUNG LỜI THOẠI (#287 mục 3, 4): công tắc Bản gốc / Bản dịch / Song song, dòng trạng thái, dấu dòng khác phụ đề, menu của khung
   và hộp Tên và thuật ngữ. Việc dịch nằm ở transcript/translate-note.ts; trong lúc dịch chỉ vá đúng dòng và dải này, không vẽ lại màn.
   ===================================================================== */
const recordingNow = (n: Note) => rec.active && rec.noteId === n.id;

/** Cách xem của các dòng đang vẽ. Đang tìm hay mở từ kết quả tìm: chữ khớp nằm trong bản gốc, nên Bản dịch thành Song song */
function rowView(n: Note): TrView {
  const v = recordingNow(n) ? 'orig' : trView(n);
  return v === 'tr' && (ui.tBar?.id === n.id || ui.tFind?.id === n.id) ? 'both' : v;
}
/** Chữ của một dòng để vẽ. lang: thứ tiếng của bản dịch, cho trình đọc màn hình */
export function rowText(n: Note | null, l: TranscriptLine): { text: string; tr: string; lang: string; both: boolean; changed: boolean } {
  const view = n ? rowView(n) : 'orig'; if (view === 'orig') return { text: l[1], tr: '', lang: '', both: false, changed: false };
  const x = lineTranslation(l); const s = shownLine(l, view);
  return { ...s, lang: x?.t ? targetOf(l[1]) : '', both: view === 'both', changed: !!x?.c };
}

/* ---------- Dải trên lời thoại ---------- */
const VIEWS = [['orig', 'transcript.tr.orig'], ['tr', 'transcript.tr.tr'], ['both', 'transcript.tr.both']] as const;
function statusHtml(n: Note): string {
  const s = trState(n); const btn = (action: string, label: string) => `<button type="button" class="btn btn-sm btn-ghost" data-action="${esc(action)}" data-note="${esc(n.id)}">${label}</button>`;
  if (s.state === 'none') return '';
  const text = s.state === 'loading' ? t('transcript.tr.loading', { pct: s.pct }) : s.state === 'wait' ? t('transcript.tr.wait') : t(s.state === 'stopped' ? 'transcript.tr.stopped' : 'transcript.tr.work', { done: s.done, total: s.total });
  return `<span class="t-tr-state small"><span data-tr-status>${esc(text)}</span>${s.state === 'stopped' ? btn('t-tr-start', t('transcript.tr.more')) : btn('t-tr-stop', t('transcript.tr.stop'))}</span>`;
}
function barInner(n: Note): string {
  if (recordingNow(n) || !n.transcript.length) return '';
  const view = trView(n); const count = changedLines(n); const on = trReady(n);
  const pick = on ? `<div class="segmented t-tr-view" role="group" aria-label="${t('transcript.tr.view')}">${VIEWS.map(([v, k]) => `<button type="button" data-action="t-tr-view" data-note="${esc(n.id)}" data-value="${esc(v)}" aria-pressed="${view === v}">${t(k)}</button>`).join('')}</div>` : '';
  return `${pick}${on && count ? `<span class="t-tr-count small">${t('transcript.tr.changedCount', { count })}</span>` : ''}${inTrash(n) ? '' : statusHtml(n)}`;
}
export function trBarHtml(n: Note): string { const s = barInner(n); return `<div class="t-tr-bar" id="t-tr" data-note="${esc(n.id)}"${s ? '' : ' hidden'}>${s}</div>`; }
const barOf = (n: Note) => { const el = $('#t-tr') as HTMLElement | null; return el && el.dataset.note === n.id ? el : null; };
/** textOnly: trong lúc dịch, mỗi dòng xong chỉ đổi con số, nút giữ nguyên node và focus */
export function patchTrBar(n: Note, textOnly = false) {
  const el = barOf(n); if (!el) return;
  const status = el.querySelector('[data-tr-status]'); const s = trState(n);
  if (textOnly && status && s.state === 'work') { setText(status, t('transcript.tr.work', { done: s.done, total: s.total })); return; }
  const html = barInner(n); const at = document.activeElement as HTMLElement | null; const key = at && el.contains(at) ? [at.dataset.action, at.dataset.value] : null;
  el.innerHTML = html; el.hidden = !html;
  // Nút đang có focus vừa được vẽ lại hay vừa mất: focus ở lại dải này, không rơi về trang
  if (key) { const b = [...el.querySelectorAll<HTMLElement>('button')]; (b.find(x => x.dataset.action === key[0] && x.dataset.value === key[1]) || b[0] || $('[data-action="t-menu"]') as HTMLElement | null)?.focus({ preventScroll: true }); }
}
/** Một dòng vừa có bản dịch */
export function patchTrLine(n: Note, l: TranscriptLine) {
  if (rowView(n) === 'orig') return;
  const list = $('#transcript-list') as HTMLElement | null; if (!list || list.dataset.note !== n.id) return;
  const i = n.transcript.indexOf(l); const at = list.querySelector<HTMLElement>(`.t-line[data-i="${esc(i)}"] > .od-field`);
  if (!at || at.contains(document.activeElement)) return;
  const box = document.createElement('template'); box.innerHTML = tLine(l, i, n); const next = box.content.querySelector('.od-field'); if (next) at.replaceWith(next);
}
export function setTrView(n: Note, view: string) {
  if (!trReady(n)) return;
  const tr = { ...n.tr }; if (view === 'tr' || view === 'both') tr.view = view; else delete tr.view;
  n.tr = tr; save();
  keepReading(n, render); announce(t(VIEWS.find(x => x[0] === trView(n))![1]));
}

/* ---------- Menu của khung Lời thoại ---------- */
export const termsItem = (n: Note): MenuItem => ({ label: t('transcript.terms.count', { count: termsOf(n).length }), icon: 'tag', action: 'terms-open', data: { note: n.id }, dialog: true });
export function tMenuButton(n: Note): string {
  if (!canTranslateNotes() || !n.transcript.length || inTrash(n)) return '';
  return `<button class="btn btn-icon btn-sm btn-ghost" data-action="t-menu" data-note="${esc(n.id)}" aria-haspopup="menu" aria-label="${t('transcript.tr.menu')}" title="${t('transcript.tr.menu')}">${icon('dots', 'icon icon-sm')}</button>`;
}
export function openTMenu(n: Note, btn: HTMLElement) {
  const { state } = trState(n); const data = { note: n.id }; const left = n.transcript.some(l => needsTranslation(l) || lineTranslation(l)?.t === '');
  const first = state === 'none' ? (left ? [{ label: t('transcript.tr.start'), icon: 'globe', action: 't-tr-start', data }] : [])
    : [state === 'stopped' ? { label: t('transcript.tr.more'), icon: 'globe', action: 't-tr-start', data } : { label: t('transcript.tr.stop'), icon: 'stop', action: 't-tr-stop', data }];
  openMenu(btn, [...first, termsItem(n)], { label: t('transcript.tr.menu') });
}

/* ---------- Tên và thuật ngữ ---------- */
const listHtml = (n: Note) => termsOf(n).map(w => `<li class="tag">${esc(w)}<button type="button" class="tag-remove" data-action="term-remove" data-note="${esc(n.id)}" data-value="${esc(w)}" aria-label="${esc(t('transcript.terms.remove', { word: w }))}">${icon('x', 'icon icon-sm')}</button></li>`).join('');
export function openTerms(n: Note) {
  openModal({ title: t('transcript.terms.title'), focus: '#term-new', body: `<div class="od-stack terms-box" style="--od-gap:12px"><p>${t('transcript.terms.text')}</p>
    <form class="terms-form" data-form="term" data-note="${esc(n.id)}"><label class="sr-only" for="term-new">${t('transcript.terms.add')}</label><input class="input od-fill" id="term-new" name="term" maxlength="${TERM_MAX}" placeholder="${t('transcript.terms.add')}" autocomplete="off" spellcheck="false"><button class="btn btn-primary" type="submit">${t('transcript.terms.ok')}</button></form>
    <ul class="terms-list" id="terms-list" aria-label="${t('transcript.terms.title')}">${listHtml(n)}</ul><p class="small muted">${t('transcript.terms.from')}</p></div>` });
}
function changed(n: Note) {
  save(); const ul = $('#terms-list'); if (ul) ul.innerHTML = listHtml(n);
  render(); kickTranslate();
}
export function submitTerm(form: HTMLFormElement, n: Note) {
  const input = form.elements.namedItem('term') as HTMLInputElement; const w = input.value; if (!w.trim()) return;
  if (addTerm(n, w)) { termChanged(n, w.trim()); changed(n); announce(t('transcript.terms.added', { word: w.trim() })); }
  input.value = ''; input.focus();
}
export function dropTerm(n: Note, word: string) {
  const at = termsOf(n).indexOf(word); removeTerm(n, word); changed(n); announce(t('transcript.terms.removed', { word }));
  const b = document.querySelectorAll<HTMLElement>('#terms-list button'); (b[Math.min(at, b.length - 1)] || $('#term-new') as HTMLElement | null)?.focus();
}
