import { usingKeyboard } from '../overlays/focus';
import { getDiarizeModels } from '../desktop/diarize-models';
import { voicesToggle } from '../desktop/voice-profiles';
import { provList } from '../ai/providers';
import { compareBody } from '../ai/versions';
import { detectCfg, setMeetChoice } from '../config/detect';
import { privCfg } from '../config/privacy';
import { recCfg } from '../config/recording';
import { $, esc } from '../core/dom';
import { morph } from '../core/morph';
import { rec, state, ui } from '../core/state';
import { changeUiLang } from '../core/locale';
import { t } from '../i18n';
import { applyPaper, applyTheme } from '../core/theme';
import { toast } from '../core/toast';
import { moveNote } from '../data/folders';
import { noteById } from '../data/query';
import { flushSave, save, saveSoon } from '../data/save';
import { pal, paletteItems, renderPaletteList } from '../overlays/palette';
import { purgeOldAudio } from '../recording/files';
import { precheckSwitchMic } from '../recording/precheck';
import { render, route } from '../router';
import { saveAIForm } from '../screens/ai';
import { sendAsk } from '../screens/ask';
import { dropDecision, keepDecision, patchTask, refreshRestTools, sendChat } from '../screens/editor';
import { homeTicked } from '../screens/home';
import { clearInlineError, commitFolderEdit } from '../screens/folders';
import { ob, setObLang } from '../screens/onboarding';
import { finishOnboarding } from './click';
import { tagEditFocusOut, tagEditInput, tagMenuFocusOut } from '../screens/tags';
import { validateTemplateForm } from '../screens/templates';
import { submitTerm } from '../screens/transcript-tr';
import { renderSidebar } from '../shell';
import { importFile } from '../transcript/import';
import { editFocusOut, findInput, newSpeakerSubmit } from '../transcript/edit';
import { restoreFromFile } from '../screens/restore';
import { toggleShortcut } from '../desktop/shortcut';
import { updatesToggle } from '../desktop/updates';
import { setActionText, setDue } from '../reminders/link';
import { dueTail, rawDueTail, withoutDueTail } from '../ai/due';
import { drawStrip } from '../screens/note-strip';
import { decisionEdited } from '../screens/quote';
import { setRemindersList, toggleReminders } from '../reminders/sync';

/* ---------- Mở/đóng các khối <details> Nâng cao: nhớ trạng thái qua mỗi lần vẽ lại ---------- */
export function onToggle(e) {
  const d = e.target; if (!d || d.tagName !== 'DETAILS') return;
  if (d.id === 's-advanced') ui.advOpen = d.open;
  else if (d.dataset.adv) ui.aiAdv = { ...(ui.aiAdv || {}), [d.dataset.adv]: d.open };
}

