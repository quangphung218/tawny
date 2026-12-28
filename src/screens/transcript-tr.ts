import { announce } from '../core/announce';
import { $, esc, icon, setText } from '../core/dom';
import { rec, ui } from '../core/state';
import { save } from '../data/save';
import { addTerm, keepWords, removeTerm, TERM_MAX, termsOf } from '../data/terms';
import { inTrash } from '../data/trash';
import { highlight } from '../data/search';
import type { Note, TranscriptLine } from '../data/types';
import { modelErrText } from '../desktop/model-text';
import { t } from '../i18n';
import { openMenu, type MenuItem } from '../overlays/menu';
import { openModal } from '../overlays/modal';
import { render } from '../router';
import { canTranslateNotes, kickTranslate, termChanged, termDropped, trState } from '../transcript/translate-note';
import { changedLines, lineTranslation, needsTranslation, shownLine, targetOf, trReady, trView, type TrView } from '../transcript/translated';
import { barCurLine, barMatches } from '../transcript/edit';
import { keepReading } from '../transcript/window';
import { tLine } from './editor';

/* =====================================================================
   BẢN DỊCH Ở KHUNG LỜI THOẠI (#287 mục 3, 4): công tắc Bản gốc / Bản dịch / Song song, dòng trạng thái, dấu dòng khác phụ đề, menu của khung
   và hộp Tên và thuật ngữ. Việc dịch nằm ở transcript/translate-note.ts; trong lúc dịch chỉ vá đúng dòng và dải này, không vẽ lại màn.
   ===================================================================== */
const recordingNow = (n: Note) => rec.active && rec.noteId === n.id;

/** Cách xem của các dòng đang vẽ */
export const rowView = (n: Note): TrView => (recordingNow(n) ? 'orig' : trView(n));
/** Bản gốc của dòng có chữ đang tìm */
const foundIn = (n: Note, text: string) => ui.tFind?.id === n.id && highlight(text, ui.tFind.sq).includes('<mark>');
/** Chữ của một dòng để vẽ. lang: thứ tiếng của bản dịch, cho trình đọc màn hình */
export function rowText(n: Note | null, l: TranscriptLine): { text: string; tr: string; lang: string; both: boolean; changed: boolean } {
  const view = n ? rowView(n) : 'orig'; if (view === 'orig') return { text: l[1], tr: '', lang: '', both: false, changed: false };
  // Bản dịch: chữ đang tìm nằm trong bản gốc thì dòng đó hiện thêm bản gốc
  const x = lineTranslation(l); const both = view === 'both' || (!!x?.t && foundIn(n!, l[1])); const s = shownLine(l, both ? 'both' : view);
  return { ...s, lang: x?.t ? targetOf(l[1]) : '', both, changed: !!x?.c };
}

