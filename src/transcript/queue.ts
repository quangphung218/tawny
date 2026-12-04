import { state } from '../core/state';
import { save } from '../data/save';
import { models, onModels, refreshModels } from '../desktop/model-status';
import { proc } from '../processing';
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
/** Chạy hàng chờ nếu có model. Gọi lại khi đang chạy thì bỏ qua (lượt đang chạy đọc lại hàng chờ sau mỗi ghi chú). */
export async function drainQueue() {
  if (draining || !queuedNotes().length || !bundledReady()) return;
  draining = true;
  try {
    for (;;) {
      if (!bundledReady()) return;
      // Bỏ qua ghi chú đã thử trong phiên này (lỗi thì chờ lần mở app sau hay người dùng bấm Thử lại) và ghi chú đang chép ở chỗ khác
      const n = queuedNotes().find(x => !tried.has(x.id) && !whisperRunning(x.id)); if (!n) return;
      // Đang chép lời hay tóm tắt ghi chú khác: chờ xong rồi mới chạy, thanh xử lý chỉ báo một việc
      if (proc.noteId) { await sleep(WAIT_MS); continue; }
      // Hết lý do chờ: người dùng đã có lời thoại (tự chép, nhập file) hay đã xoá file ghi âm. Bỏ khỏi hàng, không ghi đè.
      if (n.transcript.length || !n.audio) { delete n.whisperQueue; save(); continue; }
      tried.add(n.id);
      const q = n.whisperQueue!;
      // Cờ chờ chỉ bỏ khi lời thoại đã lưu (whisper.ts): lỗi hay app tắt giữa chừng thì ghi chú vẫn chờ, Tự xoá không xoá file ghi âm
      await whisperTranscribe(n.id, { confirmed: true, bg: true, ...(q.then ? { then: q.then } : {}), ...(q.drop ? { drop: true } : {}) });
    }
  } finally { draining = false; }
}

/** Bản desktop: đọc trạng thái model lúc mở app, chạy hàng chờ khi model sẵn sàng */
export function initTranscriptQueue() {
  onModels(() => { void drainQueue(); });
  void refreshModels();
}
