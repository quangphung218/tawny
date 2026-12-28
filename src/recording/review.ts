import { recCfg } from '../config/recording';
import { $, $$, esc, icon } from '../core/dom';
import { ui } from '../core/state';
import { fmtBytes, fmtTimer } from '../core/format';
import { toast } from '../core/toast';
import { enhance } from '../ai/summary';
import { moveTasks, onlyHolder } from '../data/people';
import { personName, whoName } from '../data/query';
import { noteWritten } from '../data/notes-store';
import { save, saveResult } from '../data/save';
import { refreshSpeakerNameList, speakerNameList } from '../data/speaker-names';
import { closeModal, openModal } from '../overlays/modal';
import { render } from '../router';
import { audioExt, dropAudio } from './files';
import { needsRedo } from '../transcript/live';
import { postLive, whisperTranscribe } from '../transcript/whisper';
import { OTHER_NAME, OTHER_SPEAKER } from '../transcript/channels';
import { isGuess, markNamed, nameLate, splitOf, type SplitView, viewSplit } from '../transcript/voice-names';
import { namesChanged } from '../transcript/voices';
import { t } from '../i18n';

// Người bên kia (kênh âm thanh của máy) không có trong danh bạ: tên mặc định là 'Người bên kia', để trống thì quay về tên này.
// Người nói tự thêm ở lời thoại (#153, id 'u-…') không có tên mặc định: nhãn ô là tên đang đặt, để trống thì giữ tên đó
const custom = (id: string) => id.startsWith('u-');
const defaultName = (id, n?) => id === OTHER_SPEAKER ? OTHER_NAME : custom(id) && n ? whoName(n, id) : personName(id);

/** Ô đổi tên từng người nói có trong lời thoại: hộp Xem lại sau khi ghi và hộp Người nói (menu … của ghi chú, #153) */
function speakerFields(n) {
  const speakers = [...new Set(n.transcript.map(l => l[0]))] as string[];
  const count = id => n.transcript.filter(l => l[0] === id).length;
  const names = speakerNameList(n);
  return speakers.length ? `<fieldset class="pc-group"><legend>${t('recording.review.who')}</legend><p class="small muted">${t('recording.review.whoHint')}${speakers.some(id => isGuess(n, id)) ? ' ' + t('transcript.voice.saveHint') : ''}</p><div class="spk-grid">${speakers.map(id => `<div class="field"><label for="spk-${esc(id)}">${esc(defaultName(id, n))} · ${t('recording.segments', { count: count(id) })}${isGuess(n, id) ? ` · <span class="t-guess">${t('transcript.voice.tag')}</span>` : ''}</label><input class="input" id="spk-${esc(id)}" data-spk="${esc(id)}" value="${esc(whoName(n, id))}" maxlength="40"${names.attr}></div>`).join('')}</div>${names.html}</fieldset>` : '';
}
/** Lượt tách lúc hộp mở: id người nói trong các ô là của lượt đó (transcript/voice-names.ts) */
let opened: { note: string; view: SplitView } | null = null;
/** Đặt tên ở một ô thì gợi ý của các ô còn lại xếp tên đó xuống cuối. Gán onchange (không addEventListener): hộp đổi tại chỗ giữ node cũ */
function wireSpeakerFields(root: HTMLElement, n) {
  opened = { note: n.id, view: viewSplit(n) };
  const grid = root.querySelector<HTMLElement>('.spk-grid');
  if (grid) grid.onchange = () => refreshSpeakerNameList(n, Array.from(grid.querySelectorAll<HTMLInputElement>('[data-spk]'), i => i.value));
}
/** Áp tên trong các ô [data-spk] vào n.speakers; tên đổi thì bản tóm tắt từng phần đã nhớ (ai/summary.ts) không còn đúng */
function applySpeakerNames(n) {
  n.speakers = n.speakers || {}; let changed = false;
  // Tách xong, hay lời thoại vừa thay, trong lúc hộp mở
  const old = opened && opened.note === n.id && opened.view.split !== splitOf(n) ? opened.view : null; const late: [string, string][] = [];
  const before = [...new Set([...$$('[data-spk]').map(inp => inp.dataset.spk as string), ...n.transcript.map(l => l[0] as string)])].filter(id => onlyHolder(n, id)).map(id => ({ id, name: String(whoName(n, id)) }));
  const named: string[] = [];
  $$('[data-spk]').forEach((inp: any) => {
    const v = inp.value.trim(); const id = inp.dataset.spk; const was = n.speakers[id];
    if (old && /^spk\d+$/.test(id)) { if (inp.value !== inp.defaultValue) late.push([id, v]); return; }
    // Ô không sửa: tên có thể đã đổi trong lúc hộp mở (tách người nói xong), không ghi đè. Còn là gợi ý đang thấy thì Lưu là xác nhận (#154)
    if (inp.value === inp.defaultValue && was !== undefined) { if (isGuess(n, id) && was === v) { markNamed(n, id); named.push(id); } return; }
    if (v && v !== personName(id)) n.speakers[id] = v; else if (id === OTHER_SPEAKER) n.speakers[id] = OTHER_NAME; else if (!custom(id)) delete n.speakers[id];
    if (n.speakers[id] !== was) { changed = true; markNamed(n, id); named.push(id); }
  });
  namesChanged(n, named);
  if (old && nameLate(n, old, late)) changed = true;
  if (!changed) return;
  delete n.chunkCache;
  // Việc ghi theo tên cũ của người nói đi theo tên mới (#313)
  moveTasks(n, before.map(from => ({ from, to: { id: from.id, name: String(whoName(n, from.id)) } })).filter(m => m.from.name !== m.to.name));
}
/** Hộp Người nói (#153): chỉ đổi tên, mở được cả khi ghi chú không còn file ghi âm */
export function speakersModal(n) {
  openModal({ title: t('recording.speakers.title'), size: 'modal-lg', body: `<div class="review od-stack" style="--od-gap:20px">${speakerFields(n)}</div>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" data-action="speakers-save" data-note="${esc(n.id)}">${t('common.save')}</button>`,
    onOpen: root => wireSpeakerFields(root, n) });
}
export function speakersSave(n) {
  applySpeakerNames(n); save(); closeModal(); render(); toast(t('recording.speakers.saved'), 'success');
}

