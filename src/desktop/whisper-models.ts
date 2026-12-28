import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { bridge, type WModelRow, type WModelsList } from '../platform/bridge';
import { whisperBusy } from '../transcript/whisper';
import { modelErrText, sizeText } from './model-text';
import { models, onModels, recommendedModel, refreshModels, setList } from './model-status';

/* =====================================================================
   MODEL AI › whisper.cpp (#56): bảng model whisper, tải nền có tiến độ, tạm dừng, tiếp tục, huỷ, xoá, dùng model này.
   Chỉ bản desktop (bridge().whisperModels). Tiến trình chính giữ trạng thái thật; ở đây chỉ vẽ lại bảng #wm-table.
   ===================================================================== */
export const hasModelManager = () => !!bridge()?.whisperModels;

const mb = (bytes: number) => Math.round(bytes / 1e6);
// Bậc GB dùng chung fmtBytes: cùng một máy, Model AI và Cài đặt › Lưu trữ đọc ra cùng một số, cùng cách viết số theo ngôn ngữ (#177)
export const fmtSize = sizeText;
const dots = (n: number) => '●'.repeat(n) + '○'.repeat(5 - n);

function stateText(r: WModelRow) {
  if (r.state === 'downloading') return r.total ? t('aiScreen.wm.downloading', { pct: Math.floor((r.have / r.total) * 100), have: mb(r.have), total: mb(r.total) }) : t('aiScreen.wm.starting');
  if (r.state === 'partial') return t(r.error ? 'aiScreen.wm.got' : 'aiScreen.wm.paused', { have: mb(r.have) });
  if (r.state === 'ready') return r.active ? t('aiScreen.wm.inUse') : t('aiScreen.wm.ready');
  return t('aiScreen.wm.none');
}
function rowHtml(r: WModelRow) {
  const tr = r.id === models.list?.translate?.id;
  const btn = (action: string, label: string, ic: string, primary = false) => `<button type="button" class="btn btn-sm${primary ? ' btn-primary' : ''}" data-action="${esc(action)}" data-model="${esc(r.id)}">${icon(ic, 'icon icon-sm')}${label}</button>`;
  const acts = r.state === 'downloading' ? btn('wm-pause', t('aiScreen.wm.pause'), 'pause') + btn('wm-cancel', t('common.cancel'), 'x')
    : r.state === 'partial' ? btn('wm-download', r.error ? t('common.retry') : t('aiScreen.wm.resume'), 'download', true) + (r.error === 'network' || r.error === 'stalled' ? btn('wm-pause', t('aiScreen.wm.pause'), 'pause') : '') + btn('wm-cancel', t('common.cancel'), 'x')
    : r.state === 'ready' ? (r.active ? '' : (tr ? '' : btn('wm-use', t('aiScreen.wm.use'), 'check', true)) + btn('wm-remove', t('common.delete'), 'trash'))
    : btn('wm-download', r.error ? t('common.retry') : t('aiScreen.wm.download'), 'download');
  const err = r.error ? `<span class="small wm-err" role="alert">${icon('alert', 'icon icon-sm')}${modelErrText(r.error)}</span>` : '';
  const pct = r.state === 'downloading' && r.total ? r.have / r.total : r.state === 'partial' && r.sizeMB ? Math.min(1, r.have / (r.sizeMB * 1e6)) : 0;
  return `<li class="wm-row${r.active ? ' is-active' : ''}" data-wm="${esc(r.id)}"><div class="od-field od-fill"><strong>${esc(r.file.replace(/^ggml-|\.bin$|-Q\w+\.gguf$/g, ''))}${r.recommended ? ` <span class="badge badge-next">${t('aiScreen.wm.recommended')}</span>` : ''}</strong>
    <span class="small muted">~${fmtSize(r.sizeMB * 1e6)}${tr ? '' : ` · ${t('aiScreen.wm.quality')} <span aria-hidden="true">${dots(r.quality)}</span><span class="sr-only">${r.quality}/5</span> · ${t('aiScreen.wm.speed')} <span aria-hidden="true">${dots(r.speed)}</span><span class="sr-only">${r.speed}/5</span>`}</span>
    <span class="small wm-state" aria-live="polite">${stateText(r)}</span>${pct ? `<span class="progress" aria-hidden="true"><span style="--p:${pct.toFixed(4)}"></span></span>` : ''}${err}</div>
    <div class="od-cluster wm-acts" style="--od-gap:6px">${acts}</div></li>`;
}
export function modelsTableHtml() {
  const l = models.list;
  if (!l) { void loadModels(); return `<div id="wm-table" class="wm-table"><p class="small muted">${t('aiScreen.wm.loading')}</p></div>`; }
  return `<div id="wm-table" class="wm-table">${tableInner(l)}</div>`;
}
function tableInner(l: WModelsList) {
  const bundled = l.bundled ? `<li class="wm-row${l.bundled.active ? ' is-active' : ''}" data-wm="bundled"><div class="od-field od-fill"><strong>${esc(l.bundled.file.replace(/^ggml-|\.bin$/g, ''))}</strong><span class="small muted">${t('aiScreen.wm.bundled')}</span><span class="small wm-state">${l.bundled.active ? t('aiScreen.wm.inUse') : t('aiScreen.wm.ready')}</span></div><div class="od-cluster wm-acts">${l.bundled.active ? '' : `<button type="button" class="btn btn-sm btn-primary" data-action="wm-use" data-model="bundled">${icon('check', 'icon icon-sm')}${t('aiScreen.wm.use')}</button>`}</div></li>` : '';
  const none = l.ready ? '' : `<p class="small wm-none" role="status">${icon('info', 'icon icon-sm')}${t('aiScreen.wm.noModel')}</p>`;
  return `${none}<ul class="wm-list" aria-label="${t('aiScreen.wm.label')}">${bundled}${l.models.map(rowHtml).join('')}</ul>
    ${l.free !== null ? `<p class="small muted wm-where">${t('aiScreen.wm.free', { size: fmtSize(l.free) })}</p>` : ''}${importHtml()}`;
}
/** Nhập file model (#129): máy không có mạng chép file ggml-*.bin có sẵn. Bridge cũ không có import thì không vẽ. */
function importHtml() {
  if (!bridge()?.whisperModels?.import) return '';
  return `<p class="small od-cluster wm-import" style="--od-gap:8px"><button type="button" class="btn btn-sm" data-action="wm-import">${icon('upload', 'icon icon-sm')}${t('aiScreen.wm.import')}</button><span class="muted">${t('aiScreen.wm.importHint')}</span></p>`;
}
/** Model dịch trực tiếp (#287): một dòng, cùng cách tải, tạm dừng, huỷ và xoá. '' khi app không có llama-server */
export function translateModelHtml() { const r = models.list?.translate; return r ? `<ul class="wm-list" id="tr-table" aria-label="${t('aiScreen.tr.title')}">${rowHtml(r)}</ul>` : ''; }
function paint() {
  const el = $('#wm-table'); if (el && models.list) el.innerHTML = tableInner(models.list);
  const tr = $('#tr-table'); if (tr && models.list?.translate) tr.innerHTML = rowHtml(models.list.translate);
}
// Bảng chỉ vá #wm-table khi có thay đổi (không render lại màn)
onModels(paint);

