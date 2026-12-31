import { recCfg } from '../config/recording';
import { esc, icon } from '../core/dom';
import { fmtTimer } from '../core/format';
import { rec, ui } from '../core/state';
import { whoName } from '../data/query';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { autoShotButtonHtml } from '../media/auto-shot';
import { clipActive, clipLabel, previewHtml } from '../media/view';
import { MAX_TURNS, notesWidth, stage, stageVoice, wordsLater } from '../recording/live-stage';
import { translateButtonHtml, translating } from '../recording/live-translate';
import { diskWarnHtml } from '../recording/disk-warn';
import { micWarnHtml } from '../recording/mic-warn';
import { onlyYouLiveHtml, otherWarnHtml } from '../recording/sources';
import { mascot } from '../shell/widgets';
import { tWindow, windowAttrs, windowLines } from '../transcript/window';
import { findBarHtml, marksHtml, recMenuLabel } from './editor';

/* =====================================================================
   #329 — MÀN ĐANG GHI, chỉ khi đang mở đúng ghi chú đang ghi (dừng ghi là về màn ghi chú thường).
   Hàng chấm ở 44% chiều cao là tiếng nói: trên nó là các câu trước, dưới nó là câu mới nhất cỡ lớn. Bên phải là Ghi chú của tôi.
   Các câu trước và phần đọc lại là CÙNG một #transcript-list: đọc lại chỉ mở rộng khung (class is-reading), nên vùng chọn,
   chỗ đang đọc và cửa sổ dòng (transcript/window.ts) còn nguyên. Phần đổi theo nhịp có data-keep và do recording/live-stage.ts cập nhật.
   ===================================================================== */
const isBrowserSpeech = (n: Note) => /^browser/.test(n.tsource || '') && !!recCfg().diarize;
/** Người nói để chọn tay khi trình duyệt chép lời (không tự biết ai nói): ô chọn trên thanh, cửa sổ hẹp thì nằm trong menu "+" */
export function recSpeakers(n: Note) {
  return isBrowserSpeech(n) ? ['me', 'spk2', 'spk3'].map(id => ({ id, label: id === 'me' ? t('editor.rec.speakingMe') : t('editor.rec.speakingWho', { name: esc(whoName(n, id)) }), on: rec.speaker === id })) : [];
}
function barHtml(n: Note) {
  const clip = clipActive(n.id); const speakers = recSpeakers(n); const pause = rec.paused ? t('shell.recbar.resume') : t('shell.recbar.pause');
  return `<div class="toolbar rec-toolbar" role="toolbar" aria-label="${t('editor.toolbar')}">
      <span class="rec-timer ${rec.paused ? 'is-paused' : ''}" aria-live="off"><span class="rec-dot"></span><span data-rec-timer>${fmtTimer(rec.seconds)}</span></span>${rec.mode === 'sample' ? `<span class="badge badge-later">${t('editor.rec.sample')}</span>` : ''}
      ${speakers.length ? `<label class="sr-only" for="spk-select">${t('editor.rec.speaker')}</label><select class="input select-inline spk-select" id="spk-select" data-action="rec-speaker" title="${t('editor.rec.speaker')}">${speakers.map(s => `<option value="${esc(s.id)}" ${s.on ? 'selected' : ''}>${s.label}</option>`).join('')}</select>` : ''}
      <span class="spacer"></span>
      <button class="btn btn-sm btn-ghost rec-clip" data-action="media-clip" data-note="${esc(n.id)}" aria-pressed="${esc(clip)}" ${clip ? '' : 'hidden'}>${icon('stop', 'icon icon-sm')}<span class="btn-text">${clipLabel()}</span></button>
      ${autoShotButtonHtml(n.id)}
      ${translateButtonHtml(n)}
      <button class="btn btn-icon btn-sm btn-ghost" data-action="rec-mark" aria-label="${t('editor.rec.mark')}" title="${t('editor.rec.markTitle')}" aria-keyshortcuts="M">${icon('star', 'icon icon-sm')}</button>
      <button class="btn btn-icon btn-sm btn-ghost" data-action="rec-capture-menu" data-note="${esc(n.id)}" aria-haspopup="menu" aria-label="${esc(recMenuLabel(n))}" title="${esc(recMenuLabel(n))}">${icon('plus', 'icon icon-sm')}</button>
      <button class="btn btn-icon btn-sm btn-ghost" data-action="rec-toggle-pause" aria-label="${esc(pause)}" title="${esc(pause)}">${icon(rec.paused ? 'play' : 'pause', 'icon icon-sm')}</button>
      <button class="btn btn-danger rec-stop" data-action="rec-stop" aria-label="${t('editor.rec.stop')}">${icon('stop', 'icon icon-sm')}<span class="rec-stop-long">${t('editor.rec.stop')}</span><span class="rec-stop-short">${t('shell.recbar.stop')}</span></button>
    </div>`;
}
/** Các lượt chưa có chữ: live-stage.ts điền tên, giờ và bề dài của hàng chấm */
const turnsHtml = () => `<div class="rl-turns" data-keep hidden><div>${'<div class="rl-turn" hidden><i class="rl-dot" aria-hidden="true"></i><strong></strong><span></span><i class="rl-dots" aria-hidden="true"></i></div>'.repeat(MAX_TURNS)}</div><span class="rl-more" hidden></span></div>`;
const tab = (value: 'side' | 'notes', label: string) => `<button type="button" data-action="editor-pane" data-value="${esc(value)}" aria-pressed="${ui.editorPane === value}">${label}</button>`;

