import { provList, provOf, removeKey, useFor } from '../ai/providers';
import { enhance, enhancePair, enhanceReal } from '../ai/summary';
import { openCompare, useVersion, versionsOf } from '../ai/versions';
import { aiCfg, DEFAULT_PROMPT, LLM_PROVIDERS, STT_PROVIDERS } from '../config/ai';
import { detectCfg } from '../config/detect';
import { isDesktop } from '../config/platform';
import { privCfg } from '../config/privacy';
import { DEFAULT_CONSENT, recCfg } from '../config/recording';
import { $, $$, esc, icon } from '../core/dom';
import { copyRich, copyText, download, slug } from '../core/files';
import { rec, replaceState, state, ui } from '../core/state';
import { toggleTheme } from '../core/theme';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { moveNote } from '../data/folders';
import { folderOf, noteById, sortedNotes, templateOf, uid, whoName } from '../data/query';
import { dropDraft, save } from '../data/save';
import { migrate } from '../data/migrate';
import { backupName, makeBackup } from '../data/backup';
import { blank, clearStoreIssue, fresh, STORE_KEY } from '../data/store';
import { applySavedShortcut, resetShortcut, startShortcutCapture, stopShortcutCapture } from '../desktop/shortcut';
import { closeDetect, det, detectDismissed, detectRec, detectSim, dismissDetect, muteDetect } from '../detect';
import { closeDrawer, openDrawer } from '../overlays/drawer';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { closePalette, openPalette, runPalette } from '../overlays/palette';
import { bridge } from '../platform/bridge';
import { deleteKey } from '../platform/secrets';
import { proc, procEnd } from '../processing';
import { clearPending, PENDING_KEY, recStart, recStop, recTogglePause, startCapture } from '../recording/capture';
import { browserGuide, getMic, micErrKind, perm, stopStream } from '../recording/devices';
import { audioURLs, downloadAudio, dropAudio } from '../recording/files';
import { addMark, recNow } from '../recording/live';
import { pre, preStop } from '../recording/precheck';
import { recoverSave, recovery } from '../recording/recovery';
import { reviewModal, reviewSave } from '../recording/review';
import { go, render, route } from '../router';
import { aiKeyVisible, aiTest } from '../screens/ai';
import { clearableSample, clearSample, clearSampleFolders, dropSampleAudio, restoreFolders, restoreSample, staleSampleFolders } from '../screens/first-run';
import { acceptNoteFolderSuggest, dismissNoteFolderSuggest } from '../screens/folder-suggest';
import { folderMenu, menuNewFolder, removeFolder, startFolderEdit } from '../screens/folders';
import {
  exportMenu, focusTLine, tScrollBehavior, noteMenu, redoModal, redoPicked, redoRefresh, sendChat, templatePicker, transcriptSrt, transcriptTxt,
} from '../screens/editor';
import { noteMarkdown, slackText, summaryHtml, summaryMarkdown } from '../export';
import { NOTES_PAGE } from '../screens/notes';
import { ob, renderOnboarding } from '../screens/onboarding';
import { announce } from '../core/announce';
import { askPersist, fillPermPanel, micTestToggle, policyText, refreshPermUI, shortcutsModal } from '../screens/settings';
import { pickTag, removeNoteTag, startTagEdit } from '../screens/tags';
import { focusTplCard, templateForm, validateTemplateForm } from '../screens/templates';
import { pickAudioFile } from '../transcript/import';
import { pickBackupFile } from '../screens/restore';
import { installPack, pickChoice } from '../transcript/pack';
import { whisperTranscribe } from '../transcript/whisper';
import { ensureLine, lineAt } from '../transcript/window';

/* =====================================================================
   EVENTS — một bộ lắng nghe click duy nhất, phân nhánh theo data-action
   ===================================================================== */
/* Sau khi ẩn thẻ Bắt đầu hay xoá dữ liệu mẫu, nút vừa bấm đã mất: focus về Ghi âm ngay trong hero */
/** Xoá ghi chú, lời thoại, file ghi âm và cài đặt trên máy rồi về trạng thái người mới (không nạp dữ liệu mẫu).
    Bản desktop (#93): tiến trình chính xoá thêm kho lưu khỏi đĩa (localStorage.removeItem để lại bản cũ trong file LevelDB);
    Promise trả false khi tiến trình chính chưa xoá được trên đĩa (người gọi báo lỗi thay vì báo đã xoá). */
