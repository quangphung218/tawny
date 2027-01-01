import type { Note, NoteAudio } from './types';

/* =====================================================================
   CHƯA LƯU ĐƯỢC (#405). Một trạng thái cho cả ghi chú và âm thanh. Mọi nơi báo kết quả đều đọc ở đây: màn đang ghi, thanh nổi, ghi chú,
   cửa sổ nổi, thông báo macOS, hộp hỏi lúc thoát.
   - notes: thay đổi của ghi chú chưa ở trên đĩa (data/save.ts đặt). true: không rõ ghi chú nào.
   - parts: mẩu 5 giây của bản ghi đang chạy không lưu được (recording/capture.ts).
   - files: file ghi âm của bản ghi đã dừng còn trong bộ nhớ, theo id ghi chú (recording/held.ts).
   - slots: chỗ để mẩu của bản ghi đã có file cuối nhưng ghi chú chưa tới đĩa (recording/capture.ts clearWhenSaved).
   - low: đĩa sắp hết chỗ. Chỉ là cảnh báo, chưa mất gì.
   - saving: id ghi chú mà bản ghi vừa dừng đang được lưu vào. Chưa có lỗi gì, chỉ cần chờ.
   Còn notes hay files thì cứ RETRY_MS thử lưu lại một lần; hết thì dừng. parts có nhịp 5 giây riêng của bản ghi.
   ===================================================================== */
export const RETRY_MS = 10_000;
/** slot: chỗ để các mẩu tạm của bản ghi này (recording/capture.ts slotPrefix) */
export interface HeldFile { blob: Blob; audio: NoteAudio; title: string; slot: number }
export const unsaved = { notes: false as boolean | Set<string>, parts: false, files: new Map<string, HeldFile>(), slots: new Set<number>(), low: false, saving: '' };
/** Chỗ có mẩu của bản ghi mà ghi chú hay file cuối chưa ở trên đĩa: bản ghi mới không được dùng, hộp khôi phục không hỏi */
export const busySlots = () => [...[...unsaved.files.values()].map(f => f.slot), ...unsaved.slots];

/** Bản ghi vừa dừng đang được lưu vào ghi chú này (không truyền id: vào ghi chú bất kỳ). rec.active đã là false mà n.audio chưa có,
    nên chỗ nào chặn một thao tác vì ghi chú đang ghi thì hỏi cả hàm này */
export const recSaving = (id?: string) => !!unsaved.saving && (id === undefined || unsaved.saving === id);
/** Có thứ sẽ mất nếu thoát app lúc này, vì chưa lưu được xuống đĩa */
export const anyUnsaved = () => !!unsaved.notes || unsaved.parts || unsaved.files.size > 0;
/** Ghi chú này, hay file ghi âm của nó, chưa ở trên đĩa */
export const noteUnsaved = (id: string) => unsaved.notes === true || (!!unsaved.notes && unsaved.notes.has(id)) || unsaved.files.has(id);
/** Ghi chú đã có bản ghi: file trên đĩa, lời thoại, hay file còn chờ lưu trong bộ nhớ. Ghi mới vào ghi chú này phải hỏi trước */
export const hasRecording = (n: Pick<Note, 'id' | 'audio' | 'transcript'>) => !!n.audio || !!n.transcript.length || unsaved.files.has(n.id);
/** Cảnh báo cho bản ghi đang chạy */
export const diskWarn = (): '' | 'low' | 'fail' => (anyUnsaved() ? 'fail' : unsaved.low ? 'low' : '');

const listeners: (() => void)[] = [];
export function onUnsaved(cb: () => void) { listeners.push(cb); }
const retries: (() => unknown)[] = [];
export function onRetry(cb: () => unknown) { retries.push(cb); }

let timer: ReturnType<typeof setTimeout> | null = null;
function arm() {
  const need = !!unsaved.notes || unsaved.files.size > 0;
  if (!need && timer) { clearTimeout(timer); timer = null; }
  if (!need || timer) return;
  const mine = timer = setTimeout(() => { void retryNow().finally(() => { if (timer === mine) timer = null; arm(); }); }, RETRY_MS);
}
/** Thử lưu lại mọi thứ còn thiếu */
export async function retryNow() { for (const cb of retries) { try { await cb(); } catch (e) { /* lần hẹn sau thử lại */ } } }
function changed() { arm(); for (const cb of listeners) cb(); }

/** ids: thêm vào các ghi chú chưa lưu; true: không rõ ghi chú nào; false: mọi thay đổi đã ở trên đĩa */
export function setNotesUnsaved(v: boolean | Iterable<string>) {
  const was = unsaved.notes;
  if (typeof v === 'boolean') { if (was === v) return; unsaved.notes = v; }
  else {
    if (was === true) return;
    const next = new Set([...(was || []), ...v]); if (was && next.size === was.size) return;
    unsaved.notes = next;
  }
  changed();
}
export function setPartsUnsaved(on: boolean) { if (unsaved.parts === on) return; unsaved.parts = on; changed(); }
export function setRecSaving(id: string) { if (unsaved.saving === id) return; unsaved.saving = id; changed(); }
export function setLowSpace(on: boolean) { if (unsaved.low === on) return; unsaved.low = on; changed(); }
export function holdFile(noteId: string, f: HeldFile) { unsaved.files.set(noteId, f); changed(); }
/** Đã lưu xong, hay người dùng đã xoá: bỏ file của ghi chú này (không truyền id: mọi file) */
export function dropHeld(noteId?: string) {
  if (noteId === undefined ? !unsaved.files.size : !unsaved.files.has(noteId)) return;
  if (noteId === undefined) unsaved.files.clear(); else unsaved.files.delete(noteId);
  changed();
}
