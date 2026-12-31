import { bridge, type NotesBatch, type NotesPut } from '../platform/bridge';
import { freeId } from './note-check';
import type { Note, TrashedNote } from './types';

/* =====================================================================
   Kho ghi chú dạng file của bản desktop (#160), phía renderer. Tiến trình chính (electron/notes-store.ts) giữ mỗi ghi chú thành
   hai file (meta, lời thoại) trong userData/notes/. localStorage `tawny-v1` chỉ còn cài đặt, mẫu, thư mục (data/save.ts).
   Ở đây nhớ bản đã gửi xuống đĩa của từng ghi chú để mỗi lần lưu chỉ gửi ghi chú đổi, không stringify cả kho:
   - meta: JSON của ghi chú bỏ transcript (vài KB), so chuỗi;
   - lời thoại: bản chép nông từng dòng, so từng phần tử bằng === (chuỗi cùng tham chiếu nên rẻ, kể cả 900 dòng một cuộc họp).
   Bản đã gửi cập nhật ngay lúc gửi; lô hỏng thì bỏ bản nhớ của các ghi chú trong lô (lần lưu sau gửi lại cả ghi chú) và nhớ id bị xoá
   để gửi lại lệnh xoá.
   Thùng rác (#316) đi cùng lô: ghi chú rời danh sách chính và vào thùng rác trong một lần ghi (và ngược lại khi khôi phục).
   ===================================================================== */
type Line = unknown[] | unknown;
interface Sent { meta: string; lines: Line[] }

let on = false;
const sent = new Map<string, Sent>();
let order: string[] = [];
/** Id đã gửi lệnh xoá mà lô hỏng: gửi lại ở lô sau */
const delRetry = new Set<string>();
/** Như sent, delRetry, cho các ghi chú trong thùng rác */
const sentTrash = new Map<string, Sent>();
const trashDelRetry = new Set<string>();
/** Lô kế tiếp phải ghi index dù không có gì đổi: sau Xoá toàn bộ (thư mục notes/ đã bị xoá), hay khi có lô hỏng chưa gửi lại.
    Chỉ takeBatch tắt cờ này, vì lô đó mang đủ phần còn thiếu. */
let force = false;
const inflight = new Map<Promise<boolean>, NotesBatch>();

/** Ghi chú của lần chạy này nằm trong file (đã chuyển xong hay đọc từ file lúc mở) */
export function notesOnFiles() { return on; }
/** Bắt đầu dùng kho file với bản trên đĩa là `notes` (đọc lúc mở, hay vừa chuyển xong) */
export function useNoteFiles(notes: Note[], trash: TrashedNote[] = []) { on = true; remember(notes, trash); }
/** Chỉ cho test: về chế độ localStorage */
export function stopNoteFiles() { on = false; remember([], []); force = false; inflight.clear(); }
/** Thư mục notes/ vừa bị xoá (Xoá toàn bộ): lô sau ghi lại index và mọi ghi chú đang có */
export function notesDiskCleared() { remember([], []); force = true; }

function remember(notes: Note[], trash: TrashedNote[]) {
  sent.clear(); delRetry.clear(); sentTrash.clear(); trashDelRetry.clear();
  for (const n of trash) sentTrash.set(n.id, snap(n));
  for (const n of notes) sent.set(n.id, snap(n));
  order = notes.map(n => n.id);
}
export function metaOf(n: Note): Record<string, unknown> { const { transcript: _t, ...m } = n; return m; }
const copyLines = (t: unknown): Line[] => Array.isArray(t) ? t.map(l => Array.isArray(l) ? l.slice() : l) : [];
function snap(n: Note): Sent { return { meta: JSON.stringify(metaOf(n)), lines: copyLines(n.transcript) }; }
function sameLines(a: Line[], b: unknown): boolean {
  if (!Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]; const y = b[i];
    if (x === y) continue;
    if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
    for (let j = 0; j < x.length; j++) if (x[j] !== y[j]) return false;
  }
  return true;
}

/** Lô thay đổi so với bản đã gửi; không đổi gì thì null. only: chỉ so nội dung các ghi chú này (lưu gộp khi gõ biết ô nào đổi);
    xoá và thứ tự vẫn so đủ (một Set và một mảng id, rẻ). Cập nhật bản đã gửi theo lô trả về.
    trash: ghi chú trong thùng rác; không truyền thì phần thùng rác trên đĩa không đổi. */