/* Cây .screen > .editor > (.editor-head, .editor-grid > .pane-notes > .pane-body) giống hệt màn ghi chú thường (screens/editor.ts), kể cả
   .pane-notes đứng đầu .editor-grid: ô ghi chú và ô tên mà đổi cha hay bị dời thì ⌘Z mất hết lịch sử lúc bắt đầu và lúc dừng ghi.
   Khung cảnh báo viết liền với .editor-grid: có khoảng trắng ở giữa thì idiomorph khớp nó với khoảng trắng cuối .editor cũ và dời cả .editor-grid.
   Thứ tự Tab (lời thoại, mép, ghi chú) do `order` và reading-flow trong CSS. */
export function renderRecLive(n: Note) {
  const w = tWindow(n); const wide = notesWidth();
  return `<section class="screen" aria-labelledby="note-title-input">
    <div class="editor rl${stage.hold.shown ? ' has-said' : ''}${stage.reading ? ' is-reading' : ''}${translating() ? ' is-tr' : ''}" data-voice="${esc(stageVoice())}" style="--rl-notes:${esc(wide.now)}px">
      <div class="editor-head rl-head"><a class="btn btn-icon btn-sm btn-ghost note-back" href="#/notes" aria-label="${t('editor.back')}" title="${t('editor.back')}">${icon('back', 'icon icon-sm')}</a>
        <h1 class="sr-only" id="note-h1">${esc(n.title || t('editor.titlePlaceholder'))}</h1>
        <label class="sr-only" for="note-title-input">${t('editor.titleLabel')}</label>
        <textarea class="title-input" id="note-title-input" rows="1" data-bind="title" data-note="${esc(n.id)}" placeholder="${t('editor.titlePlaceholder')}">${esc(n.title)}</textarea></div>
      <div class="segmented rl-tabs" role="group" aria-label="${t('editor.pane.label')}">${tab('side', t('editor.pane.transcript'))}${tab('notes', t('editor.tab.mine'))}</div>
      <div class="rl-warn">${diskWarnHtml('pane')}${micWarnHtml('pane')}${rec.mode === 'real' ? onlyYouLiveHtml() : ''}${otherWarnHtml('pane')}</div><div class="editor-grid" data-pane="${esc(ui.editorPane)}">
        <div class="pane pane-notes rl-notes" role="group" aria-labelledby="rl-notes-h"><h2 id="rl-notes-h">${t('editor.tab.mine')}</h2>
          <div class="pane-body">${marksHtml(n)}<label class="sr-only" for="notes-area">${t('editor.notesArea.label')}</label><textarea class="notes-area" id="notes-area" data-bind="raw" data-note="${esc(n.id)}" placeholder="${t('editor.notesArea.placeholder')}">${esc(n.raw)}</textarea>${previewHtml(n)}</div></div>
        <div class="rl-talk" id="side-pane">
          <div class="rl-ground" data-keep aria-hidden="true"><i></i></div>
          <div class="rl-now" id="rl-now" tabindex="0" role="group" aria-labelledby="rl-label" aria-live="off"><span class="rl-at" data-keep><strong class="rl-who"></strong> <span class="rl-time"></span></span><p class="rl-say" data-keep><span></span></p>${wordsLater(n) ? '' : `<p class="rl-hint">${t('editor.t.appearsHere')}</p>`}${turnsHtml()}</div>
          <button type="button" class="rl-strip" data-action="rl-back" ${stage.reading ? '' : 'hidden'}><canvas class="rl-mini" data-keep aria-hidden="true"></canvas><span class="od-fill od-truncate" data-keep><strong class="rl-strip-who"></strong> <span class="rl-strip-text"></span></span><strong class="od-nowrap">${t('recording.live.back')}</strong>${icon('chevron', 'icon icon-sm')}</button>
          <div class="rl-find">${findBarHtml(n)}</div>
          <div class="rl-line"><span class="rl-orig" data-keep></span><canvas class="rl-wave" data-keep aria-hidden="true"></canvas><span class="rl-label" id="rl-label" data-keep></span><span class="rl-owl" data-keep aria-hidden="true">${mascot('idle')}</span></div>
          <div class="rl-lines" id="transcript-body"><div class="transcript" id="transcript-list" role="list" aria-label="${t('editor.t.listLabel')}" ${windowAttrs(n, w)}>${windowLines(n, w)}</div></div>
        </div>
        <div class="rl-edge" data-rl-edge role="separator" tabindex="0" aria-orientation="vertical" aria-label="${t('recording.live.notesWidth')}" aria-valuenow="${esc(wide.now)}" aria-valuemin="${esc(wide.min)}" aria-valuemax="${esc(wide.max)}"><i></i></div>
      </div>
      ${barHtml(n)}
    </div>
  </section>`;
}
