import { rec, state, ui } from '../core/state';
import { save } from '../data/save';
import { models, onModels, refreshModels } from '../desktop/model-status';
import { proc } from '../processing';
import { render } from '../router';
import type { Note } from '../data/types';
import { needsRedo } from './live';
import { usesBundled, usesWhisper, whisperRunning, whisperTranscribe } from './whisper';

/* =====================================================================
   HÀNG CHỜ CHÉP LỜI (#56): ghi chú ghi xong khi máy chưa có model whisper (n.whisperQueue, whisper.ts queueTranscript).
   Model sẵn sàng (tải xong, chọn model, hay lúc mở app đã có) thì chép lời lần lượt từng ghi chú, cũ trước, chạy nền như sau khi ghi.
   Chỉ chạy khi vẫn dùng whisper-server đóng gói: người dùng đã đổi sang server tự chạy hay cách khác thì để nguyên hàng chờ,
   không mở hộp hỏi đổi giữa lúc đang làm việc khác.
   ===================================================================== */
let draining = false;
const WAIT_MS = 3000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export const queuedNotes = () => state.notes.filter(n => n.whisperQueue).sort((a, b) => (a.whisperQueue!.at || 0) - (b.whisperQueue!.at || 0));

const bundledReady = () => usesWhisper() && usesBundled() && !!models.list?.ready;
const tried = new Set<string>();
/* Ghi chú từ thư mục nhập tự động (#157, recording/inbox.ts) cũng đi qua hàng chờ này, nên app thoát giữa lúc chép thì lần sau chép tiếp.
   Khác ghi chú #56: chạy cả với whisper-server người dùng tự chạy (không bao giờ hỏi đổi cách chép), chờ khi đang ghi âm,
   không mở hộp thoại, và thôi tự chạy sau INBOX_TRIES lượt không ra lời thoại. */
export const INBOX_TRIES = 3;
const canRun = (n: Note) => bundledReady() || (!!n.inbox && usesWhisper() && !usesBundled());
/** Hàng chờ chạy được ghi chú này (#321); đã thử rồi hay chưa thì hỏi gaveUp. Chưa đọc được danh sách model (vừa mở app) thì coi như sẽ chép. */
export const willRun = (n: Note) => canRun(n) || (!models.list && usesWhisper() && usesBundled());
/** Đã thử mà chưa có lời thoại (lỗi hay bị huỷ): không tự chạy nữa trong phiên này, người dùng bấm Tạo lời thoại */
export const gaveUp = (n: Note) => tried.has(n.id) || spent(n);
const spent = (n: Note) => !!n.inbox && (n.whisperQueue!.tries || 0) >= INBOX_TRIES;
/** Chạy hàng chờ nếu có model. Gọi lại khi đang chạy thì bỏ qua (lượt đang chạy đọc lại hàng chờ sau mỗi ghi chú). */
export async function drainQueue() {
  if (draining || !queuedNotes().some(canRun)) return;
  draining = true;
  try {
    for (;;) {
      // Bỏ qua ghi chú đã thử trong phiên này (lỗi thì chờ lần mở app sau hay người dùng bấm Thử lại) và ghi chú đang chép ở chỗ khác
      const open = queuedNotes().filter(x => canRun(x) && !spent(x) && !tried.has(x.id) && !whisperRunning(x.id) && ui.reviewing?.id !== x.id); if (!open.length) return;
      const n = open.find(x => !(x.inbox && rec.active));
      if (!n) { await sleep(WAIT_MS); continue; }
      // Đang chép lời hay tóm tắt ghi chú khác: chờ xong rồi mới chạy, thanh xử lý chỉ báo một việc
      if (proc.noteId) { await sleep(WAIT_MS); continue; }
      // Hết lý do chờ: người dùng đã có lời thoại (tự chép, nhập file) hay đã xoá file ghi âm. Bỏ khỏi hàng, không ghi đè.
      // Lời thoại trực tiếp còn chờ chép lại cả file (#330, app thoát giữa chừng) thì vẫn chạy.
      if ((n.transcript.length && !needsRedo(n)) || !n.audio) { delete n.whisperQueue; save(); continue; }
      tried.add(n.id);
      const q = n.whisperQueue!;
      if (n.inbox) { q.tries = (q.tries || 0) + 1; save(); }
      // Cờ chờ chỉ bỏ khi lời thoại đã lưu (whisper.ts): lỗi hay app tắt giữa chừng thì ghi chú vẫn chờ, Tự xoá không xoá file ghi âm
      await whisperTranscribe(n.id, { confirmed: true, bg: true, ...(q.then ? { then: q.then } : {}), ...(q.drop ? { drop: true } : {}), ...(n.inbox ? { quiet: true } : {}) });
      // Không có lời nói nào: chạy lại cũng vậy. File gốc vẫn ở Imported/.
      if (n.inbox && n.whisperQueue && n.noSpeech && n.noSpeech === n.audio?.id) { delete n.whisperQueue; save(); render(); }
    }
  } finally { draining = false; }
}

/** Bản desktop: đọc trạng thái model lúc mở app, chạy hàng chờ khi model sẵn sàng */
export function initTranscriptQueue() {
  onModels(() => { void drainQueue(); });
  void refreshModels();
}
