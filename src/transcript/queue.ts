import { rec, state, ui } from '../core/state';
import { save } from '../data/save';
import { models, onModels, refreshModels } from '../desktop/model-status';
import { proc } from '../processing';
import type { Note } from '../data/types';
import { liveTailBusy, needsRedo } from './live';
import { usesBundled, usesWhisper, whisperFailed, whisperRunning, whisperTranscribe } from './whisper';

/* =====================================================================
   HÀNG CHỜ CHÉP LỜI (#56): ghi chú có file ghi âm mà chưa có đủ lời thoại (n.whisperQueue). Máy chưa có model whisper (whisper.ts
   queueTranscript), hay app tắt trước khi chép xong (#358): recStop và recoverSave ghi cờ cùng lần lưu với file ghi âm.
   Model sẵn sàng (tải xong, chọn model, hay lúc mở app đã có) thì chép lời lần lượt từng ghi chú, cũ trước, chạy nền như sau khi ghi.
   Chỉ chạy khi vẫn dùng whisper-server đóng gói: người dùng đã đổi sang server tự chạy hay cách khác thì để nguyên hàng chờ,
   không mở hộp hỏi đổi giữa lúc đang làm việc khác.
   ===================================================================== */
let draining = false;
const WAIT_MS = 3000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export const queuedNotes = () => state.notes.filter(n => n.whisperQueue).sort((a, b) => (a.whisperQueue!.at || 0) - (b.whisperQueue!.at || 0));

/** Cờ chờ cho file ghi âm vừa lưu; tóm tắt sau khi chép khi người dùng để tự tóm tắt */
export const queueEntry = (): NonNullable<Note['whisperQueue']> => ({ ...(state.settings.autoEnhance ? { then: 'enhance' } : {}), at: Date.now() });

const bundledReady = () => usesWhisper() && usesBundled() && !!models.list?.ready;
/** Theo file ghi âm: ghi lại vào cùng ghi chú thì bản mới được chép */
const tried = new Set<string>(); const tryKey = (n: Note) => `${n.id}:${n.audio?.id}`;
/* Ghi chú từ thư mục nhập tự động (#157, recording/inbox.ts) cũng đi qua hàng chờ này, nên app thoát giữa lúc chép thì lần sau chép tiếp.
   Khác ghi chú #56: chạy cả với whisper-server người dùng tự chạy (không bao giờ hỏi đổi cách chép), chờ khi đang ghi âm,
   không mở hộp thoại. */
/** Sau chừng này lượt tự chạy không ra lời thoại (lỗi, thiếu file ghi âm, app tắt giữa chừng) thì thôi, người dùng bấm Tạo lời thoại (#358).
    Bản chờ chép lại (#330) không cần: lượt lỗi lấy lời thoại trực tiếp làm bản cuối. */
export const AUTO_TRIES = 3;
const canRun = (n: Note) => bundledReady() || (!!n.inbox && usesWhisper() && !usesBundled());
/** Hàng chờ chạy được ghi chú này (#321); đã thử rồi hay chưa thì hỏi gaveUp. Chưa đọc được danh sách model (vừa mở app) thì coi như sẽ chép. */
export const willRun = (n: Note) => canRun(n) || (!models.list && usesWhisper() && usesBundled());
/** Đã thử mà chưa có lời thoại: không tự chạy nữa trong phiên này, người dùng bấm Tạo lời thoại. Người dùng đã huỷ thì phiên sau cũng không. */
export const gaveUp = (n: Note) => tried.has(tryKey(n)) || whisperFailed(n) || spent(n) || !!n.whisperQueue?.stopped;
const spent = (n: Note) => !needsRedo(n) && (n.whisperQueue?.tries || 0) >= AUTO_TRIES;
/** Chạy hàng chờ nếu có model. Gọi lại khi đang chạy thì bỏ qua (lượt đang chạy đọc lại hàng chờ sau mỗi ghi chú). */
export async function drainQueue() {
  if (draining || !queuedNotes().some(canRun)) return;
  draining = true;
  try {
    for (;;) {
      // Bỏ qua ghi chú đã thử trong phiên này (lỗi thì chờ lần mở app sau hay người dùng bấm Thử lại), ghi chú đang chép ở chỗ khác
      // và ghi chú đang chép nốt đoạn cuối của lời thoại trực tiếp (recStop chạy bước sau của nó)
      const open = queuedNotes().filter(x => canRun(x) && !gaveUp(x) && !whisperRunning(x.id) && !liveTailBusy(x.id) && ui.reviewing?.id !== x.id); if (!open.length) return;
      const n = open.find(x => !(x.inbox && rec.active));
      if (!n) { await sleep(WAIT_MS); continue; }
      // Đang chép lời hay tóm tắt ghi chú khác: chờ xong rồi mới chạy, thanh xử lý chỉ báo một việc
      if (proc.noteId) { await sleep(WAIT_MS); continue; }
      // Hết lý do chờ: người dùng đã có lời thoại (tự chép, nhập file) hay đã xoá file ghi âm. Bỏ khỏi hàng, không ghi đè.
      // Lời thoại trực tiếp còn chờ chép lại cả file (#330) hay mới có một phần (whisper-pending, #358) thì vẫn chạy.
      if ((n.transcript.length && !needsRedo(n) && n.tsource !== 'whisper-pending') || !n.audio) { delete n.whisperQueue; save(); continue; }
      tried.add(tryKey(n));
      const q = n.whisperQueue!;
      if (!needsRedo(n)) { q.tries = (q.tries || 0) + 1; save(); }
      // Cờ chờ chỉ bỏ khi lời thoại đã lưu (whisper.ts): lỗi hay app tắt giữa chừng thì ghi chú vẫn chờ, Tự xoá không xoá file ghi âm
      await whisperTranscribe(n.id, { confirmed: true, bg: true, auto: true, ...(q.then ? { then: q.then } : {}), ...(q.drop ? { drop: true } : {}), ...(n.inbox ? { quiet: true } : {}) });
    }
  } finally { draining = false; }
}

/** Bản desktop: đọc trạng thái model lúc mở app, chạy hàng chờ khi model sẵn sàng */
export function initTranscriptQueue() {
  onModels(() => { void drainQueue(); });
  void refreshModels();
}
