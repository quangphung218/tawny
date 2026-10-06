import { $ } from '../core/dom';
import { scrollPos, scrollSet } from '../core/scroll';
import { rec, state, ui } from '../core/state';
import { noteById } from '../data/query';
import { save } from '../data/save';
import { detectCheck, renderDetect } from '../detect';
import { recStart } from '../recording/capture';
import { renderAI } from '../screens/ai';
import { createNote, fillAudio, renderEditor } from '../screens/editor';
import { renderHome } from '../screens/home';
import { renderNotes } from '../screens/notes';
import { renderOnboarding } from '../screens/onboarding';
import { fillListAudio, renderRecordings } from '../screens/recordings';
import { fillPermPanel, fillStorage, micTest, micTestStop, refreshPermUI, renderSettings } from '../screens/settings';
import { renderTasks } from '../screens/tasks';
import { renderTemplates } from '../screens/templates';
import { renderBottomNav, renderRecbar, renderSidebar } from '../shell';
import { mountMascots } from '../shell/widgets';

/* ---------- ROUTER ---------- */
export function route() { const h = location.hash.replace(/^#\/?/, '') || 'home'; const [name, ...rest] = h.split('#')[0].split('/'); return { name, arg: rest.join('/') }; }
export function go(path: string) { location.hash = '#/' + path; }
export function render() {
  if (!state.settings.onboarded) { renderOnboarding(); return; }
  $('#onboard-root').innerHTML = ''; $('#app').classList.remove('hidden'); $('#bottom-nav').classList.remove('hidden');
  const r = route(); const view = $('#view');
  const focusWas = focusKey(document.activeElement);
  if (ui.current) ui.scroll[ui.current] = scrollPos();
  renderSidebar();
  renderBottomNav(); renderRecbar(); detectCheck(); renderDetect();
  const screens = { home: renderHome, notes: renderNotes, note: renderEditor, new: createNote, tasks: renderTasks, recordings: renderRecordings, ai: renderAI, templates: renderTemplates, settings: renderSettings };
  const fn = screens[r.name] || renderHome;
  const html = fn(r.arg);
  if (html === undefined) return; // chuyển hướng
  view.innerHTML = html; ui.current = location.hash;
  scrollSet(ui.scroll[location.hash] || 0);
  afterRender(r);
  restoreFocus(focusWas);
}
window.addEventListener('hashchange', render);
/* Giữ focus qua mỗi lần vẽ lại màn: control đang focus được nhận lại bằng id hoặc bộ data-attribute của nó.
   Không tìm thấy thì focus vào vùng nội dung, để phím Tab tiếp theo bắt đầu từ đầu màn chứ không nhảy về thanh bên. */
const FOCUS_ATTRS = ['data-action', 'data-value', 'data-note', 'data-tag', 'data-index', 'data-dir', 'data-id', 'data-t', 'data-key', 'data-folder', 'data-slot', 'data-field', 'href', 'name'];
function focusKey(el) {
  if (!el || el === document.body || !el.closest('#view, #sidebar, #bottom-nav')) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  const attrs = FOCUS_ATTRS.filter(a => el.hasAttribute(a));
  if (!attrs.length) return null;
  return el.tagName.toLowerCase() + attrs.map(a => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join('');
}
export function restoreFocus(key) {
  const ae = document.activeElement;
  if (ae && ae !== document.body && ae.isConnected) return; // một chỗ khác đã đặt focus có chủ đích
  let el = null;
  if (key) { try { el = document.querySelector(key); } catch (e) { el = null; } }
  if (el && el.getClientRects().length) { el.focus({ preventScroll: true }); return; }
  const view = $('#view'); if (view) view.focus({ preventScroll: true });
}

export function afterRender(r) {
  mountMascots($('#view'));
  if (r.name === 'note') {
    const [id, qs] = r.arg.split('?');
    if (qs && /rec=1/.test(qs) && !rec.active) { history.replaceState(null, '', '#/note/' + id); const fromCard = !!rec.fromCard; rec.fromCard = false; setTimeout(() => recStart(id, { fromCard }), 250); return; }
    const n = noteById(id);
    if (n && n.fresh) { delete n.fresh; save(); const t = $('#note-title-input'); if (t) { t.focus(); t.select(); } }
    const body = $('#transcript-body'); if (body) body.scrollTop = body.scrollHeight; fillAudio();
    const log = $('#chat-log'); if (log) log.scrollTop = log.scrollHeight;
  }
  if (r.name === 'recordings') fillListAudio();
  if (r.name === 'settings') { refreshPermUI(); fillStorage(); fillPermPanel(); }
  if (r.name !== 'settings' && micTest.stream) micTestStop();
  if (r.name === 'settings' && location.hash.includes('#/settings#')) { const target = location.hash.split('#').pop(); const el = $('#s-' + target); if (el) { const d = el.closest('details'); if (d && !d.open) { d.open = true; ui.advOpen = true; } el.scrollIntoView({ block: 'start' }); } }
}
