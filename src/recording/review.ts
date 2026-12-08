import { recCfg } from '../config/recording';
import { $, $$, esc, icon } from '../core/dom';
import { fmtBytes, fmtTimer } from '../core/format';
import { toast } from '../core/toast';
import { enhance } from '../ai/summary';
import { personName, whoName } from '../data/query';
import { save, saved, saveResult } from '../data/save';
import { closeModal, openModal } from '../overlays/modal';
import { render } from '../router';
import { audioExt, dropAudio } from './files';
import { postLive, whisperTranscribe } from '../transcript/whisper';
import { OTHER_NAME, OTHER_SPEAKER } from '../transcript/channels';
import { t } from '../i18n';

// Người bên kia (kênh âm thanh của máy) không có trong danh bạ: tên mặc định là 'Người bên kia', để trống thì quay về tên này
const defaultName = id => id === OTHER_SPEAKER ? OTHER_NAME : personName(id);

/* ---------- Bước 5: xem lại sau khi ghi ---------- */
export function reviewModal(n) {
  const speakers = [...new Set(n.transcript.map(l => l[0]))];
  const count = id => n.transcript.filter(l => l[0] === id).length;
  const days = recCfg().keepDays;
  openModal({ title: t('recording.review.title'), size: 'modal-lg', body: `<div class="review od-stack" style="--od-gap:20px">
      <div class="ana-stats">
        <div class="od-stat"><strong class="od-nowrap">${fmtTimer(n.audio.duration)}</strong><span>${t('recording.review.duration')}</span></div>
        <div class="od-stat"><strong class="od-nowrap">${fmtBytes(n.audio.size)}</strong><span>.${audioExt(n.audio.mime)}</span></div>
        <div class="od-stat"><strong class="od-nowrap">${n.transcript.length} · ${(n.marks || []).length}</strong><span>${t('recording.review.counts')}</span></div>
      </div>
      ${speakers.length ? `<fieldset class="pc-group"><legend>${t('recording.review.who')}</legend><p class="small muted">${t('recording.review.whoHint')}</p><div class="spk-grid">${speakers.map(id => `<div class="field"><label for="spk-${esc(id)}">${esc(defaultName(id))} · ${t('recording.segments', { count: count(id) })}</label><input class="input" id="spk-${esc(id)}" data-spk="${esc(id)}" value="${esc(whoName(n, id))}" maxlength="40"></div>`).join('')}</div></fieldset>` : ''}
      <fieldset class="pc-group"><legend>${t('recording.review.keepTitle')}</legend><div class="src-grid">
        <label class="option-card src-card is-selected"><input class="sr-only" type="radio" name="rv-keep" value="keep" data-action="radio-card" checked><strong>${t('recording.review.keep')}</strong><span>${t('recording.review.keepSub')}${days ? `. ${t('recording.review.keepDays', { days })}` : ''}</span></label>
        <label class="option-card src-card"><input class="sr-only" type="radio" name="rv-keep" value="drop" data-action="radio-card"><strong>${t('recording.review.drop')}</strong><span>${t('recording.review.dropSub')}</span></label>
      </div></fieldset>
    </div>`,
    foot: `<button class="btn" data-action="review-save" data-note="${esc(n.id)}" data-then="none">${t('common.save')}</button><button class="btn btn-primary" data-action="review-save" data-note="${esc(n.id)}" data-then="enhance" ${n.raw.trim() || n.transcript.length || n.tsource === 'whisper-pending' ? '' : 'aria-disabled="true"'}>${icon('sparkles', 'icon icon-sm')}${t('recording.review.saveSummarize')}</button>` });
}
export function reviewSave(n, then) {
  n.speakers = n.speakers || {};
  $$('[data-spk]').forEach((inp: any) => { const v = inp.value.trim(); const id = inp.dataset.spk; if (v && v !== personName(id)) n.speakers[id] = v; else if (id === OTHER_SPEAKER) n.speakers[id] = OTHER_NAME; else delete n.speakers[id]; });
  const drop = ($('input[name="rv-keep"]:checked') || {} as any).value === 'drop';
  if (n.tsource === 'whisper-pending' && n.audio) { save(); closeModal(true); whisperTranscribe(n.id, { drop, then, confirmed: true }); return; }
  // Lời thoại trực tiếp xong, còn tách người nói (#61): tách trước khi xoá file
  if (n.whisper && n.whisper.post && n.audio) { save(); closeModal(true); postLive(n.id, { drop, then }); return; }
  // Chỉ giữ lời thoại: lời thoại và tên người nói phải lưu được trước rồi mới xoá file (#160); lưu hỏng thì giữ file, saveResult đã báo
  const ok = saveResult();
  closeModal(); render();
  if (!ok) return;
  // Bản desktop: lời thoại tới file trên đĩa rồi mới xoá file ghi âm; ghi hỏng thì giữ file (save đã báo lỗi)
  const done = (dropped: boolean) => { if (then === 'enhance') enhance(n.id); else toast(dropped ? t('recording.review.savedDropped') : t('recording.review.saved'), 'success'); };
  if (!drop) { done(false); return; }
  void saved().then(onDisk => { if (onDisk) { dropAudio(n); save(); render(); } done(onDisk); });
}
