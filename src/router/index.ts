import { pickTab } from '../core/pane';
import { $ } from '../core/dom';
import { APP_NAME, t } from '../i18n';
import { morph } from '../core/morph';
import { scrollPos, scrollSet } from '../core/scroll';
import { rec, state, ui } from '../core/state';
import { noteById } from '../data/query';
import { save } from '../data/save';
import { detectCheck, renderDetect } from '../detect';
import { meterSync, recStart } from '../recording/capture';
import { enterReading, stageBefore, syncStage } from '../recording/live-stage';
import { renderAI } from '../screens/ai';
import { firstRunStep } from '../screens/first-run';
import { flushQueuedAsk, renderAsk } from '../screens/ask';
import { markOdd } from '../screens/quote';
import { createNote, fillAudio, focusTLine, markFound, renderEditor, revealFound, saveSources } from '../screens/editor';
import { drawStrip, isMeeting } from '../screens/note-strip';
import { afterDraw } from '../screens/strip-motion';
import { noteHit, searchQuery, transcriptHit } from '../data/search';
import { fillMedia, fillMediaUsage } from '../media/view';
import { renderHome } from '../screens/home';
import { drawDay } from '../screens/home-day';
import { syncSend } from '../export/share-dialog';
import { renderNotes } from '../screens/notes';
import { personTitle, renderPerson } from '../screens/person';
import { renderTrashed, showTrashChip } from '../screens/trash';
import { trashedById } from '../data/trash';
import { renderOnboarding } from '../screens/onboarding';
import { micTestStop, testOn } from '../recording/sound-test';
import { fillPermPanel, fillStorage, refreshPermUI, renderSettings } from '../screens/settings';
import { settingsNavJumped, syncSettingsNav } from '../screens/settings-nav';
import { renderTasks } from '../screens/tasks';
import { renderBottomNav, renderRecbar, renderSidebar } from '../shell';
import { mountMascots } from '../shell/widgets';
import { ensureLine, measureWindow, scrollToLine } from '../transcript/window';

