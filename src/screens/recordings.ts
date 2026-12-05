import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { $$, esc, icon } from '../core/dom';
import { fmtBytes, fmtDate, fmtTimer } from '../core/format';
import { folderOf, sortedNotes } from '../data/query';
import { audioExt, audioURL } from '../recording/files';
import { mascot } from '../shell/widgets';
import { t } from '../i18n';

/* =====================================================================
   GHI ÂM — thư viện file
   ===================================================================== */
export function renderRecordings() {
  const list = sortedNotes().filter(n => n.audio);
  const total = list.reduce((s, n) => s + n.audio.size, 0);
  return `<section class="screen" aria-labelledby="rec-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${t('common.files', { count: list.length })} · ${fmtBytes(total)}</span><h1 id="rec-title">${t('recordings.title')}</h1><p class="muted">${isDesktop() ? t('recordings.subtitleDesktop') : t('recordings.subtitleWeb')}</p></div>${list.length ? `<div class="od-cluster" style="--od-gap:8px"><button class="btn" data-action="import-audio">${icon('upload')}${t('recordings.upload')}<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><button class="btn btn-primary" data-action="new-rec">${icon('mic')}${t('recordings.newRec')}</button></div>` : ''}</div>
    ${recCfg().keepDays ? `<p class="small muted rec-policy">${icon('clock', 'icon icon-sm')}${t('recordings.policy', { count: recCfg().keepDays })}</p>` : ''}
    ${list.length ? `<ul class="rec-list stagger">${list.map(n => `<li class="card rec-item" aria-labelledby="rec-t-${esc(n.id)}">
        <div class="od-row-top" style="--od-gap:12px"><span class="row-icon" style="background:${esc((folderOf(n.folder) || {} as any).color || '#EAE5F1')}" aria-hidden="true">${icon('mic', 'icon icon-sm')}</span>
          <div class="od-field od-fill"><a class="group-link od-truncate" href="#/note/${esc(n.id)}" id="rec-t-${esc(n.id)}"><strong>${esc(n.title)}</strong></a><span class="small muted">${fmtDate(n.date)} · <span class="od-nowrap">${fmtTimer(n.audio.duration)}</span> · <span class="od-nowrap">${fmtBytes(n.audio.size)}</span> · .${audioExt(n.audio.mime)} · ${t('recordings.segments', { count: n.transcript.length })}${n.audio.imported ? ' · ' + t('recordings.uploaded') : n.audio.recovered ? ' · ' + t('recordings.recovered') : ''}</span></div></div>
        <audio controls preload="none" data-audio-id="${esc(n.audio.id)}" aria-label="${t('recordings.listen', { title: esc(n.title) })}"></audio>
        <div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="whisper-run" data-note="${esc(n.id)}">${icon('sparkles', 'icon icon-sm')}${n.tsource === 'whisper-local' ? t('recordings.retranscribe') : t('recordings.transcribe')}<span class="sr-only">: ${esc(n.title)}</span></button><button class="btn btn-sm" data-action="download-audio" data-note="${esc(n.id)}">${icon('download', 'icon icon-sm')}${t('recordings.download')}<span class="sr-only"> ${t('recordings.srRecording', { title: esc(n.title) })}</span></button><button class="btn btn-sm btn-ghost" data-action="delete-audio" data-note="${esc(n.id)}" aria-haspopup="dialog">${icon('trash', 'icon icon-sm')}${t('recordings.delete')}<span class="sr-only"> ${t('recordings.srRecording', { title: esc(n.title) })}</span></button></div>
      </li>`).join('')}</ul>`
      : `<div class="empty">${mascot('sleep')}<h2>${t('recordings.empty.title')}</h2><p>${t('recordings.empty.body')}</p><div class="od-cluster" style="--od-gap:8px;justify-content:center"><button class="btn" data-action="import-audio">${icon('upload')}${t('recordings.upload')}<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><button class="btn btn-primary" data-action="new-rec">${icon('mic')}${t('recordings.newRec')}</button></div></div>`}
  </section>`;
}
export function fileMissingText() { return isDesktop() ? t('recordings.missingDesktop') : t('recordings.missingWeb'); }
export async function fillListAudio() { for (const el of $$('audio[data-audio-id]')) { if (el.id === 'note-audio' || el._filled) continue; el._filled = true; const url = await audioURL(el.dataset.audioId); if (url) el.src = url; else el.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: fileMissingText() })); } }
