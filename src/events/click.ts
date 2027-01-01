import { flipChat, pickTab, setEditorPane } from '../core/pane';
import { provList, provOf, removeKey, useFor } from '../ai/providers';
import { enhance, enhanceLocal, enhancePair, enhanceReal } from '../ai/summary';
import { openCompare, useVersion, versionsOf } from '../ai/versions';
import { aiCfg, LLM_PROVIDERS, STT_PROVIDERS } from '../config/ai';
import { isDesktop } from '../config/platform';
import { settle } from '../core/morph';
import { consentShown, isDefaultConsent, recCfg } from '../config/recording';
import { $, $$, esc, icon } from '../core/dom';
import { copyRich, copyText, download, slug } from '../core/files';
import { rec, replaceState, state, ui } from '../core/state';
import { toggleTheme } from '../core/theme';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { dropHeld } from '../data/unsaved';
import { moveNote } from '../data/folders';
import { stampLang } from '../data/meeting-lang';
import { folderOf, noteById, sortedNotes, templateOf, uid, whoName } from '../data/query';
import { isRecurring, rememberRecurring, titleKey } from '../docs/templates';
import { loadSends } from '../export/send-to';
import { pickInbox, turnOffInbox, useIcloudInbox } from '../recording/inbox';
import { cancelMdSync, mdFolderDir, pickMdFolder, turnOffMdFolder } from '../export/md-folder';
import { dropDraft, save, whenSaved } from '../data/save';
import { notesDiskCleared } from '../data/notes-store';
import { migrate } from '../data/migrate';
import { backupName, makeBackupFull } from '../data/backup';
import { blank, clearStoreIssue, fresh, STORE_KEY, trashCleared } from '../data/store';
import { applySavedShortcut, resetShortcut, startShortcutCapture, stopShortcutCapture } from '../desktop/shortcut';
import { updatesCheck, updatesDownload, updatesRestart } from '../desktop/updates';
import { closeDetect, det, detectDismissed, detectRec, detectSim, dismissDetect, muteDetect } from '../detect';
import { getLocale, t, tIn } from '../i18n';
import { closeDrawer, openDrawer } from '../overlays/drawer';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { MediaDB } from '../data/media-db';
import { clearMedia, gcMedia } from '../media/store';
import { closePalette, openPalette, runPalette } from '../overlays/palette';
import { bridge } from '../platform/bridge';
import { deleteKey } from '../platform/secrets';
import { proc, procEnd } from '../processing';
import { clearPending, micGoneClose, PENDING_KEY, otherWarnClose, recStart, recStop, recTogglePause, startCapture } from '../recording/capture';
import { browserGuide, getMic, micErrKind, perm, stopStream } from '../recording/devices';
import { audioURLs, downloadAudio, dropAudio, dropGoneAudio } from '../recording/files';
import { askLater, leaveReading, lineAction } from '../recording/live-stage';
import { addMark, recNow } from '../recording/live';
import { pre, preStop } from '../recording/precheck';
import { nextRecovery, recoverSave, recovery } from '../recording/recovery';
import { micTestToggle } from '../recording/sound-test';
import { openSysAudioAccess, refreshSysPerm, sysSheetGo, useBothSources } from '../recording/sys-perm';
import { reviewSave, speakersModal, speakersSave } from '../recording/review';
import { personPath } from '../data/people';
import { personRows, showMorePerson } from '../screens/person';
import { addVocab, closeFindBar, findStep, newSpeakerModal, openFindBar, replaceAll, replaceOne, setSpeaker, speakerMenu, startEdit } from '../transcript/edit';
import { go, render, route } from '../router';
import { aiKeyVisible, aiTest } from '../screens/ai';
import { clearableSample, clearSample, clearSampleFolders, dropSampleAudio, restoreFolders, restoreSample, staleSampleFolders } from '../screens/first-run';
import { acceptNoteFolderSuggest, dismissNoteFolderSuggest } from '../screens/folder-suggest';
import { folderMenu, menuNewFolder, removeFolder, startFolderEdit } from '../screens/folders';
import {
  focusTLine, tScrollBehavior, noteMenu, redoModal, redoPicked, redoRefresh, sendChat, templatePicker, transcriptSrt, transcriptTxt,
} from '../screens/editor';
import { allNotesFileName, noteMarkdown, summaryFileName, summaryHtml, summaryMarkdown } from '../export';
import { exportMenu, openParts, shareNow } from '../export/share-dialog';
import { openAnalysis } from '../screens/editor';
import { approveDecision, fixDecision, toggleQuotes, unfoldQuote } from '../screens/quote';
import { openLine, playPart, showPlaying, seekTo, setPlayRate, toggleOnly, togglePlay } from '../screens/note-strip';
import { NOTES_PAGE } from '../screens/notes';
import { TASKS_PAGE } from '../screens/tasks';
import { obName, obPolicyModal, obSetup, holdDownload, resetOnboarding } from '../screens/onboarding';
import { pickQuick, probeLocal, quickInUse, refreshQuick } from '../ai/quick-setup';
import { downloadRecommended, importModel, modelAction } from '../desktop/whisper-models';
import { confirmGuess, rejectGuess } from '../transcript/voices';
import { replaceContent } from '../transcript/voice-names';
import { voiceRemove, voicesChanged, voicesClear } from '../desktop/voice-profiles';
import { cancelDiarizeModels, getDiarizeModels, importDiarizeModels } from '../desktop/diarize-models';
import { announce } from '../core/announce';
import { askPersist, fillPermPanel, policyText, refreshPermUI, shortcutsModal } from '../screens/settings';
import { pickTag, removeNoteTag, startTagEdit } from '../screens/tags';
import { onDestClick } from '../screens/integrations';
import { focusTplCard, templateForm, validateTemplateForm } from '../screens/templates';
import { pickAudioFile } from '../transcript/import';
import { pickBackupFile } from '../screens/restore';
import { installPack, pickChoice } from '../transcript/pack';
import { whisperCancel, whisperTranscribe } from '../transcript/whisper';
import { openMicPrivacy, openSoundSettings } from '../recording/mic-warn';
import { ensureLine, lineAt } from '../transcript/window';
import { type AskKind, clearAsk, sendAsk } from '../screens/ask';
import { scrubStorage, staleScrub } from '../data/compact';
import type { Note } from '../data/types';
import { relink, sendOne, unlink } from '../reminders/link';
import { allNotes, anyNote } from '../data/trash';
import { dropTranslation, lineReader } from '../transcript/translated';
import { deleteNote, onTrashClick } from './trash';
import { showTrashChip } from '../screens/trash';
import { askRemoveHtml, keyOf, keysOf, queueRemove, rem, removeChecked, removeNow } from '../reminders/sync';

