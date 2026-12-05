import { esc, icon } from '../core/dom';
import { rec } from '../core/state';
import { bridge } from '../platform/bridge';
import { t } from '../i18n';

/* Cảnh báo micro gửi im lặng (#67, recording/mic-silence.ts): ở đầu pane lời thoại và trên thanh ghi khi đang ở màn khác.
   Nút mở mục quyền micro, mục âm thanh của hệ điều hành (desktop macOS/Windows), và Đổi micro (Cài đặt › Micro). */
export function micWarnHtml(where: 'pane' | 'bar') {
  const w = rec.active && rec.mode === 'real' && !rec.paused ? rec.micWarn : '';
  if (w !== 'zero' && w !== 'quiet') return '';
  const b = bridge();
  const btns = [
    b?.openMicSettings ? `<button type="button" class="btn btn-sm" data-action="mic-open-privacy">${icon('settings', 'icon icon-sm')}${t('recording.micWarn.privacy')}</button>` : '',
    b?.openSoundSettings ? `<button type="button" class="btn btn-sm" data-action="mic-open-sound">${icon('settings', 'icon icon-sm')}${t('recording.micWarn.sound')}</button>` : '',
    `<a class="btn btn-sm" href="#/settings#mic">${icon('mic', 'icon icon-sm')}${t('recording.micWarn.change')}</a>`,
  ].join('');
  return `<div class="mic-warn is-${esc(w)} is-${esc(where)}" role="status" data-mic-warn="${esc(w)}">${icon('alert', 'icon icon-sm')}<div class="od-field od-fill"><strong>${t(w === 'zero' ? 'recording.micWarn.zeroTitle' : 'recording.micWarn.quietTitle')}</strong><span class="small">${t(w === 'zero' ? 'recording.micWarn.zeroBody' : 'recording.micWarn.quietBody')}</span><span class="od-cluster" style="--od-gap:8px">${btns}</span></div></div>`;
}
export function openMicPrivacy() { void bridge()?.openMicSettings?.(); }
export function openSoundSettings() { void bridge()?.openSoundSettings?.(); }