/* ---------- Bước 5: xem lại sau khi ghi ---------- */
/** onSkip: đóng hộp mà không bấm nút lưu nào */
export function reviewModal(n, onSkip?: () => void) {
  // Hàng chờ (transcript/queue.ts) không chạy ghi chú này khi hộp còn mở: lựa chọn ở đây quyết định bước sau
  const mine = { id: n.id, saved: false }; ui.reviewing = mine;
  const days = recCfg().keepDays;
  openModal({ title: t('recording.review.title'), size: 'modal-lg', body: `<div class="review od-stack" style="--od-gap:20px">
      <div class="ana-stats">
        <div class="od-stat"><strong class="od-nowrap">${fmtTimer(n.audio.duration)}</strong><span>${t('recording.review.duration')}</span></div>
        <div class="od-stat"><strong class="od-nowrap">${fmtBytes(n.audio.size)}</strong><span>.${audioExt(n.audio.mime)}</span></div>
        <div class="od-stat"><strong class="od-nowrap">${n.transcript.length} · ${(n.marks || []).length}</strong><span>${t('recording.review.counts')}</span></div>
      </div>
      ${speakerFields(n)}
      <fieldset class="pc-group"><legend>${t('recording.review.keepTitle')}</legend><div class="src-grid">
        <label class="option-card src-card is-selected"><input class="sr-only" type="radio" name="rv-keep" value="keep" data-action="radio-card" checked><strong>${t('recording.review.keep')}</strong><span>${t('recording.review.keepSub')}${days ? `. ${t('recording.review.keepDays', { days })}` : ''}</span></label>
        <label class="option-card src-card"><input class="sr-only" type="radio" name="rv-keep" value="drop" data-action="radio-card"><strong>${t('recording.review.drop')}</strong><span>${t('recording.review.dropSub')}</span></label>
      </div></fieldset>
    </div>`,
    foot: `<button class="btn" data-action="review-save" data-note="${esc(n.id)}" data-then="none">${t('common.save')}</button><button class="btn btn-primary" data-action="review-save" data-note="${esc(n.id)}" data-then="enhance" ${n.raw.trim() || n.transcript.length || n.tsource === 'whisper-pending' ? '' : 'aria-disabled="true"'}>${icon('sparkles', 'icon icon-sm')}${t('recording.review.saveSummarize')}</button>`,
    onClose: () => { if (ui.reviewing === mine) ui.reviewing = null; if (!mine.saved) onSkip?.(); }, onOpen: root => wireSpeakerFields(root, n) });
}
export function reviewSave(n, then) {
  if (ui.reviewing) ui.reviewing.saved = true;
  applySpeakerNames(n);
  const drop = ($('input[name="rv-keep"]:checked') || {} as any).value === 'drop';
  if ((n.tsource === 'whisper-pending' && n.audio) || needsRedo(n)) { save(); closeModal(true); whisperTranscribe(n.id, { drop, then, confirmed: true }); return; }
  // Lời thoại trực tiếp xong, còn tách người nói (#61): tách trước khi xoá file
  if (n.whisper && n.whisper.post && n.audio) { save(); closeModal(true); postLive(n.id, { drop, then }); return; }
  // Chỉ giữ lời thoại: lời thoại và tên người nói phải lưu được trước rồi mới xoá file (#160); lưu hỏng thì giữ file, saveResult đã báo
  const ok = saveResult();
  closeModal(); render();
  if (!ok) return;
  // Bản desktop: lời thoại tới file trên đĩa rồi mới xoá file ghi âm; ghi hỏng thì giữ file (save đã báo lỗi)
  const done = (dropped: boolean) => { if (then === 'enhance') enhance(n.id); else toast(dropped ? t('recording.review.savedDropped') : t('recording.review.saved'), 'success'); };
  if (!drop) { done(false); return; }
  void noteWritten(n.id).then(onDisk => { if (onDisk) { dropAudio(n); save(); render(); } done(onDisk); });
}