/* =====================================================================
   EVENTS — một bộ lắng nghe click duy nhất, phân nhánh theo data-action
   ===================================================================== */
/* Sau khi ẩn thẻ Bắt đầu hay xoá dữ liệu mẫu, nút vừa bấm đã mất: focus về Ghi âm ngay trong hero */
/** Xoá ghi chú, lời thoại, file ghi âm và cài đặt trên máy rồi về trạng thái người mới (không nạp dữ liệu mẫu).
    Bản desktop (#93): tiến trình chính xoá thêm kho lưu khỏi đĩa (localStorage.removeItem để lại bản cũ trong file LevelDB);
    Promise trả false khi tiến trình chính chưa xoá được trên đĩa (người gọi báo lỗi thay vì báo đã xoá). */
export function wipeAll(opts: { mdFiles?: boolean } = {}): Promise<boolean> {
  if (rec.active) recStop('user', { silentReview: true, discard: true });
  // Bản Markdown (#165): huỷ lần đồng bộ đang hẹn để lô cũ không ghi lại sau khi xoá
  cancelMdSync(); const md = bridge()?.mdFolder;
  // Trước replaceState: deleteKey cần hồ sơ cũ, Keychain (bản desktop) vẫn giữ key sau khi state mới thay vào
  const profiles = aiCfg().profiles;
  const keysGone = [...STT_PROVIDERS, ...LLM_PROVIDERS].map(p => deleteKey(profiles, p.id)).every(Boolean);
  void bridge()?.send?.reset().catch(() => {}); // Slack, Notion (#155): dừng gửi ngay, không chờ các bước dưới
  dropHeld(); const cleared = Promise.all([AudioDB.clear().catch(() => {}), clearMedia()]);
  Object.keys(audioURLs).forEach(k => { URL.revokeObjectURL(audioURLs[k]); delete audioURLs[k]; });
  localStorage.removeItem(STORE_KEY); localStorage.removeItem(PENDING_KEY); dropDraft();
  // Onboarding bắt đầu lại ở màn chào: không giữ tên hay kết quả dò AI của lần trước
  resetOnboarding(); if (bridge()?.wipe) holdDownload(true);
  clearStoreIssue(); trashCleared(); replaceState(migrate(blank())); save(); go('home'); render();
  // Lần viết lại Local Storage đang chạy (#136) không được ghi lại bản chụp cũ; file rescue do tawny:wipe xoá
  staleScrub();
  // Phím tắt đang đăng ký ở tiến trình chính theo cấu hình cũ: áp lại theo cấu hình mới (#82)
  void applySavedShortcut();
  const wipe = bridge()?.wipe;
  if (!wipe) return Promise.resolve(keysGone);
  // clearStorageData đóng mọi kết nối IndexedDB của trang: bỏ handle AudioDB trước và sau, để ghi âm, nhập file
  // trong cùng phiên mở kết nối mới. Ghi lại trạng thái trống sau khi xoá trên đĩa: kho rỗng thì lần mở sau load() nạp dữ liệu mẫu
  // Thư mục Markdown: xoá các file app đã ghi nếu người dùng chọn, rồi bỏ chỉ mục (cần chỉ mục để biết file nào), trước tawny:wipe
  return cleared.then(() => md ? md.wipe(!!opts.mdFiles).catch(() => 0) : 0)
    .then(() => { AudioDB.forget(); MediaDB.forget(); return wipe(); })
    .then(ok => ok !== false && keysGone, () => false)
    // Kho ghi chú dạng file (#160) cũng vừa bị xoá: lần lưu này ghi lại index (kho trống), lần mở sau không coi là mất kho
    .then(ok => { AudioDB.forget(); MediaDB.forget(); notesDiskCleared(); save(); holdDownload(false); void loadSends(); voicesChanged(); return ok; });
}
/** Nút hay ô của một việc đang hiện trên màn (dòng đang mờ dần ra thì không tính) */
const taskControl = (action: string, note: string, i: number) => [...document.querySelectorAll<HTMLElement>('[data-action]')]
  .find(x => x.dataset.action === action && x.dataset.note === note && x.dataset.index === String(i) && !x.closest('.is-row-leaving'));