/* ---------- ROUTER ---------- */
export function route() { const h = location.hash.replace(/^#\/?/, '') || 'home'; const [name, ...rest] = h.split('#')[0].split('/'); return { name, arg: rest.join('/') }; }
export function go(path: string) { location.hash = '#/' + path; }
/** Người dùng bấm mở ghi chú từ ngoài cửa sổ chính (cửa sổ nổi, thông báo macOS). Đang ở đúng ghi chú đó thì địa chỉ không đổi, không có
    hashchange nào, nên tự vẽ lại để tab được chọn hiện ra (#390) */
export function openNote(id: string, tab?: 'enhanced') {
  if (tab) { pickTab(tab); ui.tabNote = id; }
  const was = location.hash; go('note/' + id); if (location.hash === was) render();
}
/** Trang Cài đặt chính (không phải trang con #/settings/ai): chỗ vẽ lại khi trạng thái nền đổi (updater, tự phát hiện, quyền)
    chỉ vẽ ở trang này, để không đè ô đang gõ trên form nhà cung cấp (#189) */
export function settingsHome() { const r = route(); return r.name === 'settings' && !r.arg; }
/** Trang con Model AI › nhà cung cấp (#189): địa chỉ #/settings/ai */
export function aiPage() { const r = route(); return r.name === 'settings' && r.arg.split('?')[0] === 'ai'; }
/* #189: ba màn cũ không còn ở thanh bên. Địa chỉ cũ (link ngoài, tài liệu, phím G R / G A, menu cũ) chuyển sang chỗ mới,
   thay địa chỉ tại chỗ (replaceState) để nút Back không quay về địa chỉ cũ rồi bị đẩy tiếp. */
const REDIRECTS: Record<string, string> = { ai: 'settings#ai', templates: 'settings#templates', recordings: 'notes' };
/* Neo cũ của Cài đặt (trước #189) trỏ vào mục đã gộp */
const SETTINGS_ALIASES: Record<string, string> = { account: 'general', appearance: 'general', transcript: 'ai', notes: 'templates', calendar: 'detect' };
function redirectOld() {
  const r = route(); let to = REDIRECTS[r.name];
  if (!to && r.name === 'settings' && !r.arg) { const a = location.hash.split('#')[2]; if (a && SETTINGS_ALIASES[a]) to = 'settings#' + SETTINGS_ALIASES[a]; }
  if (!to) return;
  // Ghi âm thành bộ lọc "Có ghi âm" của màn Ghi chú: bỏ thư mục, nhãn, từ khoá đang lọc như nút go-raw, kẻo ra danh sách rỗng
  if (r.name === 'recordings') { ui.notesFilter = 'audio'; ui.notesFolder = 'all'; ui.notesTag = ''; ui.searchQuery = ''; }
  history.replaceState(history.state, '', '#/' + to);
}
/* Màn đang hiện trong #view (tên + tham số, bỏ ?query). Vẽ lại cùng màn thì so khác DOM; đổi màn thì thay hẳn nội dung. */
let shown = '';
export function render() {
  if (!state.settings.onboarded) { shown = ''; renderOnboarding(); return; }
  $('#onboard-root').innerHTML = ''; $('#app').classList.remove('hidden'); $('#bottom-nav').classList.remove('hidden');
  redirectOld();
  const r = route(); const view = $('#view');
  const focusWas = focusKey(document.activeElement);
  if (ui.current) ui.scroll[ui.current] = scrollPos();
  stageBefore(); renderSidebar();
  renderBottomNav(); renderRecbar(); detectCheck(); renderDetect();
  const screens = { home: renderHome, ask: renderAsk, notes: renderNotes, note: renderEditor, trash: renderTrashed, new: createNote, tasks: renderTasks, person: renderPerson, settings: arg => (arg.split('?')[0] === 'ai' ? renderAI() : renderSettings()) };
  const fn = screens[r.name] || renderHome;
  syncFind(r);
  const html = fn(r.arg);
  if (html === undefined) return; // chuyển hướng
  const key = (screens[r.name] ? r.name : 'home') + '/' + r.arg.split('?')[0];
  const entered = key !== shown; const moved = ui.current !== location.hash;
  const instant = ui.enterInstant; ui.enterInstant = false;
  // Đổi màn: thay nội dung, .screen tự mờ dần vào (screen-in). Cùng màn: chỉ cập nhật chỗ khác, giữ node, cuộn và chuyển động.
  if (entered) view.innerHTML = html; else morph(view, html, { animate: true });
  // Vào màn vì bấm thư mục ở thanh bên (T115): danh sách coi như đã vào xong, dòng hiện đủ ngay thay vì so le (.stagger.is-settled, motion.css);
  // màn vẫn mờ dần vào như mọi lần đổi màn
  if (entered && instant) view.querySelectorAll('.stagger').forEach(el => el.classList.add('is-settled'));
  shown = key; ui.current = location.hash;
  if (entered) scrollSet(ui.scroll[location.hash] || 0);
  afterRender(r, { entered, moved });
  restoreFocus(focusWas); meterSync();
  syncSend();
  document.title = docTitle(r);
}
window.addEventListener('hashchange', render);

/** Tiêu đề cửa sổ theo màn đang xem (#68): "<tên ghi chú hoặc tên màn> · Tawny", để Mission Control, menu Window và trình
    đọc màn hình phân biệt được các màn. Màn lạ rơi về Trang chủ như render(). */
export function docTitle(r: { name: string; arg: string }) {
  const names = { home: 'shell.nav.home', ask: 'ask.screenTitle', notes: 'shell.nav.notes', tasks: 'shell.nav.tasks', settings: 'shell.nav.settings' } as const;
  const id = r.arg.split('?')[0]; const n = r.name === 'note' ? noteById(id) : r.name === 'trash' ? trashedById(id) : null;
  const ai = r.name === 'settings' && r.arg.split('?')[0] === 'ai';
  const screen = n ? (n.title || t('editor.titlePlaceholder')) : ai ? t('common.aiModels') : r.name === 'person' ? personTitle(r.arg) : t(names[r.name] || names.home);
  return `${screen} · ${APP_NAME}`;
}
/* Từ khoá tìm khi mở ghi chú từ kết quả tìm (#74, #/note/<id>?q=…): ui.tFind = { id, sq, line, tab }. Lời thoại tô đậm mọi chỗ
   khớp (screens/editor.ts tLine) tới khi rời ghi chú đó; line là dòng khớp đầu tiên (-1 nếu chỉ khớp tiêu đề, ghi chú…).
   tab: kết quả nằm ở Ghi chú của tôi hay ở biên bản thì mở đúng tab đó (#395), kể cả khi lời thoại cũng có từ này. */
function syncFind(r) {
  if (r.name !== 'note') { ui.tFind = null; return; }
  const [id, qs] = r.arg.split('?'); const m = qs && /(?:^|&)q=([^&]*)/.exec(qs);
  if (!m) { if (ui.tFind && ui.tFind.id !== id) ui.tFind = null; return; }
  let q = ''; try { q = decodeURIComponent(m[1]); } catch { q = ''; }
  const sq = searchQuery(q); const n = noteById(id); const field = n && sq ? noteHit(n, sq)?.field : undefined;
  const tab = field === 'notes' ? 'mine' : field === 'summary' ? 'enhanced' : ''; const line = n && sq && !tab ? transcriptHit(n, sq) : -1;
  ui.tFind = sq ? { id, sq, line, tab } : null;
  // tabNote: màn ghi chú không tự chọn lại tab khi mở (renderMeeting)
  if (tab) { pickTab(tab); ui.tabNote = id; }
  // Tìm chỉ xét biên bản đang dùng; lần trước có thể đang xem bản cũ
  if (tab === 'enhanced') ui.viewVer = { ...(ui.viewVer || {}), [id]: null };
  // Khung bên phải phải là lời thoại (không phải hỏi đáp); khổ hẹp một cột thì hiện khung lời thoại
  if (line >= 0) { ui.chatOpen = false; if (n!.enhanced) pickTab('enhanced'); pickTab('side'); ui.tabNote = id; }
}

/* Giữ focus qua mỗi lần vẽ lại màn: control đang focus được nhận lại bằng id hoặc bộ data-attribute của nó.
   Không tìm thấy thì focus vào vùng nội dung, để phím Tab tiếp theo bắt đầu từ đầu màn chứ không nhảy về thanh bên. */
const FOCUS_ATTRS = ['data-action', 'data-value', 'data-note', 'data-tag', 'data-index', 'data-dir', 'data-id', 'data-t', 'data-key', 'data-enh', 'data-folder', 'data-slot', 'data-field', 'href', 'name'];
export function focusKey(el) {
  if (!el || el === document.body || !el.closest('#view, #sidebar, #bottom-nav')) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  const attrs = FOCUS_ATTRS.filter(a => el.hasAttribute(a));
  if (!attrs.length) return null;
  return el.tagName.toLowerCase() + attrs.map(a => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join('');
}
export function restoreFocus(key) {
  const ae = document.activeElement;
  if (ae && ae !== document.body && ae.isConnected && !ae.closest('.is-row-leaving')) return; // một chỗ khác đã đặt focus có chủ đích
  let el: HTMLElement | null = null;
  if (key) { try { el = Array.from(document.querySelectorAll<HTMLElement>(key)).find(x => !x.closest('.is-row-leaving')) || null; } catch (e) { el = null; } }
  if (el && el.getClientRects().length) { el.focus({ preventScroll: true }); return; }
  const view = $('#view'); if (view) view.focus({ preventScroll: true });
}

/** top: ghi chú cuộc họp (#351) mở lời thoại ở đầu; hỏi đáp luôn ở cuối */
function pinPanes(top = false) {
  measureWindow();
  for (const el of [top ? null : $('#transcript-body'), $('#chat-log')]) if (el && !el._pinned) { el._pinned = true; el.scrollTop = el.scrollHeight; }
}
/* Chạy sau mỗi lần vẽ, kể cả khi chỉ so khác DOM: mọi bước ở đây không làm lại việc đã xong trên node còn giữ.
   entered: vừa đổi màn. moved: địa chỉ vừa đổi (kể cả neo #/settings#mục). */
export function afterRender(r, { entered = true, moved = true } = {}) {
  mountMascots($('#view')); markFound();
  if (r.name === 'note') {
    const [id, qs] = r.arg.split('?'); markOdd(noteById(id));
    if (qs && /rec=1/.test(qs) && !rec.active) { history.replaceState(null, '', '#/note/' + id); const fromCard = !!rec.fromCard; rec.fromCard = false; rec.opening = true; setTimeout(() => { rec.opening = false; recStart(id, { fromCard }); }, 250); return; }
    // Nút bước 2 của thẻ Bắt đầu mở ghi chú kèm ?sum=1: đưa focus vào Tóm tắt cuộc họp
    if (qs && /sum=1/.test(qs)) { history.replaceState(null, '', '#/note/' + id); ui.current = location.hash; const b = $('[data-action="enhance"]'); if (b) b.focus(); }
    const n = noteById(id);
    if (n && n.fresh) { delete n.fresh; save(); const t = $('#note-title-input'); if (t) { t.focus(); t.select(); } }
    // Lời thoại và hỏi đáp mở ở cuối, một lần cho mỗi khung mới; khung còn giữ thì giữ chỗ người dùng đang đọc.
    // Lời thoại dài: đo chiều cao dòng trước để khoảng trống thay phần chưa render đúng cỡ (transcript/window.ts)
    pinPanes(isMeeting(n)); syncStage(); drawStrip(); afterDraw(); saveSources(n);
    // Mở từ kết quả tìm (?q=, #74): bỏ ?q khỏi địa chỉ, đưa dòng lời thoại khớp đầu tiên vào khung, cuộn tới, focus và nháy
    if (qs && /(?:^|&)q=/.test(qs)) {
      history.replaceState(null, '', '#/note/' + id); ui.current = location.hash;
      // Đang ghi ghi chú này: các câu trước luôn bám cuối, câu lớn thì ẩn dòng. Mở đọc lại để câu khớp đứng yên trong khung (#329)
      const f = ui.tFind; if (f && f.id === id && f.line >= 0) enterReading(0);
      const line = n && f && f.id === id && f.line >= 0 ? ensureLine(n, f.line).line : null;
      if (line) { scrollToLine(line); focusTLine(line, false); line.classList.add('is-flash'); setTimeout(() => line.classList.remove('is-flash'), 2200); }
      if (f && f.id === id && f.tab) revealFound(f);
    }
    fillAudio();
    void fillMedia();
  }
  // Đọc ghi chú trong thùng rác (#316)
  if (r.name === 'trash') { pinPanes(); fillAudio(); void fillMedia(); }
  drawDay(); // đường chấm của ngày ở Trang chủ (#352); màn khác thì dừng hẹn giờ mỗi phút
  if (r.name === 'notes' && entered) showTrashChip();
  if (r.name === 'tasks' && entered) firstRunStep('tasks');
  // Câu hỏi gõ ở ⌘K (#188): gửi sau khi màn Hỏi vẽ xong, một lần (sendAsk tự vẽ lại màn)
  if (r.name === 'ask') flushQueuedAsk();
  const home = r.name === 'settings' && !r.arg;
  if (home) { refreshPermUI(); fillStorage(); fillPermPanel(); void fillMediaUsage(); syncSettingsNav(); }
  if (!home && testOn()) void micTestStop();
  if (home && (entered || moved) && location.hash.includes('#/settings#')) { const target = location.hash.split('#').pop(); const el = $('#s-' + target); if (el) { const d = el.closest('details'); if (d && !d.open) { d.open = true; ui.advOpen = true; } el.scrollIntoView({ block: 'start' }); settingsNavJumped(target!); } }
}