export function onChange(e) {
  const el = e.target; const a = el.dataset.action; const noteId = el.dataset.note; const n = noteId ? noteById(noteId) : null;
  // Ô chọn thư mục ở đầu ghi chú: vẽ lại cả màn để dòng tên thư mục và số đếm ở thanh bên cập nhật ngay (ô chọn giữ node nên giữ focus)
  // Tự chọn thư mục thì bỏ luôn gợi ý của AI, để về Không thư mục sau đó không hiện lại gợi ý cũ
  if (el.dataset.bind === 'folder') { moveNote(n, el.value); n.folderSuggest = null; save(); render(); return; }
  switch (a) {
    case 'toggle-action': { const act = n.enhanced.actions[+el.dataset.index]; act.done = el.checked; save(); (el.closest('.task-row') || el.closest('.action-row, .check')).classList.toggle('is-done', el.checked); if (route().name === 'home') homeTicked(el); if ((route().name === 'tasks' && ui.tasksStatus !== 'all') || route().name === 'person') setTimeout(render, 450); renderSidebar(); toast(el.checked ? t('events.action.done') : t('events.action.reopened'), 'info', 1500); break; }
    case 'set-owner': { const act = n?.enhanced?.actions[+el.dataset.index]; if (!act || el.value === '=') break; act.owner = el.value || 'me'; delete act.otherOwner; if (el.value) delete act.noOwner; else act.noOwner = true; save(); render(); if (!usingKeyboard()) setTimeout(() => { const at = document.activeElement as HTMLElement | null; if (at?.closest('.is-paged .task-acts')) at.blur(); }); break; } // #394: chọn bằng chuột xong thì đóng nhóm nút, để mở nó che hạn của việc dưới. // tên model giao hay "Chưa giao" không được đè lên người vừa chọn (#349, #350)
    case 'setting-toggle': { const key = el.dataset.key; if (key.includes('.')) { const [g, k] = key.split('.'); (g === 'privacy' ? privCfg() : g === 'recording' ? recCfg() : g === 'detect' ? detectCfg() : state.settings[g])[k] = el.checked; } else state.settings[key] = el.checked; save();
      // Bật Tách người nói (#56): model không có trong bản cài, tải lần đầu bật; vẽ lại để hiện dòng trạng thái tải
      if (key === 'recording.diarizeLocal') { if (el.checked) void getDiarizeModels(); render(); const sw = $(`[data-key="recording.diarizeLocal"]`); if (sw) sw.focus(); }
      // Hỏi khi có cuộc họp: hiện hay ẩn danh sách lựa chọn, bật tắt theo dõi micro (render gọi syncMeetingWatch)
      if (key === 'detect.on') { render(); $('[data-key="detect.on"]')?.focus(); }
      toast(t('common.settingSaved'), 'info', 1500); break; }
    case 'detect-choice': setMeetChoice(el.dataset.app, el.value); toast(t('common.settingSaved'), 'info', 1500); break;
    case 'detect-show': detectCfg().popup = el.value !== 'notice'; save(); toast(t('common.settingSaved'), 'info', 1500); break;
    case 'audio-import': importFile(el.files && el.files[0]); break;
    case 'backup-import': void restoreFromFile(el.files && el.files[0]); break; // Cài đặt › Dữ liệu › Khôi phục (#91)
    case 'shortcut-toggle': void toggleShortcut(el.checked); break; // Cài đặt › Phím tắt: bật/tắt đăng ký ở tiến trình chính (#82)
    case 'reminders-toggle': toggleReminders(el.checked); toast(t('common.settingSaved'), 'info', 1500); break; // Cài đặt › Lịch: gửi việc sang Lời nhắc (#156)
    case 'voices-toggle': voicesToggle(el.checked); break; // Cài đặt › Quyền riêng tư: nhận giọng người đã đặt tên (#154)
    case 'reminders-list': setRemindersList(el.value); toast(t('common.settingSaved'), 'info', 1500); break;
    case 'updates-toggle': void updatesToggle(el.checked); break; // Cài đặt › Updates: công tắc tự kiểm (electron/updater.ts)
    case 'cmp-sel': { const a = $('#cmp-a').value, b = $('#cmp-b').value; const body = $('#cmp-body'); if (body) morph(body, compareBody(n, a, b)); break; } // ô chọn giữ node nên giữ focus, hai cột giữ chỗ cuộn
    case 'chat-on': { const box = $('#ai-chat-model-wrap'); if (box) box.hidden = !el.checked; break; }
    case 'radio-card': { const grp = el.closest('.src-grid'); if (grp) grp.querySelectorAll('.src-card').forEach(c => c.classList.toggle('is-selected', c.contains(el))); break; }
    case 'ob-lang': setObLang(el.value); break;
    case 'pc-mic': precheckSwitchMic(el.value); break;
    case 'rec-speaker': rec.speaker = el.value; toast(t('events.speaker.changed'), 'info', 1200); break;
    case 'setting-select': if (el.dataset.key.startsWith('privacy.')) { privCfg()[el.dataset.key.split('.')[1]] = el.value; save(); toast(t('common.settingSaved'), 'info', 1500); break; } if (el.dataset.key.startsWith('recording.')) { const k = el.dataset.key.split('.')[1]; recCfg()[k] = /^(silenceMin|maxMin|keepDays)$/.test(k) ? +el.value : el.value; save(); if (k === 'keepDays') purgeOldAudio(); if (k === 'quality' || k === 'keepDays') { const id = el.id; render(); const f = $('#' + id); if (f) f.focus(); } toast(t('common.settingSaved'), 'info', 1500); break; }
      if (el.dataset.key === 'uiLang') { const id = el.id; changeUiLang(el.value); const f = $('#' + id); if (f) f.focus(); break; }
      // Tự chọn ngôn ngữ cuộc họp, kể cả Tự nhận diện (#318): từ đây không đổi theo giao diện; vẽ lại để bỏ câu đó ở ô Ngôn ngữ
      if (el.dataset.key === 'language' && state.settings.languageFollowsUi) { const id = el.id; delete state.settings.languageFollowsUi; state.settings.language = el.value; save(); render(); const f = $('#' + id); if (f) f.focus(); toast(t('common.settingSaved'), 'info', 1500); break; }
      state.settings[el.dataset.key] = el.value; save(); if (el.dataset.key === 'theme') { applyTheme(); render(); const ts = $('#theme-select'); if (ts) ts.focus(); } toast(t('common.settingSaved'), 'info', 1500); break;
    // Giấy ghi chú (#211): chỉ đổi data-paper trên <html>, không vẽ lại (giữ focus ở thẻ vừa chọn, ghi chú đang mở đổi ngay)
    case 'setting-paper': state.settings.notePaper = el.value; save(); applyPaper(); toast(t('common.settingSaved'), 'info', 1500); break;
    case 'share-vis': n.share.visibility = el.value; save(); toast(el.value === 'me' ? t('events.share.onlyMe') : t('events.share.updated'), 'info', 1800); break;
  }
}

