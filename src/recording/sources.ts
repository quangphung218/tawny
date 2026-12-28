import { esc, icon } from '../core/dom';
import { rec } from '../core/state';
import { t } from '../i18n';
import { canOpenSysAudio, canUseBoth } from './sys-perm';

/* Nguồn của bản ghi đang chạy (#284, #285). rec.other (recording/capture.ts):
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
/** Mất micro giữa chừng (#361) và người dùng đã đóng thông báo: nhãn này còn tới khi micro ghi lại được */
const onlyOthers = () => rec.micGone === 'closed';
/** Màn đang ghi (#329): dưới tên ghi chú, chỉ khi bản ghi thiếu giọng của một bên. Có đủ hai kênh thì nhãn trên hàng chấm nói ai đang nói */
export function onlyYouLiveHtml() {
  if (onlyOthers()) return `<div class="rl-solo"><span class="badge badge-soon" role="status" data-only-others>${t('recording.other.onlyOthers')}</span></div>`;
  return onlyYou() ? `<div class="rl-solo"><span class="badge badge-soon" role="status" data-only-you>${t('recording.other.onlyYou')}</span>${turnOnHtml()}</div>` : '';
}
/** Thanh nổi ở màn khác: thanh mức âm của từng kênh đang thu, không nhãn; chữ "Chỉ ghi giọng bạn" hay "Chỉ ghi giọng người khác" cạnh đồng hồ */
export function recbarLevelsHtml() { return (rec.micGone ? '' : lvl('mic')) + (others() ? lvl('sys') : ''); }
export function recbarSoloHtml() { return onlyOthers() ? ` <span class="rb-solo" data-only-others>${t('recording.other.onlyOthers')}</span>` : onlyYou() ? ` <span class="rb-solo" data-only-you>${t('recording.other.onlyYou')}</span>` : ''; }

/** Dòng nhắc kênh người khác im lặng. pane: dưới tên ghi chú ở màn đang ghi; bar: nổi trên thanh ở màn khác */
export function otherWarnHtml(where: 'pane' | 'bar') {
  if (!rec.active || rec.paused || !rec.otherWarn || !others()) return '';
  return `<div class="other-warn is-${esc(where)}" role="status" data-other-warn>${icon('volume', 'icon icon-sm')}<span class="od-fill">${t('recording.other.silent')}</span><button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="other-warn-close" aria-label="${t('common.close')}">${icon('x', 'icon icon-sm')}</button></div>`;
}
