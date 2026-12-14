import { desktopOs, isDesktop } from '../config/platform';
import { bridge } from '../platform/bridge';
import { esc, icon } from '../core/dom';
import { openModal } from '../overlays/modal';
import { mascot } from '../shell/widgets';
import { browserGuide } from './devices';
import { t } from '../i18n';

/* ---------- Các hộp lỗi micro ---------- */
export function micProblemModal(kind, noteId) {
  const desktop = isDesktop();
  const map = {
    unsupported: desktop ? [t('recording.err.unsupportedDesktopTitle'), t('recording.err.unsupportedDesktop')] : [t('recording.err.unsupportedWebTitle'), t('recording.err.unsupportedWeb')],
    denied: [t('recording.err.deniedTitle'), desktop ? browserGuide() : browserGuide() + ' ' + t('recording.err.deniedPreview')],
    nomic: [t('recording.err.nomicTitle'), t('recording.err.nomic')],
    busy: [t('recording.err.busyTitle'), t('recording.err.busy')],
    insecure: desktop ? [t('recording.err.insecureDesktopTitle'), t('recording.err.insecureDesktop')] : [t('recording.err.insecureWebTitle'), t('recording.err.insecureWeb')],
  };
  const [title, text] = map[kind] || map.denied;
  // Bị chặn trên macOS/Windows (#174): hệ điều hành không hỏi lại, Thử lại chỉ hiện lại hộp này. Nút chính mở đúng mục quyền micro
  // (cùng handler với làm quen và cảnh báo micro im lặng); Thử lại thành nút phụ, dùng sau khi đã bật quyền. Linux không có mục để mở.
  const os = desktopOs();
  const settings = (kind === 'denied' || !map[kind]) && !!bridge()?.openMicSettings && (os === 'darwin' || os === 'win32');
  const retry = kind === 'unsupported' || kind === 'insecure' ? '' : `<button class="btn${settings ? '' : ' btn-primary'}" data-action="rec-retry" data-note="${esc(noteId)}">${icon('refresh', 'icon icon-sm')}${t('common.retry')}</button>`;
  const open = settings ? `<button class="btn btn-primary" data-action="mic-open-privacy">${icon('settings', 'icon icon-sm')}${t(os === 'win32' ? 'recording.err.openSettingsWin' : 'recording.err.openSettingsMac')}</button>` : '';
  openModal({ title, body: `<div class="od-row-top" style="--od-gap:16px">${mascot('sleep', 'mascot-sm')}<div class="od-stack" style="--od-gap:8px"><p>${text}</p><p class="small muted">${t('recording.err.sampleHint')}</p></div></div>`,
    foot: `<button class="btn" data-action="rec-sample" data-note="${esc(noteId)}">${icon('play', 'icon icon-sm')}${t('recording.useSample')}</button>${retry}${open}` });
}

/* ---------- Bước 1: giải thích trước khi trình duyệt hỏi quyền ---------- */
export function permExplainModal(noteId) {
  // Desktop: quyền micro do macOS hỏi và quản lý, file nằm trong dữ liệu của app. Bỏ dòng "file chỉ lưu trên máy" (#222): app chạy trên máy sẵn
  const [where, off, next] = isDesktop()
    ? ['', t('recording.explain.offDesktop'), t('recording.explain.nextDesktop')]
    : [t('recording.explain.whereWeb'), t('recording.explain.offWeb'), t('recording.explain.nextWeb')];
  openModal({ title: t('recording.explain.title'), body: `<div class="od-row-top" style="--od-gap:16px">${mascot('listening', 'mascot-sm')}<div class="od-stack" style="--od-gap:12px">
      <ul class="perm-list">
        <li>${icon('mic', 'icon icon-sm')}<span>${t('recording.explain.mic')}</span></li>
        ${where ? `<li>${icon('lock-open', 'icon icon-sm')}<span>${where}</span></li>` : ''}
        <li>${icon('settings', 'icon icon-sm')}<span>${off}</span></li>
      </ul>
      <p class="small muted">${next}</p></div></div>`,
    foot: `<button class="btn" data-action="close-modal">${t('recording.explain.later')}</button><button class="btn btn-primary" data-action="perm-continue" data-note="${esc(noteId)}">${icon('mic', 'icon icon-sm')}${t('recording.explain.continue')}</button>` });
}
