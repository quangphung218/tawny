import { chatReal } from '../ai/chat';
import { llmLabel, sttLabel } from '../ai/providers';
import { needLLMModel } from '../ai/summary';
import { verMeta, versionData, versionsOf } from '../ai/versions';
import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { isRemoteModel, REMOTE_HOST_LABEL } from '../config/defaults';
import { privCfg } from '../config/privacy';
import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { announce } from '../core/announce';
import { $, $$, esc, icon, IS_MAC, MOD_LABEL } from '../core/dom';
import { nowHM, todayISO } from '../core/clock';
import { fmtBytes, fmtDate, fmtTimer, pad } from '../core/format';
import { rec, state, ui } from '../core/state';
import { folders } from '../data/folders';
import { folderOf, noteById, personName, templateOf, uid, whoName } from '../data/query';
import { PEOPLE } from '../data/sample';
import { save } from '../data/save';
import { noteMarkdown } from '../export';
import { focusables } from '../overlays/focus';
import { openMenu } from '../overlays/menu';
import { openModal } from '../overlays/modal';
import { audioExt, audioURL } from '../recording/files';
import { attachTimes, lineTime, TIME_KEYS } from '../transcript/times';
import { ensureLine, markPlaying, tWindow, windowAttrs, windowLines } from '../transcript/window';
import { avatar, avatars, mascot, statusBadge } from '../shell/widgets';
import { folderSuggestHtml } from './folder-suggest';
import { noteFolderItems } from './folders';
import { tagClusterHtml } from './tags';

/* =====================================================================
   EDITOR
   ===================================================================== */
