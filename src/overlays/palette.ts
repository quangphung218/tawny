import { detectCfg } from '../config/detect';
import { $, esc, icon } from '../core/dom';
import { fmtDate } from '../core/format';
import { morph } from '../core/morph';
import { rec, state, ui } from '../core/state';
import { detectSim } from '../detect';
import { resolvedTheme, toggleTheme } from '../core/theme';
import { t } from '../i18n';
import { attendeesOf } from '../data/attendees';
import { openActions, sortedNotes } from '../data/query';
import { allPeople, personPath } from '../data/people';
import { hasTerm, matchText } from '../core/fold';
import { scrollSet } from '../core/scroll';
import { fmtTimer } from '../core/format';
import { type Hit, noteFolds, searchNotes, searchQuery, snippetParts } from '../data/search';
import type { Note } from '../data/types';
import { recStop } from '../recording/capture';
import { recNow } from '../recording/live';
import { go, openNote, render, route } from '../router';
import { looksLikeQuestion, queueAsk } from '../screens/ask';
import { shortcutsModal } from '../screens/settings';
import { mascot, mountMascots } from '../shell/widgets';
import { closeDrawer } from './drawer';
import { focusBack, syncInert, usingKeyboard } from './focus';
import { closeModal } from './modal';

/* =====================================================================
   COMMAND PALETTE — Ctrl/⌘ + K
   ===================================================================== */
