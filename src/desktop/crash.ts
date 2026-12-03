import { toast } from '../core/toast';
import { bridge } from '../platform/bridge';
import { checkRecovery } from '../recording/recovery';

/* Trang nạp lại sau khi renderer cũ bị crash hay treo (electron/main.ts onRendererGone): báo một lần, chữ theo việc có
   phần ghi âm để khôi phục hay không. Bản ghi dở lưu từng mẩu mỗi 5 giây (recording/capture.ts guardsOn): crash trước mẩu
   đầu thì không còn gì để khôi phục, nói thẳng như vậy. */

/** recording: lúc crash đang ghi; recovering: hộp Khôi phục đang mở */
export function crashText(recording: boolean, recovering: boolean) {
  const head = 'Cú Nốt vừa bị lỗi nên đã tự tải lại.';
  if (!recording) return head;
  return recovering ? `${head} Bản ghi đang dở đã dừng, phần đã ghi được giữ lại để khôi phục.` : `${head} Bản ghi đang dở đã dừng trước khi kịp lưu phần nào.`;
}

/** Lúc mở trang: hỏi khôi phục bản ghi dở (chỉ khi đã qua onboarding), rồi báo crash nếu lần nạp này là sau crash */
export async function recoverAfterBoot(onboarded: boolean) {
  const recovering = onboarded ? await checkRecovery() : false;
  const notice = bridge()?.crashNotice;
  if (!notice) return;
  const lost = notice.recording && !recovering;
  toast(crashText(notice.recording, recovering), lost ? 'error' : 'info', lost ? 10000 : 8000);
}