export function wipeAll(): Promise<boolean> {
  if (rec.active) recStop({ silentReview: true, discard: true });
  // Trước replaceState: deleteKey cần hồ sơ cũ, Keychain (bản desktop) vẫn giữ key sau khi state mới thay vào
  const profiles = aiCfg().profiles;
  [...STT_PROVIDERS, ...LLM_PROVIDERS].forEach(p => deleteKey(profiles, p.id));
  const cleared = AudioDB.clear().catch(() => {});
  Object.keys(audioURLs).forEach(k => { URL.revokeObjectURL(audioURLs[k]); delete audioURLs[k]; });
  localStorage.removeItem(STORE_KEY); localStorage.removeItem(PENDING_KEY); dropDraft();
  clearStoreIssue(); replaceState(migrate(blank())); save(); go('home'); render();
  // Phím tắt đang đăng ký ở tiến trình chính theo cấu hình cũ: áp lại theo cấu hình mới (#82)
  void applySavedShortcut();
  const wipe = bridge()?.wipe;
  if (!wipe) return Promise.resolve(true);
  // clearStorageData đóng mọi kết nối IndexedDB của trang: bỏ handle AudioDB trước và sau, để ghi âm, nhập file
  // trong cùng phiên mở kết nối mới. Ghi lại trạng thái trống sau khi xoá trên đĩa: kho rỗng thì lần mở sau load() nạp dữ liệu mẫu
  return cleared.then(() => { AudioDB.forget(); return wipe(); })
    .then(ok => ok !== false, () => false)
    .then(ok => { AudioDB.forget(); save(); return ok; });
}
/* Bản desktop lưu file trong app, không có "trình duyệt" để nhắc tới */
export function deleteAudioText(title: string) { return `File ghi âm của “${esc(title)}” sẽ bị xoá khỏi ${isDesktop() ? 'máy này' : 'trình duyệt'}. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.`; }
export function clearAudioAllText() { return `Toàn bộ file ghi âm ${isDesktop() ? 'trên máy này' : 'trong trình duyệt'} sẽ bị xoá. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.`; }
function focusHeroRec() { const b = $('.hero [data-action="new-rec"]'); if (b) b.focus(); }
export function onClick(e) {
  const btn = e.target.closest('[data-action]'); if (!btn) return;
  if (btn.matches('input[type="checkbox"], input[type="radio"], select')) return; // xử lý ở change
  if (btn.dataset.action === 'ob-finish' && !ob.agree) { e.preventDefault(); ob.agreeError = true; const f = $('#ob-agree-field'); if (f) f.classList.add('has-error'); const c = $('#ob-agree'); if (c) c.focus(); return; }
  if (btn.getAttribute('aria-disabled') === 'true') { e.preventDefault(); return; }
  const a = btn.dataset.action; const noteId = btn.dataset.note; const n = noteId ? noteById(noteId) : null;
  switch (a) {
    case 'open-drawer': openDrawer(); break;
    case 'shortcut-record': startShortcutCapture(); break;
    case 'shortcut-cancel': stopShortcutCapture(); break;
    case 'shortcut-reset': if (btn.getAttribute('aria-disabled') !== 'true') void resetShortcut(); break;
    case 'detect-rec': detectRec(); break;
    case 'detect-dismiss': dismissDetect(); break;
    case 'detect-undismiss': detectDismissed().ids = []; det.seen.clear(); save(); render(); toast('Sẽ nhắc lại các cuộc họp đã bỏ qua hôm nay.', 'info', 2500); break;
    case 'detect-mute': muteDetect(); break;
    case 'detect-unmute': detectCfg().muted = []; save(); render(); toast('Sẽ hỏi lại với mọi app họp.', 'info', 1800); break;
    case 'detect-sim': { const sel = $('#detect-app'); detectSim(sel ? sel.value : 'Zoom'); break; }
    case 'detect-open': { const id = det.card && det.card.noteId; closeDetect(); if (id) go('note/' + id); break; }
    case 'proc-cancel': if (proc.ctrl) proc.ctrl.abort(); procEnd(); break;
    case 'open-review': reviewModal(n); break;
    case 'open-palette': openPalette(); break;
    case 'new-rec': recNow(); break;
    case 'ver-step': { const vs = versionsOf(n); const cur = (ui.viewVer || {})[n.id] || n.vActive; let i = vs.findIndex(v => v.id === cur) + (+btn.dataset.dir); i = Math.max(0, Math.min(vs.length - 1, i)); ui.viewVer = { ...(ui.viewVer || {}), [n.id]: vs[i].id === n.vActive ? null : vs[i].id }; render(); const b = $(`[data-action="ver-step"][data-dir="${btn.dataset.dir}"]`); if (b && b.getAttribute('aria-disabled') !== 'true') b.focus(); break; }
    case 'ver-use': useVersion(n, btn.dataset.id); save(); render(); toast('Đã đặt bản này làm bản chính. Việc cần làm cập nhật theo bản này.', 'success', 3500); break;
    case 'ver-compare': openCompare(n); break;
    case 'ver-redo': redoModal(n); break;
    case 'redo-pick': { const on = btn.classList.contains('is-selected'); if (!on && redoPicked().length >= 2) { toast('Tối đa 2 model một lần. Bỏ chọn một model trước.', 'info', 2500); break; } btn.classList.toggle('is-selected', !on); btn.setAttribute('aria-pressed', String(!on)); redoRefresh(); break; }
    case 'redo-go': { const picked = redoPicked(); if (!picked.length) break; closeModal(true); if (picked.length === 2) enhancePair(n, picked.map(p => useFor(p.provider, p.model))); else enhanceReal(n, useFor(picked[0].provider, picked[0].model)); break; }
    case 'cmp-use': useVersion(n, btn.dataset.id); save(); closeModal(true); render(); toast('Đã đặt bản này làm bản chính. Việc cần làm cập nhật theo bản này.', 'success', 3500); break;
    case 'ver-redo-run': closeModal(true); enhanceReal(n, useFor(btn.dataset.provider, btn.dataset.model)); break;
    case 'whisper-run': closeModal(true); whisperTranscribe(noteId); break;
    case 'choice': pickChoice(btn.dataset.value); break;
    case 'policy-copy': copyText(policyText(), 'Đã sao chép chính sách quyền riêng tư.'); break;
    case 'policy-download': download('cu-not-chinh-sach-quyen-rieng-tu.txt', policyText(), 'text/plain'); toast('Đang tải chính sách.'); break;
    case 'persist-ask': askPersist(false); break;
    case 'pack-install': { btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true'); installPack().then(ok => { toast(ok ? 'Đã tải gói nhận dạng. Lời thoại sẽ chạy trên máy.' : 'Chưa tải được gói nhận dạng.', ok ? 'success' : 'error', 3500); fillPermPanel(); btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); }); break; }
    case 'perm-continue': closeModal(true); recStart(noteId, { confirmed: true, explained: true }); break;
    case 'perm-ask': (async () => { try { stopStream(await getMic()); perm.state = 'granted'; toast('Đã cho phép micro.'); } catch (err) { toast(micErrKind(err) === 'nomic' ? 'Không tìm thấy micro nào.' : 'Micro chưa được cho phép. ' + browserGuide(), 'error', 6000); } refreshPermUI(); })(); break;
    case 'perm-refresh': refreshPermUI(); toast('Đã kiểm tra lại.', 'info', 1500); break;
    case 'pc-start': { const c = recCfg(); if (c.consentAsk) { const cb = $('#pc-consent'); if (cb && !cb.checked) { $('#pc-consent-field').classList.add('has-error'); cb.focus(); return; } } const skip = $('#pc-skip'); if (skip && skip.checked) c.precheck = false; const srcIn = $('input[name="pc-source"]:checked'); c.source = srcIn ? srcIn.value : 'mic'; c.lastOk = { micId: c.micId, source: c.source, at: Date.now() }; rec.remind = false; save(); const pn = noteById(pre.noteId); const stream = pre.stream; preStop(true); closeModal(true); if (pn && stream) startCapture(pn, stream); break; }
    case 'consent-copy': copyText(recCfg().consentText, 'Đã sao chép câu thông báo. Dán vào khung chat cuộc họp nhé.'); break;
    case 'consent-save': { const t = $('#consent-text'); recCfg().consentText = (t && t.value.trim()) || DEFAULT_CONSENT; save(); toast('Đã lưu câu thông báo.'); break; }
    case 'consent-reset': { const t = $('#consent-text'); if (t) t.value = DEFAULT_CONSENT; recCfg().consentText = DEFAULT_CONSENT; save(); toast('Đã dùng lại câu gốc.', 'info', 1800); break; }
    case 'vocab-save': { const t = $('#vocab-text'); recCfg().vocab = t ? t.value.split('\n').map(x => x.trim()).filter(Boolean).join('\n') : ''; save(); render(); toast('Đã lưu từ điển riêng.'); break; }
    case 'rec-mark': addMark(); break;
    case 'review-save': reviewSave(n, btn.dataset.then); break;
    case 'recover-save': recoverSave(); break;
    case 'recover-drop': confirmModal({ title: 'Bỏ bản ghi dang dở?', text: 'Phần đã ghi sẽ bị xoá và không lấy lại được.', okLabel: 'Bỏ bản ghi', danger: true, onOk() { clearPending(); recovery.blob = null; toast('Đã bỏ bản ghi dang dở.', 'info'); } }); break;
    case 'import-audio': closeModal(true); pickAudioFile(noteId); break;
    case 'rec-sample': closeModal(true); recStart(noteId, { sample: true, confirmed: true }); break;
    case 'rec-retry': closeModal(true); recStart(noteId, { confirmed: true }); break;
    case 'seek': { const au = $('#note-audio'); if (au) { au.currentTime = +btn.dataset.t; au.play().catch(() => {}); } break; }
    case 'seek-line': {
      const t = +btn.dataset.t;
      if (ui.chatOpen) { ui.chatOpen = false; ui.editorPane = 'side'; render(); }
      else if (ui.editorPane !== 'side') { ui.editorPane = 'side'; const g = $('.editor-grid'); if (g) g.dataset.pane = 'side'; $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === 'side')); }
      const tryPlay = k => { const au = $('#note-audio'); if (!au) return; if (au.src && au.readyState >= 1) { au.currentTime = t; au.play().catch(() => {}); } else if (k < 50) setTimeout(() => tryPlay(k + 1), 100); };
      tryPlay(0);
      // Mốc sớm hơn dòng đầu tiên (model làm tròn hoặc ghi lệch) thì lấy dòng đầu tiên (TT-14)
      // Lời thoại dài chỉ render một cửa sổ dòng: tìm dòng theo mốc trên dữ liệu rồi đưa vào cửa sổ (transcript/window.ts)
      const list = $('#transcript-list'); const tn = list && noteById(list.dataset.note);
      const line = tn ? ensureLine(tn, lineAt(tn, t)).line : null;
      if (line) { line.scrollIntoView({ block: 'center', behavior: tScrollBehavior() }); focusTLine(line, false); if (!$('#note-audio')) { line.classList.add('is-flash'); setTimeout(() => line.classList.remove('is-flash'), 2200); } }
      break; }
    case 'download-audio': closeModal(true); downloadAudio(n); break;
    case 'export-txt': download(slug(n.title) + '-loi-thoai.txt', transcriptTxt(n), 'text/plain'); toast('Đang tải lời thoại.'); break;
    case 'export-srt': download(slug(n.title) + '.srt', transcriptSrt(n), 'text/plain'); toast('Đang tải phụ đề.'); break;
    case 'delete-audio': confirmModal({ title: 'Xoá file ghi âm?', text: deleteAudioText(n.title), okLabel: 'Xoá file', danger: true, onOk() { dropAudio(n); save(); render(); toast('Đã xoá file ghi âm.', 'info'); } }); break;
    case 'clear-audio-all': confirmModal({ title: 'Xoá mọi file ghi âm?', text: clearAudioAllText(), okLabel: 'Xoá hết', danger: true, onOk() { state.notes.forEach(dropAudio); AudioDB.clear().catch(() => {}); save(); render(); toast('Đã xoá mọi file ghi âm.', 'info'); } }); break;
    case 'ai-provider': { const slot = btn.dataset.slot; const pid = btn.dataset.value; const pv = provList(slot).find(x => x.id === pid); const pick = () => { ui.aiDraft = { ...(ui.aiDraft || {}), [slot]: pid === provOf(slot).id ? null : pid }; render(); const f = $(`[data-action="ai-provider"][data-slot="${slot}"][data-value="${pid}"]`); if (f) f.focus(); };
      if (privCfg().localOnly && pv.flow === 'cloud') { confirmModal({ title: 'Tắt chế độ Chỉ trên máy?', text: `${esc(pv.name)} gửi lời thoại và ghi chú tới máy chủ của họ. Muốn cấu hình thì cần tắt Chỉ trên máy.`, okLabel: 'Tắt và chọn', onOk() { privCfg().localOnly = false; save(); pick(); } }); break; }
      pick(); break; }
    case 'ai-draft-cancel': ui.aiDraft = { ...(ui.aiDraft || {}), [btn.dataset.slot]: null }; render(); break;
    case 'ai-key-toggle': { const slot = btn.dataset.slot; aiKeyVisible[slot] = !aiKeyVisible[slot]; const inp = $(`#ai-${slot}-key`); if (inp) { inp.type = aiKeyVisible[slot] ? 'text' : 'password'; btn.setAttribute('aria-label', aiKeyVisible[slot] ? 'Ẩn key' : 'Hiện key'); btn.innerHTML = icon(aiKeyVisible[slot] ? 'x' : 'search', 'icon icon-sm'); } break; }
    case 'ai-key-remove': { const slot = btn.dataset.slot; const pv = provList(slot).find(x => x.id === btn.dataset.provider); if (!pv) break; const using = provOf(slot).id === pv.id;
      confirmModal({ title: `Xoá key của ${esc(pv.name)}?`, text: `Key sẽ bị xoá khỏi máy này, cùng trạng thái kết nối và model đã chọn của ${esc(pv.name)}.${using ? ` Cú Nốt đang dùng ${esc(pv.name)}: muốn dùng tiếp thì dán key mới, bấm Kết nối rồi chọn model.` : ''}`, okLabel: 'Xoá key', danger: true, onOk() { removeKey(pv.id); save(); render(); toast(`Đã xoá key của ${esc(pv.name)}.`, 'info'); const k = $(`#ai-${slot}-key`); if (k) k.focus(); } }); break; }
    case 'ai-prompt-reset': { const t = $('#ai-llm-prompt'); if (t) t.value = DEFAULT_PROMPT; toast('Đã điền lại câu lệnh gốc. Bấm Lưu để áp dụng.', 'info', 2500); break; }
    case 'ai-test': aiTest(btn); break;
    case 'go-raw': ui.notesFilter = 'raw'; ui.notesFolder = 'all'; ui.searchQuery = ''; if (route().name === 'notes') render(); else go('notes'); break;
    case 'palette-run': runPalette(+btn.dataset.index); break;
    case 'palette-scrim': if (e.target === btn) closePalette(); break;
    case 'toggle-theme': closeDrawer(); toggleTheme(); break;
    case 'tasks-status': ui.tasksStatus = btn.dataset.value; render(); break;
    case 'editor-pane': { ui.editorPane = btn.dataset.value; const g = $('.editor-grid'); if (g) g.dataset.pane = ui.editorPane; $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === ui.editorPane)); break; }
    case 'close-drawer': closeDrawer(); break;
    case 'close-modal': closeModal(); break;
    case 'open-shortcuts': closeDrawer(); shortcutsModal(); break;
    // Từ màn khác sang: người dùng đang nhìn danh sách, nên danh sách hiện đủ ngay thay vì từng dòng so le như lúc đổi màn (T115)
    case 'go-folder': ui.notesFolder = btn.dataset.folder; ui.notesFilter = 'all'; closeDrawer(); if (route().name === 'notes') render(); else { ui.enterInstant = true; go('notes'); } break;
    /* Thư mục người dùng tự quản (data/folders.ts, screens/folders.ts): menu sổ cạnh nút … và ô sửa tại chỗ, không có hộp thoại.
       Nút ở thanh bên có thể nằm trong menu kéo: menu và ô sửa hiện ngay trong menu kéo, không đóng nó. */
    case 'folder-new': if (btn.closest('[role="menu"]')) menuNewFolder(btn); else startFolderEdit(''); break; // trong menu con Chuyển vào thư mục: ô nhập ngay trong menu
    case 'folder-menu': folderMenu(btn); break;
    case 'folder-rename': startFolderEdit(btn.dataset.folder); break;
    case 'folder-delete': removeFolder(btn.dataset.folder); break;
    case 'note-folder-pick': { const fid = btn.dataset.folder || ''; const f = folderOf(fid); moveNote(n, fid); n.folderSuggest = null; save(); render(); toast(f ? `Đã chuyển vào thư mục “${esc(f.name)}”.` : 'Đã bỏ ghi chú khỏi thư mục.', 'success', 2200); break; }
    case 'notes-filter': ui.notesFilter = btn.dataset.value; render(); break;
    case 'notes-folder': ui.notesFolder = btn.dataset.value; render(); break;
    case 'notes-tag': ui.notesTag = ui.notesTag === btn.dataset.value ? '' : btn.dataset.value; render(); break; // bấm lại nhãn đang lọc là bỏ lọc
    case 'notes-more': { // Trang tiếp theo của màn Ghi chú (#72). Hết trang thì nút mất: focus sang dòng đầu vừa thêm
      const before = $$('#view .note-row').length; ui.notesPage = { ...ui.notesPage, n: (ui.notesPage ? ui.notesPage.n : NOTES_PAGE) + NOTES_PAGE }; render();
      const rows = $$('#view .note-row'); if (!$('[data-action="notes-more"]') && rows[before]) rows[before].focus();
      announce(`Đang hiện ${rows.length} ghi chú`); break; }
    case 'notes-clear': ui.searchQuery = ''; ui.notesFilter = 'all'; ui.notesFolder = 'all'; ui.notesTag = ''; render(); break;
    case 'ob-back': ob.step--; renderOnboarding(); break;
    case 'ob-finish': { state.settings.policyAccepted = { at: Date.now(), version: 1 }; state.settings.onboarded = true; state.settings.name = ob.name || 'bạn'; state.settings.language = state.settings.language || 'vi'; state.settings.defaultTemplate = state.settings.defaultTemplate || 'general'; state.settings.firstRun = { dismissed: false, done: {} }; state.settings.calendars = { google: false, outlook: false }; save(); go('home'); render(); toast(`Chào mừng ${esc(state.settings.name)}! Lịch, mẫu ghi chú và ngôn ngữ đổi được trong Cài đặt.`, 'success', 5000); break; }
    case 'first-run-dismiss': {
      const fr = state.settings.firstRun; if (!fr) break;
      fr.dismissed = true; save(); render(); focusHeroRec();
      toast('Đã ẩn hướng dẫn Bắt đầu.', 'info', 4000, () => { fr.dismissed = false; save(); render(); const b = $('[data-action="first-run-dismiss"]'); if (b) b.focus(); });
      break;
    }
    case 'sample-clear': {
      // Ghi chú mẫu đang ghi hoặc đang xử lý không bị xoá nên không đếm
      const list = clearableSample(); const count = list.length; if (!count) break;
      const withAudio = list.filter(x => x.audio).length;
      // Thư mục mẫu không còn ghi chú nào sau khi xoá cũng được bỏ (screens/first-run.ts)
      const stale = staleSampleFolders(new Set(list.map(x => x.id)));
      confirmModal({ title: 'Xoá dữ liệu mẫu?', text: `Cú Nốt sẽ xoá ${count} ghi chú mẫu, kèm bản tóm tắt và việc cần làm của chúng.</p>${withAudio ? `<p>${withAudio} ghi chú mẫu có bản ghi âm của bạn. Bản ghi sẽ bị xoá cùng ghi chú.</p>` : ''}${stale.length ? `<p>Thư mục mẫu không còn ghi chú nào (${stale.map(x => esc(x.folder.name)).join(', ')}) cũng được bỏ.</p>` : ''}<p>Ghi chú và thư mục bạn tự tạo vẫn giữ nguyên. Ngay sau khi xoá, bạn vẫn bấm Hoàn tác được.`, okLabel: 'Xoá dữ liệu mẫu', danger: true, onOk() {
        let removed, folders;
        try { removed = clearSample(); folders = clearSampleFolders(); save(); } catch (e) {
          // Xoá dở thì đưa phần đã bỏ về lại; dải vẫn còn nên focus ở lại nút Xoá dữ liệu mẫu
          if (removed) restoreSample(removed);
          if (folders) restoreFolders(folders);
          render(); toast('Chưa xoá được dữ liệu mẫu. Thử lại sau ít phút.', 'error', 4500);
          const b = $('[data-action="sample-clear"]'); if (b) b.focus();
          return;
        }
        render(); focusHeroRec();
        // File ghi âm chỉ bị xoá khi hết thời gian hoàn tác
        toast(`Đã xoá ${removed.length} ghi chú mẫu.`, 'success', 4000, () => { restoreSample(removed); restoreFolders(folders); save(); render(); const b = $('[data-action="sample-clear"]'); if (b) b.focus(); }, () => dropSampleAudio(removed));
      } });
      // Hộp xoá: focus vào Huỷ (nút đầu của chân hộp) thay vì nút xác nhận
      { const c = $('#modal-root .modal-foot [data-action="close-modal"]'); if (c) c.focus(); }
      break;
    }
    case 'rec-start': recStart(noteId); break;
    case 'rec-toggle-pause': recTogglePause(); break;
    case 'rec-stop': recStop(); break;
    case 'enhance': enhance(noteId); break;
    case 'note-tab': ui.noteTab = btn.dataset.value; render(); break;
    case 'toggle-chat': ui.chatOpen = !ui.chatOpen; if (ui.chatOpen) ui.editorPane = 'side'; render(); if (ui.chatOpen) { const i = $('#chat-input'); if (i) i.focus(); } break;
    case 'chat-suggest': sendChat(noteId, btn.dataset.value); break;
    case 'open-share': exportMenu(noteId, btn); break;
    case 'open-note-menu': noteMenu(noteId, btn); break;
    case 'open-template-picker': templatePicker(noteId); break;
    case 'tpl-insert': { const t = templateOf(btn.dataset.id); const block = t.sections.map(s => s + '\n- ').join('\n\n'); n.raw = n.raw.trim() ? n.raw.replace(/\s+$/, '') + '\n\n' + block : block; n.template = t.id; save(); closeModal(); ui.noteTab = 'mine'; render(); toast(`Đã chèn mẫu “${esc(t.name)}”.`); break; }
    case 'copy-link': copyText(btn.dataset.link, 'Đã sao chép link chia sẻ.'); break;
    case 'copy-transcript': copyText(n.transcript.map(t => `${whoName(n, t[0])}: ${t[1]}`).join('\n'), 'Đã sao chép lời thoại.'); break;
    case 'copy-slack': copyRich(summaryHtml(n), slackText(n), 'Đã sao chép, dán vào Slack là xong.'); break;
    case 'copy-summary-md': copyText(summaryMarkdown(n), 'Đã sao chép bản tóm tắt dạng Markdown.'); break;
    case 'export-summary-md': download(slug(n.title) + '-tom-tat.md', summaryMarkdown(n)); toast('Đang tải bản tóm tắt.'); break;
    case 'export-md': download(slug(n.title) + '.md', noteMarkdown(n)); toast('Đang tải file Markdown.'); break;
    case 'export-all': download('cu-not-tat-ca.md', sortedNotes().map(noteMarkdown).join('\n\n---\n\n')); toast(`Đang tải ${state.notes.length} ghi chú.`); break;
    case 'backup': download(backupName(), makeBackup(), 'application/json'); toast(`Đang tải bản sao lưu ${state.notes.length} ghi chú.`); break;
    case 'restore': pickBackupFile(); break;
    case 'share-send': {
      const key = btn.dataset.key; const err = $('#share-error');
      if (!state.settings.integrations[key]) { err.style.display = 'flex'; err.innerHTML = `${icon('alert', 'icon icon-sm')}<span>Chưa kết nối ${key === 'slack' ? 'Slack' : key === 'notion' ? 'Notion' : 'Email'}. <a href="#/settings#integrations" data-action="close-modal">Vào Cài đặt › Tích hợp</a> để kết nối rồi gửi lại.</span>`; return; }
      err.style.display = 'none'; btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true');
      setTimeout(() => { btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); toast(key === 'email' ? `Đã gửi email cho ${n.attendees.length} người tham dự.` : `Đã gửi ghi chú tới ${key === 'slack' ? 'Slack' : 'Notion'}.`); }, 1100);
      break; }
    case 'duplicate-note': { const c = JSON.parse(JSON.stringify(n)); c.id = uid('n'); c.title = n.title + ' (bản sao)'; c.calendar = false; delete c.chat; delete c.audio; delete c.folderSuggest; state.notes.unshift(c); save(); closeModal(); go('note/' + c.id); toast('Đã nhân bản ghi chú.'); break; }
    case 'clear-transcript': confirmModal({ title: 'Xoá lời thoại?', text: `Toàn bộ ${n.transcript.length} đoạn lời thoại của “${esc(n.title)}” sẽ bị xoá. Ghi chú tay và bản tóm tắt vẫn giữ nguyên.`, okLabel: 'Xoá lời thoại', danger: true, onOk() { n.transcript = []; save(); render(); toast('Đã xoá lời thoại.'); } }); break;
    case 'delete-note': confirmModal({ title: 'Xoá ghi chú?', text: `“${esc(n.title)}” cùng lời thoại, file ghi âm và bản tóm tắt sẽ bị xoá vĩnh viễn. Không thể hoàn tác.`, okLabel: 'Xoá ghi chú', danger: true, onOk() { if (rec.active && rec.noteId === n.id) recStop({ silentReview: true, discard: true }); dropAudio(n); state.notes = state.notes.filter(x => x.id !== n.id); save(); go('notes'); toast('Đã xoá ghi chú.', 'info'); } }); break;
    case 'add-tag': startTagEdit(n.id); break; // chip đổi thành ô nhập tại chỗ (screens/tags.ts)
    case 'tag-pick': pickTag(btn); break; // mục trong menu gợi ý nhãn
    case 'remove-tag': removeNoteTag(n, btn.dataset.tag); break;
    case 'folder-suggest-accept': acceptNoteFolderSuggest(n); break; // dải gợi ý thư mục ở .meta-row (screens/folder-suggest.ts)
    case 'folder-suggest-dismiss': dismissNoteFolderSuggest(n); break;
    case 'add-action': n.enhanced.actions.push({ text: 'Việc mới', owner: 'me', done: false }); if (n.enhanced.times && n.enhanced.times.actions) n.enhanced.times.actions.push(null); save(); render(); setTimeout(() => { const els = $$('[data-enh="actions"]'); const last = els[els.length - 1]; if (last) { last.focus(); document.getSelection().selectAllChildren(last); } }, 50); break;
    case 'remove-action': { const i = +btn.dataset.index; const [removed] = n.enhanced.actions.splice(i, 1); const tms = n.enhanced.times && n.enhanced.times.actions; const rt = tms ? tms.splice(i, 1)[0] : null; save(); render(); toast(`Đã xoá việc “${esc(removed.text)}”.`, 'info', 5000, () => { n.enhanced.actions.splice(i, 0, removed); if (tms) tms.splice(i, 0, rt); save(); render(); toast('Đã khôi phục việc.', 'success', 1800); }); break; }
    case 'tpl-new': templateForm(null); break;
    case 'tpl-edit': templateForm(templateOf(btn.dataset.id)); break;
    case 'tpl-save': { const f = $('[data-form="template"]'); const v = validateTemplateForm(f); if (!v) { (f.querySelector('.has-error input, .has-error textarea') || f.name).focus(); return; } const id = btn.dataset.id; if (id) { Object.assign(templateOf(id), v); } else { state.templates.push({ id: uid('tpl'), ...v, builtin: false }); } save(); closeModal(); render(); toast(id ? 'Đã lưu mẫu.' : `Đã tạo mẫu “${esc(v.name)}”.`); break; }
    case 'tpl-default': { const id = btn.dataset.id; state.settings.defaultTemplate = id; save(); render(); const c = $(`[data-tpl-card][data-id="${CSS.escape(id)}"]`); if (c) focusTplCard(c); toast('Đã đặt làm mẫu mặc định.'); break; }
    case 'tpl-delete': { const t = templateOf(btn.dataset.id); const i = state.templates.indexOf(t); const wasDefault = state.settings.defaultTemplate === t.id; const near = state.templates[i + 1] || state.templates[i - 1]; state.templates.splice(i, 1); if (wasDefault) state.settings.defaultTemplate = 'general'; if (near) ui.tplFocus = near.id; save(); render(); const nc = near && $(`[data-tpl-card][data-id="${CSS.escape(near.id)}"]`); if (nc) focusTplCard(nc); toast(`Đã xoá mẫu “${esc(t.name)}”.`, 'info', 5000, () => { state.templates.splice(i, 0, t); if (wasDefault) state.settings.defaultTemplate = t.id; ui.tplFocus = t.id; save(); render(); const rc = $(`[data-tpl-card][data-id="${CSS.escape(t.id)}"]`); if (rc) focusTplCard(rc); toast('Đã khôi phục mẫu.', 'success', 1800); }); break; }
    case 'integration': { const key = btn.dataset.key; const on = btn.dataset.on === '1'; if (on) { btn.classList.add('is-loading'); setTimeout(() => { state.settings.integrations[key] = true; save(); render(); toast(`Đã kết nối ${key === 'slack' ? 'Slack' : key === 'notion' ? 'Notion' : 'Email'}.`); }, 900); } else { state.settings.integrations[key] = false; save(); render(); toast('Đã ngắt kết nối.', 'info'); } break; }
    case 'mic-test': micTestToggle(btn); break;
    case 'reset-data': confirmModal({ title: 'Đặt lại dữ liệu demo?', text: 'Mọi thay đổi về ghi chú, mẫu và cài đặt sẽ mất. Không thể hoàn tác.', okLabel: 'Đặt lại', danger: true, onOk() { if (rec.active) recStop({ silentReview: true, discard: true }); AudioDB.clear().catch(() => {}); Object.keys(audioURLs).forEach(k => { URL.revokeObjectURL(audioURLs[k]); delete audioURLs[k]; }); localStorage.removeItem(STORE_KEY); dropDraft(); clearStoreIssue(); replaceState(migrate(fresh())); save(); go('home'); render(); void applySavedShortcut(); toast('Đã đặt lại dữ liệu demo.', 'info'); } }); break;
    case 'wipe-all': {
      const count = state.notes.length; const files = state.notes.filter(x => x.audio).length;
      confirmModal({ title: 'Xoá toàn bộ dữ liệu?', text: `Cú Nốt sẽ xoá ${count} ghi chú và ${files} file ghi âm, kèm lời thoại, tóm tắt, việc cần làm, mẫu và cài đặt trên máy này.</p><p>Không thể hoàn tác. Muốn giữ ghi chú thì bấm Sao lưu trước.`, okLabel: 'Xoá toàn bộ', danger: true, onOk() { void wipeAll().then(ok => ok ? toast('Đã xoá toàn bộ dữ liệu.', 'info') : toast('Đã xoá trong app nhưng chưa xoá hết trên đĩa. Thoát hẳn Cú Nốt, mở lại rồi bấm Xoá toàn bộ lần nữa.', 'error', 8000)); } });
      // Hộp xoá: focus vào Huỷ (nút đầu của chân hộp) thay vì nút xác nhận
      { const c = $('#modal-root .modal-foot [data-action="close-modal"]'); if (c) c.focus(); }
      break;
    }
    case 'settings-jump': break; // để link hash chạy tự nhiên
  }
}
/* Nhấp đúp tên thư mục ở thanh bên (hoặc menu kéo): đổi tên ngay tại chỗ */
export function onDblClick(e) {
  const b = e.target && e.target.closest ? e.target.closest('[data-action="go-folder"]') : null;
  if (!b || !b.closest('#sidebar, #drawer')) return;
  e.preventDefault(); startFolderEdit(b.dataset.folder);
}
