import { setEditorPane } from '../core/pane';
import { chatReal } from '../ai/chat';
import { whisperProgressText, whisperRunning } from '../transcript/whisper';
import { llmLabel, sttLabel } from '../ai/providers';
import { needLLMModel } from '../ai/summary';
import { canSummarizeLocally, isLocalSummary } from '../ai/local-summary';
import { verMeta, versionData, versionsOf } from '../ai/versions';
import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { CLI_DEFAULT_MODEL, CLI_PROVIDERS } from '../config/defaults';
import { cliBridge, cliModels } from '../ai/cli';
import { isDesktop } from '../config/platform';
import { noteUnsavedHtml } from '../recording/disk-warn';
import { announce } from '../core/announce';
import { $, $$, esc, icon, IS_MAC, MOD_LABEL, setText } from '../core/dom';
import { nowHM, todayISO } from '../core/clock';
import { fmtBytes, fmtDate, fmtTimer, pad } from '../core/format';
import { rec, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { highlight, rangesIn, type SearchQuery } from '../data/search';
import { folders } from '../data/folders';
import { folderOf, noteById, personName, templateOf, uid, whoName } from '../data/query';
import { pickTemplate } from '../docs/templates';
import { detects, langDiffers, noteLang, trackLang, trackLangAuto, usedTrackLang } from '../data/meeting-lang';
import { save } from '../data/save';
import { dueTail, isDay, withoutDueTail } from '../ai/due';
import { ownerName, outsideOwner, unassigned } from '../data/people';
import { isSpeakerId } from '../data/speaker-names';
import { dueDate } from '../export/page-text';
import { proc } from '../processing';
import { noteMarkdown } from '../export';
import { focusables } from '../overlays/focus';
import { recHasTracks } from '../recording/capture';
import type { Note } from '../data/types';
import { type MenuItem, openMenu } from '../overlays/menu';
import { agentsAvailable } from '../agents/view';
import { openModal } from '../overlays/modal';
import { audioExt, audioURL } from '../recording/files';
import { textState, waitHtml, waitState } from '../transcript/wait';
import { attachTimes, lineTime, TIME_KEYS } from '../transcript/times';
import { exactSaid } from '../transcript/quotes';
import { audioGone, canPlay, drawStrip, gridTop, hasTimes, isMeeting, listenAudio, markAudioGone, numbered, playRate, rateLabel, RATES, stripHtml, voiceName, voices } from './note-strip';
import { ensureLine, markPlaying, tWindow, windowAttrs, windowLines } from '../transcript/window';
import { avatar, avatars, mascot, statusBadge } from '../shell/widgets';
import { barCurLine, barMatches, editingLine, lineEdited, summaryStale } from '../transcript/edit';
import { isGuess } from '../transcript/voice-names';
import { folderSuggestHtml } from './folder-suggest';
import { noteFolderItems } from './folders';
import { tagClusterHtml } from './tags';
import { langCode, WHISPER_LANGS, type WhisperLang } from '../transcript/whisper-lang';
import { lineReader } from '../transcript/translated';
import { rowText, rowView, termsItem, tMenuButton, trBarHtml } from './transcript-tr';
import { lineToolsHtml, rowClass, rowName, rowTr, stage, stageOn } from '../recording/live-stage';
import { canTranslate, translateMenuItem } from '../recording/live-translate';
import { recSpeakers, renderRecLive } from './rec-live';
import { render, route } from '../router';
import { getLocale, t } from '../i18n';
import { docHtml, docTabButton } from '../docs/view';
import { autoShotAvailable, autoShotOn } from '../media/auto-shot';
import { clipActive, clipLabel, previewHtml } from '../media/view';
import { MEDIA_RE } from '../media/store';
import { sumSections } from '../export/share-parts';
import { asksBeforeDelete } from '../events/trash';
import { inTrash, trashedById } from '../data/trash';

/* =====================================================================
   EDITOR
   ===================================================================== */
export function createNote() {
  // Cùng thứ tự chọn mẫu như ghi chú từ lịch, ghi âm (#159); các mục chèn sẵn là của đúng mẫu đã chọn
  const title = t('editor.newNoteTitle'); const pick = pickTemplate(title); const tpl = templateOf(pick.id);
  const n = { id: uid('n'), title, date: todayISO(), start: nowHM(), end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: tpl ? tpl.id : 'general', tplBy: pick.by, duration: 0, raw: tpl ? tpl.sections.map(s => s + '\n- ').join('\n\n') : '', transcript: [], enhanced: null, fresh: true };
  state.notes.unshift(n); save(); location.replace('#/note/' + n.id); return undefined;
}
export function renderEditor(arg) {
  const [id, qs] = arg.split('?'); const n = noteById(id);
  if (!n && trashedById(id)) { location.replace('#/trash/' + id); return undefined; } // nút Back, link từ Lời nhắc tới ghi chú đã xoá (#316)
  if (!n) { return `<section class="screen note-missing"><div class="empty">${mascot('sleep')}<h3>${t('editor.notFound.title')}</h3><p>${t('editor.notFound.body')}</p><a class="btn btn-primary" href="#/notes">${t('editor.notFound.back')}</a></div></section>`; }
  // Đang ghi đúng ghi chú này: màn riêng (#329)
  if (stageOn() && rec.noteId === n.id) return renderRecLive(n);
  if (isMeeting(n)) return renderMeeting(n);
  ui.tabNote = ''; if (ui.noteTab === 'analysis') ui.noteTab = 'mine';
  const otherRec = rec.active && rec.noteId !== n.id;
  const canEnhance = n.raw.trim().length > 0 || n.transcript.length > 0;
  const tab = (ui.noteTab === 'enhanced' && !n.enhanced) || (ui.noteTab === 'doc' && !n.doc) ? 'mine' : ui.noteTab;
  const f = folderOf(n.folder);
  const people = n.attendees.map(personName).join(', ');
  const when = [fmtDate(n.date), n.start, noteMinutes(n) ? t('common.minutes', { count: noteMinutes(n) }) : ''].filter(Boolean).join(', ');
  return `<section class="screen" aria-labelledby="note-title-input">
    <div class="editor">
      <div class="editor-head">
        <div class="note-crumb"><a class="btn btn-sm btn-ghost note-back" href="#/notes">${icon('back', 'icon icon-sm')}${t('editor.back')}</a><span class="od-fill"></span>${statusBadge(n)}${restToolsHtml(n, canEnhance, otherRec)}</div>
        <h1 class="sr-only" id="note-h1">${esc(n.title || t('editor.titlePlaceholder'))}</h1>
        <label class="sr-only" for="note-title-input">${t('editor.titleLabel')}</label>
        <textarea class="title-input" data-part="head" id="note-title-input" rows="1" data-bind="title" data-note="${esc(n.id)}" placeholder="${t('editor.titlePlaceholder')}">${esc(n.title)}</textarea>
        <div class="meta-row small">
          <span class="meta-who" data-part="people">${avatars(n.attendees, 5)}<span class="meta-people" title="${esc(people)}">${t('editor.meta.people', { count: n.attendees.length })}<span class="sr-only">: ${esc(people)}</span></span></span>
          <span class="meta-folder" data-part="folder"><label class="sr-only" for="folder-select">${t('editor.folder')}</label><select class="input select-inline" id="folder-select" data-bind="folder" data-note="${esc(n.id)}"><option value="" ${f ? '' : 'selected'}>${t('editor.noFolder')}</option>${folders().map(x => `<option value="${esc(x.id)}" ${x.id === n.folder ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></span>
          ${folderSuggestHtml(n)}
          <span class="meta-when" data-part="head">${esc(when)}</span>
          ${tagClusterHtml(n)}
        </div>
      </div>
      <div class="pane-switch"><div class="segmented" role="group" aria-label="${t('editor.pane.label')}">
        <button type="button" data-action="editor-pane" data-value="notes" aria-pressed="${ui.editorPane === 'notes'}">${icon('edit', 'icon icon-sm')}${t('editor.pane.notes')}</button>
        <button type="button" data-action="editor-pane" data-value="side" aria-pressed="${ui.editorPane === 'side'}">${icon(ui.chatOpen ? 'chat' : 'mic', 'icon icon-sm')}${ui.chatOpen ? t('editor.pane.chat') : t('editor.pane.transcript')}${n.transcript.length && !ui.chatOpen ? `<span class="chip-count">${n.transcript.length}</span>` : ''}</button>
      </div></div>
      ${noteUnsavedHtml(n)}<div class="editor-grid" data-pane="${esc(ui.editorPane)}">
        <div class="pane pane-notes">
          <div class="pane-head pane-head-tabs"><div class="tabs" role="tablist">
            <button class="tab" role="tab" aria-selected="${tab === 'mine'}" tabindex="${tab === 'mine' ? 0 : -1}" data-action="note-tab" data-value="mine">${icon('edit', 'icon icon-sm')}${t('editor.tab.mine')}</button>
            <button class="tab" role="tab" aria-selected="${tab === 'enhanced'}" tabindex="${tab === 'enhanced' ? 0 : -1}" data-action="note-tab" data-value="enhanced" ${n.enhanced ? '' : 'aria-disabled="true"'}>${icon('sparkles', 'icon icon-sm')}${t('editor.tab.summary')} ${n.enhanced ? '<span class="tab-dot" aria-hidden="true"></span>' : ''}</button>
            ${docTabButton(n, tab)}
          </div></div>
          ${tab === 'mine' ? '' : `<h2 class="sr-only" id="note-pane-h">${tab === 'enhanced' ? t('editor.tab.summary') : tab === 'analysis' ? t('editor.tab.analysis') : t('docs.tab')}</h2>`}<div class="pane-body" style="padding:0" ${tab === 'mine' ? '' : 'tabindex="0" role="region" aria-labelledby="note-pane-h"'}>${tab === 'enhanced' ? keptAreaHtml(n) + enhancedHtml(n) + sendExtraHtml(n) : tab === 'analysis' ? analysisHtml(n) : tab === 'doc' ? docHtml(n) : `<label class="sr-only" for="notes-area">${t('editor.notesArea.label')}</label><textarea class="notes-area" data-part="notes" id="notes-area" data-bind="raw" data-note="${esc(n.id)}" placeholder="${t('editor.notesArea.placeholder')}">${esc(n.raw)}</textarea>${previewHtml(n)}`}</div>
        </div>
        ${sidePaneHtml(n)}
      </div>
    </div>
  </section>`;
}
/** Ghi chú cuộc họp (#351): tên và một dòng dưới tên, dải cuộc họp, tờ biên bản bên trái, lời thoại bên phải.
    Cây .editor > (.editor-head > ô tên, .editor-grid > .pane-notes > .pane-body > ô ghi chú) giống màn đang ghi (rec-live.ts) và màn ghi chú
    thường: ô mà đổi cha hay bị dời thì mất ⌘Z. Dải và .editor-grid viết liền nhau vì cùng lý do. */
function renderMeeting(n) {
  dropStaleUndos();
  const otherRec = rec.active && rec.noteId !== n.id; const canEnhance = n.raw.trim().length > 0 || n.transcript.length > 0;
  // Mở ghi chú đã có biên bản: xem biên bản trước. Tab người dùng chọn sau đó giữ nguyên tới khi sang ghi chú khác
  if (ui.tabNote !== n.id) { ui.tabNote = n.id; if (n.enhanced && ui.noteTab !== 'doc') ui.noteTab = 'enhanced'; }
  if (ui.noteTab === 'analysis') ui.noteTab = 'enhanced';
  const tab = (ui.noteTab === 'enhanced' && !n.enhanced) || (ui.noteTab === 'doc' && !n.doc) ? 'mine' : ui.noteTab;
  const tabBtn = (id: string, label: string, extra = '') => `<button class="tab" role="tab" aria-selected="${tab === id}" tabindex="${tab === id ? 0 : -1}" data-action="note-tab" data-value="${esc(id)}" ${extra}>${label}</button>`;
  // Cửa sổ hẹp: ba tab trên một hàng thay cho hai hàng (khung, rồi tab)
  const one = (id: string, label: string, off = false) => { const on = id === 'side' ? ui.editorPane === 'side' : ui.editorPane !== 'side' && tab === id; return `<button type="button" class="tab" data-action="${id === 'side' ? 'editor-pane' : 'mt-tab'}" data-value="${esc(id)}" aria-pressed="${esc(on)}"${off ? ' aria-disabled="true"' : ''}>${label}</button>`; };
  const h2 = tab === 'enhanced' ? t('editor.tab.minutes') : t('docs.tab');
  return `<section class="screen" aria-labelledby="note-title-input">
    <div class="editor is-meet">
      <div class="editor-head"><a class="btn btn-icon btn-sm btn-ghost note-back" href="#/notes" aria-label="${t('editor.back')}" title="${t('editor.back')}">${icon('back', 'icon icon-sm')}</a>
        <h1 class="sr-only" id="note-h1">${esc(n.title || t('editor.titlePlaceholder'))}</h1>
        <label class="sr-only" for="note-title-input">${t('editor.titleLabel')}</label>
        <textarea class="title-input" data-part="head" id="note-title-input" rows="1" data-bind="title" data-note="${esc(n.id)}" placeholder="${t('editor.titlePlaceholder')}">${esc(n.title)}</textarea>
        ${metaRowHtml(n)}
        <div class="note-crumb">${restToolsHtml(n, canEnhance, otherRec)}</div></div>
      ${stripHtml(n)}${noteUnsavedHtml(n)}<div class="pane-switch"><div class="tabs" role="group" aria-label="${t('editor.pane.label')}">${one('enhanced', t('editor.tab.minutes'), !n.enhanced)}${one('side', ui.chatOpen ? t('editor.pane.chat') : t('editor.pane.transcript'))}${one('mine', t('editor.tab.mine'))}${n.doc ? one('doc', t('docs.tab')) : ''}</div></div><div class="editor-grid" data-pane="${esc(ui.editorPane)}" style="${esc(gridTop)}">
        <div class="pane pane-notes">
          <div class="pane-head pane-head-tabs"><div class="tabs" role="tablist">${tabBtn('enhanced', t('editor.tab.minutes'), n.enhanced ? '' : 'aria-disabled="true"')}${tabBtn('mine', t('editor.tab.mine'))}${n.doc ? tabBtn('doc', t('docs.tab')) : ''}</div></div>
          ${tab === 'mine' ? '' : `<h2 class="sr-only" id="note-pane-h">${h2}</h2>`}<div class="pane-body" ${tab === 'mine' ? '' : 'role="region" aria-labelledby="note-pane-h"'}>${tab === 'enhanced' ? keptAreaHtml(n) + enhancedHtml(n) + sendExtraHtml(n) : tab === 'doc' ? docHtml(n) : `${sumStateHtml(n)}<label class="sr-only" for="notes-area">${t('editor.notesArea.label')}</label><textarea class="notes-area" data-part="notes" id="notes-area" data-bind="raw" data-note="${esc(n.id)}" placeholder="${t('editor.notesArea.placeholder')}">${esc(n.raw)}</textarea>${previewHtml(n)}`}</div>
        </div>
        ${sidePaneHtml(n)}
      </div>
    </div>
  </section>`;
}
/** Dòng dưới tên: ngày giờ, độ dài, thư mục, nhãn, số người. Bấm vào thư mục hay nhãn để sửa. */
function metaRowHtml(n) {
  const f = folderOf(n.folder); const people = n.attendees.map(personName).join(', '); const mins = noteMinutes(n);
  const when = [fmtDate(n.date), n.start].filter(Boolean).join(', ') + (mins ? ` · ${t('common.minutes', { count: mins })}` : '');
  // File chữ (#164) ghi tên file; có lời thoại mà không có file ghi âm thì nói rõ, vì dải không có nút phát
  const src = n.tsource === 'file' && n.transcriptFile ? t('editor.src.file', { file: esc(n.transcriptFile.name) }) : !n.audio && n.transcript.length ? t('editor.strip.noAudio') : '';
  const st = n.enhanced ? '' : statusBadge(n);
  return `<div class="meta-row small">
          <span class="meta-when" data-part="head">${esc(when)}</span>${src ? `<span class="meta-src">${src}</span>` : ''}
          <span class="meta-folder" data-part="folder"><label class="sr-only" for="folder-select">${t('editor.folder')}</label><select class="input select-inline" id="folder-select" data-bind="folder" data-note="${esc(n.id)}"><option value="" ${f ? '' : 'selected'}>${t('editor.noFolder')}</option>${folders().map(x => `<option value="${esc(x.id)}" ${x.id === n.folder ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></span>
          ${folderSuggestHtml(n)}
          ${tagClusterHtml(n)}
          <span class="meta-who" data-part="people"><span class="meta-people" title="${esc(people)}">${t('editor.meta.people', { count: n.attendees.length })}<span class="sr-only">: ${esc(people)}</span></span></span>
          ${st}
        </div>`;
}
/** Đang viết biên bản, hay lần viết gần nhất bị lỗi: ngay trên ghi chú của tôi. '' khi không có gì để báo. */
const sumState = n => (n.enhanced ? '' : proc.noteId === n.id && proc.kind === 'sum' ? 'busy' : n.sumFail ? 'fail' : '');
function sumStateHtml(n) {
  const st = sumState(n); const busy = st === 'busy'; const off = (on: boolean) => (on ? '' : ' hidden');
  return `<div class="sum-state" id="sum-state" data-note="${esc(n.id)}" data-state="${esc(st)}"${off(!!st)}><h2 aria-live="polite">${st ? t(busy ? 'editor.strip.writing' : 'editor.strip.failed') : ''}</h2>
    <span class="sum-time"${off(busy)} id="${busy ? 'proc-time' : 'sum-time'}">${busy ? fmtTimer(Math.round((Date.now() - proc.t0) / 1000)) : ''}</span><button type="button" class="sum-link" data-action="proc-cancel"${off(busy)}>${t('editor.strip.cancel')}</button>
    <span class="sum-dots" aria-hidden="true"${off(busy)}><i></i></span><span class="small sum-detail"${off(busy)} id="${busy ? 'proc-detail' : 'sum-detail'}">${busy ? esc(proc.detail) : ''}</span>
    <span class="sum-acts"${off(st === 'fail')}><button type="button" class="btn btn-primary" data-action="sum-retry" data-note="${esc(n.id)}">${icon('refresh', 'icon icon-sm')}<span>${t('editor.strip.retry')}</span></button><button type="button" class="sum-link" data-action="sum-local" data-note="${esc(n.id)}"${off(st === 'fail' && canSummarizeLocally(n))}>${t('editor.strip.quick')}</button></span></div>`;
}
/** Bắt đầu, xong hay lỗi khi viết biên bản: vá khung báo tại chỗ, vì người dùng có thể đang gõ ghi chú ngay dưới (không gỡ node, #233) */
export function patchSumState() {
  const el = $('#sum-state') as HTMLElement | null; const n = el && noteById(el.dataset.note); if (!el || !n) return;
  const tpl = document.createElement('template'); tpl.innerHTML = sumStateHtml(n); patchNode(el, tpl.content.firstElementChild!);
  refreshRestTools(n); drawStrip();
}
/** Mở Gửi biên bản từ Ghi chú của tôi thì màn sang tab Tóm tắt; ô ghi chú ở lại trong trang (ẩn) để ⌘Z và con trỏ còn nguyên khi quay về.
    Trong .pane, h2 và .pane-body phải liền nhau: có khoảng trắng ở giữa thì idiomorph dời .pane-body, và dời ô là mất ⌘Z. */
const keptAreaHtml = n => (ui.send?.area && ui.send.id === n.id ? `<label hidden for="notes-area"></label><textarea hidden class="notes-area" id="notes-area" data-bind="raw" data-note="${esc(n.id)}">${esc(n.raw)}</textarea>` : '');
/** Bảng Chọn phần đưa vào đang mở (export/share-dialog.ts): Ghi chú của tôi và ảnh nằm ở tab khác, nên hiện dưới bản tóm tắt để thấy
    trước khi gửi. Chỉ để đọc; ô ghi chú vẫn ở tab của nó. */
function sendExtraHtml(n) {
  if (!ui.send?.panel || ui.send.id !== n.id) return '';
  const raw = n.raw.trim().replace(MEDIA_RE, (_m, cap) => `[${cap || t('media.caption.default')}]`); const media = previewHtml(n);
  return raw || media ? `<div class="send-extra">${raw ? `<section data-part="notes"><h3>${t('exporter.myNotes')}</h3><div class="send-notes">${esc(raw)}</div></section>` : ''}${media}</div>` : '';
}
type Found = { sq: SearchQuery; tab: string };
/** Chữ của biên bản có từ khoá: từng mục sửa được, kèm các đoạn khớp */
const foundInMinutes = (sq: SearchQuery) => $$('.enhanced [data-enh]').map((el: HTMLElement) => ({ el, ...rangesIn(el.textContent || '', sq) })).filter(x => x.ranges.length);
/** Mở từ kết quả tìm (#395): đưa chữ khớp vào tầm nhìn. Ghi chú của tôi là ô nhập: đặt con trỏ ngay sau chữ khớp, trình duyệt cuộn tới con
    trỏ khi ô nhận focus. Không chọn chữ khớp: phím kế tiếp sẽ thay mất chữ đó. */
export function revealFound({ sq, tab }: Found) {
  if (tab === 'mine') {
    const area = $('#notes-area') as HTMLTextAreaElement | null; const at = area && rangesIn(area.value, sq).best; if (!at) return;
    area.setSelectionRange(at[1], at[1]); area.focus();
    // Còn giữ Enter từ ⌘K: các phím lặp không được thêm dòng vào ghi chú
    const held = (e: KeyboardEvent) => { if (e.repeat) e.preventDefault(); else area.removeEventListener('keydown', held); }; area.addEventListener('keydown', held); return;
  }
  const hits = foundInMinutes(sq); (hits.find(x => x.all) || hits[0])?.el.scrollIntoView({ block: 'center' });
}
/** Tô chữ khớp trong biên bản. Các mục này sửa được tại chỗ nên không chèn thẻ <mark>: chỉ đăng ký vùng tô, chữ trên trang giữ nguyên (states.css) */
export function markFound() {
  if (typeof Highlight !== 'function' || !CSS.highlights) return;
  const f = ui.tFind as Found | null; CSS.highlights.delete('found'); if (f?.tab !== 'enhanced') return;
  const ranges = foundInMinutes(f.sq).flatMap(({ el, ranges }) => { const text = el.firstChild; return el.childNodes.length === 1 && text instanceof Text ? ranges.map(([a, b]) => { const r = new Range(); r.setStart(text, a); r.setEnd(text, b); return r; }) : []; });
  if (ranges.length) CSS.highlights.set('found', new Highlight(...ranges));
}
/** Số phút của cuộc họp cho dòng meta: file ghi âm nếu có, không thì thời lượng đã lưu. 0 thì không ghi. */
export function noteMinutes(n) { return Math.round(n.audio ? n.audio.duration / 60 : n.duration || 0); }
/** Ghi chú đã có nội dung thật: lời thoại, hay ghi chú tay ngoài khung mục của mẫu (ghi chú mới có sẵn tên mục và "- "). */
export function noteHasContent(n) {
  if (n.transcript.length) return true;
  const tp = templateOf(n.template); const heads = new Set(tp ? tp.sections.map(s => s.trim()) : []);
  return n.raw.split('\n').some(l => { const s = l.trim().replace(/^[-*•]\s*/, '').trim(); return s && !heads.has(s); });
}
/* #186: lúc nghỉ chỉ còn Ghi âm, Tóm tắt (khi chưa có bản tóm tắt), Gửi biên bản hoặc Xuất, ⋯. Nút chính (sticker) chỉ khi có đúng một bước tiếp:
   ghi chú trống thì Ghi âm, có nội dung mà chưa tóm tắt thì Tóm tắt. Đã tóm tắt: Gửi biên bản là nút chính (#350); Tóm tắt lại, Mẫu, Thử model
   khác nằm trong menu ⋯. Hỏi về cuộc họp ở đầu khung Lời thoại. */
function restToolsHtml(n, canEnhance, otherRec) {
  // Ghi âm khi đã có bản ghi hoặc lời thoại là ghi mới, thay cái cũ (recording/capture.ts askReplace), nên nhãn cùng chữ với hộp xác nhận (Record again / Ghi âm mới)
  const hasRecording = !!n.audio || n.transcript.length > 0;
  // Đã có file ghi âm (chưa chép lời) thì không còn là ghi chú trống: Ghi âm không là nút chính, Tóm tắt hiện (mờ tới khi có nội dung)
  const empty = !noteHasContent(n) && !n.enhanced && !hasRecording;
  const recBtn = `<button class="btn ${empty ? 'btn-primary' : 'btn-ghost'}" data-action="rec-start" data-note="${esc(n.id)}" aria-keyshortcuts="R" ${otherRec ? `aria-disabled="true" title="${t('editor.rec.otherActive')}"` : ''}>${icon('mic', 'icon icon-sm')}<span${empty ? '' : ' class="btn-text"'}>${hasRecording ? t('editor.rec.again') : t('editor.rec.start')}</span></button>`;
  // Đang chờ lời thoại (#321): chưa có gì để tóm tắt thì không hiện nút mờ, tóm tắt tự chạy sau khi có lời thoại
  const waits = !!waitState(n);
  // Bản ghi chưa chép xong và không có gì tự chạy (#358): nút chính là Tạo lời thoại ở khung Lời thoại
  const noText = n.tsource === 'whisper-pending' && textState(n) === 'none';
  const sumBtn = n.enhanced || empty || (waits && !canEnhance) ? ''
    : `<button class="btn ${canEnhance && !noText ? 'btn-primary' : ''}" data-action="enhance" data-note="${esc(n.id)}" aria-keyshortcuts="${IS_MAC ? 'Meta+Enter' : 'Control+Enter'}" ${canEnhance ? '' : 'aria-disabled="true"'} title="${canEnhance ? t('editor.enhance.title', { keys: MOD_LABEL }) : t('editor.enhance.needContent')}">${icon('sparkles', 'icon icon-sm')}<span>${t('editor.enhance.run')}</span>${canEnhance ? '' : `<span class="sr-only">. ${t('editor.enhance.needContent')}</span>`}</button>`;
  // Ghi chú cuộc họp đã có biên bản: chỉ còn Gửi biên bản và ⋯, Ghi âm mới nằm trong ⋯. Đang viết hay viết lỗi thì Tóm tắt nhường cho nút trong tờ biên bản (#351)
  // Tóm tắt nhanh: nút chính là Chọn AI để viết, ngay trong tờ biên bản (#394)
  const meet = isMeeting(n); const st = meet ? sumState(n) : ''; const noAi = isLocalSummary(n.enhanced);
  const key = [empty, !!n.enhanced, canEnhance, otherRec, hasRecording, waits, noText, !!st, noAi].map(Number).join('');
  return `<div class="toolbar" role="toolbar" aria-label="${t('editor.toolbar')}" data-tools="${esc(key)}">${meet && n.enhanced ? '' : recBtn}${st ? '' : sumBtn}
    ${n.enhanced ? `<button class="btn ${noText || noAi ? '' : 'btn-primary'}" data-action="open-share" data-note="${esc(n.id)}" aria-haspopup="menu">${icon('send', 'icon icon-sm')}<span>${t('editor.send.button')}</span></button>`
    : `<button class="btn btn-ghost" data-action="open-share" data-note="${esc(n.id)}" aria-haspopup="menu">${icon('download', 'icon icon-sm')}<span class="btn-text">${t('editor.export')}</span></button>`}
    <button class="btn btn-icon btn-ghost" data-action="open-note-menu" data-note="${esc(n.id)}" aria-label="${t('editor.moreOptions')}" aria-haspopup="menu">${icon('dots', 'icon icon-sm')}</button></div>`;
}
/** Gõ vào ô ghi chú: ghi chú trống ↔ có nội dung đổi nút chính (Ghi âm ↔ Tóm tắt), nên vẽ lại riêng thanh công cụ lúc nghỉ.
    Chỉ đổi khi markup khác, focus đang ở ô ghi chú nên không mất. Đang ghi thì thanh ghi không đổi.
    #233: sửa tại chỗ, không thay node trong lúc gõ. Chromium đóng nhóm hoàn tác của ô đang gõ khi một node bị gỡ khỏi trang
    (outerHTML, innerHTML, morph() đều gỡ node), nên ⌘Z sau đó chỉ bỏ phần gõ sau chữ đầu. Đổi thuộc tính, đổi chữ và thêm
    node thì không. Nút không còn dùng được ẩn bằng hidden; lần vẽ màn sau (morph) mới gỡ hẳn. */
export function refreshRestTools(n) {
  const bar = $('.note-crumb > .toolbar') as HTMLElement | null; if (!bar || (rec.active && rec.noteId === n.id)) return;
  const otherRec = rec.active && rec.noteId !== n.id; const canEnhance = n.raw.trim().length > 0 || n.transcript.length > 0;
  const html = restToolsHtml(n, canEnhance, otherRec); const key = /data-tools="(\d+)"/.exec(html)![1];
  if (bar.dataset.tools === key) return;
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  const next = tpl.content.firstElementChild as HTMLElement;
  const want = Array.from(next.children) as HTMLElement[]; const actions = want.map(b => b.dataset.action);
  for (const b of Array.from(bar.children) as HTMLElement[]) if (!actions.includes(b.dataset.action)) b.hidden = true;
  want.forEach((nb, i) => {
    const ob = (Array.from(bar.children) as HTMLElement[]).find(b => b.dataset.action === nb.dataset.action);
    if (!ob) { bar.insertBefore(nb, (Array.from(bar.children) as HTMLElement[]).find(b => actions.indexOf(b.dataset.action) > i) || null); return; }
    patchNode(ob, nb);
  });
  bar.dataset.tools = key;
}
/** Cho node `old` khớp `nu`: chép thuộc tính và chữ, đi vào node con cùng thẻ, thêm node con mới. Node con thừa (dòng sr-only
    "cần nội dung") không gỡ mà ẩn: phần tử đặt `hidden`, chữ đặt rỗng. Gỡ bất kỳ node nào trong lúc gõ làm Chromium đóng nhóm
    hoàn tác (#233, UNDO-06: ghi chú có file ghi âm, chưa có lời thoại). Lần sau cần lại node đó thì nhánh chép thuộc tính bỏ `hidden`. */
function patchNode(old: Node, nu: Node) {
  if (old.nodeType === Node.TEXT_NODE) { if (old.nodeValue !== nu.nodeValue) old.nodeValue = nu.nodeValue; return; }
  if (!(old instanceof Element) || !(nu instanceof Element)) return;
  for (const a of Array.from(old.attributes)) if (!nu.hasAttribute(a.name)) old.removeAttribute(a.name);
  for (const a of Array.from(nu.attributes)) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
  const want = Array.from(nu.childNodes);
  want.forEach((c, i) => {
    const o = old.childNodes[i];
    if (o && o.nodeName === c.nodeName) patchNode(o, c); else old.insertBefore(c.cloneNode(true), o || null);
  });
  for (let i = want.length; i < old.childNodes.length; i++) {
    const o = old.childNodes[i];
    if (o instanceof Element) { if (!o.hasAttribute('hidden')) o.setAttribute('hidden', ''); } else if (o.nodeValue) o.nodeValue = '';
  }
}
/** Bản đang hiện ở tờ biên bản; old: bản cũ, chỉ xem. Dải cuộc họp đánh số cờ theo đúng bản này. */
export function viewedSummary(n): { e: any; old: boolean } | null {
  if (!n.enhanced) return null; const { ver } = viewedVersion(n); const old = !!ver && ver.id !== n.vActive;
  return { e: old ? versionData(n, ver) || n.enhanced : (ver && versionData(n, ver)) || n.enhanced, old };
}
/** Phiên bản đang xem: id trong ui.viewVer, thiếu thì bản đang dùng. */
function viewedVersion(n) {
  const vs = versionsOf(n); const viewId = (ui.viewVer || {})[n.id] || n.vActive; let vi = vs.findIndex(v => v.id === viewId); if (vi < 0) vi = vs.length - 1;
  return { vs, vi, ver: vs[vi] };
}
// Nhà cung cấp · model: biết ngay bản này chạy trên máy hay gửi ra ngoài
const verWho = v => verMeta(v).who;
/** Dòng gợi ý "Bấm vào chữ để sửa…" chỉ hiện lần đầu (#186): lần vẽ đầu ghi nhớ vào cài đặt, rồi giữ trên đúng ghi chú đó
    trong phiên này (vẽ lại khi đang đọc không làm dòng biến mất). */
function showEnhHint(n) {
  if (ui.enhHintNote === n.id) return true;
  if (state.settings.enhHintSeen) return false;
  state.settings.enhHintSeen = true; ui.enhHintNote = n.id; queueMicrotask(save); return true;
}
/** Chưa Kết nối lần nào (pstatus rỗng) thì chưa có model nào để chọn, nên không có "Thử model khác" (SS-01) */
const canRedo = () => Object.keys(aiCfg().pstatus || {}).length > 0;
/** Menu con Phiên bản trong ⋯ (#351): các bản, So sánh, Thử model khác */
function versionItems(n): MenuItem[] {
  const { vs, vi } = viewedVersion(n); const data = { note: n.id };
  return [
    ...vs.map((v, i) => ({ label: `${t('editor.ver.short', { n: i + 1, total: vs.length })} · ${verWho(v)}${v.edited ? ' · ' + t('editor.ver.edited') : ''}`, action: 'ver-view', data: { note: n.id, id: v.id }, checked: i === vi, hint: v.id === n.vActive ? t('editor.ver.active') : verMeta(v).when })),
    ...(vs.length > 1 ? [{ label: t('editor.ver.compare'), icon: 'tasks', action: 'ver-compare', data, dialog: true, sepBefore: true }] : []),
  ];
}
export const recMenuLabel = n => t(recHasTracks(n) ? 'editor.rec.captureLang' : 'editor.rec.capture');
/** Hai mục đổi ngôn ngữ của từng track trong menu "+" (#287) */
function recLangItems(n: Note): MenuItem[] {
  if (!recHasTracks(n)) return [];
  return (['me', 'them'] as const).map(track => {
    const lang = trackLang(n, track);
    return { label: t(track === 'me' ? 'editor.rec.langYou' : 'editor.rec.langOthers'), icon: 'globe', sepBefore: track === 'me', hint: lang === 'auto' ? t('editor.rec.langAuto') : trackLangAuto(n, track) ? t('editor.rec.langFound', { lang: t(`editor.rec.langName.${lang}`) }) : t(`editor.rec.langName.${lang}`),
      sub: () => WHISPER_LANGS.map(l => ({ label: t(`editor.rec.langName.${l}`), checked: trackLang(n, track) === l, action: 'rec-lang', data: { note: n.id, track, lang: l } })) };
  });
}
/** Menu "+" của thanh ghi âm: chụp và quay màn hình (hành động media-shot, media-clip ở events/content.ts), ngôn ngữ của từng track */
export function recCaptureMenu(noteId, btn: HTMLElement) {
  const data = { note: noteId }; const n = noteById(noteId);
  openMenu(btn, [
    { label: t('media.shot.button'), icon: 'plus', action: 'media-shot', data },
    { label: clipLabel(), icon: clipActive(noteId) ? 'stop' : 'play', action: 'media-clip', data },
    ...(autoShotAvailable() ? [{ label: t(autoShotOn() ? 'media.auto.stop' : 'media.auto.start'), icon: autoShotOn() ? 'stop' : 'template', action: 'media-auto', data }] : []),
    // Màn đang ghi không có khung Lời thoại với hai nút này (#329)
    ...(n?.transcript.length ? [{ label: t('transcript.find.open'), icon: 'search', action: 't-find-open', data, sepBefore: true }, { label: t('editor.t.copy'), icon: 'copy', action: 'copy-transcript', data }] : []),
    ...(n ? recLangItems(n) : []),
    ...(n && canTranslate(n) ? [termsItem(n)] : []),
    ...(n && innerWidth < 768 && canTranslate(n) ? [translateMenuItem()] : []),
    // Cửa sổ hẹp: ô chọn người nói không có chỗ trên thanh
    ...(n && innerWidth < 768 ? recSpeakers(n).map((s, i) => ({ label: s.label, checked: s.on, action: 'rec-speaker-set', data: { id: s.id }, sepBefore: !i })) : []),
  ], { label: n ? recMenuLabel(n) : t('editor.rec.capture') });
}
/** Dấu chấm sau tên ghi chú trong câu chào của Hỏi đáp: tên đã kết thúc bằng dấu câu thì không thêm (#236, "planning!.") */
export function endDot(title: string) { return /[.!?…]$/.test(String(title || '').trim()) ? '' : '.'; }
export function transcriptPaneHtml(n) {
  const wait = waitState(n);
  // Lời thoại dài chỉ render một cửa sổ dòng quanh chỗ đang xem (transcript/window.ts, #72)
  const w = n.transcript.length ? tWindow(n) : null; const lines = w ? windowLines(n, w) : '';
  const body = lines ? `<div class="transcript" data-part="transcript" id="transcript-list" role="list" aria-label="${t('editor.t.listLabel')}" data-tr="${esc(rowView(n))}" ${windowAttrs(n, w!)}>${lines}</div>`
    // Đang chép lời bằng whisper (#223): báo đang tạo và tiến độ, không báo "Chưa có lời thoại". Tiến độ cập nhật tại chỗ (data-wprogress), không vẽ lại
    : n.tsource === 'whisper-pending' && whisperRunning(n.id) ? `<div class="listen-state">${mascot('processing')}<strong data-wprogress="${esc(n.id)}" aria-live="polite">${whisperProgressText(n.id)}</strong><span class="small">${t('editor.t.creatingHint')}</span><button class="btn btn-sm" data-action="whisper-cancel" data-note="${esc(n.id)}">${t('common.cancel')}</button></div>`
    // Chờ model chép lời hay chờ tới lượt (#321): báo tiến độ, không mời ghi âm
    : wait ? waitHtml(n, wait)
    // whisper đã chép file ghi âm này mà không nghe thấy lời nào (#236): nói đúng như vậy và mời chép lại, không mời ghi âm
    : n.audio && n.noSpeech === n.audio.id ? `<div class="listen-state" data-no-speech>${mascot('sleep')}<strong>${t('editor.t.noSpeech')}</strong><span class="small">${t('editor.t.noSpeechHint')}</span>${rec.active ? '' : `<button class="btn btn-primary btn-sm" data-action="whisper-run" data-note="${esc(n.id)}">${icon('refresh', 'icon icon-sm')}${t('editor.audio.retranscribe')}</button>`}</div>`
    // Có bản ghi mà không có gì tự chép (#358: bản cũ, đã huỷ, bị lỗi): mời tạo lời thoại, không mời ghi âm
    : textState(n) === 'none' ? `<div class="listen-state" data-no-text>${mascot('sleep')}<strong>${t('editor.t.none')}</strong><span class="small">${t('editor.t.savedHint')}</span><button class="btn btn-primary btn-sm" data-action="whisper-run" data-note="${esc(n.id)}">${icon('sparkles', 'icon icon-sm')}${t('editor.audio.transcribe')}</button></div>`
    : `<div class="listen-state">${mascot('sleep')}<strong>${t('editor.t.none')}</strong><span class="small">${t('editor.t.noneHint')}</span>${rec.active ? '' : `<span class="od-cluster" style="--od-gap:8px;justify-content:center"><button class="btn btn-primary btn-sm" data-action="rec-start" data-note="${esc(n.id)}">${icon('mic', 'icon icon-sm')}${t('editor.t.recordNow')}</button><button class="btn btn-sm" data-action="import-audio" data-note="${esc(n.id)}">${icon('download', 'icon icon-sm')}${t('editor.t.upload')}</button></span>`}</div>`;
  // Hỏi về cuộc họp ở đầu khung Lời thoại (#186)
  const chat = `<button class="btn btn-icon btn-sm btn-ghost" data-action="toggle-chat" data-note="${esc(n.id)}" aria-pressed="false" aria-keyshortcuts="C" aria-label="${t('editor.askMeeting')}" title="${t('editor.askMeeting')} (C)">${icon('chat', 'icon icon-sm')}</button>`;
  const head = `<div class="pane-head"><h2>${t('editor.t.heading')}</h2>${n.transcript.length ? `<button class="btn btn-icon btn-sm btn-ghost" data-action="t-find-open" data-note="${esc(n.id)}" aria-label="${t('transcript.find.open')}" aria-keyshortcuts="${IS_MAC ? 'Meta+F' : 'Control+F'}" aria-expanded="${ui.tBar && ui.tBar.id === n.id ? 'true' : 'false'}" aria-controls="t-find">${icon('search', 'icon icon-sm')}</button><button class="btn btn-icon btn-sm btn-ghost" data-action="copy-transcript" data-note="${esc(n.id)}" aria-label="${t('editor.t.copy')}">${icon('copy', 'icon icon-sm')}</button>` : ''}${chat}${tMenuButton(n)}</div>`;
  // Ghi chú cuộc họp (#351): trình phát là dải ở trên, dấu là ngôi sao trên dải; nguồn lời thoại nằm sau câu cuối, tạo lại lời thoại và đổi ngôn ngữ nằm trong ⋯
  if (isMeeting(n)) return `${head}${findBarHtml(n)}${goneHtml(n)}${resumeHtml(n, !!wait)}${onlyYouHtml(n)}${nextMarksHtml(n)}${langWaitHtml(n)}${trBarHtml(n)}<div class="pane-body" id="transcript-body">${body}${tSourceHtml(n)}</div>`;
  return `${head}${findBarHtml(n)}${audioStripHtml(n)}${onlyYouHtml(n)}${langWaitHtml(n)}${tSourceHtml(n)}${marksHtml(n)}${trBarHtml(n)}<div class="pane-body" id="transcript-body">${body}</div>`;
}
/** File ghi âm không còn trên máy: nói rõ, giữ nút Xoá ghi âm (#189) */
const goneHtml = n => (audioGone(n) ? `<div class="t-only-you t-gone" role="note">${icon('alert', 'icon icon-sm')}<span class="od-fill">${audioMissingText()}</span><button class="btn btn-sm btn-ghost" data-action="delete-audio" data-note="${esc(n.id)}" aria-haspopup="dialog">${icon('trash', 'icon icon-sm')}${t('recordings.delete')}</button></div>` : '');
/** Lời thoại chép dở và không có gì tự chạy (#358): nút Tạo lời thoại ở ngay đầu khung */
const resumeHtml = (n, waits: boolean) => (n.transcript.length && !waits && !audioGone(n) && textState(n) === 'none' ? `<div class="t-only-you t-resume">${icon('info', 'icon icon-sm')}<span class="od-fill">${t('editor.src.whisperPart')}</span><button class="btn btn-sm btn-primary" data-action="whisper-run" data-note="${esc(n.id)}">${icon('sparkles', 'icon icon-sm')}${t('editor.audio.transcribe')}</button></div>` : '');
/* Thanh tìm và thay của lời thoại (#153, transcript/edit.ts) */
export function findBarHtml(n) {
  const b = ui.tBar && ui.tBar.id === n.id ? ui.tBar : null; if (!b || !n.transcript.length) return '';
  const ms = barMatches(n); const cur = ms.length ? Math.min(b.cur, ms.length - 1) + 1 : 0;
  const none = !ms.length ? 'aria-disabled="true"' : '';
  return `<div class="t-find" id="t-find" role="search" aria-label="${t('transcript.find.label')}">
    <div class="t-find-row"><label class="sr-only" for="t-find-q">${t('transcript.find.q')}</label><input class="input od-fill" id="t-find-q" data-tfind="q" value="${esc(b.q)}" placeholder="${t('transcript.find.q')}" autocomplete="off" spellcheck="false">
      <span class="small muted od-nowrap t-find-count" aria-live="polite">${b.q.trim() ? t('transcript.find.count', { cur, total: ms.length }) : ''}</span>
      <button type="button" class="btn btn-icon btn-sm" data-action="t-find-prev" aria-label="${t('transcript.find.prev')}" ${none}>${icon('chevron', 'icon icon-sm t-find-up')}</button><button type="button" class="btn btn-icon btn-sm" data-action="t-find-next" aria-label="${t('transcript.find.next')}" ${none}>${icon('chevron', 'icon icon-sm t-find-down')}</button><button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="t-find-close" aria-label="${t('transcript.find.close')}">${icon('x', 'icon icon-sm')}</button></div>
    <div class="t-find-row"><label class="sr-only" for="t-find-rep">${t('transcript.find.rep')}</label><input class="input od-fill" id="t-find-rep" data-tfind="rep" value="${esc(b.rep)}" placeholder="${t('transcript.find.rep')}" autocomplete="off" spellcheck="false">
      <button type="button" class="btn btn-sm" data-action="t-replace-one" ${none}>${t('transcript.find.replace')}</button><button type="button" class="btn btn-sm" data-action="t-replace-all" ${none}>${t('transcript.find.replaceAll')}</button></div>
    ${b.offer ? `<div class="t-find-row t-find-offer"><span class="small od-fill">${t('transcript.find.offerText')}</span><button type="button" class="btn btn-sm btn-accent" data-action="t-vocab-add" data-value="${esc(b.offer)}">${icon('plus', 'icon icon-sm')}${t('transcript.find.offer', { word: esc(b.offer) })}</button></div>` : ''}
  </div>`;
}
/** Người có thể nhận việc: bạn, người dự, người nói trong lời thoại. Mỗi tên một lần; nhãn chưa đặt tên ("spk3") thì bỏ. */
function ownerChoices(n): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = []; const seen = new Set<string>();
  for (const id of ['me', ...n.attendees, ...new Set(n.transcript.map(l => l[0]))] as string[]) {
    const name = voiceName(n, id); const key = name.toLowerCase(); if (seen.has(key) || seen.has('#' + id) || (name === id && isSpeakerId(id))) continue;
    seen.add(key); seen.add('#' + id); out.push({ id, name });
  }
  return out;
}
/** Tên người làm để hiện: người dùng là "Bạn", chưa giao thì nói chưa giao */
const taskOwner = (n, a) => ownerName(n, a, id => voiceName(n, id)) || t('exporter.page.noOwner');
/** Hạn để hiện: ngày app đọc được, không thì đúng chữ model ghi; '' là chưa có hạn */
export const taskDue = (n, a): string => (isDay(a.due) ? dueDate(getLocale(), a.due, n.date) : dueTail(String(a.text || '')) || '');
function taskWhoHtml(n, a, i: number, edit: boolean) {
  const due = taskDue(n, a); const name = taskOwner(n, a); const text = esc(withoutDueTail(String(a.text || '')));
  if (!edit) return `<span class="task-who"><strong>${esc(name)}</strong>, <span class="task-due">${due ? esc(due) : t('editor.strip.noDue')}</span></span>`;
  const none = unassigned(a); const out = outsideOwner(a); const list = ownerChoices(n); const id = a.owner || 'me';
  if (!none && !out && !list.some(x => x.id === id)) { const same = list.find(x => x.name.toLowerCase() === name.toLowerCase()); if (same) same.id = id; else list.push({ id, name }); }
  const opt = (value: string, label: string, on: boolean) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
  return `<span class="task-who"><select class="input select-inline owner-select" id="owner-${esc(i)}" data-action="set-owner" data-note="${esc(n.id)}" data-index="${esc(i)}" aria-label="${t('editor.strip.owner', { text })}">${out ? opt('=', out, true) : ''}${list.map(x => opt(x.id, x.name, !none && !out && x.id === id)).join('')}${opt('', t('exporter.page.noOwner'), none)}</select><span aria-hidden="true">, </span><span class="task-due" contenteditable="true" role="textbox" aria-label="${t('editor.strip.due', { text })}" data-enh="due" data-index="${esc(i)}" data-note="${esc(n.id)}" data-shown="${esc(due)}" data-ph="${t('editor.strip.noDue')}" spellcheck="false">${esc(due)}</span></span>`;
}
/** Tờ biên bản (#351): quyết định, ai làm gì, tóm tắt, chi tiết, còn để ngỏ. Không có quyết định thì tóm tắt lên đầu, chữ to. */
export function enhancedHtml(n) {
  const { ver } = viewedVersion(n); const { e, old } = viewedSummary(n)!; const ce = old ? 'false' : 'true'; const has = new Set(sumSections(e)); const trash = inTrash(n);
  const sec = (key: string, title: string, inner: string, cls = '') => `<section class="enh-section ${esc(cls)}"${has.has(key as any) ? ' data-part="summary"' : ''}><h3>${title}</h3>${inner}</section>`;
  if (!e.times) attachTimes(n, e);
  const bullets = (key: string, title: string) => { const arr = e[key] || []; return arr.length ? sec(key, title, `<ul class="bullets">${arr.map((x, i) => `<li><span class="enh-item"><span contenteditable="${esc(ce)}" data-enh="${esc(key)}" data-index="${esc(i)}" data-note="${esc(n.id)}" spellcheck="false">${esc(x)}</span>${timeBtn(n, e, key, i)}</span></li>`).join('')}</ul>`) : ''; };
  const maybe = isLocalSummary(e) && !trash; const list = numbered(n, e); const size = decidedSize(list.length);
  const summary = (cls: string) => sec('summary', t('exporter.page.summary'), `<p contenteditable="${esc(ce)}" data-enh="summary" data-note="${esc(n.id)}" spellcheck="false">${esc(e.summary)}</p>`, cls);
  // Số và giờ là nút phát từ câu đó; bấm vào chữ là sửa, như mọi mục khác của biên bản
  const decided = !list.length ? '' : sec('decisions', t('exporter.page.decided'), `<ol class="decided" data-size="${esc(size)}">${list.map(d => {
    const at = d.at === null ? lineOf(e, d.i) : d.at; const go = `data-action="strip-seek" data-t="${esc(at)}"`;
    const label = decisionLabel(d); // chưa esc: esc ở chỗ ghi vào thuộc tính
    return `<li>${at === null ? `<span class="dec-num is-open">${d.n}</span>` : `<button type="button" class="dec-num${d.at === null ? ' is-open' : ''}" ${go} aria-label="${esc(label)}">${d.n}</button>`}<span class="dec-text" contenteditable="${esc(ce)}" data-enh="decisions" data-index="${esc(d.i)}" data-note="${esc(n.id)}" spellcheck="false">${esc(d.text)}</span>${d.at === null ? '' : `<button type="button" class="dec-time" tabindex="-1" aria-hidden="true" ${go}>${fmtTimer(d.at)}</button>`}</li>`;
  }).join('')}</ol>`, 'enh-decided');
  // Chưa có AI (#394): các câu có thể là quyết định, chép nguyên từ lời thoại, không thành quyết định chữ to
  const said = maybe ? maybeHtml(n, e, ce) : null;
  const task = (a, i: number) => `<li class="action-row ${a.done ? 'is-done' : ''}"><label class="check"><input type="checkbox" aria-label="${t('editor.enh.markDone', { text: esc(a.text) })}" data-action="toggle-action" data-note="${esc(n.id)}" data-index="${esc(i)}" ${a.done ? 'checked' : ''} ${old ? 'disabled' : ''}><span class="box">${icon('check')}</span></label><span class="check-text"><span class="check-text-main" contenteditable="${esc(ce)}" data-enh="actions" data-index="${esc(i)}" data-note="${esc(n.id)}" spellcheck="false">${esc(withoutDueTail(String(a.text || '')) || a.text)}</span><span class="task-acts">${timeBtn(n, e, 'actions', i)}${old ? '' : `<button class="btn btn-icon btn-sm btn-ghost" data-action="remove-action" data-note="${esc(n.id)}" data-index="${esc(i)}" aria-label="${t('editor.enh.removeAction', { text: esc(a.text) })}">${icon('trash', 'icon icon-sm')}</button>`}</span></span>${taskWhoHtml(n, a, i, !old && !trash)}</li>`;
  return `<div class="enhanced ${old ? 'is-old' : ''}">
    ${old ? `<p class="enh-local enh-hint ver-old small" role="note">${icon('info', 'icon icon-sm')}<span>${t('editor.enh.hintOld')} ${verMeta(ver).when}</span><button type="button" class="btn btn-sm" data-action="ver-use" data-note="${esc(n.id)}" data-id="${esc(ver.id)}">${icon('check', 'icon icon-sm')}${t('editor.ver.use')}</button></p>` : ''}
    ${!old && summaryStale(n) ? `<p class="enh-local enh-stale small" role="note">${icon('info', 'icon icon-sm')}<span>${t('transcript.edit.stale')}</span><button type="button" class="btn btn-sm btn-ghost" data-action="t-stale-redo" data-note="${esc(n.id)}">${icon('sparkles', 'icon icon-sm')}${t('transcript.edit.staleRedo')}</button></p>` : ''}
    ${said ? noAiHtml(n, said, old) : isLocalSummary(e) ? `<p class="enh-local small" role="note">${icon('info', 'icon icon-sm')}<span>${t('ai.local.label')}</span>${old ? '' : `<button type="button" class="btn btn-sm btn-ghost" data-action="sum-ai" data-note="${esc(n.id)}">${icon('sparkles', 'icon icon-sm')}${t('ai.local.redo')}</button>`}</p>` : ''}
    ${said ? said.html && sec('decisions', t('editor.quote.maybeTitle'), said.html, 'enh-maybe') : decided || summary('enh-lead')}
    ${sec('actions', t('exporter.page.tasks'), `${e.actions.length ? `<ul class="action-list">${e.actions.map(task).join('')}</ul>` : `<p class="muted small">${t('editor.enh.noActions')}</p>`}${old ? '' : `<div><button class="btn btn-sm btn-ghost" data-action="add-action" data-note="${esc(n.id)}">${icon('plus', 'icon icon-sm')}${t('editor.enh.addAction')}</button></div>`}`)}
    ${decided || said ? summary('') : ''}
    ${bullets('points', t('exporter.page.details'))}
    ${bullets('questions', t('exporter.page.open'))}
    ${old || trash || !showEnhHint(n) ? '' : `<p class="small muted enh-hint" role="note">${[t('editor.enh.hintEdit'), e.by ? '' : t('editor.enh.hintSample'), (e.times && TIME_KEYS.some(k => (e.times[k] || []).some(x => x !== null && x !== undefined))) ? (n.audio ? t('editor.enh.hintSeekPlay') : t('editor.enh.hintSeekView')) : ''].filter(Boolean).join(' ')}</p>`}
  </div>`;
}
/** Màn khi chưa có AI: nói rõ, kèm nút chọn AI. Bản cũ chỉ để xem nên không có nút */
function noAiHtml(n, said: { html: string; typed: boolean }, old: boolean) {
  return `<div class="enh-noai" data-part="summary" role="note"><h3>${t('editor.quote.noAi')}</h3>${said.html ? `<p>${t(said.typed ? 'editor.quote.maybeTyped' : 'editor.quote.maybe')}</p>` : ''}${old ? '' : `<button type="button" class="btn btn-primary" data-action="sum-ai" data-note="${esc(n.id)}">${t(aiCfg().llm.model ? 'ai.local.redo' : 'editor.quote.pickAi')}</button>`}</div>`;
}
/** typed: có câu lấy từ ghi chú tay, câu đó không có người nói, giờ và nút phát */
function maybeHtml(n, e, ce: string): { html: string; typed: boolean } {
  const color = voices(n); const timed = hasTimes(n); let typed = false; let k = 0;
  const rows = (e.decisions || []).map((d: unknown, i: number) => {
    const text = String(d || '').trim(); if (!text) return ''; k++;
    const x = exactSaid(n, text, lineOf(e, i)); if (!x) typed = true; const name = x ? voiceName(n, x.who) : ''; const time = timed && x ? fmtTimer(x.at) : '';
    return `<li data-v="${esc(x ? color.get(x.who) || '6' : 'none')}">${x && time && canPlay(n) ? `<button type="button" class="quote-play" data-action="quote-play" data-t="${esc(x.at)}" data-end="${esc(x.end)}" aria-pressed="false" aria-label="${t('editor.quote.playMaybe', { n: k, name: esc(name), time })}">${icon('play')}${icon('pause')}</button>` : ''}<p>${x ? `<button type="button" class="quote-who" data-action="quote-open" data-i="${esc(x.i)}" aria-label="${t('editor.quote.open', { name: esc(name), time })}"><strong>${esc(name)}</strong>${time ? ` <span>${time}</span>` : ''}</button> ` : ''}<span class="dec-text" contenteditable="${esc(ce)}" data-enh="decisions" data-index="${esc(i)}" data-note="${esc(n.id)}" spellcheck="false">${esc(text)}</span></p></li>`;
  }).join('');
  return { html: rows && `<ol class="decided is-maybe">${rows}</ol>`, typed };
}
const decidedSize = (k: number) => (k > 5 ? 's' : k > 3 ? 'm' : 'l');
const decisionLabel = (d: { n: number; text: string; at: number | null }) => (d.at === null ? t('editor.strip.decisionPlain', { n: d.n, text: d.text }) : t('editor.strip.decision', { n: d.n, time: fmtTimer(d.at), text: d.text }));
/* Hai hàm dưới được gọi trong focusout (events/forms.ts), lúc trình duyệt đang chuyển focus sang ô vừa bấm. Gỡ dòng hay vẽ lại màn ở đó thì
   lần chuyển focus bị bỏ và chữ gõ tiếp thành phím tắt: patchTask chỉ vá đúng dòng, dropDecision chờ focus chuyển xong. */
/** Vừa sửa chữ hay hạn của một việc: hạn và nhãn của dòng đó theo dữ liệu mới */
export function patchTask(el: HTMLElement, n, a) {
  const row = el.closest('.action-row'); const due = row?.querySelector<HTMLElement>('.task-due'); if (!row || !due) return;
  const shown = taskDue(n, a); setText(due, shown); due.dataset.shown = shown;
  row.querySelector('[data-action="toggle-action"]')?.setAttribute('aria-label', t('editor.enh.markDone', { text: a.text })); row.querySelector('[data-action="remove-action"]')?.setAttribute('aria-label', t('editor.enh.removeAction', { text: a.text }));
}
/** Xoá hết chữ của một quyết định là bỏ quyết định đó: gỡ dòng, đánh số lại. Đang giữ chuột thì chờ nhả, để dòng không chạy khỏi con trỏ giữa lúc bấm. */
export function dropDecision(el: HTMLElement, n, e = n.enhanced, i = +el.dataset.index!) { setTimeout(() => removeDecision(el, n, e, i)); }
/** Chữ của quyết định ngay trước khi bị xoá hết, theo biên bản và vị trí: dòng có thể đã rời trang khi hiện Hoàn tác */
const cleared = new WeakMap<object, Map<number, string>>();
export function keepDecision(e, i: number, text: string) { if (text.trim()) cleared.set(e, (cleared.get(e) || new Map()).set(i, text)); }
/** Hoàn tác như khi xoá việc. Ô trống vẫn giữ chỗ trong biên bản nên trả chữ là đủ, giờ và số thứ tự theo cũ. */
function offerDecision(n, e, i: number) {
  const text = cleared.get(e)?.get(i); if (!text || String(e.decisions[i] || '').trim()) return; cleared.get(e)!.delete(i);
  const u = { n, e, drop: () => {} }; undos.add(u);
  u.drop = toast(t('events.decision.removed', { text: esc(text) }), 'info', 5000, () => { undos.delete(u); e.decisions[i] = text; save(); render(); toast(t('events.decision.restored'), 'success', 1800); }, () => { undos.delete(u); });
}
/** Thông báo Hoàn tác đang hiện. Ghi chú có biên bản mới hay đổi phiên bản thì gỡ: chữ trả về bản cũ, người dùng không thấy gì đổi */
const undos = new Set<{ n; e; drop: () => void }>();
function dropStaleUndos() { for (const u of undos) if (u.n.enhanced !== u.e) u.drop(); }
function removeDecision(el: HTMLElement, n, e, i: number) {
  if (document.querySelector('#view :active')) { document.addEventListener('pointerup', () => dropDecision(el, n, e, i), { once: true }); return; }
  if (document.activeElement === el) return;
  offerDecision(n, e, i);
  const ol = el.closest<HTMLElement>('.decided'); if (!ol?.isConnected || el.textContent!.trim()) return;
  const li = el.closest('li')!; const at = [...ol.children].indexOf(li); const inside = li.contains(document.activeElement);
  li.remove(); const list = numbered(n, viewedSummary(n)?.e);
  // Shift+Tab đưa focus tới nút số của chính dòng này: sang quyết định kề, hết quyết định thì sang tóm tắt
  if (inside) (ol.children[Math.min(at, ol.children.length - 1)] as HTMLElement | undefined)?.querySelector<HTMLElement>('button, [contenteditable="true"]')?.focus();
  if (!ol.children.length) { ol.closest('section')!.remove(); if (inside || !document.activeElement?.closest('.enhanced')) render(); if (inside) $('.enhanced [data-enh="summary"]')?.focus(); }
  if (ol.matches('.is-maybe')) { const box = document.createElement('template'); box.innerHTML = maybeHtml(n, e, 'true').html; const now = box.content.querySelectorAll('.quote-play'); ol.querySelectorAll('.quote-play').forEach((b, k) => b.setAttribute('aria-label', now[k]?.getAttribute('aria-label') || '')); return; }
  ol.dataset.size = decidedSize(list.length);
  for (const d of list) { const num = [...ol.querySelectorAll<HTMLElement>('.dec-text')].find(x => x.dataset.index === String(d.i))?.closest('li')?.querySelector('.dec-num'); if (num) { setText(num, String(d.n)); if (num.matches('button')) num.setAttribute('aria-label', decisionLabel(d)); } }
  drawStrip();
}
/** Chỗ của quyết định trong lời thoại không có giờ: chỉ để cuộn tới câu, không hiện ra */
const lineOf = (e, i: number): number | null => { const x = e.times?.decisions?.[i]; return typeof x === 'number' ? x : null; };
function chatPaneHtml(n) {
  const log = (n.chat || []);
  const suggestions = [t('editor.chat.suggest1'), t('editor.chat.suggest2'), t('editor.chat.suggest3'), t('editor.chat.suggest4'), t('editor.chat.suggest5')];
  return `<div class="pane-head"><h2>${t('editor.askMeeting')}</h2><button class="btn btn-icon btn-sm" data-action="toggle-chat" aria-label="${t('editor.chat.close')}">${icon('x', 'icon icon-sm')}</button></div>
  <div class="pane-body"><div class="chat-panel">
    <div class="chat-log" id="chat-log" aria-live="polite">
      ${log.length ? log.map(m => `<div class="bubble ${m.role === 'me' ? 'bubble-me' : 'bubble-ai'}">${m.html || esc(m.text)}</div>`).join('') : `<div class="bubble bubble-ai">${t(n.enhanced ? 'editor.chat.welcome' : 'editor.chat.welcomeNoSummary', { title: esc(n.title), dot: endDot(n.title) })}</div>`}
    </div>
    <div class="od-stack" style="--od-gap:8px">
      <div class="od-rail suggest-rail" aria-label="${t('editor.chat.suggestLabel')}">${suggestions.map(s => `<button class="chip" data-action="chat-suggest" data-note="${esc(n.id)}" data-value="${esc(s)}" title="${esc(s)}"><span>${esc(s)}</span></button>`).join('')}</div>
      <form class="chat-form" data-form="chat" data-note="${esc(n.id)}"><label class="sr-only" for="chat-input">${t('editor.chat.questionLabel')}</label><input class="input" id="chat-input" name="q" value="${esc(ui.chatDraft?.[n.id] || '')}" placeholder="${t('editor.chat.placeholder')}" autocomplete="off"><button class="btn btn-icon btn-primary" type="submit" aria-label="${t('editor.chat.send')}">${icon('send')}</button></form>
    </div>
  </div></div>`;
}
function timeBtn(n, e, key, i) {
  const ts = e.times && e.times[key] ? e.times[key][i] : null; if (ts === null || ts === undefined) return '';
  // Lời thoại không có giờ thật (file chữ): giờ đoán không hiện ra, nút vẫn đưa tới câu gốc (#351)
  if (!hasTimes(n)) return `<button class="t-seek t-seek-xs" data-action="seek-line" data-note="${esc(n.id)}" data-t="${esc(ts)}" aria-label="${t('editor.seek.line')}" title="${t('editor.seek.line')}">${icon('chat', 'icon icon-xs')}</button>`;
  return `<button class="t-seek t-seek-xs" data-action="seek-line" data-note="${esc(n.id)}" data-t="${esc(ts)}" aria-label="${t(n.audio ? 'editor.seek.play' : 'editor.seek.view', { time: fmtTimer(ts) })}">${icon(n.audio ? 'play' : 'clock', 'icon icon-xs')}${fmtTimer(ts)}</button>`;
}
export function sendChat(noteId, q) {
  const n = noteById(noteId); if (!n || !q.trim()) return;
  if (needLLMModel()) return;
  n.chat = n.chat || [];
  n.chat.push({ role: 'me', text: q.trim() }); save();
  const log = $('#chat-log'); if (!log) return;
  log.insertAdjacentHTML('beforeend', `<div class="bubble bubble-me">${esc(q.trim())}</div><div class="bubble bubble-ai" id="chat-typing"><span class="t-typing" aria-label="${t('editor.chat.typing')}"><i></i><i></i><i></i></span></div>`); log.scrollTop = log.scrollHeight;
  // Model trên máy hay đám mây đều hỏi thật, không có câu trả lời mẫu
  chatReal(n, q.trim(), $('#chat-typing'));
}
/** Hàm của prototype, giữ tên để đối chiếu (tests/unit/prototype-source.test.ts); định dạng nằm ở src/export. */
export function noteToMarkdown(n) { return noteMarkdown(n); }
/** Thứ vừa thêm (câu trả lời của agent, ảnh, sơ đồ) nằm ở Ghi chú của tôi, còn ghi chú có biên bản mở ở tab Biên bản (#351): đưa tab đó ra
    trước mắt. Trả true nếu đã vẽ lại màn. */
export function showMine(n: Note): boolean {
  if (route().name !== 'note' || route().arg.split('?')[0] !== n.id || (ui.noteTab === 'mine' && ui.editorPane !== 'side')) return false;
  ui.noteTab = 'mine'; ui.editorPane = 'notes'; render(); return true;
}
/** Menu … của ghi chú: menu sổ cạnh nút (overlays/menu.ts); Chuyển vào thư mục là menu con, chọn một lần là xong. */
export function noteMenu(noteId, btn: HTMLElement) {
  const n = noteById(noteId); if (!n) return; const data = { note: n.id };
  const isRec = rec.active && rec.noteId === n.id; const canEnhance = (n.raw.trim().length > 0 || n.transcript.length > 0) && !isRec; const meet = isMeeting(n);
  const tp = templateOf(n.template); const why = n.tplBy === 'title' ? t('editor.tpl.byTitle') : n.tplBy === 'folder' ? t('editor.tpl.byFolder') : n.tplBy === 'recurring' ? t('editor.tpl.byRecurring') : '';
  openMenu(btn, [
    // #186: Tóm tắt lại, Thử model khác, Mẫu rời thanh công cụ vào đây (ghi chú đã tóm tắt không còn nút chính)
    ...(n.enhanced ? [{ label: t('editor.enhance.again'), icon: 'sparkles', action: 'enhance', data, disabled: !canEnhance, hint: canEnhance ? '' : isRec ? t('events.enhance.stopFirst') : t('editor.enhance.needContent') }] : []),
    ...(n.enhanced && canRedo() ? [{ label: t('editor.ver.redo'), icon: 'refresh', action: 'ver-redo', data, dialog: true }] : []),
    ...(n.enhanced && versionsOf(n).length ? [{ label: t('editor.ver.label'), icon: 'tasks', hint: t('editor.ver.short', { n: viewedVersion(n).vi + 1, total: versionsOf(n).length }), sub: () => versionItems(n) }] : []),
    ...(meet ? [{ label: t('editor.tab.analysis'), icon: 'search', action: 'open-analysis', data, dialog: true }] : []),
    { label: t('editor.template'), icon: 'template', action: 'open-template-picker', data, dialog: true, hint: tp && why ? `${tp.name} · ${why}` : '' },
    // Đặt tên người nói: có lời thoại là mở được, kể cả khi đã xoá file ghi âm (#153)
    ...(n.transcript.length ? [{ label: t('editor.menu.speakers'), icon: 'user', action: 'open-speakers', data, dialog: true, sepBefore: true }] : []),
    // Các mục của trình phát cũ (#351)
    ...(meet && !isRec ? audioItems(n) : []),
    { label: t('editor.menu.move'), icon: 'folder', action: 'move-note', data, sub: () => noteFolderItems(n), sepBefore: !n.transcript.length || meet },
    { label: t('editor.menu.duplicate'), icon: 'copy', action: 'duplicate-note', data },
    { label: t('docs.menu.write'), icon: 'sparkles', action: 'doc-open', data, dialog: true },
    // Agent CLI trên máy (#55): chỉ bản desktop
    ...(agentsAvailable() ? [{ label: t('agents.menu.send'), icon: 'send', action: 'agent-open', data, dialog: true }] : []),
    { label: t('media.menu.insert'), icon: 'upload', action: 'media-insert', data },
    { label: t('media.diagram.menu'), icon: 'sparkles', action: 'media-diagram', data },
    { label: t('editor.menu.clearTranscript', { count: n.transcript.length }), icon: 'refresh', action: 'clear-transcript', data, disabled: !n.transcript.length },
    { label: t('editor.menu.delete'), icon: 'trash', action: 'delete-note', data, danger: true, dialog: asksBeforeDelete(n) },
  ], { label: t('editor.menu.label'), subLabel: t('editor.menu.move') });
}
/** Ghi âm mới, tạo lại lời thoại, đổi ngôn ngữ, tải và xoá file ghi âm: trước #351 nằm ở thanh công cụ và trình phát */
function audioItems(n): MenuItem[] {
  const data = { note: n.id }; const out: MenuItem[] = []; const a = n.audio;
  if (n.enhanced) out.push({ label: t('editor.rec.again'), icon: 'mic', action: 'rec-start', data, disabled: rec.active, hint: rec.active ? t('editor.rec.otherActive') : '' });
  if (canPlay(n)) {
    if (!waitState(n) && !whisperRunning(n.id)) out.push({ label: n.tsource === 'whisper-local' ? t('editor.audio.retranscribe') : t('editor.audio.transcribe'), icon: 'sparkles', action: 'whisper-run', data });
    const l = trackLangs(n); if (l) { for (const x of l.others) out.push({ label: t(REDO[x]), icon: 'globe', action: 'whisper-run', data: { ...data, lang: x } }); if (l.redetect) out.push({ label: t('editor.lang.redoAuto'), icon: 'refresh', action: 'whisper-run', data: { ...data, detect: '1' } }); }
    out.push({ label: t('editor.audio.speed'), icon: 'refresh', hint: rateLabel(playRate()), sub: () => RATES.map(r => ({ label: rateLabel(r), checked: r === playRate(), action: 'audio-speed', data: { ...data, value: String(r) } })) });
    out.push({ label: t('editor.audio.download'), icon: 'download', action: 'download-audio', data, hint: `${fmtBytes(a.size)} · .${audioExt(a.mime)}` });
  }
  if (a) out.push({ label: t('recordings.delete'), icon: 'trash', action: 'delete-audio', data, dialog: true });
  if (out.length && !n.transcript.length) out[0]!.sepBefore = true;
  return out;
}
/** Nút Mẫu: mẫu tự chọn theo luật hay cuộc họp lặp thì hiện tên mẫu và lý do (#159), bấm để đổi; còn lại giữ chữ "Mẫu" như prototype */
export function templateButtonText(n) {
  const tp = templateOf(n.template);
  const why = n.tplBy === 'title' ? t('editor.tpl.byTitle') : n.tplBy === 'folder' ? t('editor.tpl.byFolder') : n.tplBy === 'recurring' ? t('editor.tpl.byRecurring') : '';
  return tp && why ? t('editor.tpl.auto', { name: esc(tp.name), why }) : t('editor.template');
}
export function templatePicker(noteId) {
  const n = noteById(noteId);
  openModal({ title: t('editor.tpl.title'), body: `<p class="small muted">${n.raw.trim() ? t('editor.tpl.append') : t('editor.tpl.insert')}</p><div class="od-stack" style="--od-gap:8px">${state.templates.map(t => `<button class="card card-soft card-link option-card" data-action="tpl-insert" data-note="${esc(n.id)}" data-id="${esc(t.id)}"><strong>${esc(t.name)}</strong><span>${t.sections.join(' · ')}</span></button>`).join('')}</div>` });
}

const markTimeHtml = (n, x) => (n.audio ? `<button class="t-seek" data-action="seek" data-t="${esc(x.t)}" aria-label="${t('editor.marks.play', { label: esc(x.label), time: fmtTimer(x.t) })}">${icon('play', 'icon icon-xs')}${fmtTimer(x.t)}</button>` : `<span class="t-seek is-static">${fmtTimer(x.t)}</span>`);
export function marksHtml(n) {
  const m = n.marks || [];
  // Đang ghi: dấu đánh dấu nằm ngay trên ô ghi chú, mỗi dấu một dòng "Đánh dấu lúc 00:03" (#187)
  if (rec.active && rec.noteId === n.id) return `<div class="marks marks-inline" id="marks-row" role="group" aria-label="${t('editor.marks.label')}" ${m.length ? '' : 'hidden'}>${m.map(x => `<span class="mark-line small muted">${icon('star', 'icon icon-xs')}${x.next ? esc(x.label) : t('editor.marks.at')} <span class="t-seek is-static">${fmtTimer(x.t)}</span></span>`).join('')}</div>`;
  return `<div class="marks" id="marks-row" ${m.length ? '' : 'hidden'}><span class="small muted od-nowrap">${icon('star', 'icon icon-xs')}${t('editor.marks.label')}</span>${m.map(x => markTimeHtml(n, x) + (x.next ? `<span class="small muted">${esc(x.label)}</span>` : '')).join('')}</div>`;
}

/* ---------- Lời thoại: dòng, nguồn, xuất file ---------- */
/** tab: chỉ số dòng nhận tabindex 0 (dòng đang đứng của phím mũi tên). */
export function tLine(line, i, n, tab = 0, playing = false, colors?: Map<string, string>) {
  const meet = isMeeting(n) && !stageOn();
  const [who, text] = line; const tm = lineTime(line, i); const seek = n && (meet ? canPlay(n) : n.audio);
  const time = seek ? `<button class="t-time t-seek" data-action="seek" data-t="${esc(tm)}" tabindex="-1" aria-label="${t('editor.line.play', { time: fmtTimer(tm) })}">${icon('play', 'icon icon-xs')}${fmtTimer(tm)}</button>` : meet && !hasTimes(n) ? '' : `<span class="t-time">${fmtTimer(tm)}</span>`;
  const size = n ? n.transcript.length : 0; const who0 = meet ? voiceName(n, who) : (n && rowName(n, line)) || whoName(n, who); const name = esc(who0);
  // Sửa lời thoại (#153): tên người nói mở menu đổi người nói của dòng; dòng đang sửa có ô sửa tại chỗ
  const whoHtml = n && !inTrash(n) ? `<button type="button" class="t-spk" data-action="t-speaker" data-note="${esc(n.id)}" data-i="${esc(i)}" tabindex="-1" aria-haspopup="menu" aria-label="${t('transcript.edit.speakerBtn', { name: esc(who0) })}"><strong>${name}</strong></button>` : `<strong>${name}</strong>`;
  const edited = lineEdited(line) ? `<span class="t-edited">${t('transcript.edit.edited')}</span>` : '';
  // Bản dịch sau cuộc họp (#287) theo cách xem đang chọn. Sửa thì luôn sửa bản gốc
  const found = (s: string) => (n && ui.tFind && ui.tFind.id === n.id ? highlight(s, ui.tFind.sq) : esc(s));
  const x = rowText(n, line); const fixed = x.changed ? `<span class="t-edited t-tr-changed">${t('transcript.tr.changed')}</span>` : '';
  const guess = n && isGuess(n, who) ? `<span class="t-guess">${t('transcript.voice.tag')}</span>` : '';
  const body = editingLine(n, line)
    ? `<span class="t-text is-editing" contenteditable="plaintext-only" tabindex="-1" role="textbox" aria-multiline="false" aria-label="${t('transcript.edit.fieldLabel', { n: i + 1, name: esc(who0) })}" aria-describedby="t-edit-hint" data-tedit="${esc(i)}" spellcheck="false">${esc(text)}</span><span class="sr-only" id="t-edit-hint">${t('transcript.edit.hint')}</span>`
    : `<span class="t-text"${!x.both && x.lang ? ` lang="${esc(x.lang)}"` : ''}>${found(x.text)}</span>${x.tr ? `<span class="t-text t-side" lang="${esc(x.lang)}">${found(x.tr)}</span>` : ''}`;
  // Lúc đang ghi (#287): bản dịch ngay sau câu gốc, live-stage.ts điền khi tới
  const tr = n ? rowTr(n, line) : null;
  const cur = n && barCurLine(n) === i ? ' is-find-cur' : '';
  return `<div class="t-line${esc(cur)}${esc(n ? rowClass(n, i) : '')}${playing ? ' is-playing' : ''}"${meet ? ` data-v="${esc((colors || voices(n)).get(who) || '6')}"` : ''} role="listitem" tabindex="${i === tab ? 0 : -1}" data-t="${esc(tm)}" data-i="${esc(i)}"${size ? ` aria-posinset="${i + 1}" aria-setsize="${esc(size)}"` : ''}>${avatar(who)}<div class="od-field"><span class="t-who">${whoHtml}${guess}${time}${edited}${fixed}</span>${x.both ? `<span class="t-pair">${body}</span>` : body}${tr === null ? '' : `<span class="t-tr" lang="vi">${esc(tr)}</span>`}</div>${n ? lineToolsHtml(n, i) : ''}</div>`;
}
/** Nguồn lời thoại của ghi chú: icon, chữ, nhãn và lớp của nhãn. null khi chưa có lời thoại và không đang ghi. */
function tSourceInfo(n) {
  if (!n.transcript.length && !(rec.active && rec.noteId === n.id)) return null;
  // "live": lời thoại chép trong lúc ghi (nhận dạng của trình duyệt, hay lời thoại trực tiếp của whisper, n.whisper.live).
  // File tải lên, mở từ Finder hay Chép lại không phải chép trực tiếp (#177)
  const live = /^browser/.test(n.tsource || '') || (n.tsource === 'whisper-local' && !!(n.whisper && n.whisper.live));
  const src = n.tsource === 'import' ? [icon('download', 'icon icon-sm'), t('editor.src.upload', { stt: sttLabel() }), t('editor.src.sample'), 'badge-later']
    : n.tsource === 'file' ? [icon('download', 'icon icon-sm'), t('editor.src.file', { file: esc((n.transcriptFile && n.transcriptFile.name) || '') }), '', 'badge-done']
    // #281: không ghi tên bộ chép lời và tên model
    : n.tsource === 'whisper-local' ? [icon('mic', 'icon icon-sm'), t('editor.src.whisperLocal'), '', 'badge-done']
    : n.tsource === 'whisper-pending' ? [icon('clock', 'icon icon-sm'), t(({ waiting: 'editor.src.whisperPending', busy: 'transcript.whisper.creating' } as const)[textState(n) as 'waiting' | 'busy'] || 'editor.src.whisperPart'), '', 'badge-soon']
    : n.tsource === 'browser-local' ? [icon('mic', 'icon icon-sm'), t('editor.src.browserLocal'), '', 'badge-done']
    : n.tsource === 'browser' ? [icon('globe', 'icon icon-sm'), t('editor.src.browser'), '', 'badge-raw']
    : n.tsource === 'model-sample' ? [icon('sparkles', 'icon icon-sm'), sttLabel(), t('editor.src.sample'), 'badge-later'] : [icon('notes', 'icon icon-sm'), t('editor.src.builtIn'), '', 'badge-later']; // "Dữ liệu mẫu có sẵn" đã nói là mẫu (#186)
  return { icon: src[0], label: src[1], where: src[2], cls: src[3], live };
}
/** Bản ghi thiếu giọng người khác vì chưa có quyền hay máy không thu được (#284) */
/** Ghi chú cuộc họp: dấu là ngôi sao không chữ trên dải, nên cuộc họp khác bắt đầu giữa chừng có một dòng riêng (#398) */
function nextMarksHtml(n) {
  return (n.marks || []).filter(x => x.next).map(x => `<div class="t-only-you" data-next-mark>${icon('info', 'icon icon-sm')}<span>${esc(x.label)}</span>${markTimeHtml(n, x)}</div>`).join('');
}
function onlyYouHtml(n) { return n.audio && n.audio.micOnly ? `<div class="t-only-you" data-audio-only-you>${icon('info', 'icon icon-sm')}<span>${t('recording.other.noteLine')}</span></div>` : ''; }
function tSourceHtml(n) {
  const s = tSourceInfo(n); if (!s) return '';
  // Đang ghi: nguồn và bộ chép lời nằm ở dòng meta trên đầu trang (#187), panel lời thoại chỉ có dòng trực tiếp
  if (rec.active && rec.noteId === n.id) return '';
  // #186: một dòng meta: số đoạn · nguồn · nơi chạy · chưa có file ghi âm. whisper.cpp (#281): "Đã chép lời", không có "Nguồn:". Không còn nhãn viền, không còn dải "Chưa có file ghi âm" riêng
  const parts = [n.transcript.length ? `<span class="t-count">${t('editor.t.count', { count: n.transcript.length })}</span>` : '', (/^whisper/.test(n.tsource || '') ? esc(s.label) : t('editor.src.line', { src: esc(s.label) })) + (s.live ? ' · ' + t('editor.src.live') : ''), s.where ? `<span class="t-where">${s.where}</span>` : '', noAudio(n) && !isMeeting(n) ? t('editor.audio.none') : ''];
  return `<div class="t-source">${s.icon}<span class="od-fill od-truncate">${parts.filter(Boolean).join(' · ')}</span></div>${tLangHtml(n)}`;
}
const USE = { vi: 'editor.lang.useVi', en: 'editor.lang.useEn', ja: 'editor.lang.useJa' } as const;
const REDO = { vi: 'editor.lang.redoVi', en: 'editor.lang.redoEn', ja: 'editor.lang.redoJa' } as const;
/** Ghi chú đang chờ chép (#318): nói sẽ chép bằng tiếng nào khi khác Cài đặt, và cho đổi */
function langWaitHtml(n) {
  if (!n.audio || n.transcript.length || n.whisper || !langDiffers(n) || whisperRunning(n.id) || (rec.active && rec.noteId === n.id)) return '';
  const to = langCode(state.settings.language) || 'vi';
  return `<div class="t-lang" data-lang-wait>${icon('globe', 'icon icon-sm')}<span class="od-fill od-truncate">${t('editor.lang.wait', { lang: esc(t(`editor.lang.name.${langCode(noteLang(n)) || 'vi'}`)) })}</span><button class="btn btn-sm btn-ghost" data-action="note-lang" data-note="${esc(n.id)}">${t(USE[to])}</button></div>`;
}
/* Ngôn ngữ whisper đã dùng và nút chép lại bằng ngôn ngữ kia (#63). Không còn file ghi âm hay đang ghi thì không có nút. */
function trackLangs(n) {
  if (n.tsource !== 'whisper-local' || !n.whisper) return null;
  const code = langCode(n.whisper.lang); if (!code) return null;
  // Bản ghi hai kênh mà hai bên nói hai thứ tiếng (#287): ghi cả hai, nút chép lại dùng ngôn ngữ của "Bạn" cho cả hai
  const [me, them] = (['me', 'them'] as const).map(x => usedTrackLang(n, x) || code); const two = me !== them;
  const others: WhisperLang[] = two ? [langCode(me) || code] : WHISPER_LANGS.filter(x => x !== code);
  const can = !!n.audio && !(rec.active && rec.noteId === n.id);
  // Nút Chép lại bằng … dùng một thứ tiếng cho cả hai bên: cho quay lại cách app tự nhận
  const redetect = n.audio?.channels === 'mic+system' && detects(n, 'them') && !!usedTrackLang(n, 'them') && !trackLangAuto(n, 'them');
  return { code, me, them, two, others, can, redetect };
}
function tLangHtml(n) {
  const l = trackLangs(n); if (!l) return ''; const { code, me, them, two, others, can: may, redetect } = l;
  const can = may && !isMeeting(n); // ghi chú cuộc họp: hai nút này nằm trong ⋯ (#351)
  return `<div class="t-lang" data-lang="${esc(code)}">${icon('globe', 'icon icon-sm')}<span class="od-fill od-truncate">${two ? t('editor.lang.two', { me: esc(t(`editor.lang.name.${me}`)), them: esc(t(`editor.lang.name.${them}`)) }) : t(n.whisper.auto && !n.whisper.chosen ? 'editor.lang.auto' : 'editor.lang.fixed', { lang: t(`editor.lang.name.${code}`) })}</span>${can ? `${others.map(x => `<button class="btn btn-sm btn-ghost" data-action="whisper-run" data-note="${esc(n.id)}" data-lang="${esc(x)}">${icon('refresh', 'icon icon-sm')}${t(REDO[x])}</button>`).join('')}${redetect ? `<button class="btn btn-sm btn-ghost" data-action="whisper-run" data-note="${esc(n.id)}" data-detect="1">${icon('refresh', 'icon icon-sm')}${t('editor.lang.redoAuto')}</button>` : ''}` : ''}</div>`;
}
const noAudio = n => !n.audio && n.transcript.length && !(rec.active && rec.noteId === n.id);
function audioStripHtml(n) {
  const waits = !!waitState(n); // #321: đang chờ thì tự chép, không cần nút Tạo lời thoại
  if (n.audio) return `<div class="audio-strip" data-part="audio"><audio id="note-audio" controls preload="metadata" data-audio-id="${esc(n.audio.id)}" aria-label="${t('editor.audio.label', { title: esc(n.title) })}"></audio><div class="audio-meta"><span class="small muted od-nowrap">${fmtTimer(n.audio.duration)} · ${fmtBytes(n.audio.size)} · .${audioExt(n.audio.mime)}</span><span class="od-cluster" style="--od-gap:8px">${waits ? '' : `<button class="btn btn-sm${n.transcript.length && textState(n) === 'none' ? ' btn-primary' : ''}" data-action="whisper-run" data-note="${esc(n.id)}" ${rec.active && rec.noteId === n.id ? 'aria-disabled="true"' : ''}>${icon('sparkles', 'icon icon-sm')}${n.tsource === 'whisper-local' ? t('editor.audio.retranscribe') : t('editor.audio.transcribe')}</button>`}<button class="btn btn-sm" data-action="download-audio" data-note="${esc(n.id)}">${icon('download', 'icon icon-sm')}${t('editor.audio.download')}</button><button class="btn btn-sm btn-ghost" data-action="delete-audio" data-note="${esc(n.id)}" aria-haspopup="dialog" ${rec.active && rec.noteId === n.id ? 'aria-disabled="true"' : ''}>${icon('trash', 'icon icon-sm')}${t('recordings.delete')}</button></span></div></div>`;
  return ''; // không có file ghi âm: dòng nguồn ở tSourceHtml ghi luôn (#186)
}
export function sidePaneHtml(n) { return `<div class="pane pane-side" id="side-pane">${ui.chatOpen ? chatPaneHtml(n) : transcriptPaneHtml(n)}</div>`; }
export function audioMissingText() { return isDesktop() ? t('editor.audio.missingDesktop') : t('editor.audio.missingWeb'); }
export async function fillAudio() {
  const el = $('#note-audio'); if (!el || el._filled) return; // đã gắn file (vẽ lại giữ node): không nạp lại, không gắn listener lần nữa
  el._filled = true;
  const url = await audioURL(el.dataset.audioId);
  // Không có file: thay trình phát bằng câu báo, giữ nút Xoá ghi âm (#189: màn Ghi âm, nơi xoá từng file trước đây, đã bỏ)
  if (!url && el.closest('#strip')) { markAudioGone(el.dataset.audioId); el.remove(); render(); return; }
  if (!url) { const strip = el.closest('.audio-strip'); const del = strip.querySelector('[data-action="delete-audio"]'); strip.innerHTML = `${icon('alert', 'icon icon-sm')}<span class="small od-fill">${audioMissingText()}</span>`; if (del) strip.appendChild(del); return; }
  el.src = url;
  // Dòng đang phát tìm trên dữ liệu, không quét mọi node (lời thoại dài chỉ render một cửa sổ)
  if (el.closest('#strip')) listenAudio(el); else el.addEventListener('timeupdate', () => markPlaying(el));
}
export function transcriptTxt(n) { const text = lineReader(n); return n.transcript.map((l, i) => `[${fmtTimer(lineTime(l, i))}] ${whoName(n, l[0])}: ${text(l)}`).join('\n'); }
/** hh:mm:ss,mmm. Làm tròn ra mili giây trước rồi mới tách (2,3 giây là 2299,99… ms nếu tách phần lẻ). */
export function srtTime(s: number) { const ms = Math.max(0, Math.round(s * 1000)); const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), sec = Math.floor(ms % 60000 / 1000); return `${pad(h)}:${pad(m)}:${pad(sec)},${String(ms % 1000).padStart(3, '0')}`; }
/** Dòng không có mốc kết thúc (lời thoại cũ, lời thoại mẫu) hiện tối đa chừng này giây, không kéo qua khoảng im lặng dài */
const SRT_MAX_CUE = 7;
/** Phụ đề (#86): mỗi đoạn từ mốc bắt đầu tới mốc kết thúc thật (l[3]); thiếu thì tới đoạn sau, tối đa SRT_MAX_CUE giây.
    Không đoạn nào kéo qua đầu đoạn sau của cùng người nói, và luôn dài hơn 0. */
export function transcriptSrt(n) {
  const text = lineReader(n);
  return n.transcript.map((l, i) => {
    const t = lineTime(l, i); const nx = n.transcript[i + 1]; const own = l[3] ?? 0; const after = nx ? lineTime(nx, i + 1) : Infinity;
    // Hai người nói cùng lúc (#287): dòng sau bắt đầu khi dòng này chưa hết thì dòng này vẫn hiện tới mốc kết thúc của nó
    const next = nx && nx[0] !== l[0] && after < own ? own : after;
    let end = typeof l[3] === 'number' && l[3] > t ? l[3] : Math.min(next, t + SRT_MAX_CUE);
    if (end > next) end = next;
    if (end <= t) end = t + 0.5; // hai đoạn cùng mốc bắt đầu (dữ liệu cũ đã làm tròn giây): vẫn hiện nửa giây
    return `${i + 1}\n${srtTime(t)} --> ${srtTime(end)}\n${whoName(n, l[0])}: ${text(l)}\n`;
  }).join('\n');
}

/* ---------- Phân tích ---------- */
// Từ dừng cho mục Từ khoá (đọc lời thoại của người dùng), tiếng Việt và tiếng Anh: cuộc họp ở ngôn ngữ nào cũng lọc được
const STOP_VI = 'và của là có cho với này được không những một các đã sẽ thì mình bạn em anh chị cũng như khi trong để đến từ lại rồi nhé nữa vậy thế nào đó đây nên phải cần nhưng hay hoặc theo về ra vào lên xuống bên còn chưa rất làm thấy tôi họ chúng ta mỗi việc';
const STOP_EN = 'the and for are but not you all any can had her was one our out has him his how its may new now old see two way who did get let put say she too use that with this have from they will would there their what about which when make like time just know take into your some could them than then look only come over also back after work well even want because these give most need were been more very yeah okay going think really thing things';
const STOP = new Set((STOP_VI + ' ' + STOP_EN).split(' '));
export function analysisHtml(n) {
  const lines = n.transcript; const text = lines.map(l => l[1]).join(' ') + ' ' + n.raw;
  const words = text.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
  const freq = {}; words.forEach(w => freq[w] = (freq[w] || 0) + 1);
  const keys = Object.entries(freq).sort((a: any, b: any) => b[1] - a[1]).slice(0, 10);
  const per = {}; let total = 0; lines.forEach(l => { const c = l[1].split(/\s+/).length; per[l[0]] = (per[l[0]] || 0) + c; total += c; });
  const share = Object.entries(per).sort((a: any, b: any) => b[1] - a[1]);
  const reminders = lines.filter(l => /(sẽ|cần|nhớ|phải|deadline|trước)/i.test(l[1]) || /\b(will|need|must|remember|deadline|before|due)\b/i.test(l[1])).slice(0, 5);
  const dur = n.audio ? n.audio.duration : (n.duration || 0) * 60;
  const wpm = dur > 30 ? Math.round(total / (dur / 60)) : null;
  if (!lines.length && !n.raw.trim()) return `<div class="listen-state">${mascot('sleep')}<strong>${t('editor.ana.emptyTitle')}</strong><span class="small">${t('editor.ana.emptyHint')}</span></div>`;
  return `<div class="enhanced analysis">
    <div class="card card-soft od-row-top" style="--od-gap:12px">${icon('sparkles')}<span class="od-fill small">${t('editor.ana.intro')}</span></div>
    <div class="ana-stats">
      <div class="od-stat"><strong class="od-nowrap">${lines.length}</strong><span>${t('editor.ana.segments')}</span></div>
      <div class="od-stat"><strong class="od-nowrap">${total}</strong><span>${t('editor.ana.words')}</span></div>
      <div class="od-stat"><strong class="od-nowrap">${wpm ? t('editor.ana.wpm', { n: wpm }) : '—'}</strong><span>${t('editor.ana.pace')}</span></div>
    </div>
    ${share.length ? `<section class="enh-section"><h3><span class="dot" style="background:var(--c-sky)"></span>${t('editor.ana.share')}</h3><ul class="ana-bars">${share.map(([who, c]: [string, any]) => { const p = Math.round(c / total * 100); return `<li><span class="ana-name od-truncate">${esc(whoName(n, who))}</span><span class="ana-track" aria-hidden="true"><span style="transform:scaleX(${p / 100})"></span></span><span class="ana-pct od-nowrap">${p}%</span></li>`; }).join('')}</ul></section>` : ''}
    ${keys.length ? `<section class="enh-section"><h3><span class="dot" style="background:var(--sun)"></span>${t('editor.ana.keywords')}</h3><div class="od-cluster" style="--od-gap:6px">${keys.map(([w, c]) => `<span class="tag">${esc(w)}<span class="chip-count">${c}</span></span>`).join('')}</div></section>` : ''}
    <section class="enh-section"><h3><span class="dot" style="background:var(--accent)"></span>${t('editor.ana.reminders')}</h3>${reminders.length ? `<ul class="bullets">${reminders.map(l => `<li><span>${esc(l[1])}</span></li>`).join('')}</ul>` : `<p class="muted small">${t('editor.ana.noReminders')}</p>`}</section>
  </div>`;
}

/* ---------- Phiên bản tóm tắt: chọn model khác ---------- */
export function redoModal(n) {
  const c = aiCfg().llm; const local = ['ollama', 'oai-local'];
  const opts: { pid: string; name: string; model: string; label?: string }[] = [];
  // Model Ollama chạy ở ollama.com (#92) ghi tên nhà cung cấp như model khác (#281)
  local.forEach(pid => { const st = aiCfg().pstatus[pid]; const p = LLM_PROVIDERS.find(x => x.id === pid); const list = st && st.ok && Array.isArray(st.models) ? st.models : (c.provider === pid && c.model ? [c.model] : []); list.forEach(m => { opts.push({ pid, name: p.name, model: m }); }); });
  // CLI agent đã Kết nối (#213); bản web không chạy được CLI
  // Đã Kết nối ít nhất một lần (pstatus có mục). Lần tóm tắt lỗi ghi đè pstatus không còn danh sách model: dùng gợi ý model của lần dò CLI,
  // rồi tới model đang dùng, để Thử lại bằng model khác vẫn được sau khi đăng nhập xong
  if (cliBridge()) CLI_PROVIDERS.forEach(pid => {
    const st = aiCfg().pstatus[pid]; const p = LLM_PROVIDERS.find(x => x.id === pid); if (!p || !st) return;
    const list = st.ok && Array.isArray(st.models) ? st.models : cliModels(pid).length ? cliModels(pid) : c.provider === pid && c.model ? [c.model] : [];
    list.forEach(m => opts.push({ pid, name: p.name, model: m, label: m === CLI_DEFAULT_MODEL ? t('aiScreen.cliDefault') : m }));
  });
  const used = new Set(versionsOf(n).map(v => v.provider + '|' + v.model));
  openModal({ title: t('editor.ver.redo'), body: opts.length ? `<p class="small muted">${t('editor.redo.intro')}</p>
      <div class="redo-list" id="redo-list">${opts.map(o => `<button class="option-card redo-item" data-action="redo-pick" data-provider="${esc(o.pid)}" data-model="${esc(o.model)}" aria-pressed="false"><strong>${esc(o.label || o.model)}</strong><span>${esc(o.name)}${o.pid === c.provider && o.model === c.model ? ' · ' + t('editor.redo.default') : ''}${used.has(o.pid + '|' + o.model) ? ' · ' + t('editor.redo.hasVersion') : ''}</span></button>`).join('')}</div>`
    : `<p>${t('editor.redo.noModels')}</p>`,
    foot: opts.length ? `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" id="redo-go" data-action="redo-go" data-note="${esc(n.id)}" aria-disabled="true">${icon('sparkles', 'icon icon-sm')}${t('editor.redo.pick')}</button>` : `<button class="btn" data-action="close-modal">${t('common.close')}</button><a class="btn btn-primary" href="#/settings/ai" data-action="close-modal">${t('common.openAiModels')}</a>` });
}
export function redoPicked() { return $$('#redo-list .redo-item.is-selected').map(b => ({ provider: b.dataset.provider, model: b.dataset.model })); }
export function redoRefresh() {
  const go = $('#redo-go'); if (!go) return; const k = redoPicked().length;
  go.setAttribute('aria-disabled', k ? 'false' : 'true');
  go.innerHTML = `${icon(k === 2 ? 'tasks' : 'sparkles', 'icon icon-sm')}${k === 2 ? t('editor.redo.runTwo') : k === 1 ? t('editor.redo.runOne') : t('editor.redo.pick')}`;
}

/** ⋯ › Phân tích (#351) */
export function openAnalysis(n) { openModal({ title: t('editor.tab.analysis'), size: 'modal-lg', body: analysisHtml(n), foot: `<button class="btn btn-primary" data-action="close-modal">${t('common.close')}</button>` }); }
/* Lời thoại: mũi tên lên/xuống đi từng đoạn, Home/End về đầu/cuối, Enter hoặc Space nghe lại đoạn đang đứng */
export function focusTLine(line, scroll) {
  if (!line) return;
  const list = line.closest('#transcript-list');
  $$('#transcript-list .t-line[data-t]').forEach(l => l.setAttribute('tabindex', l === line ? '0' : '-1'));
  if (list && line.dataset.i !== undefined) list.dataset.cur = line.dataset.i;
  line.focus({ preventScroll: true });
  if (scroll) line.scrollIntoView({ block: 'nearest', behavior: tScrollBehavior() });
}
/** Lời thoại dài (render theo cửa sổ) cuộn tức thì: cuộn mượt đi qua phần chưa render làm cửa sổ dời giữa chừng. */
export function tScrollBehavior(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches || $('#transcript-list[data-win]') ? 'auto' : 'smooth';
}
/* Ctrl/⌘ + J: nhảy giữa ô ghi chú và khung bên (Lời thoại hoặc Hỏi đáp). Trên mobile tự mở đúng khung */
export function jumpPane() {
  const side = $('#side-pane'), notes = $('.pane-notes'); if (!side || !notes) return;
  // Đang ghi: khung bên là câu đang nói, không phải dòng đầu lời thoại (#329)
  const live = stage.reading ? null : $('#rl-now');
  const want = side.contains(document.activeElement) ? 'notes' : 'side';
  if (ui.editorPane !== want) setEditorPane(want);
  let target = null, label = '';
  if (want === 'notes') { target = $('#notes-area') || $('.pane-notes [role="tab"][aria-selected="true"]'); label = target && target.id === 'notes-area' ? t('editor.jump.notesArea') : t('editor.jump.notesPane'); }
  else if (live) { target = live; label = t('editor.jump.transcriptPane'); }
  else if (ui.chatOpen) { target = $('#chat-input'); label = t('editor.jump.chatPane'); }
  else {
    // Dòng đang đứng (mặc định đoạn 1) có thể nằm ngoài cửa sổ đang render: đưa vào trước rồi mới focus
    const list = $('#transcript-list'); const tn = list && noteById(list.dataset.note);
    const cur = tn ? Math.min(+list.dataset.cur || 0, tn.transcript.length - 1) : 0;
    const line = tn ? ensureLine(tn, cur).line : null;
    if (line) { focusTLine(line, true); announce(t('editor.jump.transcriptLine', { n: cur + 1, total: tn.transcript.length })); return; }
    target = focusables(side)[0]; label = t('editor.jump.transcriptPane');
  }
  if (!target) { announce(want === 'notes' ? t('editor.jump.noNotes') : t('editor.jump.noTranscript')); return; }
  target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' }); announce(label);
}
