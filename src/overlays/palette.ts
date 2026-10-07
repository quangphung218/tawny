import { detectCfg } from '../config/detect';
import { $, esc, icon } from '../core/dom';
import { fmtDate } from '../core/format';
import { morph } from '../core/morph';
import { rec, ui } from '../core/state';
import { detectSim } from '../detect';
import { resolvedTheme, toggleTheme } from '../core/theme';
import { openActions, personName, sortedNotes } from '../data/query';
import { recStop } from '../recording/capture';
import { recNow } from '../recording/live';
import { go } from '../router';
import { shortcutsModal } from '../screens/settings';
import { mascot, mountMascots } from '../shell/widgets';
import { closeDrawer } from './drawer';
import { focusBack, syncInert } from './focus';
import { closeModal } from './modal';

/* =====================================================================
   COMMAND PALETTE — Ctrl/⌘ + K
   ===================================================================== */
export const pal = { q: '', idx: 0, items: [], focus: null };
export function paletteItems(q: string) {
  const ql = q.trim().toLowerCase(); const dark = resolvedTheme() === 'dark';
  const notes = sortedNotes().filter(n => !ql || [n.title, n.tags.join(' '), n.attendees.map(personName).join(' '), n.raw].join(' ').toLowerCase().includes(ql)).slice(0, ql ? 6 : 4)
    .map(n => ({ group: 'Ghi chú', icon: n.calendar ? 'calendar' : 'notes', title: n.title, sub: `${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''} · ${n.attendees.length} người`, run: () => go('note/' + n.id) }));
  const tasks = openActions().filter(x => !ql || (x.action.text + ' ' + x.note.title).toLowerCase().includes(ql)).slice(0, ql ? 5 : 3)
    .map(x => ({ group: 'Việc cần làm', icon: 'tasks', title: x.action.text, sub: x.note.title, run: () => { ui.noteTab = 'enhanced'; go('note/' + x.note.id); } }));
  const cmds = ([
    rec.active ? ['stop', 'Dừng ghi âm', '', recStop] : ['mic', 'Ghi âm ngay', '', recNow],
    ['plus', 'Tạo ghi chú mới', 'N', () => go('new')],
    ['tasks', 'Mở Việc cần làm', 'G T', () => go('tasks')],
    ['home', 'Về Trang chủ', 'G H', () => go('home')],
    ['notes', 'Danh sách ghi chú', 'G N', () => go('notes')],
    ['mic', 'Mở Ghi âm', 'G R', () => go('recordings')],
    ['sparkles', 'Cấu hình Model AI', 'G A', () => go('ai')],
    ['template', 'Quản lý mẫu ghi chú', '', () => go('templates')],
    [dark ? 'sun' : 'moon', dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối', '', toggleTheme],
    ['settings', 'Mở Cài đặt', '', () => go('settings')],
    !rec.active && detectCfg().apps ? ['sparkles', 'Chạy thử phát hiện cuộc họp (Zoom, mô phỏng)', '', () => detectSim('Zoom')] : null,
    ['keyboard', 'Xem phím tắt', '?', shortcutsModal],
  ] as any[]).filter(Boolean).filter(c => !ql || c[1].toLowerCase().includes(ql)).map(([ic, title, kbd, run]) => ({ group: 'Lệnh', icon: ic, title, sub: '', kbd, run }));
  return ql ? [...notes, ...tasks, ...cmds] : [...cmds.slice(0, 4), ...notes, ...tasks];
}
export function paletteListHtml() {
  if (!pal.items.length) return `<div class="palette-empty">${mascot('sleep')}<p>Không tìm thấy kết quả cho “${esc(pal.q)}”. Thử tên cuộc họp, tên người hoặc một lệnh như “tạo”.</p></div>`;
  let last = ''; return pal.items.map((it, i) => { const head = it.group !== last ? `<div class="palette-group" role="presentation">${it.group}</div>` : ''; last = it.group;
    return `${head}<button class="palette-item ${i === pal.idx ? 'is-active' : ''}" role="option" id="pal-opt-${i}" aria-selected="${i === pal.idx}" data-action="palette-run" data-index="${i}"><span class="pi-icon" aria-hidden="true">${icon(it.icon, 'icon icon-sm')}</span><span class="od-field od-fill"><strong class="od-truncate">${esc(it.title)}</strong>${it.sub ? `<span class="od-truncate">${esc(it.sub)}</span>` : ''}</span>${it.kbd ? `<span class="keys">${it.kbd.split(' ').map(k => `<span class="kbd">${k}</span>`).join('')}</span>` : ''}</button>`; }).join('');
}
export function renderPaletteList() { const list = $('#palette-list'); if (!list) return; morph(list, paletteListHtml()); mountMascots(list); const inp = $('#palette-input'); if (inp) inp.setAttribute('aria-activedescendant', pal.items.length ? 'pal-opt-' + pal.idx : ''); const act = $('#pal-opt-' + pal.idx); if (act) act.scrollIntoView({ block: 'nearest' }); }
export function openPalette() {
  closeDrawer(); if ($('#modal-root').firstElementChild) closeModal(true);
  pal.focus = document.activeElement; pal.q = ''; pal.idx = 0; pal.items = paletteItems('');
  $('#palette-root').innerHTML = `<div class="scrim palette-scrim" data-action="palette-scrim"><div class="palette" role="dialog" aria-modal="true" aria-label="Tìm nhanh">
    <div class="palette-input">${icon('search')}<label class="sr-only" for="palette-input">Tìm ghi chú, việc hoặc lệnh</label><input id="palette-input" type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" autocomplete="off" placeholder="Tìm ghi chú, việc cần làm, lệnh…"><span class="kbd">Esc</span></div>
    <div class="palette-list" id="palette-list" role="listbox" aria-label="Kết quả"></div>
    <div class="palette-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> chọn</span><span><span class="kbd">Enter</span> mở</span><span><span class="kbd">Esc</span> đóng</span></div>
  </div></div>`;
  document.body.style.overflow = 'hidden'; syncInert(); renderPaletteList(); $('#palette-input').focus();
}
export function closePalette() { const root = $('#palette-root'); if (!root.firstElementChild) return; root.innerHTML = ''; document.body.style.overflow = ''; syncInert(); const back = pal.focus; pal.focus = null; focusBack(back); }
export function runPalette(i: number) { const it = pal.items[i]; if (!it) return; closePalette(); it.run(); }