/* ---------- Dải trên lời thoại ---------- */
const VIEWS = [['orig', 'transcript.tr.orig'], ['tr', 'transcript.tr.tr'], ['both', 'transcript.tr.both']] as const;
/** Mất mạng khi tải model: cùng chữ với nút dịch lúc ghi (recording/live-translate.ts) */
const statusText = (s: ReturnType<typeof trState>) => (s.offline ? t('recording.translate.offline') : s.state === 'loading' ? t('transcript.tr.loading', { pct: s.pct }) : s.state === 'wait' ? t('transcript.tr.wait') : t(s.state === 'stopped' ? 'transcript.tr.stopped' : 'transcript.tr.work', { done: s.done, total: s.total }));
function statusHtml(n: Note): string {
  const s = trState(n); const btn = (action: string, label: string) => `<button type="button" class="btn btn-sm btn-ghost" data-action="${esc(action)}" data-note="${esc(n.id)}">${label}</button>`;
  if (s.state === 'none') return '';
  return `<span class="t-tr-state small"><span data-tr-status${s.offline ? ` title="${esc(modelErrText(s.offline))}"` : ''}>${esc(statusText(s))}</span>${s.state === 'stopped' ? btn('t-tr-start', t('transcript.tr.more')) : btn('t-tr-stop', t('transcript.tr.stop'))}</span>`;
}
function barInner(n: Note): string {
  if (recordingNow(n) || !n.transcript.length) return '';
  const view = trView(n); const count = changedLines(n); const on = trReady(n);
  const pick = on ? `<div class="segmented t-tr-view" role="group" aria-label="${t('transcript.tr.view')}">${VIEWS.map(([v, k]) => `<button type="button" data-action="t-tr-view" data-note="${esc(n.id)}" data-value="${esc(v)}" aria-pressed="${view === v}">${t(k)}</button>`).join('')}</div>` : '';
  return `${pick}${on && count && view !== 'orig' ? `<span class="t-tr-count small">${t('transcript.tr.changedCount', { count })}</span>` : ''}${inTrash(n) ? '' : statusHtml(n)}`;
}
export function trBarHtml(n: Note): string { const s = barInner(n); return `<div class="t-tr-bar" id="t-tr" data-note="${esc(n.id)}"${s ? '' : ' hidden'}>${s}</div>`; }
const barOf = (n: Note) => { const el = $('#t-tr') as HTMLElement | null; return el && el.dataset.note === n.id ? el : null; };
/** textOnly: mỗi dòng xong hay mỗi lần model tải thêm chỉ đổi con số, nút giữ nguyên node và focus */
export function patchTrBar(n: Note, textOnly = false) {
  const el = barOf(n); if (!el) return;
  const status = el.querySelector('[data-tr-status]'); const s = trState(n);
  if (textOnly && status && (s.state === 'work' || s.state === 'loading')) { setText(status, statusText(s)); return; }
  const html = barInner(n); const at = document.activeElement as HTMLElement | null; const key = at && el.contains(at) ? [at.dataset.action, at.dataset.value] : null;
  el.innerHTML = html; el.hidden = !html;
  // Nút đang có focus vừa được vẽ lại hay vừa mất: focus ở lại dải này, không rơi về trang
  if (key) { const b = [...el.querySelectorAll<HTMLElement>('button')]; (b.find(x => x.dataset.action === key[0] && x.dataset.value === key[1]) || b.find(x => key[0] === 't-tr-start' ? x.dataset.action === 't-tr-stop' : key[0] === 't-tr-stop' && x.dataset.action === 't-tr-start') || b[0] || $('[data-action="t-menu"]') as HTMLElement | null)?.focus({ preventScroll: true }); }
  syncRows(n); patchFind(n);
}
/** Thanh Tìm đang mở: số "7/9", nút trước sau và dòng đang tô theo danh sách chỗ khớp mới */
function patchFind(n: Note) {
  const el = $('#t-find .t-find-count'); const b = ui.tBar; if (!el || b?.id !== n.id || !b.q.trim()) return;
  const total = barMatches(n).length; const line = barCurLine(n);
  setText(el, t('transcript.find.count', { cur: total ? Math.min(b.cur, total - 1) + 1 : 0, total }));
  for (const x of document.querySelectorAll('#t-find [data-action="t-find-prev"], #t-find [data-action="t-find-next"]')) { if (total) x.removeAttribute('aria-disabled'); else x.setAttribute('aria-disabled', 'true'); }
  for (const x of listOf(n)?.querySelectorAll<HTMLElement>('.t-line') || []) x.classList.toggle('is-find-cur', Number(x.dataset.i) === line);
}
const listOf = (n: Note) => { const x = $('#transcript-list') as HTMLElement | null; return x && x.dataset.note === n.id ? x : null; };
/** Cách xem vừa đổi mà không qua công tắc: dịch xong, dừng, dịch lại từ đầu. Các dòng đang vẽ đổi theo, dòng đang đọc ở nguyên chỗ */
function syncRows(n: Note) {
  const list = listOf(n); const view = rowView(n); if (!list?.dataset.tr || list.dataset.tr === view) return;
  keepReading(n, () => { list.dataset.tr = view; for (const el of list.querySelectorAll<HTMLElement>('.t-line')) { const l = n.transcript[Number(el.dataset.i)]; if (l) drawLine(el, n, l); } });
}
/** Vẽ lại chữ của một dòng tại chỗ. Dòng đang sửa giữ nguyên; nút đang có focus trong dòng giữ focus */
function drawLine(row: HTMLElement, n: Note, l: TranscriptLine) {
  const at = row.querySelector<HTMLElement>(':scope > .od-field'); if (!at || at.querySelector('[data-tedit]')) return;
  const on = document.activeElement as HTMLElement | null; const key = on && at.contains(on) ? on.dataset.action : '';
  const box = document.createElement('template'); box.innerHTML = tLine(l, n.transcript.indexOf(l), n); const next = box.content.querySelector<HTMLElement>('.od-field'); if (!next) return;
  at.replaceWith(next); if (key) next.querySelector<HTMLElement>(`[data-action="${esc(key)}"]`)?.focus({ preventScroll: true });
}
/** Một dòng vừa có bản dịch */
export function patchTrLine(n: Note, l: TranscriptLine) {
  if (rowView(n) === 'orig') return;
  const row = listOf(n)?.querySelector<HTMLElement>(`.t-line[data-i="${esc(n.transcript.indexOf(l))}"]`); if (row) drawLine(row, n, l);
  patchFind(n);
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
  if (!canTranslateNotes() || !n.transcript.length) return '';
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
  const at = termsOf(n).indexOf(word); const was = keepWords(n); removeTerm(n, word); termDropped(n, was); changed(n); announce(t('transcript.terms.removed', { word }));
  const b = document.querySelectorAll<HTMLElement>('#terms-list button'); (b[Math.min(at, b.length - 1)] || $('#term-new') as HTMLElement | null)?.focus();
}