export function createNote() {
  const tpl = templateOf(state.settings.defaultTemplate);
  const n = { id: uid('n'), title: 'Ghi chú mới', date: todayISO(), start: nowHM(), end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: tpl ? tpl.id : 'general', duration: 0, raw: tpl ? tpl.sections.map(s => s + '\n- ').join('\n\n') : '', transcript: [], enhanced: null, fresh: true };
  state.notes.unshift(n); save(); location.replace('#/note/' + n.id); return undefined;
}
export function renderEditor(arg) {
  const [id, qs] = arg.split('?'); const n = noteById(id);
  if (!n) { return `<section class="screen"><div class="empty">${mascot('sleep')}<h3>Không tìm thấy ghi chú</h3><p>Ghi chú này có thể đã bị xoá.</p><a class="btn btn-primary" href="#/notes">Về danh sách ghi chú</a></div></section>`; }
  const isRec = rec.active && rec.noteId === n.id;
  const otherRec = rec.active && rec.noteId !== n.id;
  const canEnhance = (n.raw.trim().length > 0 || n.transcript.length > 0) && !isRec;
  const tab = ui.noteTab === 'enhanced' && !n.enhanced ? 'mine' : ui.noteTab;
  const lvl = `<span class="lvl ${rec.mode === 'sample' ? 'is-sim' : ''}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`;
  const f = folderOf(n.folder);
  return `<section class="screen" aria-labelledby="note-title-input">
    <div class="editor">
      <div class="editor-head">
        <div class="od-row" style="--od-gap:12px"><a class="btn btn-sm" href="#/notes">${icon('back', 'icon icon-sm')}Ghi chú</a><span class="small muted od-truncate">${[f ? esc(f.name) : '', fmtDate(n.date), n.start].filter(Boolean).join(' · ')}</span><span class="od-fill"></span>${statusBadge(n)}</div>
        <label class="sr-only" for="note-title-input">Tiêu đề ghi chú</label>
        <input class="title-input" id="note-title-input" value="${esc(n.title)}" data-bind="title" data-note="${n.id}" placeholder="Đặt tiêu đề cho ghi chú">
        <div class="meta-row">
          ${avatars(n.attendees, 5)}<span class="small muted">${n.attendees.map(personName).join(', ')}</span>
          <label class="sr-only" for="folder-select">Thư mục</label>
          <select class="input select-inline" id="folder-select" data-bind="folder" data-note="${n.id}"><option value="" ${f ? '' : 'selected'}>Không thư mục</option>${folders().map(x => `<option value="${x.id}" ${x.id === n.folder ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
          ${folderSuggestHtml(n)}
          ${tagClusterHtml(n)}
        </div>
      </div>
      <div class="toolbar" role="toolbar" aria-label="Công cụ ghi chú">
        ${isRec ? `<span class="rec-timer ${rec.paused ? 'is-paused' : ''}" aria-live="off"><span class="rec-dot"></span><span data-rec-timer>${fmtTimer(rec.seconds)}</span></span>${lvl}${rec.mode === 'sample' ? '<span class="badge badge-later">Lời thoại mẫu</span>' : ''}
          <button class="btn btn-sm" data-action="rec-toggle-pause">${icon(rec.paused ? 'play' : 'pause', 'icon icon-sm')}<span class="btn-text">${rec.paused ? 'Tiếp tục' : 'Tạm dừng'}</span><span class="sr-only"> ghi</span></button>
          <button class="btn btn-sm" data-action="rec-mark" title="Đánh dấu khoảnh khắc (M)" aria-keyshortcuts="M">${icon('star', 'icon icon-sm')}<span class="btn-text">Đánh dấu</span></button>
          ${/^browser/.test(n.tsource || '') && recCfg().diarize ? `<label class="sr-only" for="spk-select">Người đang nói</label><select class="input select-inline spk-select" id="spk-select" data-action="rec-speaker" title="Người đang nói">${['me', 'spk2', 'spk3'].map(id => `<option value="${id}" ${rec.speaker === id ? 'selected' : ''}>${id === 'me' ? 'Đang nói: Tôi' : 'Đang nói: ' + esc(whoName(n, id))}</option>`).join('')}</select>` : ''}
          <button class="btn btn-sm btn-danger" data-action="rec-stop">${icon('stop', 'icon icon-sm')}<span>Dừng ghi</span></button>`
        : `<button class="btn btn-sm btn-primary" data-action="rec-start" data-note="${n.id}" aria-keyshortcuts="R" ${otherRec ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic', 'icon icon-sm')}<span>Ghi âm</span></button>`}
        <button class="btn btn-sm" data-action="open-template-picker" data-note="${n.id}">${icon('template', 'icon icon-sm')}<span class="btn-text">Mẫu</span></button>
        <span class="spacer"></span>
        <button class="btn btn-sm" data-action="toggle-chat" data-note="${n.id}" aria-pressed="${ui.chatOpen}" aria-keyshortcuts="C">${icon('chat', 'icon icon-sm')}<span class="btn-text">Hỏi về cuộc họp</span></button>
        <button class="btn btn-sm" data-action="open-share" data-note="${n.id}" aria-haspopup="menu">${icon('download', 'icon icon-sm')}<span class="btn-text">Xuất file</span></button>
        <button class="btn btn-icon btn-sm" data-action="open-note-menu" data-note="${n.id}" aria-label="Tuỳ chọn khác của ghi chú" aria-haspopup="menu">${icon('dots', 'icon icon-sm')}</button>
        <button class="btn btn-sm btn-accent" data-action="enhance" data-note="${n.id}" aria-keyshortcuts="${IS_MAC ? 'Meta+Enter' : 'Control+Enter'}" ${canEnhance ? '' : 'aria-disabled="true"'} title="${canEnhance ? `Tóm tắt cuộc họp (${MOD_LABEL} + Enter)` : isRec ? 'Dừng ghi trước khi tóm tắt' : 'Gõ ghi chú hoặc ghi âm trước'}">${icon('sparkles', 'icon icon-sm')}<span>${n.enhanced ? 'Tóm tắt lại' : 'Tóm tắt cuộc họp'}</span>${canEnhance ? '' : `<span class="sr-only">. ${isRec ? 'Dừng ghi trước khi tóm tắt' : 'Gõ ghi chú hoặc ghi âm trước'}</span>`}</button>
      </div>
      <div class="pane-switch"><div class="segmented" role="group" aria-label="Chọn khung hiển thị">
        <button type="button" data-action="editor-pane" data-value="notes" aria-pressed="${ui.editorPane === 'notes'}">${icon('edit', 'icon icon-sm')}Ghi chú</button>
        <button type="button" data-action="editor-pane" data-value="side" aria-pressed="${ui.editorPane === 'side'}">${icon(ui.chatOpen ? 'chat' : 'mic', 'icon icon-sm')}${ui.chatOpen ? 'Hỏi đáp' : 'Lời thoại'}${n.transcript.length && !ui.chatOpen ? `<span class="chip-count">${n.transcript.length}</span>` : ''}</button>
      </div></div>
      <div class="editor-grid" data-pane="${ui.editorPane}">
        <div class="pane pane-notes">
          <div class="pane-head pane-head-tabs"><div class="tabs" role="tablist">
            <button class="tab" role="tab" aria-selected="${tab === 'mine'}" tabindex="${tab === 'mine' ? 0 : -1}" data-action="note-tab" data-value="mine">${icon('edit', 'icon icon-sm')}Ghi chú của tôi</button>
            <button class="tab" role="tab" aria-selected="${tab === 'enhanced'}" tabindex="${tab === 'enhanced' ? 0 : -1}" data-action="note-tab" data-value="enhanced" ${n.enhanced ? '' : 'aria-disabled="true"'}>${icon('sparkles', 'icon icon-sm')}Bản tóm tắt ${n.enhanced ? '<span class="tab-dot" aria-hidden="true"></span>' : ''}</button>
            <button class="tab" role="tab" aria-selected="${tab === 'analysis'}" tabindex="${tab === 'analysis' ? 0 : -1}" data-action="note-tab" data-value="analysis">${icon('tasks', 'icon icon-sm')}Phân tích</button>
          </div></div>
          <div class="pane-body" style="padding:0">${tab === 'enhanced' ? enhancedHtml(n) : tab === 'analysis' ? analysisHtml(n) : `<label class="sr-only" for="notes-area">Ghi chú tay</label><textarea class="notes-area" id="notes-area" data-bind="raw" data-note="${n.id}" placeholder="Gõ vài ý chính trong lúc họp…">${esc(n.raw)}</textarea>`}</div>
        </div>
        ${sidePaneHtml(n)}
      </div>
    </div>
  </section>`;
}
export function transcriptPaneHtml(n) {
  const isRec = rec.active && rec.noteId === n.id;
  // Lời thoại dài chỉ render một cửa sổ dòng quanh chỗ đang xem (transcript/window.ts, #72)
  const w = n.transcript.length ? tWindow(n) : null; const lines = w ? windowLines(n, w) : '';
  const body = lines ? `<div class="transcript" id="transcript-list" role="list" aria-label="Lời thoại. Mũi tên lên xuống để đi từng đoạn, Enter để nghe lại đoạn đó" ${windowAttrs(n, w)}>${lines}${isRec && !rec.paused ? `<div class="t-line t-live"><span></span><span class="od-field"><span class="t-typing" aria-label="Đang nghe"><i></i><i></i><i></i></span><span class="t-interim" id="t-interim" aria-live="polite"></span></span></div>` : ''}</div>`
    : isRec ? `<div class="listen-state">${mascot(rec.paused ? 'idle' : 'listening')}<strong>${rec.paused ? 'Đang tạm dừng' : 'Mình đang lắng nghe…'}</strong><span class="small">${n.tsource === 'whisper-pending' ? 'whisper.cpp sẽ tạo lời thoại ngay sau khi dừng ghi.' : 'Lời thoại hiện ở đây ngay khi có người nói.'}</span><span class="t-interim" id="t-interim" aria-live="polite"></span></div>`
    : `<div class="listen-state">${mascot('sleep')}<strong>Chưa có lời thoại</strong><span class="small">Bấm <b>Ghi âm</b> khi cuộc họp bắt đầu.</span>${rec.active ? '' : `<span class="od-cluster" style="--od-gap:8px;justify-content:center"><button class="btn btn-primary btn-sm" data-action="rec-start" data-note="${n.id}">${icon('mic', 'icon icon-sm')}Ghi âm ngay</button><button class="btn btn-sm" data-action="import-audio" data-note="${n.id}">${icon('download', 'icon icon-sm')}Tải file lên</button></span>`}</div>`;
  return `<div class="pane-head"><h3>Lời thoại</h3>${n.transcript.length ? `<span class="small muted od-nowrap t-count">${n.transcript.length} đoạn</span><button class="btn btn-icon btn-sm" data-action="copy-transcript" data-note="${n.id}" aria-label="Sao chép lời thoại">${icon('copy', 'icon icon-sm')}</button>` : ''}</div>${audioStripHtml(n)}${tSourceHtml(n)}${marksHtml(n)}<div class="pane-body" id="transcript-body">${body}</div>`;
}
function enhancedHtml(n) {
  const vs = versionsOf(n); const viewId = (ui.viewVer || {})[n.id] || n.vActive; let vi = vs.findIndex(v => v.id === viewId); if (vi < 0) vi = vs.length - 1;
  const ver = vs[vi]; const e = (ver && versionData(n, ver)) || n.enhanced; const old = ver && ver.id !== n.vActive; const ce = old ? 'false' : 'true'; const sec = (color, title, inner) => `<section class="enh-section"><h4><span class="dot" style="background:${color}"></span>${title}</h4>${inner}</section>`;
  if (!e.times) attachTimes(n, e);
  const bullets = (arr, key) => arr.length ? `<ul class="bullets">${arr.map((x, i) => `<li><span class="enh-item"><span contenteditable="${ce}" data-enh="${key}" data-index="${i}" data-note="${n.id}" spellcheck="false">${esc(x)}</span>${timeBtn(n, e, key, i)}</span></li>`).join('')}</ul>` : `<p class="muted small">Không có mục nào trong cuộc họp này.</p>`;
  const owners = Object.keys(PEOPLE).filter(id => n.attendees.includes(id) || id === 'me');
  return `<div class="enhanced ${old ? 'is-old' : ''}">
    ${ver ? versionBarHtml(n, ver, vi, vs.length) : ''}
    <p class="small muted enh-hint">${old ? 'Bản cũ, chỉ xem.' : 'Bấm vào chữ để sửa.'}${e.by ? '' : ' Kết quả mẫu, chưa dùng model thật.'}${(e.times && TIME_KEYS.some(k => (e.times[k] || []).some(t => t !== null && t !== undefined))) ? ` Bấm mốc thời gian để ${n.audio ? 'nghe lại' : 'xem'} đoạn lời thoại gốc.` : ''}</p>
    ${sec('var(--sun)', 'Tổng quan', `<p contenteditable="${ce}" data-enh="summary" data-note="${n.id}" spellcheck="false">${esc(e.summary)}</p>`)}
    ${sec('var(--c-sky)', 'Điểm chính', bullets(e.points, 'points'))}
    ${sec('var(--accent)', 'Quyết định', bullets(e.decisions, 'decisions'))}
    ${sec('var(--brand)', 'Việc cần làm', `${e.actions.length ? `<ul class="action-list">${e.actions.map((a, i) => `<li class="action-row ${a.done ? 'is-done' : ''}"><label class="check"><input type="checkbox" aria-label="Đánh dấu xong: ${esc(a.text)}" data-action="toggle-action" data-note="${n.id}" data-index="${i}" ${a.done ? 'checked' : ''} ${old ? 'disabled' : ''}><span class="box">${icon('check')}</span></label><span class="check-text"><span class="check-text-main" contenteditable="${ce}" data-enh="actions" data-index="${i}" data-note="${n.id}" spellcheck="false">${esc(a.text)}</span>${timeBtn(n, e, 'actions', i)}</span>${old ? '' : `<button class="btn btn-icon btn-sm btn-ghost" data-action="remove-action" data-note="${n.id}" data-index="${i}" aria-label="Xoá việc: ${esc(a.text)}">${icon('trash', 'icon icon-sm')}</button>`}</li>`).join('')}</ul>` : '<p class="muted small">Chưa có việc cần làm nào.</p>'}${old ? '' : `<div><button class="btn btn-sm" data-action="add-action" data-note="${n.id}">${icon('plus', 'icon icon-sm')}Thêm việc</button></div>`}`)}
    ${sec('var(--c-pink)', 'Câu hỏi còn mở', bullets(e.questions, 'questions'))}
  </div>`;
}
function chatPaneHtml(n) {
  const log = (n.chat || []);
  const suggestions = ['Có việc gì cần làm?', 'Có quyết định nào không?', 'Tóm tắt trong 3 câu', 'Deadline là khi nào?', 'Còn câu hỏi gì chưa trả lời?'];
  return `<div class="pane-head"><h3>Hỏi về cuộc họp</h3><button class="btn btn-icon btn-sm" data-action="toggle-chat" aria-label="Đóng hỏi đáp">${icon('x', 'icon icon-sm')}</button></div>
  <div class="pane-body"><div class="chat-panel">
    <div class="chat-log" id="chat-log" aria-live="polite">
      ${log.length ? log.map(m => `<div class="bubble ${m.role === 'me' ? 'bubble-me' : 'bubble-ai'}">${m.html || esc(m.text)}</div>`).join('') : `<div class="bubble bubble-ai">Chào bạn! Hỏi mình bất cứ gì về <strong>${esc(n.title)}</strong>. Mình trả lời theo ghi chú và lời thoại${n.enhanced ? '' : ' (chưa tóm tắt nên trả lời sẽ ngắn hơn)'}.</div>`}
    </div>
    <div class="od-stack" style="--od-gap:8px">
      <div class="od-rail suggest-rail" aria-label="Gợi ý câu hỏi">${suggestions.map(s => `<button class="chip" data-action="chat-suggest" data-note="${n.id}" data-value="${esc(s)}" title="${esc(s)}"><span>${esc(s)}</span></button>`).join('')}</div>
      <form class="chat-form" data-form="chat" data-note="${n.id}"><label class="sr-only" for="chat-input">Câu hỏi</label><input class="input" id="chat-input" name="q" placeholder="Hỏi về nội dung cuộc họp…" autocomplete="off"><button class="btn btn-icon btn-primary" type="submit" aria-label="Gửi">${icon('send')}</button></form>
    </div>
  </div></div>`;
}
function timeBtn(n, e, key, i) {
  const t = e.times && e.times[key] ? e.times[key][i] : null; if (t === null || t === undefined) return '';
  return `<button class="t-seek t-seek-xs" data-action="seek-line" data-note="${n.id}" data-t="${t}" aria-label="${n.audio ? 'Nghe lại' : 'Xem lời thoại'} ở ${fmtTimer(t)}">${icon(n.audio ? 'play' : 'clock', 'icon icon-xs')}${fmtTimer(t)}</button>`;
}
export function sendChat(noteId, q) {
  const n = noteById(noteId); if (!n || !q.trim()) return;
  if (needLLMModel()) return;
  n.chat = n.chat || [];
  n.chat.push({ role: 'me', text: q.trim() }); save();
  const log = $('#chat-log'); if (!log) return;
  log.insertAdjacentHTML('beforeend', `<div class="bubble bubble-me">${esc(q.trim())}</div><div class="bubble bubble-ai" id="chat-typing"><span class="t-typing" aria-label="Đang trả lời"><i></i><i></i><i></i></span></div>`); log.scrollTop = log.scrollHeight;
  // Model trên máy hay đám mây đều hỏi thật, không có câu trả lời mẫu
  chatReal(n, q.trim(), $('#chat-typing'));
}
/** Hàm của prototype, giữ tên để đối chiếu (tests/unit/prototype-source.test.ts); định dạng nằm ở src/export. */
export function noteToMarkdown(n) { return noteMarkdown(n); }
/** Menu … của ghi chú: menu sổ cạnh nút (overlays/menu.ts); Chuyển vào thư mục là menu con, chọn một lần là xong. */
export function noteMenu(noteId, btn: HTMLElement) {
  const n = noteById(noteId); const data = { note: n.id };
  openMenu(btn, [
    ...(n.audio ? [{ label: 'Đặt tên người nói', icon: 'user', action: 'open-review', data, dialog: true }] : []),
    { label: 'Chuyển vào thư mục', icon: 'folder', action: 'move-note', data, sub: () => noteFolderItems(n) },
    { label: 'Nhân bản ghi chú', icon: 'copy', action: 'duplicate-note', data },
    { label: `Xoá lời thoại (${n.transcript.length} đoạn)`, icon: 'refresh', action: 'clear-transcript', data, disabled: !n.transcript.length },
    { label: 'Xoá ghi chú', icon: 'trash', action: 'delete-note', data, danger: true, dialog: true },
  ], { label: 'Tuỳ chọn ghi chú', subLabel: 'Chuyển vào thư mục' });
}
export function templatePicker(noteId) {
  const n = noteById(noteId);
  openModal({ title: 'Chèn mẫu', body: `<p class="small muted">Các mục sẽ được ${n.raw.trim() ? 'thêm vào cuối ghi chú hiện tại' : 'chèn vào ghi chú trống'}.</p><div class="od-stack" style="--od-gap:8px">${state.templates.map(t => `<button class="card card-soft card-link option-card" data-action="tpl-insert" data-note="${n.id}" data-id="${t.id}"><strong>${esc(t.name)}</strong><span>${t.sections.join(' · ')}</span></button>`).join('')}</div>` });
}

export function marksHtml(n) {
  const m = n.marks || [];
  return `<div class="marks" id="marks-row" ${m.length ? '' : 'hidden'}><span class="small muted od-nowrap">${icon('star', 'icon icon-xs')}Đã đánh dấu</span>${m.map(x => n.audio ? `<button class="t-seek" data-action="seek" data-t="${x.t}" aria-label="Nghe ${esc(x.label)} ở ${fmtTimer(x.t)}">${icon('play', 'icon icon-xs')}${fmtTimer(x.t)}</button>` : `<span class="t-seek is-static">${fmtTimer(x.t)}</span>`).join('')}</div>`;
}

/* ---------- Lời thoại: dòng, nguồn, xuất file ---------- */
/** tab: chỉ số dòng nhận tabindex 0 (dòng đang đứng của phím mũi tên). */
export function tLine(line, i, n, tab = 0) {
  const [who, text] = line; const t = lineTime(line, i); const seek = n && n.audio;
  const time = seek ? `<button class="t-time t-seek" data-action="seek" data-t="${t}" tabindex="-1" aria-label="Nghe từ ${fmtTimer(t)}">${icon('play', 'icon icon-xs')}${fmtTimer(t)}</button>` : `<span class="t-time">${fmtTimer(t)}</span>`;
  const size = n ? n.transcript.length : 0;
  return `<div class="t-line" role="listitem" tabindex="${i === tab ? 0 : -1}" data-t="${t}" data-i="${i}"${size ? ` aria-posinset="${i + 1}" aria-setsize="${size}"` : ''}>${avatar(who)}<div class="od-field"><span class="t-who"><strong>${esc(whoName(n, who))}</strong>${time}</span><span>${esc(text)}</span></div></div>`;
}
function tSourceHtml(n) {
  if (!n.transcript.length && !(rec.active && rec.noteId === n.id)) return '';
  const live = /^(browser|whisper-local)/.test(n.tsource || '');
  const src = n.tsource === 'import' ? [icon('download', 'icon icon-sm'), 'File tải lên · ' + sttLabel(), 'Lời thoại mẫu', 'badge-later']
    : n.tsource === 'whisper-local' ? [icon('mic', 'icon icon-sm'), `whisper.cpp trên máy${n.whisper && n.whisper.model ? ' · ' + n.whisper.model : ''}`, 'Trên máy', 'badge-done']
    : n.tsource === 'whisper-pending' ? [icon('clock', 'icon icon-sm'), 'whisper.cpp trên máy · chờ tạo lời thoại', 'Trên máy', 'badge-soon']
    : n.tsource === 'browser-local' ? [icon('mic', 'icon icon-sm'), 'Nhận dạng trên máy (Chrome)', 'Trên máy', 'badge-done']
    : n.tsource === 'browser' ? [icon('globe', 'icon icon-sm'), 'Máy chủ Google, qua Chrome', 'Gửi ra ngoài', 'badge-raw']
    : n.tsource === 'model-sample' ? [icon('sparkles', 'icon icon-sm'), sttLabel(), 'Lời thoại mẫu', 'badge-later'] : [icon('notes', 'icon icon-sm'), 'Dữ liệu mẫu có sẵn', 'Mẫu', 'badge-later'];
  return `<div class="t-source">${src[0]}<span class="od-fill od-truncate">Nguồn: ${esc(src[1])}${live ? ' · chạy thật' : ''}</span><span class="badge ${src[3]}">${src[2]}</span></div>`;
}
function audioStripHtml(n) {
  if (n.audio) return `<div class="audio-strip"><audio id="note-audio" controls preload="metadata" data-audio-id="${n.audio.id}" aria-label="File ghi âm của ${esc(n.title)}"></audio><div class="audio-meta"><span class="small muted od-nowrap">${fmtTimer(n.audio.duration)} · ${fmtBytes(n.audio.size)} · .${audioExt(n.audio.mime)}</span><span class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="whisper-run" data-note="${n.id}" ${rec.active && rec.noteId === n.id ? 'aria-disabled="true"' : ''}>${icon('sparkles', 'icon icon-sm')}${n.tsource === 'whisper-local' ? 'Tạo lại lời thoại' : 'Tạo lời thoại'}</button><button class="btn btn-sm" data-action="download-audio" data-note="${n.id}">${icon('download', 'icon icon-sm')}Tải file ghi âm</button></span></div></div>`;
  if (n.transcript.length && !(rec.active && rec.noteId === n.id)) return `<div class="audio-strip audio-empty">${icon('info', 'icon icon-sm')}<span class="small">Chưa có file ghi âm cho cuộc họp này.</span></div>`;
  return '';
}
export function sidePaneHtml(n) { return `<div class="pane pane-side" id="side-pane">${ui.chatOpen ? chatPaneHtml(n) : transcriptPaneHtml(n)}</div>`; }
export function audioMissingText() { return isDesktop() ? 'Không tìm thấy file ghi âm trên máy này.' : 'Không tìm thấy file ghi âm trong trình duyệt này (có thể đã bị xoá dữ liệu trang).'; }
export async function fillAudio() {
  const el = $('#note-audio'); if (!el || el._filled) return; // đã gắn file (vẽ lại giữ node): không nạp lại, không gắn listener lần nữa
  el._filled = true;
  const url = await audioURL(el.dataset.audioId);
  if (!url) { el.closest('.audio-strip').innerHTML = `${icon('alert', 'icon icon-sm')}<span class="small">${audioMissingText()}</span>`; return; }
  el.src = url;
  // Dòng đang phát tìm trên dữ liệu, không quét mọi node (lời thoại dài chỉ render một cửa sổ)
  el.addEventListener('timeupdate', () => markPlaying(el));
}
export function transcriptTxt(n) { return n.transcript.map((l, i) => `[${fmtTimer(lineTime(l, i))}] ${whoName(n, l[0])}: ${l[1]}`).join('\n'); }
/** hh:mm:ss,mmm. Làm tròn ra mili giây trước rồi mới tách (2,3 giây là 2299,99… ms nếu tách phần lẻ). */
export function srtTime(s: number) { const ms = Math.max(0, Math.round(s * 1000)); const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), sec = Math.floor(ms % 60000 / 1000); return `${pad(h)}:${pad(m)}:${pad(sec)},${String(ms % 1000).padStart(3, '0')}`; }
/** Dòng không có mốc kết thúc (lời thoại cũ, lời thoại mẫu) hiện tối đa chừng này giây, không kéo qua khoảng im lặng dài */
const SRT_MAX_CUE = 7;
/** Phụ đề (#86): mỗi đoạn từ mốc bắt đầu tới mốc kết thúc thật (l[3]); thiếu thì tới đoạn sau, tối đa SRT_MAX_CUE giây.
    Không đoạn nào kéo qua đầu đoạn sau, và luôn dài hơn 0. */
export function transcriptSrt(n) {
  return n.transcript.map((l, i) => {
    const t = lineTime(l, i); const nx = n.transcript[i + 1]; const next = nx ? lineTime(nx, i + 1) : Infinity;
    let end = typeof l[3] === 'number' && l[3] > t ? l[3] : Math.min(next, t + SRT_MAX_CUE);
    if (end > next) end = next;
    if (end <= t) end = t + 0.5; // hai đoạn cùng mốc bắt đầu (dữ liệu cũ đã làm tròn giây): vẫn hiện nửa giây
    return `${i + 1}\n${srtTime(t)} --> ${srtTime(end)}\n${whoName(n, l[0])}: ${l[1]}\n`;
  }).join('\n');
}

/* ---------- Xuất file: menu sổ cạnh nút, mục chưa dùng được thì khoá kèm lý do ---------- */
export function exportMenu(noteId, btn: HTMLElement) {
  const n = noteById(noteId); const data = { note: n.id };
  const noSum = n.enhanced ? '' : 'Chưa tóm tắt'; const noT = n.transcript.length ? '' : 'Chưa có lời thoại';
  openMenu(btn, [
    { label: 'Sao chép để dán Slack', icon: 'copy', action: 'copy-slack', data, disabled: !!noSum, hint: noSum },
    { label: 'Sao chép Markdown', icon: 'copy', action: 'copy-summary-md', data, disabled: !!noSum, hint: noSum },
    { label: 'Tải bản tóm tắt (.md)', icon: 'download', action: 'export-summary-md', data, disabled: !!noSum, hint: noSum },
    { label: 'Ghi chú đầy đủ (.md)', icon: 'notes', action: 'export-md', data, sepBefore: true },
    { label: 'Lời thoại (.txt)', icon: 'notes', action: 'export-txt', data, disabled: !!noT, hint: noT },
    { label: 'Phụ đề (.srt)', icon: 'clock', action: 'export-srt', data, disabled: !!noT, hint: noT },
    { label: 'File ghi âm', icon: 'mic', action: 'download-audio', data, disabled: !n.audio, hint: n.audio ? '' : 'Chưa có file ghi âm' },
  ], { label: 'Xuất file' });
}

/* ---------- Phân tích ---------- */
const STOP = new Set('và của là có cho với này được không những một các đã sẽ thì mình bạn em anh chị cũng như khi trong để đến từ lại rồi nhé nữa vậy thế nào đó đây nên phải cần nhưng hay hoặc theo về ra vào lên xuống bên còn chưa rất làm thấy tôi họ chúng ta mỗi việc'.split(' '));
function analysisHtml(n) {
  const lines = n.transcript; const text = lines.map(l => l[1]).join(' ') + ' ' + n.raw;
  const words = text.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
  const freq = {}; words.forEach(w => freq[w] = (freq[w] || 0) + 1);
  const keys = Object.entries(freq).sort((a: any, b: any) => b[1] - a[1]).slice(0, 10);
  const per = {}; let total = 0; lines.forEach(l => { const c = l[1].split(/\s+/).length; per[l[0]] = (per[l[0]] || 0) + c; total += c; });
  const share = Object.entries(per).sort((a: any, b: any) => b[1] - a[1]);
  const reminders = lines.filter(l => /(sẽ|cần|nhớ|phải|deadline|trước)/i.test(l[1])).slice(0, 5);
  const dur = n.audio ? n.audio.duration : (n.duration || 0) * 60;
  const wpm = dur > 30 ? Math.round(total / (dur / 60)) : null;
  if (!lines.length && !n.raw.trim()) return `<div class="listen-state">${mascot('sleep')}<strong>Chưa có gì để phân tích</strong><span class="small">Ghi âm hoặc gõ ghi chú trước.</span></div>`;
  return `<div class="enhanced analysis">
    <div class="card card-soft od-row-top" style="--od-gap:12px">${icon('sparkles')}<span class="od-fill small"><strong>Phân tích tự động.</strong> Tính trực tiếp từ lời thoại trên máy, không gửi tới model nào.</span></div>
    <div class="ana-stats">
      <div class="od-stat"><strong class="od-nowrap">${lines.length}</strong><span>đoạn lời thoại</span></div>
      <div class="od-stat"><strong class="od-nowrap">${total}</strong><span>từ đã nói</span></div>
      <div class="od-stat"><strong class="od-nowrap">${wpm ? wpm + ' từ/phút' : '—'}</strong><span>tốc độ nói</span></div>
    </div>
    ${share.length ? `<section class="enh-section"><h4><span class="dot" style="background:var(--c-sky)"></span>Ai nói nhiều nhất</h4><ul class="ana-bars">${share.map(([who, c]: [string, any]) => { const p = Math.round(c / total * 100); return `<li><span class="ana-name od-truncate">${esc(whoName(n, who))}</span><span class="ana-track" aria-hidden="true"><span style="transform:scaleX(${p / 100})"></span></span><span class="ana-pct od-nowrap">${p}%</span></li>`; }).join('')}</ul></section>` : ''}
    ${keys.length ? `<section class="enh-section"><h4><span class="dot" style="background:var(--sun)"></span>Từ khoá</h4><div class="od-cluster" style="--od-gap:6px">${keys.map(([w, c]) => `<span class="tag">${esc(w)}<span class="chip-count">${c}</span></span>`).join('')}</div></section>` : ''}
    <section class="enh-section"><h4><span class="dot" style="background:var(--accent)"></span>Điều cần tự nhắc</h4>${reminders.length ? `<ul class="bullets">${reminders.map(l => `<li><span>${esc(l[1])}</span></li>`).join('')}</ul>` : '<p class="muted small">Không thấy lời hứa hay hạn chót nào trong lời thoại.</p>'}</section>
  </div>`;
}

/* ---------- Phiên bản tóm tắt: thanh phiên bản, chọn model khác ---------- */
function versionBarHtml(n, v, vi, total) {
  const m = verMeta(v); const active = v.id === n.vActive;
  // Chưa Kết nối lần nào (pstatus rỗng) thì chưa có model nào để chọn, nên ẩn "Thử model khác" (SS-01)
  const canRedo = Object.keys(aiCfg().pstatus || {}).length > 0;
  return `<div class="ver-bar" role="group" aria-label="Phiên bản tóm tắt">
    <button class="btn btn-icon btn-sm" data-action="ver-step" data-note="${n.id}" data-dir="-1" aria-label="Phiên bản trước" ${vi <= 0 ? 'aria-disabled="true"' : ''}>${icon('back', 'icon icon-sm')}</button>
    <div class="od-field od-fill ver-info"><strong class="od-nowrap">Phiên bản ${vi + 1}/${total}${active ? ' · đang dùng' : ''}${v.edited ? ' · đã sửa' : ''}</strong><span class="od-truncate">${v.sample ? '' : 'Tạo bởi '}${esc(m.who)} · ${m.when}${m.secs ? ' · ' + m.secs : ''}</span></div>
    <button class="btn btn-icon btn-sm" data-action="ver-step" data-note="${n.id}" data-dir="1" aria-label="Phiên bản sau" ${vi >= total - 1 ? 'aria-disabled="true"' : ''}>${icon('chevron', 'icon icon-sm')}</button>
    <span class="od-cluster ver-actions" style="--od-gap:8px">${!active ? `<button class="btn btn-sm btn-primary" data-action="ver-use" data-note="${n.id}" data-id="${v.id}">${icon('check', 'icon icon-sm')}Dùng bản này</button>` : ''}${total > 1 ? `<button class="btn btn-sm" data-action="ver-compare" data-note="${n.id}">So sánh</button>` : ''}${canRedo ? `<button class="btn btn-sm" data-action="ver-redo" data-note="${n.id}">${icon('refresh', 'icon icon-sm')}Thử model khác</button>` : ''}</span>
  </div>`;
}
export function redoModal(n) {
  const c = aiCfg().llm; const local = ['ollama', 'oai-local'];
  const opts = [];
  // Model Ollama chạy ở ollama.com (#92): Chỉ trên máy đang bật thì không có trong danh sách, tắt thì ghi rõ gửi ra ngoài
  const lo = privCfg().localOnly;
  local.forEach(pid => { const st = aiCfg().pstatus[pid]; const p = LLM_PROVIDERS.find(x => x.id === pid); const list = st && st.ok && Array.isArray(st.models) ? st.models : (c.provider === pid && c.model ? [c.model] : []); list.forEach(m => { const out = isRemoteModel(aiCfg(), pid, m); if (!(lo && out)) opts.push({ pid, name: out ? `${p.name} · gửi ra ngoài (${REMOTE_HOST_LABEL})` : p.name, model: m }); }); });
  const used = new Set(versionsOf(n).map(v => v.provider + '|' + v.model));
  openModal({ title: 'Thử model khác', body: opts.length ? `<p class="small muted">Chọn 1 model để chạy, hoặc 2 model để chạy song song rồi so sánh. Bản mới được thêm vào lịch sử, bản đang dùng giữ nguyên.</p>
      <div class="redo-list" id="redo-list">${opts.map(o => `<button class="option-card redo-item" data-action="redo-pick" data-provider="${o.pid}" data-model="${esc(o.model)}" aria-pressed="false"><strong>${esc(o.model)}</strong><span>${esc(o.name)}${o.pid === c.provider && o.model === c.model ? ' · mặc định' : ''}${used.has(o.pid + '|' + o.model) ? ' · đã có bản' : ''}</span></button>`).join('')}</div>`
    : `<p>Chưa thấy model nào trên máy. Mở Model AI, chọn Ollama hoặc LM Studio rồi bấm <strong>Kết nối</strong> để lấy danh sách model.</p>`,
    foot: opts.length ? `<button class="btn" data-action="close-modal">Huỷ</button><button class="btn btn-primary" id="redo-go" data-action="redo-go" data-note="${n.id}" aria-disabled="true">${icon('sparkles', 'icon icon-sm')}Chọn model</button>` : `<button class="btn" data-action="close-modal">Đóng</button><a class="btn btn-primary" href="#/ai" data-action="close-modal">Mở Model AI</a>` });
}
export function redoPicked() { return $$('#redo-list .redo-item.is-selected').map(b => ({ provider: b.dataset.provider, model: b.dataset.model })); }
export function redoRefresh() {
  const go = $('#redo-go'); if (!go) return; const k = redoPicked().length;
  go.setAttribute('aria-disabled', k ? 'false' : 'true');
  go.innerHTML = `${icon(k === 2 ? 'tasks' : 'sparkles', 'icon icon-sm')}${k === 2 ? 'Chạy 2 model và so sánh' : k === 1 ? 'Chạy với model này' : 'Chọn model'}`;
}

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
  const want = side.contains(document.activeElement) ? 'notes' : 'side';
  if (ui.editorPane !== want) { ui.editorPane = want; const g = $('.editor-grid'); if (g) g.dataset.pane = want; $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === want)); }
  let target = null, label = '';
  if (want === 'notes') { target = $('#notes-area') || $('.pane-notes [role="tab"][aria-selected="true"]'); label = target && target.id === 'notes-area' ? 'Ô ghi chú' : 'Khung ghi chú'; }
  else if (ui.chatOpen) { target = $('#chat-input'); label = 'Khung hỏi đáp'; }
  else {
    // Dòng đang đứng (mặc định đoạn 1) có thể nằm ngoài cửa sổ đang render: đưa vào trước rồi mới focus
    const list = $('#transcript-list'); const tn = list && noteById(list.dataset.note);
    const cur = tn ? Math.min(+list.dataset.cur || 0, tn.transcript.length - 1) : 0;
    const line = tn ? ensureLine(tn, cur).line : null;
    if (line) { focusTLine(line, true); announce('Lời thoại, đoạn ' + (cur + 1) + ' trên ' + tn.transcript.length); return; }
    target = focusables(side)[0]; label = 'Khung lời thoại';
  }
  if (!target) { announce(want === 'notes' ? 'Chưa có ô ghi chú' : 'Chưa có lời thoại'); return; }
  target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' }); announce(label);
}
