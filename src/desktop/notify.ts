import { state } from '../core/state';
import { noteById } from '../data/query';
import { saved, saving } from '../data/save';
import { noteUnsaved, onUnsaved } from '../data/unsaved';
import { companionDone } from '../detect/companion';
import { bridge } from '../platform/bridge';
import { openNote } from '../router';
import { t } from '../i18n';

/* Thông báo hệ thống khi xử lý nền (tạo lời thoại, tóm tắt) xong hay lỗi (#76). Tiến trình chính (electron/notify.ts) chỉ hiện khi
   cửa sổ đang ẩn, thu nhỏ hay không focus; cửa sổ đang dùng thì toast trong app là đủ. Tắt ở Cài đặt › Ghi chú (settings.notifyDone).
   Bấm thông báo: cửa sổ hiện lại, mở ghi chú. Lỗi thì hộp lỗi (có Thử lại) vẫn đang mở trong cửa sổ. */

export type DoneKind = 'transcript' | 'summary' | 'transcriptFail' | 'summaryFail';

/** Cửa sổ nổi đang hiện cho ghi chú này thì báo ở đó (#328); không thì gửi tiến trình chính. Bản web hay đã tắt thì không làm gì */
export function notifyDone(n: { id: string; title?: string } | null | undefined, kind: DoneKind) {
  const note = n && noteById(n.id); if (note && companionDone(note, kind)) return;
  const api = bridge()?.notify; if (!api || !n || state.settings.notifyDone === false) return;
  // Kết quả chưa ở trên đĩa thì chưa được báo là xong (#405): chờ biết lần ghi đang chạy có được không
  if (saving()) { void saved().then(() => { const x = noteById(n.id); if (x) send(x, kind); }); return; }
  send(n, kind);
}
/** Kết quả đang chờ lưu, theo id ghi chú: lưu được thì báo như thường */
const waiting = new Map<string, DoneKind>();
onUnsaved(() => { for (const [id, kind] of waiting) { if (noteUnsaved(id)) continue; waiting.delete(id); const n = noteById(id); if (n) notifyDone(n, kind); } });
function show(n: { id: string; title?: string }, title: string) {
  void bridge()?.notify?.show({ noteId: n.id, title, body: (n.title || '').trim() || t('desktop.notify.untitled') }).catch(() => {});
}
function send(n: { id: string; title?: string }, kind: DoneKind) {
  if (noteUnsaved(n.id)) { waiting.set(n.id, kind); show(n, t('desktop.notify.unsaved')); return; }
  show(n, t(`desktop.notify.${kind}`));
  if (kind === 'summary') lastKind[n.id] = kind;
}
// Bấm thông báo tóm tắt xong thì mở tab Bản tóm tắt
const lastKind: Record<string, DoneKind> = {};

export function initNotify() {
  bridge()?.notify?.onOpen(id => {
    if (!noteById(id)) return;
    const tab = lastKind[id] === 'summary' ? 'enhanced' : undefined;
    delete lastKind[id];
    openNote(id, tab);
  });
}