export function takeBatch(notes: Note[], only?: Set<string>, trash?: TrashedNote[]): NotesBatch | null {
  const ids = notes.map(n => n.id);
  const put = diff(notes, sent, only);
  const keep = new Set(ids);
  const bin = trash ? trashDiff(trash, keep, only) : null;
  const del = [...delRetry];
  for (const id of sent.keys()) if (!keep.has(id)) { del.push(id); sent.delete(id); }
  delRetry.clear();
  const reordered = ids.length !== order.length || ids.some((id, i) => order[i] !== id);
  if (!put.length && !del.length && !reordered && !bin && !force) return null;
  order = ids; force = false;
  return { put, del: [...new Set(del)].filter(id => !keep.has(id)), order: ids, ...(bin ? { trash: bin } : {}) };
}
/** Ghi chú trong list khác bản đã gửi `was`; cập nhật `was` */
function diff(list: Note[], was: Map<string, Sent>, only?: Set<string>): NotesPut[] {
  const put: NotesPut[] = [];
  for (const n of list) {
    const prev = was.get(n.id);
    if (only && !only.has(n.id) && prev) continue;
    const meta = JSON.stringify(metaOf(n));
    const tx = !prev || !sameLines(prev.lines, n.transcript);
    if (prev && !tx && prev.meta === meta) continue;
    put.push({ id: n.id, ...(!prev || prev.meta !== meta ? { meta: metaOf(n) } : {}), ...(tx ? { transcript: Array.isArray(n.transcript) ? n.transcript : [] } : {}) });
    was.set(n.id, { meta, lines: copyLines(n.transcript) });
  }
  return put;
}
/** Phần thùng rác của lô, null khi không đổi. main: id ở danh sách chính; ghi chú trong thùng rác trùng id thì nhận id mới, vì tiến trình
    chính từ chối lô có một id ở cả hai nơi. */
function trashDiff(trash: TrashedNote[], main: Set<string>, only?: Set<string>): NotesBatch['trash'] | null {
  for (const n of trash) if (main.has(n.id)) n.id = freeId(n.id, id => main.has(id) || trash.some(x => x.id === id));
  const put = diff(trash, sentTrash, only);
  const keep = new Set(trash.map(n => n.id));
  const del = new Set(trashDelRetry); trashDelRetry.clear();
  for (const id of sentTrash.keys()) if (!keep.has(id)) { del.add(id); sentTrash.delete(id); }
  for (const id of keep) del.delete(id);
  return put.length || del.size ? { put, del: [...del] } : null;
}

/** Lô không ghi được: lần sau gửi lại đủ meta và lời thoại của ghi chú trong lô, gửi lại lệnh xoá, ghi lại index. Bản cũ của các ghi chú đó
    có thể còn trên đĩa, nên nhớ cả id để xoá nếu trước lần gửi lại ghi chú đã rời danh sách (takeBatch lọc id còn trong danh sách). */
function undo(b: NotesBatch) {
  for (const p of b.put) { sent.delete(p.id); delRetry.add(p.id); }
  for (const id of b.del) delRetry.add(id);
  for (const p of b.trash?.put || []) { sentTrash.delete(p.id); trashDelRetry.add(p.id); }
  for (const id of b.trash?.del || []) trashDelRetry.add(id);
  // Bất biến: lô có lệnh xoá một bản thì bản ở nơi kia đã nằm trên đĩa hoặc nằm trong cùng lô. Hai lô liền nhau cùng hỏng thì lô sau có thể
  // đã nhớ bản ở nơi kia là "đã gửi", nên quên cả hai nơi để lô kế tiếp gửi lại đủ.
  for (const id of [...b.put.map(p => p.id), ...b.del, ...(b.trash?.put || []).map(p => p.id), ...(b.trash?.del || [])]) { sent.delete(id); sentTrash.delete(id); }
  force = true;
}

/** Gửi lô. sync: ghi đồng bộ (lúc đóng trang), trả kết quả ghi; không sync: trả true khi đã gửi, onDone báo kết quả ghi */
export function sendBatch(b: NotesBatch, sync: boolean, onDone?: (ok: boolean) => void): boolean {
  const nb = bridge()?.notes;
  if (!nb) { undo(b); return false; }
  if (sync) {
    let ok = false; try { ok = nb.writeSync(b) === true; } catch { ok = false; }
    if (!ok) undo(b);
    onDone?.(ok);
    return ok;
  }
  const p: Promise<boolean> = nb.write(b).then(ok => ok === true, () => false).then(ok => { if (!ok) undo(b); onDone?.(ok); return ok; });
  inflight.set(p, b); void p.finally(() => inflight.delete(p));
  return true;
}

/** Chờ các lô đã gửi ghi xong rồi trả ghi chú này đã nằm trên đĩa chưa (#157). Lần ghi cập nhật hỏng cũng là chưa: undo() bỏ bản nhớ
    của ghi chú, dù bản cũ hơn còn trên đĩa. Chỗ gọi kiểm save() trả true trước. */
export async function noteWritten(id: string): Promise<boolean> {
  while (inflight.size) await Promise.all(inflight.keys());
  return !on || sent.has(id);
}

/** Chờ mọi lô đã gửi ghi xong. Trả true khi không còn lô hỏng nào chờ gửi lại. Đọc không đổi trạng thái, nên mọi chỗ cùng chờ nhận cùng
    kết quả; chỉ lần lưu sau ghi được mới về true. */
export async function notesWritten(): Promise<boolean> {
  while (inflight.size) await Promise.all(inflight.keys());
  return !force;
}
/** Còn lô đã gửi mà chưa biết ghi được hay không */
export const notesWriting = () => inflight.size > 0;
/** Trước lần ghi đồng bộ lúc đóng trang (#405): kết quả của các lô đang chờ sẽ tới sau khi trang đã đóng, nên coi như chưa ghi. Lô đồng bộ
    mang đủ nội dung của chúng, và kết quả của nó là câu trả lời. */
export function recallBatches() { for (const b of inflight.values()) undo(b); }
