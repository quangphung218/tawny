import { state, ui } from '../core/state';
import { noteById } from '../data/query';
import { companionDone } from '../detect/companion';
import { bridge } from '../platform/bridge';
import { go } from '../router';
import { t } from '../i18n';

/* Thông báo hệ thống khi xử lý nền (tạo lời thoại, tóm tắt) xong hay lỗi (#76). Tiến trình chính (electron/notify.ts) chỉ hiện khi
   cửa sổ đang ẩn, thu nhỏ hay không focus; cửa sổ đang dùng thì toast trong app là đủ. Tắt ở Cài đặt › Ghi chú (settings.notifyDone).
   Bấm thông báo: cửa sổ hiện lại, mở ghi chú. Lỗi thì hộp lỗi (có Thử lại) vẫn đang mở trong cửa sổ. */

export type DoneKind = 'transcript' | 'summary' | 'transcriptFail' | 'summaryFail';

/** Cửa sổ nổi đang hiện cho ghi chú này thì báo ở đó (#328); không thì gửi tiến trình chính. Bản web hay đã tắt thì không làm gì */
export function notifyDone(n: { id: string; title?: string } | null | undefined, kind: DoneKind) {
  const note = n && noteById(n.id); if (note && companionDone(note, kind)) return;
  const api = bridge()?.notify; if (!api || !n || state.settings.notifyDone === false) return;
  const title = t(`desktop.notify.${kind}`);
  void api.show({ noteId: n.id, title, body: (n.title || '').trim() || t('desktop.notify.untitled') }).catch(() => {});
  if (kind === 'summary') lastKind[n.id] = kind;
}
// Bấm thông báo tóm tắt xong thì mở tab Bản tóm tắt
const lastKind: Record<string, DoneKind> = {};

export function initNotify() {
  bridge()?.notify?.onOpen(id => {
    if (!noteById(id)) return;
    if (lastKind[id] === 'summary') ui.noteTab = 'enhanced';
    delete lastKind[id];
    go('note/' + id);
  });
}
