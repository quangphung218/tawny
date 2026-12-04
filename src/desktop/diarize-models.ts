import { icon } from '../core/dom';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { bridge } from '../platform/bridge';
import { models, onModels, pct, refreshModels, setDiarize } from './model-status';

/* =====================================================================
   MODEL TÁCH NGƯỜI NÓI (#56): dòng trạng thái dưới công tắc Tách người nói (Cài đặt › Lời thoại).
   Bật công tắc thì tải nếu chưa có (forms.ts). Người dùng đã bật từ bản trước (model còn trong bản cài) thì thấy "Chưa tải" kèm nút Tải.
   Sự kiện tiến độ chỉ vá #dm-status, không render lại màn Cài đặt.
   ===================================================================== */
const SIZE_MB = 36;
export const hasDiarizeModels = () => !!bridge()?.diarize?.models;

function inner() {
  const st = models.diarize; if (!st) return '';
  if (st.state === 'ready') return `${icon('check', 'icon icon-sm')}<span>${t('settings.transcript.dmReady')}</span>`;
  if (st.state === 'downloading') return `<span>${t('settings.transcript.dmGetting', { pct: pct(st.have, st.total) })}</span><button type="button" class="btn btn-sm" data-action="dm-cancel">${t('common.cancel')}</button>`;
  const msg = st.error ? t('settings.transcript.dmFailed') : st.state === 'partial' ? t('settings.transcript.dmPartial') : t('settings.transcript.dmNone', { size: SIZE_MB });
  // Nhập file (#129): máy không có mạng chép hai file .onnx có sẵn
  const imp = bridge()?.diarize?.models?.import ? `<button type="button" class="btn btn-sm" data-action="dm-import">${icon('upload', 'icon icon-sm')}${t('settings.transcript.dmImport')}</button>` : '';
  return `<span>${msg}</span><button type="button" class="btn btn-sm" data-action="dm-get">${icon('download', 'icon icon-sm')}${st.state === 'partial' || st.error ? t('settings.transcript.dmResume') : t('settings.transcript.dmGet')}</button>${imp}`;
}
/** Dòng trạng thái dưới công tắc; chưa đọc được trạng thái thì để trống, đọc xong vá vào */
export function diarizeStatusHtml() {
  if (!hasDiarizeModels()) return '';
  if (!models.diarize) void refreshModels();
  return `<p class="small od-cluster dm-status" id="dm-status" role="status" style="--od-gap:8px">${inner()}</p>`;
}
function patch() {
  const el = typeof document === 'undefined' ? null : document.getElementById('dm-status'); if (!el) return;
  const html = inner();
  // Nút đang có focus mà vẫn là nút đó: chỉ thay chữ
  const span = el.querySelector('span'); const tmp = document.createElement('p'); tmp.innerHTML = html;
  const b1 = el.querySelector('button'); const b2 = tmp.querySelector('button');
  if (span && tmp.querySelector('span') && b1?.dataset.action === b2?.dataset.action && !!b1 === !!b2) { span.textContent = tmp.querySelector('span')!.textContent; return; }
  el.innerHTML = html;
}
onModels(patch);

export async function getDiarizeModels() {
  const api = bridge()?.diarize?.models; if (!api) return;
  setDiarize(await api.download());
}
/** Nút Nhập file: tiến trình chính mở hộp chọn file, khớp từng file theo SHA-256 rồi chép (electron/diarize-models.ts) */
export async function importDiarizeModels() {
  const api = bridge()?.diarize?.models; if (!api?.import) return;
  const { result: r, state } = await api.import();
  setDiarize(state);
  if (!r) return;
  if (r.busy) toast(t('settings.transcript.dmImportBusy'), 'error', 5000);
  else if (state.state === 'ready') toast(t('settings.transcript.dmImported'), 'success', 4000);
  else if (r.ok) toast(t('settings.transcript.dmImportPartial', { n: r.ok }), 'info', 6000);
  else toast(t('settings.transcript.dmImportFailed'), 'error', 6000);
}
export async function cancelDiarizeModels() {
  const api = bridge()?.diarize?.models; if (!api) return;
  setDiarize(await api.cancel());
}