let searchTimer = null;
export function onInput(e) {
  const el = e.target;
  if (el.id === 'ai-llm-temp') { const v = $('#ai-temp-val'); if (v) v.textContent = el.value; return; }
  // Ô tên thư mục (thanh bên hoặc trong menu): gõ tiếp sau khi báo lỗi thì bỏ lỗi
  if (el.dataset && (el.dataset.folderEdit !== undefined || el.dataset.folderMenuNew !== undefined)) { clearInlineError(el); return; }
  // Ô nhập nhãn tại chỗ: bỏ lỗi, cập nhật menu gợi ý
  if (el.dataset && el.dataset.tagEdit !== undefined) { tagEditInput(el); return; }
  // Thanh tìm và thay của lời thoại (#153)
  if (el.dataset && el.dataset.tfind) { findInput(el); return; }
  // Câu hỏi đang gõ: giữ theo ghi chú, bắt đầu ghi hay đóng Hỏi đáp rồi mở lại vẫn còn (#329)
  if (el.id === 'chat-input') { (ui.chatDraft ??= {})[el.form.dataset.note] = el.value; return; }
  // Ô tên ở màn chào: ghi mỗi phím, để lần vẽ lại màn (đổi giao diện, đổi ngôn ngữ) không mất chữ đang gõ
  if (el.id === 'ob-name') { ob.name = el.value; return; }
  if (el.id === 'palette-input') { pal.q = el.value; pal.idx = 0; pal.items = paletteItems(pal.q); renderPaletteList(); return; } const bind = el.dataset.bind; const n = el.dataset.note ? noteById(el.dataset.note) : null;
  // Hai ô này chạy theo từng phím: lưu gộp (#71), rời ô hay đóng trang thì lưu ngay (data/save.ts)
  // Tiêu đề một dòng (#236): chữ dán hay thả có xuống dòng thì đổi thành dấu cách, giữ vị trí con trỏ (cùng độ dài)
  if (bind === 'title' && n && /[\r\n]/.test(el.value)) { const p = el.selectionStart; el.value = el.value.replace(/[\r\n]/g, ' '); el.setSelectionRange(p, p); }
  if (bind === 'title' && n) { n.title = el.value.trim() || t('common.untitledNote'); saveSoon({ id: n.id, field: 'title', value: n.title }); return; }
  if (bind === 'raw' && n) { n.raw = el.value; saveSoon({ id: n.id, field: 'raw', value: n.raw }); refreshRestTools(n); return; } // #186: nút chính đổi theo nội dung
  if (el.dataset.action === 'notes-search') { ui.searchQuery = el.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => { const pos = el.selectionStart; render(); const sc = $('.screen'); if (sc) sc.style.animation = 'none'; const s = $('#notes-search'); if (s) { s.focus(); s.setSelectionRange(pos, pos); } }, 220); }
}
/** Rời một ô của biên bản: lưu chữ, vá đúng dòng vừa sửa (không vẽ lại màn, screens/editor.ts).
    Đổi sang app khác cũng bắn focusout nhưng ô còn đang sửa: chỉ lưu chữ, không ghi đè ô, không coi ô trống là xoá.
    Phần còn lại làm ở lần rời ô thật (#351). */
