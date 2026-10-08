import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { $$, esc, icon } from '../core/dom';
import { fmtBytes, fmtDate, fmtTimer } from '../core/format';
import { folderOf, sortedNotes } from '../data/query';
import { audioExt, audioURL } from '../recording/files';
import { mascot } from '../shell/widgets';

/* =====================================================================
   GHI ÂM — thư viện file
   ===================================================================== */
export function renderRecordings() {
  const list = sortedNotes().filter(n => n.audio);
  const total = list.reduce((s, n) => s + n.audio.size, 0);
  return `<section class="screen" aria-labelledby="rec-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${list.length} file · ${fmtBytes(total)}</span><h1 id="rec-title">Ghi âm</h1><p class="muted">${isDesktop() ? 'Lưu trên máy này' : 'Lưu trong trình duyệt trên máy này'}. Tải về những file quan trọng.</p></div>${list.length ? `<div class="od-cluster" style="--od-gap:8px"><button class="btn" data-action="import-audio">${icon('upload')}Tải file lên<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><button class="btn btn-primary" data-action="new-rec">${icon('mic')}Ghi âm mới</button></div>` : ''}</div>
    ${recCfg().keepDays ? `<p class="small muted rec-policy">${icon('clock', 'icon icon-sm')}File tự xoá sau ${recCfg().keepDays} ngày. <a href="#/settings#privacy">Đổi trong Cài đặt</a></p>` : ''}
    ${list.length ? `<ul class="rec-list stagger">${list.map(n => `<li class="card rec-item" aria-labelledby="rec-t-${n.id}">
        <div class="od-row-top" style="--od-gap:12px"><span class="row-icon" style="background:${(folderOf(n.folder) || {} as any).color || '#EAE5F1'}" aria-hidden="true">${icon('mic', 'icon icon-sm')}</span>
          <div class="od-field od-fill"><a class="group-link od-truncate" href="#/note/${n.id}" id="rec-t-${n.id}"><strong>${esc(n.title)}</strong></a><span class="small muted">${fmtDate(n.date)} · <span class="od-nowrap">${fmtTimer(n.audio.duration)}</span> · <span class="od-nowrap">${fmtBytes(n.audio.size)}</span> · .${audioExt(n.audio.mime)} · ${n.transcript.length} đoạn lời thoại${n.audio.imported ? ' · tải lên' : n.audio.recovered ? ' · khôi phục' : ''}</span></div></div>
        <audio controls preload="none" data-audio-id="${n.audio.id}" aria-label="Nghe ${esc(n.title)}"></audio>
        <div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="whisper-run" data-note="${n.id}">${icon('sparkles', 'icon icon-sm')}${n.tsource === 'whisper-local' ? 'Tạo lại lời thoại' : 'Tạo lời thoại'}<span class="sr-only">: ${esc(n.title)}</span></button><button class="btn btn-sm" data-action="download-audio" data-note="${n.id}">${icon('download', 'icon icon-sm')}Tải file<span class="sr-only"> ghi âm: ${esc(n.title)}</span></button><button class="btn btn-sm btn-ghost" data-action="delete-audio" data-note="${n.id}" aria-haspopup="dialog">${icon('trash', 'icon icon-sm')}Xoá file<span class="sr-only"> ghi âm: ${esc(n.title)}</span></button></div>
      </li>`).join('')}</ul>`
      : `<div class="empty">${mascot('sleep')}<h3>Chưa có file ghi âm nào</h3><p>Ghi âm mới, hoặc tải lên file .mp3, .m4a, .wav.</p><div class="od-cluster" style="--od-gap:8px;justify-content:center"><button class="btn" data-action="import-audio">${icon('upload')}Tải file lên<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><button class="btn btn-primary" data-action="new-rec">${icon('mic')}Ghi âm mới</button></div></div>`}
  </section>`;
}
export function fileMissingText() { return isDesktop() ? 'Không tìm thấy file trên máy này.' : 'Không tìm thấy file trong trình duyệt này.'; }
export async function fillListAudio() { for (const el of $$('audio[data-audio-id]')) { if (el.id === 'note-audio' || el._filled) continue; el._filled = true; const url = await audioURL(el.dataset.audioId); if (url) el.src = url; else el.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: fileMissingText() })); } }
