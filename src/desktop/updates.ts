import { esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { bridge, type UpdateState } from '../platform/bridge';
import { render, route } from '../router';

/* Cài đặt › Updates của bản desktop (electron/updater.ts, electron/update-policy.ts). Tiến trình chính quyết khi kiểm, tải và
   khởi động lại; renderer chỉ hiện trạng thái và gửi lệnh. */

export const updatesUi: { state: UpdateState | null } = { state: null };

let inited = false;
/** Gọi một lần lúc app mở (src/main.ts). Bản web hay bản desktop cũ không có bridge.updates thì không làm gì. */
export function initUpdates() {
  const api = bridge()?.updates; if (!api || inited) return;
  inited = true;
  api.onState(s => {
    const was = updatesUi.state?.status;
    updatesUi.state = s;
    // Tải xong lúc người dùng ở màn khác: nhắc một lần
    if (s.status === 'ready' && was !== 'ready' && s.version) toast(t('updates.readyToast', { version: s.version }), 'info', 6000);
    if (route().name === 'settings') render();
  });
  api.state().then(s => { updatesUi.state = s; if (route().name === 'settings') render(); }, () => { /* giữ null */ });
}

export const hasUpdates = () => !!bridge()?.updates;

function statusText(s: UpdateState) {
  return s.status === 'idle' ? '' : t(`updates.status.${s.status}`, { version: s.version || '' });
}

/** Mục Updates trong Cài đặt; row là hàm dựng dòng của screens/settings.ts */
export function updatesSectionHtml(row: (title: string, hint: string, control: string) => string, platform: string) {
  const s = updatesUi.state;
  const disabled = !s || s.status === 'disabled';
  const busy = s?.status === 'checking' || s?.status === 'downloading';
  const toggle = `<label class="switch"><input type="checkbox" data-action="updates-toggle" ${s?.auto !== false ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span class="track"></span><span class="sw-text"><strong>${t('updates.autoLabel')}</strong><span>${t('updates.autoHint')}</span></span></label>`;
  const action = s?.status === 'ready'
    ? `<button class="btn btn-sm btn-primary" data-action="updates-restart">${icon('refresh', 'icon icon-sm')}${t('updates.restart')}</button>`
    : s?.status === 'available'
      ? `<button class="btn btn-sm btn-primary" data-action="updates-download">${icon('download', 'icon icon-sm')}${t('updates.download')}</button>`
      : '';
  const hint = s?.status === 'available' ? t(platform === 'darwin' ? 'updates.notifyHint.darwin' : 'updates.notifyHint.linux') : esc(s ? statusText(s) : t('updates.status.disabled'));
  return `<section class="card settings-section" id="s-updates"><h2>${icon('download')}${t('updates.title')}</h2>
    <div class="settings-row">${toggle}</div>
    ${row(s ? t('updates.version', { version: esc(s.current) }) : t('updates.title'), s?.status === 'available' ? `${esc(statusText(s))}. ${hint}` : hint, `<span class="od-row" style="--od-gap:8px" role="status">${action}<button class="btn btn-sm" data-action="updates-check" ${disabled || busy ? 'aria-disabled="true"' : ''}>${icon('refresh', 'icon icon-sm')}${t('updates.checkNow')}</button></span>`)}
  </section>`;
}

export async function updatesToggle(on: boolean) {
  const api = bridge()?.updates; if (!api) return;
  try { updatesUi.state = await api.setAuto(on); } catch { /* giữ trạng thái cũ */ }
  render();
}
export async function updatesCheck() {
  const api = bridge()?.updates; if (!api) return;
  try { updatesUi.state = await api.check(); } catch { /* tiến trình chính đã báo lỗi qua onState */ }
  render();
}
export async function updatesRestart() {
  const api = bridge()?.updates; if (!api) return;
  const r = await api.restart().catch(() => 'not-ready' as const);
  if (r === 'recording') toast(t('updates.recordingBlocked'), 'info', 4000);
}
export async function updatesDownload() {
  await bridge()?.updates?.download().catch(() => false);
}