export const pal: { q: string; idx: number; items: any[]; focus: any; kb: boolean } = { q: '', idx: 0, items: [], focus: null, kb: true };
/** Số ghi chú hiện khi có từ khoá; nhiều hơn thì có hàng "Tất cả N kết quả" */
const NOTES_MAX = 6;
/** Gấp sẵn chữ của kho ngay khi mở ⌘K, từng đợt dưới 8 ms, để phím đầu tiên không phải chờ cả kho (#401). Đóng ⌘K thì dừng. */
function warmSearch() {
  const left = [...state.notes];
  const step = () => { const t0 = performance.now(); while (left.length && performance.now() - t0 < 8) void noteFolds(left.pop()!).folded; if (left.length && $('#palette-input')) setTimeout(step); };
  setTimeout(step);
}
/** Mở màn Ghi chú với cùng từ khoá. Bỏ thư mục, nhãn, bộ lọc đang chọn để màn có đúng số kết quả đã ghi ở hàng này. */
function allResults(text: string) {
  Object.assign(ui, { searchQuery: text, notesFilter: 'all', notesFolder: 'all', notesTag: '' }); ui.scroll['#/notes'] = 0;
  if (route().name !== 'notes') { go('notes'); return; }
  // Ô tìm có thể đang giữ focus (mở ⌘K từ đó): vẽ lại không đổi chữ của ô đang focus
  const box = $('#notes-search') as HTMLInputElement | null; if (box) box.value = text;
  render(); scrollSet(0);
}
export function paletteItems(q: string) {
  const ql = q.trim().toLowerCase(); const dark = resolvedTheme() === 'dark';
  // Từ khoá không dấu khớp cả chữ có dấu (#74). Ghi chú khớp ngoài tiêu đề: dòng phụ là mục khớp và đoạn trích; mở thì đến dòng lời thoại khớp
  // Nhiều từ (#235): việc cần làm và lệnh khớp khi có đủ mọi từ, như ghi chú
  const sq = searchQuery(ql); const has = (s: string) => { if (!sq) return true; const hay = matchText(s, sq.folded); return sq.terms.every(t => hasTerm(hay, t)); };
  // Xếp theo mục khớp rồi mới cắt (#401): ghi chú khớp ở tiêu đề luôn đứng trước ghi chú chỉ nhắc tới từ đó
  const hits: { note: Note; hit: Hit | null }[] = sq ? searchNotes(sortedNotes(), sq) : sortedNotes().slice(0, 4).map(note => ({ note, hit: null }));
  const notes = hits.slice(0, NOTES_MAX)
    .map(({ note: n, hit }) => { const when = `${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''}`; const snip = hit && hit.field !== 'title' ? snippetParts(hit, 20, 60) : null;
      return { group: t('overlays.palette.groupNotes'), icon: n.calendar ? 'calendar' : 'notes', title: n.title,
        sub: `${when} · ` + (snip ? `${t(('notes.hit.' + hit.field) as any)}${hit.t != null ? ' ' + fmtTimer(hit.t) : ''} · ${snip.pre}${snip.match}${snip.post}` : t('overlays.palette.people', { count: attendeesOf(n).length })),
        run: () => go('note/' + n.id + (sq ? '?q=' + encodeURIComponent(sq.text) : '')) }; });
  const all = sq && hits.length > notes.length ? [{ group: t('overlays.palette.groupNotes'), icon: 'search', title: t('overlays.palette.all', { count: hits.length }), sub: '', run: () => allResults(q.trim()) }] : [];
  const tasks = openActions().filter(x => has(x.action.text + ' ' + x.note.title)).slice(0, ql ? 5 : 3)
    .map(x => ({ group: t('overlays.palette.groupTasks'), icon: 'tasks', title: x.action.text, sub: x.note.title, run: () => openNote(x.note.id, 'enhanced') }));
  // Người (#313) đứng sau ghi chú: Enter vẫn mở ghi chú khớp đầu tiên
  const people = (sq ? allPeople() : []).filter(p => has(p.names.join(' '))).slice(0, 4)
    .map(p => ({ group: t('person.group'), icon: 'user', title: p.name, sub: t('person.count', { count: p.meetings }), run: () => go(personPath(p.key)) }));
  const cmds = ([
    rec.active ? ['stop', t('overlays.palette.stopRec'), '', () => recStop('user')] : ['mic', t('overlays.palette.recNow'), '', recNow],
    ['plus', t('overlays.palette.newNote'), 'N', () => go('new')],
    ['tasks', t('overlays.palette.tasks'), 'G T', () => go('tasks')],
    ['home', t('overlays.palette.home'), 'G H', () => go('home')],
    ['notes', t('overlays.palette.notes'), 'G N', () => go('notes')],
    ['mic', t('overlays.palette.recordings'), 'G R', () => go('recordings')],
    ['sparkles', t('overlays.palette.ai'), 'G A', () => go('ai')],
    ['template', t('overlays.palette.templates'), '', () => go('templates')],
    [dark ? 'sun' : 'moon', dark ? t('overlays.palette.light') : t('overlays.palette.dark'), '', toggleTheme],
    ['settings', t('overlays.palette.settings'), '', () => go('settings')],
    // Đang ghi vẫn có lệnh này; chạy thì detectSim báo "Đang ghi rồi…" (PH-19)
    detectCfg().on ?['sparkles', t('overlays.palette.detectSim'), '', () => detectSim('Zoom')] : null,
    ['keyboard', t('overlays.palette.shortcuts'), '?', shortcutsModal],
  ] as any[]).filter(Boolean).filter(c => has(c[1])).map(([ic, title, kbd, run]) => ({ group: t('overlays.palette.groupCommands'), icon: ic, title, sub: '', kbd, run }));
  if (!ql) return [...cmds.slice(0, 4), ...notes, ...tasks];
  // #188: một ô cho cả tìm và hỏi. Có ghi chú thì luôn có hàng "Hỏi Tawny: …"; chữ trông như câu hỏi (hay không khớp gì) thì hàng này
  // lên đầu nên Enter là hỏi, không thì đứng cuối để Enter vẫn mở ghi chú khớp đầu tiên.
  const found = [...notes, ...all, ...people, ...tasks, ...cmds];
  if (!state.notes.length) return found;
  const text = q.trim();
  const ask = { group: t('overlays.palette.groupAsk'), icon: 'chat', title: t('overlays.palette.ask', { q: text }), sub: t('overlays.palette.askSub'), ask: true,
    run: () => { queueAsk(text); if (route().name === 'ask') render(); else go('ask'); } };
  return looksLikeQuestion(text) || !found.length ? [ask, ...found] : [...found, ask];
}
export function paletteListHtml() {
  const empty = `<div class="palette-empty">${mascot('sleep')}<p>${t('overlays.palette.empty', { q: esc(pal.q) })}</p></div>`;
  if (!pal.items.length) return empty;
  // Chỉ có hàng Hỏi Tawny: vẫn báo không có ghi chú hay lệnh nào khớp, dưới hàng đó
  const onlyAsk = pal.items.every(it => it.ask);
  let last = ''; return pal.items.map((it, i) => { const head = it.group !== last ? `<div class="palette-group" role="presentation">${it.group}</div>` : ''; last = it.group;
    return `${head}<button class="palette-item ${i === pal.idx ? 'is-active' : ''}" role="option" id="pal-opt-${esc(i)}" aria-selected="${i === pal.idx}" data-action="palette-run" data-index="${esc(i)}"><span class="pi-icon" aria-hidden="true">${icon(it.icon, 'icon icon-sm')}</span><span class="od-field od-fill"><strong class="od-truncate">${esc(it.title)}</strong>${it.sub ? `<span class="od-truncate">${esc(it.sub)}</span>` : ''}</span>${it.kbd ? `<span class="keys">${it.kbd.split(' ').map(k => `<span class="kbd">${k}</span>`).join('')}</span>` : ''}</button>`; }).join('') + (onlyAsk ? empty : '');
}
export function renderPaletteList() { const list = $('#palette-list'); if (!list) return; morph(list, paletteListHtml()); mountMascots(list); const inp = $('#palette-input'); if (inp) inp.setAttribute('aria-activedescendant', pal.items.length ? 'pal-opt-' + pal.idx : ''); const act = $('#pal-opt-' + pal.idx); if (act) act.scrollIntoView({ block: 'nearest' }); }
export function openPalette() {
  closeDrawer(); if ($('#modal-root').firstElementChild) closeModal(true);
  pal.focus = document.activeElement; pal.kb = usingKeyboard(); pal.q = ''; pal.idx = 0; pal.items = paletteItems('');
  $('#palette-root').innerHTML = `<div class="scrim palette-scrim" data-action="palette-scrim"><div class="palette" role="dialog" aria-modal="true" aria-label="${t('overlays.palette.dialog')}">
    <div class="palette-input">${icon('search')}<label class="sr-only" for="palette-input">${t('overlays.palette.inputLabel')}</label><input id="palette-input" type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" autocomplete="off" placeholder="${t('overlays.palette.placeholder')}"><span class="kbd">Esc</span></div>
    <div class="palette-list" id="palette-list" role="listbox" aria-label="${t('overlays.palette.results')}"></div>
    <div class="palette-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> ${t('overlays.palette.select')}</span><span><span class="kbd">Enter</span> ${t('overlays.palette.open')}</span><span><span class="kbd">Esc</span> ${t('overlays.palette.close')}</span></div>
  </div></div>`;
  document.body.style.overflow = 'hidden'; syncInert(); renderPaletteList(); $('#palette-input').focus(); warmSearch();
}
export function closePalette() { const root = $('#palette-root'); if (!root.firstElementChild) return; root.innerHTML = ''; document.body.style.overflow = ''; syncInert(); const back = pal.focus; pal.focus = null; focusBack(back, pal.kb); }
export function runPalette(i: number) { const it = pal.items[i]; if (!it) return; closePalette(); it.run(); }