export async function loadModels() { await refreshModels(); }
const take = (l: WModelsList) => setList(l);

/** Nút trong bảng (events/click.ts). Đổi hay xoá model khi đang tạo lời thoại thì chặn: request đang chạy sẽ bị cắt. */
export async function modelAction(action: string, id: string) {
  const api = bridge()?.whisperModels; if (!api || !id) return;
  const tr = id === models.list?.translate?.id;
  if (!tr && (action === 'wm-use' || action === 'wm-remove') && whisperBusy()) { toast(t('aiScreen.wm.busy'), 'error', 4000); return; }
  if (action === 'wm-download') take(await api.download(id));
  else if (action === 'wm-pause') take(await api.pause(id));
  else if (action === 'wm-cancel') take(await api.cancel(id));
  else if (action === 'wm-remove') {
    const r = [...(models.list?.models || []), models.list?.translate].find(x => x?.id === id);
    confirmModal({ title: t('aiScreen.wm.removeTitle'), text: t('aiScreen.wm.removeText', { name: esc(r ? r.file : id) }), okLabel: t('common.delete'), danger: true,
      async onOk() { const res = await api.remove(id); take(res.list); if (res.result !== 'ok') toast(t(res.result === 'active' ? (tr ? 'aiScreen.tr.removeActive' : 'aiScreen.wm.removeActive') : 'aiScreen.wm.busy'), 'error', 4000); } });
    return;
  } else if (action === 'wm-use') {
    const res = await api.use(id); take(res.list);
    if (res.result === 'ok') toast(t('aiScreen.wm.switched'), 'success', 3500);
    else toast(t(res.result === 'no-server' ? 'aiScreen.wm.noServer' : 'aiScreen.wm.missing'), 'error', 5000);
  }
}
const IMPORT_MSG = { exists: 'aiScreen.wm.importExists', checksum: 'aiScreen.wm.importChecksum', unknown: 'aiScreen.wm.importUnknown', error: 'aiScreen.wm.importError', busy: 'aiScreen.wm.importBusy' } as const;
/** Nút Nhập file model (events/click.ts): tiến trình chính mở hộp chọn file, kiểm SHA-256 rồi chép (electron/whisper-download.ts). */
export async function importModel() {
  const api = bridge()?.whisperModels; if (!api?.import) return;
  const r = await api.import(); take(r.list);
  const file = esc(r.file);
  if (r.result === 'canceled') return;
  if (r.result === 'ok') toast(t(r.used ? 'aiScreen.wm.importedUsed' : 'aiScreen.wm.imported', { file }), 'success', 4000);
  else toast(t(IMPORT_MSG[r.result], { file }), r.result === 'exists' ? 'info' : 'error', 6000);
}
/** Tải model nên dùng (thẻ Bắt đầu, hộp hàng chờ chép lời): chưa đọc danh mục thì đọc trước */
export async function downloadRecommended() {
  const api = bridge()?.whisperModels; if (!api) return;
  if (!models.list) await refreshModels();
  const r = recommendedModel(); if (!r) return;
  if (r.state !== 'downloading' && r.state !== 'ready') take(await api.download(r.id));
}
