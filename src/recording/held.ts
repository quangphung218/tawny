import { rec, state } from '../core/state';
import { AudioDB } from '../data/audio-db';
import { blankNote } from '../data/query';
import { save, saved } from '../data/save';
import { anyNote } from '../data/trash';
import type { Note } from '../data/types';
import { dropHeld, holdFile, onRetry, recSaving, unsaved, type HeldFile } from '../data/unsaved';
import { bridge } from '../platform/bridge';
import { render } from '../router';
import { drainQueue, queueEntry } from '../transcript/queue';
import { replaceContent } from '../transcript/voice-names';
import { clearPending, clearWhenSaved } from './capture';

/* File ghi âm của bản ghi đã dừng mà chưa lưu được (#405): nằm trong data/unsaved.ts cùng thông tin n.audio sẽ nhận. Mỗi lần hẹn thử lưu lại;
   được thì gắn vào ghi chú và chạy tiếp các bước sau dừng ghi. Các mẩu pending của nó ở lại tới lúc ghi chú đã ở trên đĩa, phòng khi app tắt. */
/** Chỗ trống phải còn lại sau khi ghi file: ghi chú và mẩu của bản đang ghi cũng cần chỗ */
const SPARE = 20e6;
/** Ghi chú riêng cho một bản ghi mà ghi chú gốc không còn chỗ nhận */
export function ownNote(title: string): Note { const n: Note = blankNote(title); n.tsource = 'whisper-pending'; state.notes.unshift(n); return n; }
/** Giữ file vừa dừng mà chưa lưu được. Ghi chú còn giữ file của lần ghi trước thì file đó chuyển sang ghi chú riêng, không bị thay */
export function holdStopped(noteId: string, f: HeldFile) {
  const old = unsaved.files.get(noteId); if (old) { holdFile(ownNote(old.title).id, old); save(); }
  holdFile(noteId, f);
}
let busy: Promise<void> | null = null;
export function saveHeld(): Promise<void> { return busy ||= run().finally(() => { busy = null; }); }
async function run() {
  if (!unsaved.files.size) return;
  let done = false; const free = await bridge()?.diskFree?.().catch(() => null);
  for (const [noteId, f] of [...unsaved.files]) {
    // Người dùng đã xoá, hay ghi đè, trong lúc chờ
    const here = () => unsaved.files.get(noteId) === f;
    if (!here()) continue;
    if (!anyNote(noteId)) { discardHeld(noteId); continue; }
    if (typeof free === 'number' && free < f.blob.size + SPARE) continue;
    try { await AudioDB.putDurable(f.audio.id, f.blob); } catch (e) { continue; }
    let n = anyNote(noteId);
    if (!here() || !n) { void AudioDB.del(f.audio.id).catch(() => {}); if (here()) discardHeld(noteId); continue; }
    // Ghi chú đã nhận file khác (nhập file, khôi phục bản sao lưu), hay đang ghi bản mới sẽ thay n.audio lúc dừng: để bản ghi này ở ghi chú riêng
    if (n.audio || (rec.active && rec.noteId === noteId) || recSaving(noteId)) n = ownNote(f.title);
    replaceContent(n, { audio: f.audio });
    // Cùng lần lưu với n.audio (#358)
    if (n.tsource === 'whisper-pending') n.whisperQueue = queueEntry();
    save(); done = true;
    // Bỏ khỏi bộ nhớ sau khi biết ghi chú đã tới đĩa hay chưa: chưa thì trạng thái chung vẫn báo (save.ts)
    await saved(); if (here()) dropHeld(noteId);
    void clearWhenSaved(f.slot);
  }
  if (done) { render(); void drainQueue(); }
}
onRetry(saveHeld);
/** Người dùng xoá hẳn ghi chú hay ghi đè: bỏ cả file trong bộ nhớ lẫn các mẩu, không thì lần sau app hỏi khôi phục bản ghi đã xoá */
export function discardHeld(noteId: string) { const f = unsaved.files.get(noteId); if (!f) return; dropHeld(noteId); void clearPending(f.slot); }