function minutesFocusOut(el: HTMLElement) {
  const n = noteById(el.dataset.note) as any; if (!n || el.getAttribute('contenteditable') !== 'true') return;
  const key = el.dataset.enh!; const v = el.textContent!.trim(); const i = +el.dataset.index!; const away = !document.hasFocus();
  if (away && !v) return;
  const av = (n.versions || []).find(x => x.id === n.vActive); if (av) av.edited = true;
  if (key === 'summary') n.enhanced.summary = v;
  else if (key === 'actions') { const a = n.enhanced.actions[i]; if (v !== withoutDueTail(a.text)) setActionText(n, a, v && dueTail(v) === null ? v + rawDueTail(a.text) : v); if (!away) patchTask(el, n, a); }
  else if (key === 'due') { const a = n.enhanced.actions[i]; if (v !== el.dataset.shown) { setDue(n, a, v); el.dataset.shown = v; } if (!away) patchTask(el, n, a); }
  else { if (key === 'decisions' && !v) keepDecision(n.enhanced, i, String(n.enhanced.decisions[i] || '')); if (key === 'decisions' && v && v !== String(n.enhanced.decisions[i] || '').trim()) decisionEdited(n, i); n.enhanced[key][i] = v; }
  save();
  // Quyết định vừa sửa: chữ trên cờ của dải đổi theo; xoá hết chữ là bỏ quyết định, các số sau dồn lại
  if (key === 'decisions') { if (v) drawStrip(); else dropDecision(el, n); }
}
export function onFocusOut(e) {
  const el = e.target; if (!el.dataset) return;
  // Rời ô tiêu đề hay ô ghi chú tay: lưu ngay phần vừa gõ đang chờ lưu gộp
  if (el.dataset.bind === 'title' || el.dataset.bind === 'raw') { flushSave(); return; }
  // Rời ô sửa dòng lời thoại (#153): lưu (đổi app thì giữ ô sửa, chữ rỗng thì huỷ)
  if (el.dataset.tedit !== undefined) { editFocusOut(); return; }
  // Rời ô đổi tên / tạo thư mục ở thanh bên: tên hợp lệ thì lưu, không thì bỏ (screens/folders.ts)
  if (el.dataset.folderEdit !== undefined) { commitFolderEdit(el, true); return; }
  // Rời ô nhãn (hoặc rời menu gợi ý của nó): chữ hợp lệ thì vẫn thêm, rồi đóng ô (screens/tags.ts)
  if (el.dataset.tagEdit !== undefined) { tagEditFocusOut(el, e.relatedTarget); return; }
  if (el.dataset.action === 'tag-pick') { tagMenuFocusOut(e.relatedTarget); return; }
  if (el.dataset.enh) minutesFocusOut(el);
  // Focus rời sang chính nút gửi thì để onSubmit báo lỗi: dòng lỗi hiện sớm đẩy nút xuống, chuột nhả ngoài nút và lần bấm bị mất
  if (el.name === 'name' && el.form && el.form.dataset.form === 'account' && !(e.relatedTarget && e.relatedTarget.form === el.form && e.relatedTarget.type === 'submit')) el.form.querySelector('[data-field="name"]').classList.toggle('has-error', !el.value.trim());
  if (el.form && el.form.dataset.form === 'template') validateTemplateForm(el.form);
}
export function onSubmit(e) {
  const f = e.target; e.preventDefault();
  switch (f.dataset.form) {
    // Enter trong ô tên của màn chào (#190) = bấm Bắt đầu dùng Tawny
    case 'ob-name': finishOnboarding(); break;
    case 'account': { const v = f.name.value.trim(); f.querySelector('[data-field="name"]').classList.toggle('has-error', !v); if (!v) { f.name.focus(); return; } const b = f.querySelector('button'); b.classList.add('is-loading'); setTimeout(() => { state.settings.name = v; save(); f.name.defaultValue = v; if (f.name.value.trim() === v) f.name.value = v; renderSidebar(); b.classList.remove('is-loading'); toast(t('events.account.renamed', { name: esc(v) })); }, 600); break; }
    case 'ai': { const pv = provList(f.dataset.slot).find(x => x.id === f.dataset.provider); if (saveAIForm(f)) { render(); toast(t('events.ai.using', { name: esc(pv.name) })); } break; }
    case 'ask': {
      // Xoá ô trước khi gửi (vẽ lại khung sau khi gửi không còn chữ cũ); chưa gửi được (đang trả lời câu trước, chưa chọn model) thì trả chữ lại
      const q = f.q.value; f.q.value = '';
      if (!sendAsk(f.dataset.scope, q)) { f.q.value = q; const now = document.getElementById('ask-input') as HTMLInputElement | null; if (now && now !== f.q) now.value = q; }
      break;
    }
    case 't-spk-new': newSpeakerSubmit(f); break;
    case 'term': { const n = noteById(f.dataset.note); if (n) submitTerm(f, n); break; }
    case 'chat': { const q = f.q.value; f.q.value = ''; if (ui.chatDraft) delete ui.chatDraft[f.dataset.note]; sendChat(f.dataset.note, q); break; }
    case 'template': { const btn = $('[data-action="tpl-save"]'); if (btn) btn.click(); break; }
  }
}