/** Gửi một việc sang Lời nhắc. Nút gửi của nó mất đi: focus nút gửi của việc kế tiếp, hết thì ô tick của dòng vừa gửi */
function sendReminder(n: Note, btn: HTMLElement) {
  const all = [...document.querySelectorAll<HTMLElement>('[data-action="send-reminder"]')]; const next = all[all.indexOf(btn) + 1]?.id; const i = Number(btn.dataset.index);
  sendOne(n, n.enhanced!.actions[i]); save(); render();
  const to = (next && document.getElementById(next)) || taskControl('toggle-action', n.id, i);
  if (to) to.focus();
}
/** Xoá một việc, có Hoàn tác. reminder: xoá cả lời nhắc của nó; hoàn tác thì việc giữ khoá và lời nhắc được tạo lại. */
function removeAction(n: Note, i: number, reminder: boolean) {
  const list = n.enhanced!.actions; const [removed] = list.splice(i, 1);
  const tms = n.enhanced!.times && n.enhanced!.times.actions; const rt = tms ? tms.splice(i, 1)[0] : null;
  if (reminder) queueRemove([removed.reminderId!]);
  save(); render();
  // Nút vừa bấm đã mất nên focus đang ở vùng nội dung: đưa tới nút xoá của việc giờ ở vị trí đó
  const at = document.activeElement; if (!at || at === document.body || at.id === 'view') taskControl('remove-action', n.id, i)?.focus();
  toast(t('events.action.removed', { text: esc(removed.text) }), 'info', 5000, () => {
    if (reminder) relink(removed);
    n.enhanced!.actions.splice(i, 0, removed); if (tms) tms.splice(i, 0, rt);
    save(); render(); toast(t('events.action.restored'), 'success', 1800);
  });
}
/** Việc đã sang Lời nhắc (#156): hỏi có xoá lời nhắc không. Hộp mở lâu thì danh sách có thể đã đổi, nên tìm lại việc theo chính nó. */
function askRemoveAction(n: Note, i: number) {
  const a = n.enhanced!.actions[i];
  if (!keyOf(a).length) { removeAction(n, i, false); return; }
  confirmModal({ title: t('reminders.removeTask'), text: esc(a.text) + askRemoveHtml(1, t('reminders.removeOne')), okLabel: t('reminders.removeTaskOk'), danger: true, onOk(root) {
    const at = n.enhanced ? n.enhanced.actions.indexOf(a) : -1; if (at >= 0) removeAction(n, at, removeChecked(root));
  } });
}
const STALE_SHOWN = 5;
/** Xoá các lời nhắc của bản tóm tắt cũ: nêu tên để người dùng biết sắp xoá gì */
function askRemoveStale() {
  const items = [...rem.stale]; const more = items.length - STALE_SHOWN;
  const names = items.slice(0, STALE_SHOWN).map(i => `<li>${esc(i.title)}</li>`).join('') + (more > 0 ? `<li>${t('reminders.more', { count: more })}</li>` : '');
  confirmModal({ title: t('reminders.staleTitle', { count: items.length }), text: `${t('reminders.staleText')}</p><ul class="stale-list">${names}</ul><p>`, okLabel: t('reminders.staleOk'), danger: true, onOk() { queueRemove(items.map(i => i.key)); rem.stale = []; save(); render(); } });
}
/** Hỏi nhớ mẫu cho các lần sau của cuộc họp lặp (#159). Đồng ý thì áp luôn cho ghi chú cùng tiêu đề còn trống (lịch tạo sẵn). */
function askRecurringTemplate(n, tp) {
  confirmModal({ title: t('events.tpl.recurringTitle'), text: t('events.tpl.recurringText', { name: esc(tp.name), title: esc(n.title) }), okLabel: t('events.tpl.recurringOk'),
    onOk() { const changed = rememberRecurring(n, tp.id); save(); render(); toast(t('events.tpl.recurringSaved', { count: changed })); } });
}
/** Xoá mẫu: bỏ các cuộc họp lặp đang nhớ mẫu đó; trả lại các mục đã bỏ để Hoàn tác */
function dropRecurring(id: string): Record<string, string> {
  const all = state.settings.tplRecurring || {}; const removed: Record<string, string> = {};
  for (const k of Object.keys(all)) if (all[k] === id) { removed[k] = all[k]; delete all[k]; }
  return removed;
}
/* Bản desktop lưu file trong app, không có "trình duyệt" để nhắc tới */
export function deleteAudioText(title: string) { return t(isDesktop() ? 'events.deleteAudio.textDesktop' : 'events.deleteAudio.textWeb', { title: esc(title) }); }
export function clearAudioAllText() { return t(isDesktop() ? 'events.clearAudioAll.textDesktop' : 'events.clearAudioAll.textWeb'); }
/** Màn chào (#190): bấm Bắt đầu (hay Enter trong ô tên) là đồng ý chính sách, ghi policyAccepted như khi còn ô tích. Tên đọc thẳng từ ô nhập. */
export function finishOnboarding() { state.settings.policyAccepted = { at: Date.now(), version: 1 }; state.settings.onboarded = true; state.settings.name = obName(); state.settings.language = state.settings.language || getLocale(); state.settings.defaultTemplate = state.settings.defaultTemplate || 'general'; state.settings.firstRun = { done: {}, setup: obSetup() }; state.settings.calendars = { google: false, outlook: false }; save(); go('home'); render(); toast(t('events.welcome', { name: esc(state.settings.name || t('common.you')) }), 'success', 5000); }
function focusHeroRec() { const b = $('.home-hero .btn-primary'); if (b) b.focus(); }
export function onClick(e) {
  const btn = e.target.closest('[data-action]'); if (!btn) return;
  if (btn.matches('input[type="checkbox"], input[type="radio"], select')) return; // xử lý ở change
  if (btn.getAttribute('aria-disabled') === 'true') { e.preventDefault(); return; }
  const a = btn.dataset.action; const noteId = btn.dataset.note; const n = noteId ? noteById(noteId) : null;
  switch (a) {
    case 'open-drawer': openDrawer(); break;
    case 'shortcut-record': startShortcutCapture(); break;
    case 'shortcut-cancel': stopShortcutCapture(); break;
    case 'shortcut-reset': if (btn.getAttribute('aria-disabled') !== 'true') void resetShortcut(); break;
    // Cài đặt › Updates (src/desktop/updates.ts)
    case 'updates-check': if (btn.getAttribute('aria-disabled') !== 'true') void updatesCheck(); break;
    case 'updates-restart': void updatesRestart(); break;
    case 'updates-download': void updatesDownload(); break;
    case 'detect-rec': detectRec(); break;
    case 'detect-dismiss': dismissDetect(); break;
    case 'detect-undismiss': detectDismissed().ids = []; det.seen.clear(); save(); render(); toast(t('events.detect.undismissed'), 'info', 2500); break;
    case 'detect-mute': muteDetect(); break;
    case 'detect-sim': { const sel = $('#detect-app'); detectSim(sel ? sel.value : 'Zoom'); break; }
    case 'detect-open': { const id = det.card && det.card.noteId; closeDetect(); if (id) go('note/' + id); break; }
    case 'proc-cancel': if (proc.ctrl) proc.ctrl.abort(); procEnd(); break;
    // Sửa lời thoại (#153, transcript/edit.ts)
    case 'open-speakers': speakersModal(n); break;
    case 'speakers-save': speakersSave(n); break;
    case 't-speaker': speakerMenu(noteId, +btn.dataset.i, btn); break;
    case 'voice-yes': confirmGuess(noteId, btn.dataset.who); break;
    case 'voice-no': rejectGuess(noteId, btn.dataset.who); break;
    case 'voice-remove': voiceRemove(btn.dataset.value); break;
    case 'voices-clear': voicesClear(); break;
    case 't-spk-set': setSpeaker(noteId, +btn.dataset.i, btn.dataset.who); break;
    case 't-spk-run': setSpeaker(noteId, +btn.dataset.i, btn.dataset.who, true); break;
    case 't-spk-new': newSpeakerModal(noteId, +btn.dataset.i); break;
    case 'open-person': go(personPath(btn.dataset.value)); break;
    case 't-find-open': openFindBar(noteId); break;
    case 't-find-close': closeFindBar(); break;
    case 't-find-prev': findStep(-1); break;
    case 't-find-next': findStep(1); break;
    case 't-replace-one': replaceOne(); break;
    case 't-replace-all': replaceAll(); break;
    case 't-vocab-add': addVocab(btn.dataset.value); break;
    case 't-stale-redo': enhance(noteId); break;
    case 'open-palette': openPalette(); break;
    case 'new-rec': recNow(); break;
    // Dải cuộc họp và tờ biên bản (#351, screens/note-strip.ts)
    case 'strip-play': togglePlay(); break;
    case 'quote-play': playPart(+btn.dataset.t, +btn.dataset.end); break;
    case 'quote-more': toggleQuotes(btn.dataset.id); render(); break;
    case 'quote-fix': fixDecision(n, +btn.dataset.index); break;
    case 'quote-ok': if (approveDecision(n, +btn.dataset.index)) save(); break;
    case 'quote-open': { if (unfoldQuote(btn)) break; const l = openLine(+btn.dataset.i); if (l) focusTLine(l, false); break; }
    case 'audio-speed': setPlayRate(+btn.dataset.value); break;
    case 'strip-only': toggleOnly(btn.dataset.value); break;
    case 'mt-tab': if (btn.getAttribute('aria-disabled') === 'true') break; pickTab(btn.dataset.value); render(); break;
    case 'open-analysis': if (n) openAnalysis(n); break;
    case 'sum-retry': enhance(noteId, { bg: true }); break;
    case 'ver-view': ui.viewVer = { ...(ui.viewVer || {}), [n.id]: btn.dataset.id === n.vActive ? null : btn.dataset.id }; render(); { const b = $('[data-action="open-note-menu"]'); if (b) b.focus(); } break;
    case 'ver-use': useVersion(n, btn.dataset.id); save(); render(); toast(t('events.version.used'), 'success', 3500); break;
    case 'ver-compare': openCompare(n); break;
    case 'ver-redo': redoModal(n); break;
    case 'redo-pick': { const on = btn.classList.contains('is-selected'); if (!on && redoPicked().length >= 2) { toast(t('events.redo.max'), 'info', 2500); break; } btn.classList.toggle('is-selected', !on); btn.setAttribute('aria-pressed', String(!on)); redoRefresh(); break; }
    case 'redo-go': { const picked = redoPicked(); if (!picked.length) break; closeModal(true); if (picked.length === 2) enhancePair(n, picked.map(p => useFor(p.provider, p.model))); else enhanceReal(n, useFor(picked[0].provider, picked[0].model)); break; }
    case 'cmp-use': useVersion(n, btn.dataset.id); save(); closeModal(true); render(); toast(t('events.version.used'), 'success', 3500); break;
    case 'ver-redo-run': closeModal(true); enhanceReal(n, useFor(btn.dataset.provider, btn.dataset.model)); break;
    // Huỷ lượt chép đang chạy nền của ghi chú này (#223: job không giữ thanh xử lý vẫn huỷ được)
    case 'whisper-cancel': if (noteId) void whisperCancel(noteId, { quiet: false }); break;
    case 'whisper-run': closeModal(true); whisperTranscribe(noteId, btn.dataset.lang ? { lang: btn.dataset.lang } : btn.dataset.detect ? { detect: true } : {}); break;
    case 'note-lang': { const n = noteById(noteId); if (n) { stampLang(n); save(); render(); ($('#side-pane [data-action="whisper-run"]') || $('[data-wait]'))?.focus(); } break; }
    case 'choice': pickChoice(btn.dataset.value); break;
    case 'policy-copy': copyText(policyText(), t('events.policy.copied')); break;
    case 'policy-download': download(t('events.file.policy') + '.txt', policyText(), 'text/plain'); toast(t('events.policy.downloading')); break;
    case 'persist-ask': askPersist(false); break;
    case 'pack-install': { btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true'); installPack().then(ok => { toast(ok ? t('events.pack.installed') : t('events.pack.failed'), ok ? 'success' : 'error', 3500); fillPermPanel(); btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); }); break; }
    case 'perm-continue': closeModal(true); recStart(noteId, { confirmed: true, explained: true }); break;
    case 'perm-ask': (async () => { try { stopStream(await getMic()); perm.state = 'granted'; toast(t('events.mic.allowed')); } catch (err) { toast(micErrKind(err) === 'nomic' ? t('events.mic.none') : t('events.mic.blocked', { guide: browserGuide() }), 'error', 6000); } refreshPermUI(); })(); break;
    case 'perm-refresh': refreshPermUI(); void refreshSysPerm(true); toast(t('events.perm.rechecked'), 'info', 1500); break;
    case 'pc-start': { const c = recCfg(); if (c.consentAsk) { const cb = $('#pc-consent'); if (cb && !cb.checked) { $('#pc-consent-field').classList.add('has-error'); cb.focus(); return; } } const skip = $('#pc-skip'); if (skip && skip.checked) c.precheck = false; const srcIn = $('input[name="pc-source"]:checked'); c.source = srcIn ? srcIn.value : 'mic'; c.lastOk = { micId: c.micId, source: c.source, at: Date.now() }; rec.remind = false; save(); const pn = noteById(pre.noteId); const stream = pre.stream; preStop(true); closeModal(true); if (pn && stream) startCapture(pn, stream); break; }
    case 'consent-copy': copyText(consentShown(recCfg().consentText), t('events.consent.copied')); break;
    case 'consent-save': { const ta = $('#consent-text'); const v = ta ? ta.value.trim() : ''; recCfg().consentText = isDefaultConsent(v) ? '' : v; save(); settle(ta, consentShown(recCfg().consentText)); toast(t('events.consent.saved')); break; }
    case 'consent-reset': { const ta = $('#consent-text'); settle(ta, consentShown('')); recCfg().consentText = ''; save(); toast(t('events.consent.reset'), 'info', 1800); break; }
    case 'vocab-save': { const ta = $('#vocab-text'); recCfg().vocab = ta ? ta.value.split('\n').map(x => x.trim()).filter(Boolean).join('\n') : ''; save(); settle(ta, recCfg().vocab); render(); toast(t('events.vocab.saved')); break; }
    case 'rec-mark': addMark(); break;
    case 'rl-back': leaveReading(); break;
    case 'rl-mark': lineAction(btn, 'mark'); break;
    case 'rl-copy': lineAction(btn, 'copy'); break;
    case 'rec-speaker-set': rec.speaker = btn.dataset.id; render(); break;
    case 'review-save': reviewSave(n, btn.dataset.then); break;
    case 'recover-save': recoverSave(); break;
    case 'recover-drop': confirmModal({ title: t('events.recoverDrop.title'), text: t('events.recoverDrop.text'), okLabel: t('events.recoverDrop.ok'), danger: true, async onOk() { recovery.blob = null; recovery.dropped = true; const ok = await clearPending(recovery.slot); toast(t(ok ? 'events.recoverDrop.done' : 'events.recoverDrop.fail'), 'info'); if (ok) nextRecovery(); } }); break;
    case 'import-audio': closeModal(true); pickAudioFile(noteId); break;
    case 'rec-sample': closeModal(true); recStart(noteId, { sample: true, confirmed: true }); break;
    case 'rec-retry': closeModal(true); recStart(noteId, { confirmed: true }); break;
    case 'seek': { if ($('#strip')) { seekTo(+btn.dataset.t, true); break; } const au = $('#note-audio'); if (au) { au.currentTime = +btn.dataset.t; au.play().catch(() => {}); } break; }
    case 'strip-seek': case 'seek-line': { // không có dải (thùng rác): quyết định dùng chung đường với mốc giờ
      const t = +btn.dataset.t; if ($('#strip')) { const l = seekTo(t, true, !!btn.closest('.chat-panel')); if (l && a === 'seek-line') focusTLine(l, false); break; }
      if (ui.chatOpen) { ui.chatOpen = false; ui.editorPane = 'side'; render(); }
      else if (ui.editorPane !== 'side') setEditorPane('side');
      const tryPlay = k => { const au = $('#note-audio'); if (!au) return; if (au.src && au.readyState >= 1) { au.currentTime = t; au.play().catch(() => {}); } else if (k < 50) setTimeout(() => tryPlay(k + 1), 100); };
      tryPlay(0);
      // Mốc sớm hơn dòng đầu tiên (model làm tròn hoặc ghi lệch) thì lấy dòng đầu tiên (TT-14)
      // Lời thoại dài chỉ render một cửa sổ dòng: tìm dòng theo mốc trên dữ liệu rồi đưa vào cửa sổ (transcript/window.ts)
      const list = $('#transcript-list'); const tn = list && anyNote(list.dataset.note);
      const line = tn ? ensureLine(tn, lineAt(tn, t)).line : null;
      if (line) { line.scrollIntoView({ block: 'center', behavior: tScrollBehavior() }); focusTLine(line, false); if (!$('#note-audio')) { line.classList.add('is-flash'); setTimeout(() => line.classList.remove('is-flash'), 2200); } }
      break; }
    case 'download-audio': closeModal(true); downloadAudio(n); break;
    case 'export-txt': download(slug(n.title) + '-' + t('events.file.transcriptSuffix') + '.txt', transcriptTxt(n), 'text/plain'); toast(t('events.export.transcriptDownloading')); break;
    case 'export-srt': download(slug(n.title) + '.srt', transcriptSrt(n), 'text/plain'); toast(t('events.export.srtDownloading')); break;
    case 'delete-audio': confirmModal({ title: t('events.deleteAudio.title'), text: deleteAudioText(n.title), okLabel: t('events.deleteAudio.ok'), danger: true, onOk() { if (noteId) void whisperCancel(noteId); dropAudio(n); save(); render(); toast(t('events.deleteAudio.done'), 'info'); } }); break;
    case 'clear-audio-all': confirmModal({ title: t('events.clearAudioAll.title'), text: clearAudioAllText(), okLabel: t('events.clearAudioAll.ok'), danger: true, onOk() { dropHeld(); allNotes().forEach(dropAudio); AudioDB.clear().catch(() => {}); save(); render(); toast(t('events.clearAudioAll.done'), 'info'); } }); break;
    case 'ai-provider': { const slot = btn.dataset.slot; const pid = btn.dataset.value;
      ui.aiDraft = { ...(ui.aiDraft || {}), [slot]: pid === provOf(slot).id ? null : pid }; render(); const f = $(`[data-action="ai-provider"][data-slot="${esc(slot)}"][data-value="${esc(pid)}"]`); if (f) f.focus(); break; }
    case 'ai-draft-cancel': ui.aiDraft = { ...(ui.aiDraft || {}), [btn.dataset.slot]: null }; render(); break;
    case 'ai-key-toggle': { const slot = btn.dataset.slot; aiKeyVisible[slot] = !aiKeyVisible[slot]; const inp = $(`#ai-${slot}-key`); if (inp) { inp.type = aiKeyVisible[slot] ? 'text' : 'password'; btn.setAttribute('aria-label', aiKeyVisible[slot] ? t('events.aiKey.hide') : t('events.aiKey.show')); btn.innerHTML = icon(aiKeyVisible[slot] ? 'x' : 'search', 'icon icon-sm'); } break; }
    case 'ai-key-remove': { const slot = btn.dataset.slot; const pv = provList(slot).find(x => x.id === btn.dataset.provider); if (!pv) break; const using = provOf(slot).id === pv.id;
      confirmModal({ title: t('events.removeKey.title', { name: esc(pv.name) }), text: t(using ? 'events.removeKey.textInUse' : 'events.removeKey.text', { name: esc(pv.name) }), okLabel: t('events.removeKey.ok'), danger: true, onOk() { if (!removeKey(pv.id)) { toast(t('events.removeKey.failed', { name: esc(pv.name) }), 'error', 9000); return; } save(); settle($(`#ai-${slot}-key`), ''); render(); toast(t('events.removeKey.done', { name: esc(pv.name) }), 'info'); const k = $(`#ai-${slot}-key`); if (k) k.focus(); } }); break; }
    case 'ai-prompt-reset': { const ta = $('#ai-llm-prompt'); if (ta) ta.value = tIn(getLocale(), 'prompts.default'); toast(t('events.prompt.reset'), 'info', 2500); break; }
    case 'ai-test': aiTest(btn); break;
    case 'go-raw': ui.notesFilter = 'raw'; ui.notesFolder = 'all'; ui.searchQuery = ''; if (route().name === 'notes') render(); else go('notes'); break;
    case 'palette-run': runPalette(+btn.dataset.index); break;
    case 'palette-scrim': if (e.target === btn) closePalette(); break;
    case 'toggle-theme': closeDrawer(); toggleTheme(); break;
    case 'tasks-status': ui.tasksStatus = btn.dataset.value; render(); break;
    case 'editor-pane': setEditorPane(btn.dataset.value); if (btn.dataset.value === 'side') showPlaying(); break;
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
    case 'note-folder-pick': { const fid = btn.dataset.folder || ''; const f = folderOf(fid); moveNote(n, fid); n.folderSuggest = null; save(); render(); toast(f ? t('events.folder.moved', { name: esc(f.name) }) : t('events.folder.removed'), 'success', 2200); break; }
    case 'notes-filter': ui.notesFilter = btn.dataset.value; render(); showTrashChip(); break;
    case 'notes-folder': { // #208: bấm chip thư mục để bỏ lọc thì chip mất; focus về chip lọc đang chọn, không nhảy sang chip nhãn
      const fromChip = btn.classList.contains('folder-chip'); ui.notesFolder = btn.dataset.value; render();
      if (fromChip) ($('#view [data-action="notes-filter"].is-active') as HTMLElement | null)?.focus();
      break; }
    case 'notes-tag': ui.notesTag = ui.notesTag === btn.dataset.value ? '' : btn.dataset.value; render(); break; // bấm lại nhãn đang lọc là bỏ lọc
    case 'notes-more': { // Trang tiếp theo của màn Ghi chú (#72). Hết trang thì nút mất: focus sang dòng đầu vừa thêm
      const before = $$('#view .note-row, #view .trash-link').length; ui.notesPage = { ...ui.notesPage, n: (ui.notesPage ? ui.notesPage.n : NOTES_PAGE) + NOTES_PAGE }; render();
      const rows = $$('#view .note-row, #view .trash-link'); if (!$('[data-action="notes-more"]') && rows[before]) rows[before].focus();
      announce(t('events.notes.shown', { count: rows.length })); break; }
    case 'tasks-more': { // Trang tiếp theo của màn Việc cần làm (#138). Hết trang thì nút mất: focus sang ô của việc đầu vừa thêm
      const before = $$('#view .task-row').length; ui.tasksPage = { ...ui.tasksPage, n: (ui.tasksPage ? ui.tasksPage.n : TASKS_PAGE) + TASKS_PAGE }; render();
      const rows = $$('#view .task-row'); const first = rows[before] && rows[before].querySelector('input');
      if (!$('[data-action="tasks-more"]') && first) first.focus();
      announce(t('events.tasks.shown', { count: rows.length })); break; }
    case 'person-more': { // Trang của một người (#313). Hết dòng thì nút mất: focus sang dòng đầu vừa thêm
      const part = btn.dataset.value; const before = personRows(part).length; showMorePerson(part); render();
      const rows = personRows(part); if (!$$('#view [data-action="person-more"]').some(b => b.dataset.value === part)) rows[before]?.focus();
      announce(t('person.shown', { count: rows.length })); break; }
    // Link tới cuộc họp từ một việc hay quyết định: trình duyệt tự đi theo href, ở đây chỉ chọn tab Tóm tắt
    case 'open-summary': pickTab('enhanced'); break;
    case 'notes-clear': ui.searchQuery = ''; ui.notesFilter = 'all'; ui.notesFolder = 'all'; ui.notesTag = ''; render(); break;
    case 'ob-policy': obPolicyModal(); break;
    case 'mic-open-privacy': openMicPrivacy(); break;
    case 'mic-open-sound': openSoundSettings(); break;
    case 'sys-open-settings': openSysAudioAccess(); break;
    case 'sys-use-both': void useBothSources(); break;
    case 'sys-sheet-mic': sysSheetGo(true); break;
    case 'sys-sheet-start': sysSheetGo(false); break;
    case 'other-warn-close': otherWarnClose(); break;
    case 'mic-gone-close': micGoneClose(); break;
    case 'ai-quick-retry': void probeLocal(); break;
    case 'ai-quick-pick': { if (!pickQuick(btn.dataset.provider, btn.dataset.model)) break;
      announce(t('ai.quick.using', { model: esc(quickInUse()) }));
      refreshQuick(); { const b = $('[data-action="sum-after-pick"]'); if (b) b.removeAttribute('aria-disabled'); }
      break; }
    case 'sum-after-pick': if (n) { closeModal(true); enhance(n.id); } break;
    case 'sum-local': if (n) enhanceLocal(n); break;
    case 'wm-download': case 'wm-pause': case 'wm-cancel': case 'wm-remove': case 'wm-use': void modelAction(a, btn.dataset.model); break;
    // Tải model chép lời nên dùng (#56): thẻ Bắt đầu, hộp hàng chờ chép lời
    case 'wm-get': if (btn.closest('.modal')) closeModal(true); void downloadRecommended(); break;
    case 'dm-get': void getDiarizeModels(); break;
    case 'wm-import': void importModel(); break;
    case 'dm-import': void importDiarizeModels(); break;
    case 'dm-cancel': void cancelDiarizeModels(); break;
    case 'ob-finish': finishOnboarding(); break;
    case 'sample-clear': {
      // Ghi chú mẫu đang ghi hoặc đang xử lý không bị xoá nên không đếm
      const list = clearableSample(); const count = list.length; if (!count) break;
      const withAudio = list.filter(x => x.audio).length;
      // Thư mục mẫu không còn ghi chú nào sau khi xoá cũng được bỏ (screens/first-run.ts)
      const stale = staleSampleFolders(new Set(list.map(x => x.id)));
      confirmModal({ title: t('events.sampleClear.title'), text: `${t('events.sampleClear.intro', { count })}</p>${withAudio ? `<p>${t('events.sampleClear.audio', { count: withAudio })}</p>` : ''}${stale.length ? `<p>${t('events.sampleClear.folders', { names: stale.map(x => esc(x.folder.name)).join(', ') })}</p>` : ''}<p>${t('events.sampleClear.keep')}`, okLabel: t('events.sampleClear.ok'), danger: true, onOk() {
        let removed, folders;
        try { removed = clearSample(); folders = clearSampleFolders(); save(); } catch (e) {
          // Xoá dở thì đưa phần đã bỏ về lại; dải vẫn còn nên focus ở lại nút Xoá dữ liệu mẫu
          if (removed) restoreSample(removed);
          if (folders) restoreFolders(folders);
          render(); toast(t('events.sampleClear.failed'), 'error', 4500);
          const b = $('[data-action="sample-clear"]'); if (b) b.focus();
          return;
        }
        render(); focusHeroRec();
        // File ghi âm chỉ bị xoá khi hết thời gian hoàn tác
        toast(t('events.sampleClear.done', { count: removed.length }), 'success', 4000, () => { restoreSample(removed); restoreFolders(folders); save(); render(); const b = $('[data-action="sample-clear"]'); if (b) b.focus(); }, () => dropSampleAudio(removed));
      } });
      break;
    }
    case 'rec-start': recStart(noteId); break;
    case 'rec-toggle-pause': recTogglePause(); break;
    case 'rec-stop': recStop('user'); break;
    case 'enhance': case 'sum-ai': enhance(noteId); break;
    case 'note-tab': pickTab(btn.dataset.value); render(); if (btn.dataset.value === 'side') showPlaying(); break;
    case 'toggle-chat': if (askLater()) break; flipChat(); render(); if (ui.chatOpen) { const i = $('#chat-input'); if (i) i.focus(); } break;
    case 'chat-suggest': sendChat(noteId, btn.dataset.value); break;
    case 'ask-suggest': sendAsk(btn.dataset.value as AskKind, btn.dataset.q); break;
    case 'ask-clear': clearAsk(btn.dataset.value as AskKind); break;
    case 'open-share': exportMenu(noteId, btn); break;
    case 'open-note-menu': noteMenu(noteId, btn); break;
    case 'open-template-picker': templatePicker(noteId); break;
    case 'tpl-insert': {
      const tp = templateOf(btn.dataset.id); if (!tp || !n) break;
      const block = tp.sections.map(s => s + '\n- ').join('\n\n'); const prev = n.template;
      n.raw = n.raw.trim() ? n.raw.replace(/\s+$/, '') + '\n\n' + block : block; n.template = tp.id; delete n.tplBy; save(); closeModal(); pickTab('mine'); render(); toast(t('events.tpl.inserted', { name: esc(tp.name) }));
      // Cuộc họp lặp đổi sang mẫu khác (#159): hỏi có dùng mẫu này cho các lần sau không
      if (prev !== tp.id && isRecurring(n) && (state.settings.tplRecurring || {})[titleKey(n.title)] !== tp.id) askRecurringTemplate(n, tp);
      break; }
    case 'copy-link': copyText(btn.dataset.link, t('events.copy.link')); break;
    case 'copy-transcript': { const c = anyNote(noteId); const text = c && lineReader(c); if (c && text) copyText(c.transcript.map(x => `${whoName(c, x[0])}: ${text(x)}`).join('\n'), t('events.copy.transcript')); break; }
    case 'copy-minutes': copyRich(summaryHtml(n), summaryMarkdown(n), t('events.copy.minutes')); break;
    case 'share-page': case 'share-pdf': void shareNow(noteId, btn.dataset.action === 'share-pdf' ? 'pdf' : 'html'); break;
    case 'share-parts': void openParts(noteId); break;
    case 'export-summary-md': download(summaryFileName(slug(n.title)), summaryMarkdown(n)); toast(t('events.export.summaryDownloading')); break;
    case 'export-md': download(slug(n.title) + '.md', noteMarkdown(n, true)); toast(t('events.export.mdDownloading')); break;
    case 'export-all': download(allNotesFileName(), sortedNotes().map(x => noteMarkdown(x, true)).join('\n\n---\n\n')); toast(t('events.export.allDownloading', { count: state.notes.length })); break;
    case 'backup': { const name = backupName(); toast(t('events.export.backupDownloading', { count: state.notes.length })); void makeBackupFull().then(text => download(name, text, 'application/json')); break; }
    case 'restore': pickBackupFile(); break;
    case 'md-folder-pick': void pickMdFolder().then(ok => { if (ok) render(); }); break;
    case 'md-folder-off': turnOffMdFolder(); render(); break;
    case 'inbox-pick': void pickInbox(); break;
    case 'inbox-icloud': void useIcloudInbox(); break;
    case 'inbox-off': void turnOffInbox(); break;
    case 'dest-slack': case 'dest-notion': case 'dest-pick': case 'dest-test': case 'dest-remove': void onDestClick(btn); break; // Slack, Notion (#155)
    case 'duplicate-note': { const c = JSON.parse(JSON.stringify(n)); c.id = uid('n'); c.title = t('events.duplicate.title', { title: n.title }); c.calendar = false; delete c.chat; delete c.audio; delete c.folderSuggest; delete c.links; [c.enhanced, ...(c.versions || []).map(v => v.data)].forEach(e => (e?.actions || []).forEach(unlink)); state.notes.unshift(c); save(); closeModal(); go('note/' + c.id); toast(t('events.duplicate.done')); break; }
    case 'clear-transcript': confirmModal({ title: t('events.clearTranscript.title'), text: t('events.clearTranscript.text', { count: n.transcript.length, title: esc(n.title) }), okLabel: t('events.clearTranscript.ok'), danger: true, onOk() { replaceContent(n, { lines: [] }); dropTranslation(n!); save(); void scrubStorage(); render(); toast(t('events.clearTranscript.done')); } }); break;
    case 'delete-note': deleteNote(n!); break;
    case 'trash-back': case 'trash-restore': case 'trash-delete': case 'trash-empty': onTrashClick(btn); break; // thùng rác (#316)
    case 'add-tag': startTagEdit(n.id); break; // chip đổi thành ô nhập tại chỗ (screens/tags.ts)
    case 'tag-pick': pickTag(btn); break; // mục trong menu gợi ý nhãn
    case 'remove-tag': removeNoteTag(n, btn.dataset.tag); break;
    case 'folder-suggest-accept': acceptNoteFolderSuggest(n); break; // dải gợi ý thư mục ở .meta-row (screens/folder-suggest.ts)
    case 'folder-suggest-dismiss': dismissNoteFolderSuggest(n); break;
    case 'add-action': n.enhanced.actions.push({ text: t('events.action.new'), owner: 'me', done: false }); if (n.enhanced.times && n.enhanced.times.actions) n.enhanced.times.actions.push(null); save(); render(); const at = n!.enhanced!.actions.length - 1; setTimeout(() => { const last = $(`[data-enh="actions"][data-index="${esc(at)}"]`); if (last) { last.focus(); document.getSelection().selectAllChildren(last); } }, 50); break;
    // Chỉ cho chuột; bàn phím Tab thẳng vào các nút. Nút mở khi focus ở trong, nên đóng là bỏ focus. mousedown không lấy focus (keepTyping)
    case 'task-more': { const acts = btn.nextElementSibling as HTMLElement; const at = document.activeElement as HTMLElement; if (acts.contains(at)) at.blur(); else acts.querySelector<HTMLElement>('button, .sel-box')?.focus(); break; }
    case 'remove-action': askRemoveAction(n!, +btn.dataset.index); break;
    case 'send-reminder': sendReminder(n!, btn); break;
    case 'reminders-stale': askRemoveStale(); break;
    case 'tpl-new': templateForm(null); break;
    case 'tpl-edit': templateForm(templateOf(btn.dataset.id)); break;
    case 'tpl-save': { const f = $('[data-form="template"]'); const v = validateTemplateForm(f); if (!v) { (f.querySelector('.has-error input, .has-error textarea') || f.name).focus(); return; } const id = btn.dataset.id; if (id) { Object.assign(templateOf(id), v); } else { state.templates.push({ id: uid('tpl'), ...v, builtin: false }); } save(); closeModal(); render(); toast(id ? t('events.tpl.saved') : t('events.tpl.created', { name: esc(v.name) })); break; }
    case 'tpl-default': { const id = btn.dataset.id; state.settings.defaultTemplate = id; save(); render(); const c = $(`[data-tpl-card][data-id="${CSS.escape(id)}"]`); if (c) focusTplCard(c); toast(t('events.tpl.defaultSet')); break; }
    case 'tpl-delete': { const tp = templateOf(btn.dataset.id); const i = state.templates.indexOf(tp); const wasDefault = state.settings.defaultTemplate === tp.id; const near = state.templates[i + 1] || state.templates[i - 1]; state.templates.splice(i, 1); if (wasDefault) state.settings.defaultTemplate = 'general'; const mem = dropRecurring(tp.id); if (near) ui.tplFocus = near.id; save(); render(); const nc = near && $(`[data-tpl-card][data-id="${CSS.escape(near.id)}"]`); if (nc) focusTplCard(nc); toast(t('events.tpl.deleted', { name: esc(tp.name) }), 'info', 5000, () => { state.templates.splice(i, 0, tp); if (wasDefault) state.settings.defaultTemplate = tp.id; state.settings.tplRecurring = { ...(state.settings.tplRecurring || {}), ...mem }; ui.tplFocus = tp.id; save(); render(); const rc = $(`[data-tpl-card][data-id="${CSS.escape(tp.id)}"]`); if (rc) focusTplCard(rc); toast(t('events.tpl.restored'), 'success', 1800); }); break; }
    case 'mic-test': void micTestToggle(); break;
    case 'reset-data': confirmModal({ title: t('events.resetDemo.title'), text: t('events.resetDemo.text') + askRemoveHtml(keysOf(allNotes()).length), okLabel: t('events.resetDemo.ok'), danger: true, onOk(root) { removeNow(removeChecked(root)); if (rec.active) recStop('user', { silentReview: true, discard: true }); dropHeld(); AudioDB.clear().catch(() => {}); void clearMedia(); Object.keys(audioURLs).forEach(k => { URL.revokeObjectURL(audioURLs[k]); delete audioURLs[k]; }); localStorage.removeItem(STORE_KEY); dropDraft(); clearStoreIssue(); replaceState(migrate(fresh())); save(); staleScrub(); void scrubStorage(); go('home'); render(); void applySavedShortcut(); toast(t('events.resetDemo.done'), 'info'); } }); break;
    case 'wipe-all': {
      const count = allNotes().length; const files = allNotes().filter(x => x.audio).length; // cả thùng rác (#316)
      // Đang lưu bản Markdown (#165): hỏi có xoá cả các file trong thư mục không (mặc định giữ)
      const mdDir = mdFolderDir();
      const mdAsk = mdDir ? `</p><p><label class="od-row" style="--od-gap:8px"><input type="checkbox" id="wipe-md-files"><span>${t('events.wipe.mdFiles', { dir: esc(mdDir) })}</span></label>` : '';
      confirmModal({ title: t('events.wipe.title'), text: t('events.wipe.text', { count, audio: files }) + mdAsk + askRemoveHtml(keysOf(allNotes()).length), okLabel: t('events.wipe.ok'), danger: true, onOk(root) { removeNow(removeChecked(root)); const mdFiles = !!root.querySelector<HTMLInputElement>('#wipe-md-files')?.checked; void wipeAll({ mdFiles }).then(ok => ok ? toast(t('events.wipe.done'), 'info') : toast(t('events.wipe.partial'), 'error', 8000)); } });
      break;
    }
    case 'settings-jump': break; // để link hash chạy tự nhiên
  }
}
/* Nhấp đúp tên thư mục ở thanh bên (hoặc menu kéo): đổi tên ngay tại chỗ */
export function onDblClick(e) {
  // Nhấp đúp vào chữ của một dòng lời thoại: sửa tại chỗ (#153)
  const tx = e.target && e.target.closest ? e.target.closest('#transcript-list .t-line[data-i] .t-text:not(.is-editing)') : null;
  if (tx) { const list = tx.closest('#transcript-list'); e.preventDefault(); startEdit(list.dataset.note, +tx.closest('.t-line').dataset.i); return; }
  const b = e.target && e.target.closest ? e.target.closest('[data-action="go-folder"]') : null;
  if (!b || !b.closest('#sidebar, #drawer')) return;
  e.preventDefault(); startFolderEdit(b.dataset.folder);
}
