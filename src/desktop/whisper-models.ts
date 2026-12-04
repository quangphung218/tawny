import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { bridge, type WModelRow, type WModelsList } from '../platform/bridge';
import { whisperBusy } from '../transcript/whisper';

/* =====================================================================
   MODEL AI › whisper.cpp (#56): bảng model whisper, tải nền có tiến độ, tạm dừng, tiếp tục, huỷ, xoá, dùng model này.
   Chỉ bản desktop (bridge().whisperModels). Tiến trình chính giữ trạng thái thật; ở đây chỉ vẽ lại bảng #wm-table.
   ===================================================================== */
const wm: { list: WModelsList | null; loading: boolean; hooked: boolean } = { list: null, loading: false, hooked: false };
export const hasModelManager = () => !!bridge()?.whisperModels;

const mb = (bytes: number) => Math.round(bytes / 1e6);
function fmtSize(bytes: number) { return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${mb(bytes)} MB`; }
const dots = (n: number) => '●'.repeat(n) + '○'.repeat(5 - n);

function stateText(r: WModelRow) {
  if (r.state === 'downloading') return r.total ? t('aiScreen.wm.downloading', { pct: Math.floor((r.have / r.total) * 100), have: mb(r.have), total: mb(r.total) }) : t('aiScreen.wm.starting');
  if (r.state === 'partial') return t('aiScreen.wm.paused', { have: mb(r.have) });
  if (r.state === 'ready') return r.active ? t('aiScreen.wm.inUse') : t('aiScreen.wm.ready');
  return t('aiScreen.wm.none');
}
function rowHtml(r: WModelRow) {
  const btn = (action: string, label: string, ic: string, primary = false) => `<button type="button" class="btn btn-sm${primary ? ' btn-primary' : ''}" data-action="${action}" data-model="${esc(r.id)}">${icon(ic, 'icon icon-sm')}${label}</button>`;
  const acts = r.state === 'downloading' ? btn('wm-pause', t('aiScreen.wm.pause'), 'pause') + btn('wm-cancel', t('common.cancel'), 'x')
    : r.state === 'partial' ? btn('wm-download', t('aiScreen.wm.resume'), 'download', true) + btn('wm-cancel', t('common.cancel'), 'x')
    : r.state === 'ready' ? (r.active ? '' : btn('wm-use', t('aiScreen.wm.use'), 'check', true) + btn('wm-remove', t('common.delete'), 'trash'))
    : btn('wm-download', t('aiScreen.wm.download'), 'download');
  const err = r.error ? `<span class="small wm-err" role="alert">${icon('alert', 'icon icon-sm')}${t(r.error === 'checksum' ? 'aiScreen.wm.errChecksum' : r.error === 'http' ? 'aiScreen.wm.errHttp' : 'aiScreen.wm.errNet')}</span>` : '';
  const pct = r.state === 'downloading' && r.total ? r.have / r.total : r.state === 'partial' && r.sizeMB ? Math.min(1, r.have / (r.sizeMB * 1e6)) : 0;
  return `<li class="wm-row${r.active ? ' is-active' : ''}" data-wm="${esc(r.id)}"><div class="od-field od-fill"><strong>${esc(r.file.replace(/^ggml-|\.bin$/g, ''))}${r.recommended ? ` <span class="badge badge-next">${t('aiScreen.wm.recommended')}</span>` : ''}</strong>
    <span class="small muted">~${fmtSize(r.sizeMB * 1e6)} · ${t('aiScreen.wm.quality')} <span aria-hidden="true">${dots(r.quality)}</span><span class="sr-only">${r.quality}/5</span> · ${t('aiScreen.wm.speed')} <span aria-hidden="true">${dots(r.speed)}</span><span class="sr-only">${r.speed}/5</span></span>
    <span class="small wm-state" aria-live="polite">${stateText(r)}</span>${pct ? `<span class="progress" aria-hidden="true"><span style="--p:${pct.toFixed(4)}"></span></span>` : ''}${err}</div>
    <div class="od-cluster wm-acts" style="--od-gap:6px">${acts}</div></li>`;
}
export function modelsTableHtml() {
  const l = wm.list;
  if (!l) { void loadModels(); return `<div id="wm-table" class="wm-table"><p class="small muted">${t('aiScreen.wm.loading')}</p></div>`; }
  return `<div id="wm-table" class="wm-table">${tableInner(l)}</div>`;
}
function tableInner(l: WModelsList) {
  const bundled = l.bundled ? `<li class="wm-row${l.bundled.active ? ' is-active' : ''}" data-wm="bundled"><div class="od-field od-fill"><strong>${esc(l.bundled.file.replace(/^ggml-|\.bin$/g, ''))}</strong><span class="small muted">${t('aiScreen.wm.bundled')}</span><span class="small wm-state">${l.bundled.active ? t('aiScreen.wm.inUse') : t('aiScreen.wm.ready')}</span></div><div class="od-cluster wm-acts">${l.bundled.active ? '' : `<button type="button" class="btn btn-sm btn-primary" data-action="wm-use" data-model="bundled">${icon('check', 'icon icon-sm')}${t('aiScreen.wm.use')}</button>`}</div></li>` : '';
  return `<ul class="wm-list" aria-label="${t('aiScreen.wm.label')}">${bundled}${l.models.map(rowHtml).join('')}</ul>
    <p class="small muted">${l.free !== null ? t('aiScreen.wm.free', { size: fmtSize(l.free) }) + ' · ' : ''}${t('aiScreen.wm.where', { dir: esc(l.dir) })}</p>`;
}
function paint() { const el = $('#wm-table'); if (el && wm.list) el.innerHTML = tableInner(wm.list); }

export async function loadModels() {
  const api = bridge()?.whisperModels; if (!api || wm.loading) return;
  if (!wm.hooked) { wm.hooked = true; api.onProgress(row => { if (!wm.list) return; wm.list.models = wm.list.models.map(r => (r.id === row.id ? row : r)); paint(); }); }
  wm.loading = true;
  try { wm.list = await api.list(); } finally { wm.loading = false; }
  paint();
}

/** Nút trong bảng (events/click.ts). Đổi hay xoá model khi đang tạo lời thoại thì chặn: request đang chạy sẽ bị cắt. */
export async function modelAction(action: string, id: string) {
  const api = bridge()?.whisperModels; if (!api || !id) return;
  if ((action === 'wm-use' || action === 'wm-remove') && whisperBusy()) { toast(t('aiScreen.wm.busy'), 'error', 4000); return; }
  if (action === 'wm-download') wm.list = await api.download(id);
  else if (action === 'wm-pause') wm.list = await api.pause(id);
  else if (action === 'wm-cancel') wm.list = await api.cancel(id);
  else if (action === 'wm-remove') {
    const r = wm.list?.models.find(x => x.id === id);
    confirmModal({ title: t('aiScreen.wm.removeTitle'), text: t('aiScreen.wm.removeText', { name: esc(r ? r.file : id) }), okLabel: t('common.delete'), danger: true,
      async onOk() { const res = await api.remove(id); wm.list = res.list; paint(); if (res.result !== 'ok') toast(t(res.result === 'active' ? 'aiScreen.wm.removeActive' : 'aiScreen.wm.busy'), 'error', 4000); } });
    return;
  } else if (action === 'wm-use') {
    const res = await api.use(id); wm.list = res.list;
    if (res.result === 'ok') toast(t('aiScreen.wm.switched'), 'success', 3500);
    else toast(t(res.result === 'no-server' ? 'aiScreen.wm.noServer' : 'aiScreen.wm.missing'), 'error', 5000);
  }
  paint();
}
