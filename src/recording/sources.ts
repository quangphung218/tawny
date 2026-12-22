import { esc, icon } from '../core/dom';
import { rec } from '../core/state';
import { t } from '../i18n';
import { canOpenSysAudio, canUseBoth } from './sys-perm';

/* Nguồn của bản ghi đang chạy trên thanh ghi (#284, #285). rec.other (recording/capture.ts):
   ''     người dùng chọn Chỉ micro: một thanh mức âm
   on     đang thu cả người khác: hai thanh mức âm
   wait   helper đang chạy nhưng chưa biết macOS có cho phép không: coi như chỉ có giọng bạn tới khi nghe thấy tiếng đầu tiên
   off    chỉ thu được micro
   ended  âm thanh của máy bị ngắt giữa chừng: giữ trạng thái này tới hết bản ghi */
export type OtherState = '' | 'on' | 'wait' | 'off' | 'ended';
export const onlyYou = () => rec.other === 'off' || rec.other === 'wait' || rec.other === 'ended';

const lvl = (ch: 'mic' | 'sys') => `<span class="lvl" data-ch="${esc(ch)}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`;
const others = () => rec.other === 'on';

/** Nút Bật. Nguồn đang là Chỉ micro thì cấp quyền thôi không đủ: phải đổi cả nguồn thu, nếu không bản ghi sau vẫn chỉ có micro */
function turnOnHtml() {
  const act = canUseBoth() ? 'sys-use-both' : canOpenSysAudio() ? 'sys-open-settings' : '';
  if (!act) return '';
  return `<button type="button" class="btn btn-sm" data-action="${esc(act)}" aria-label="${t(act === 'sys-use-both' ? 'recording.other.useBothLabel' : 'recording.other.turnOnLabel')}">${t('recording.other.turnOn')}</button>`;
}
/** Trong ghi chú. bar: nằm trên thanh; under: một hàng dưới thanh ở cửa sổ hẹp (CSS chọn một trong hai) */
export function recSourcesHtml(where: 'bar' | 'under') {
  const solo = onlyYou();
  return `<span class="rec-levels is-${esc(where)}"><span class="rec-meter is-mic">${lvl('mic')}${t('recording.other.you')}</span>${others() ? `<span class="rec-meter is-sys ${rec.otherWarn ? 'is-quiet' : ''}">${lvl('sys')}${t('recording.other.others')}</span>` : ''}${solo ? `<span class="badge badge-soon" role="status" data-only-you>${t('recording.other.onlyYou')}</span>${turnOnHtml()}` : ''}</span>`;
}
/** Thanh nổi ở màn khác: hai thanh mức âm không nhãn, chữ "Chỉ ghi giọng bạn" cạnh đồng hồ */
export function recbarLevelsHtml() { return lvl('mic') + (others() ? lvl('sys') : ''); }
export function recbarSoloHtml() { return onlyYou() ? ` <span class="rb-solo" data-only-you>${t('recording.other.onlyYou')}</span>` : ''; }

/** Dòng nhắc kênh người khác im lặng. pane: dưới thanh ghi trong ghi chú; bar: nổi trên thanh ở màn khác */
export function otherWarnHtml(where: 'pane' | 'bar') {
  if (!rec.active || rec.paused || !rec.otherWarn || !others()) return '';
  return `<div class="other-warn is-${esc(where)}" role="status" data-other-warn>${icon('volume', 'icon icon-sm')}<span class="od-fill">${t('recording.other.silent')}</span><button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="other-warn-close" aria-label="${t('common.close')}">${icon('x', 'icon icon-sm')}</button></div>`;
}
