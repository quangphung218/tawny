import { MediaDB, type MediaRecord } from '../data/media-db';
import { noteById } from '../data/query';
import { scrubStorage } from '../data/compact';
import { save, saved } from '../data/save';
import { trashNotRead } from '../data/store';
import { allNotes } from '../data/trash';
import type { Note } from '../data/types';
import { readShot } from './ocr';

/* ---------- Ảnh trong ghi chú (#58) ----------
   Ghi chú tay tham chiếu ảnh bằng `![chú thích](media:<id>)`; ảnh chụp màn hình khi ghi nằm trong n.shots kèm mốc giây.
   Bất biến: ảnh còn trong kho khi và chỉ khi còn ít nhất một ghi chú dùng nó (ghi chú tay, ảnh chụp, tài liệu).
   Nhân bản ghi chú dùng chung ảnh với bản gốc, nên xoá một bản không làm mất ảnh của bản kia. */

export const MEDIA_RE = /!\[([^\]\n]*)\]\(media:([A-Za-z0-9_-]+)\)/g;
/** Ảnh dán, kéo thả được */
export const IMAGE_TYPES = ['image/png', 'image/jpeg'];
/** Loại file kho nhận: ảnh và clip quay màn hình (WebM). Sao lưu chỉ nhận các loại này (data/backup.ts). */
export const MEDIA_MIMES = ['image/png', 'image/jpeg', 'video/webm'];
/** Mime bỏ tham số (`video/webm;codecs=vp9` → `video/webm`), chữ thường */
export const baseMime = (m: string) => String(m || '').split(';')[0].trim().toLowerCase();
export const isVideoMime = (m: string) => baseMime(m).startsWith('video/');
/** Cạnh dài nhất của ảnh lưu: ảnh lớn hơn được thu nhỏ trước khi lưu để kho không phình */
export const MAX_SIDE = 2560;

/** Các ảnh được tham chiếu trong một đoạn chữ, theo thứ tự xuất hiện */
export function mediaRefs(text: string): { caption: string; id: string }[] {
  return [...String(text || '').matchAll(MEDIA_RE)].map(m => ({ caption: m[1], id: m[2] }));
}
/** Mọi id ảnh mà các ghi chú đang dùng */
export function referencedIds(notes: Note[]): Set<string> {
  const ids = new Set<string>();
  for (const n of notes) {
    mediaRefs(n.raw).forEach(r => ids.add(r.id));
    (n.shots || []).forEach(s => ids.add(s.id));
    (n.doc ? n.doc.sections : []).forEach(s => mediaRefs(s.body).forEach(r => ids.add(r.id)));
  }
  return ids;
}
/** Id ảnh trong kho không còn ghi chú nào dùng */
export function unreferenced(recs: Pick<MediaRecord, 'id'>[], notes: Note[]): string[] {
  const used = referencedIds(notes);
  return recs.map(r => r.id).filter(id => !used.has(id));
}
/** Xoá ảnh không còn ghi chú nào dùng, kể cả ghi chú trong thùng rác (sau khi xoá hẳn ghi chú). Trả số ảnh đã xoá; kho không mở được thì 0. */
export async function gcMedia(): Promise<number> {
  if (trashNotRead()) return 0;
  let recs: MediaRecord[] = [];
  try { recs = await MediaDB.all(); } catch { return 0; }
  const gone = unreferenced(recs, allNotes());
  for (const id of gone) { revokeMedia(id); await MediaDB.del(id).catch(() => {}); }
  return gone.length;
}
/** Khối ```mermaid trong ghi chú tay */
export function mermaidBlocks(text: string): string[] {
  return [...String(text || '').matchAll(/```mermaid[ \t]*\n([\s\S]*?)```/g)].map(m => m[1].trim()).filter(Boolean);
}
/** Ghi chú có gì để xem trước (ảnh, ảnh chụp, sơ đồ) */
export function hasPreview(n: Note): boolean { return mediaRefs(n.raw).length > 0 || mermaidBlocks(n.raw).length > 0 || (n.shots || []).length > 0; }

/** Cỡ sau khi thu nhỏ để cạnh dài nhất không quá max, giữ tỉ lệ; ảnh nhỏ hơn giữ nguyên */
export function fitSize(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const big = Math.max(w, h); if (!big || big <= max) return { w, h };
  const k = max / big; return { w: Math.round(w * k), h: Math.round(h * k) };
}
/** Thu nhỏ ảnh quá cỡ bằng canvas; giữ định dạng (PNG ra PNG, JPEG ra JPEG). Không đọc được kích thước thì giữ nguyên file. */
export async function prepareImage(blob: Blob): Promise<{ blob: Blob; w?: number; h?: number }> {
  if (typeof createImageBitmap !== 'function') return { blob };
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(blob); } catch { throw new Error('decode'); }
  const { w, h } = fitSize(bmp.width, bmp.height);
  if (w === bmp.width && h === bmp.height) { bmp.close(); return { blob, w, h }; }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); if (!ctx) { bmp.close(); return { blob }; }
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close();
  const type = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  const out: Blob | null = await new Promise(res => c.toBlob(res, type, 0.9));
  return { blob: out || blob, w, h };
}
/** Lưu ảnh (thu nhỏ nếu quá cỡ) hay clip (giữ nguyên) vào kho cho ghi chú n, trả id. Mime lưu đã bỏ tham số codecs. */
export async function addMedia(n: Pick<Note, 'id'>, file: Blob, { caption = '', t }: { caption?: string; t?: number } = {}): Promise<string> {
  const video = isVideoMime(file.type);
  const { blob, w, h } = video ? { blob: file, w: 0, h: 0 } : await prepareImage(file);
  const id = 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await MediaDB.put({ id, noteId: n.id, mime: baseMime(blob.type || file.type), size: blob.size, createdAt: Date.now(), caption, ...(t !== undefined ? { t } : {}), ...(w ? { w, h } : {}), blob });
  return id;
}
/** Lưu ảnh chụp hay clip quay màn hình của ghi chú noteId tại mốc `at` giây, thêm vào n.shots. Lấy lại ghi chú sau khi ghi kho:
    ghi chú đã bị xoá trong lúc chờ (hộp chọn màn hình, clip đang quay) thì xoá bản ghi vừa thêm để kho không giữ file không ai dùng
    (bất biến ở đầu file). Trả id, hoặc null khi ghi chú không còn.
    auto: ảnh tự chụp (#266). Chữ của ảnh đó do media/auto-shot.ts cho đọc sau, vì ảnh còn có thể bị thay bằng bản đủ dòng hơn. */
export async function addShot(noteId: string, blob: Blob, at: number, caption: string, auto = false): Promise<string | null> {
  const id = await addMedia({ id: noteId }, blob, { caption, t: at });
  const n = noteById(noteId);
  if (!n) { await MediaDB.del(id).catch(() => {}); return null; }
  n.shots = [...(n.shots || []), { id, t: at, ...(isVideoMime(blob.type) ? { kind: 'video' as const } : {}), ...(auto ? { auto: true as const } : {}) }];
  save();
  // Đọc chữ trong ảnh ở nền (#265); clip quay màn hình thì không
  if (!auto && !isVideoMime(blob.type)) void readShot(id);
  return id;
}
/** Bỏ mọi ảnh chụp và clip khỏi ghi chú: chữ đọc từ ảnh đi theo, phần tóm tắt dở đã dùng chữ đó cũng bỏ */
export function dropShots(n: Note) { if (n.shots) { delete n.shots; delete n.chunkCache; } }

/** Mã không đổi của ảnh: id đổi khi ảnh tự chụp được thay bằng bản đủ dòng hơn, mã này thì không */
export const slideOf = (s: { id: string; slide?: string }) => s.slide || s.id;
/** Thay ảnh tự chụp oldId bằng bản mới của cùng slide (#266), giữ mốc giây cũ. Ảnh cũ đã bị người dùng xoá thì không lưu gì, trả null. */
export async function replaceShot(noteId: string, oldId: string, blob: Blob, caption: (at: number) => string): Promise<string | null> {
  const find = () => noteById(noteId)?.shots?.find((s: { id: string; auto?: true }) => s.id === oldId && s.auto);
  const old = find(); if (!old) return null;
  const id = await addMedia({ id: noteId }, blob, { caption: caption(old.t), t: old.t });
  if (!find()) { await MediaDB.del(id).catch(() => {}); return null; }
  const n = noteById(noteId)!;
  n.shots = n.shots!.map(s => (s.id === oldId ? { id, t: s.t, auto: true as const, slide: slideOf(s) } : s)); delete n.chunkCache;
  if (save()) void dropUnused([oldId]);
  return id;
}
/** Xoá các ảnh chụp, clip của ghi chú mà which chọn, cùng chữ đọc từ ảnh. Trả số ảnh đã xoá. */
export function removeShots(n: Note, which: (s: NonNullable<Note['shots']>[number]) => boolean): number {
  const gone = (n.shots || []).filter(which).map(s => s.id); if (!gone.length) return 0;
  const left = n.shots!.filter(s => !gone.includes(s.id));
  // Phần tóm tắt dở đã dùng chữ của ảnh cũng bỏ, như dropShots
  dropShots(n); if (left.length) n.shots = left;
  if (save()) void dropUnused(gone);
  void scrubStorage();
  return gone.length;
}
/** Xoá khỏi kho các ảnh không còn ghi chú nào dùng (ghi chú nhân bản dùng chung ảnh). Chỉ gọi khi save() trả true, và chờ ghi chú
    xuống tới đĩa: lưu hỏng thì lần mở sau ghi chú vẫn trỏ tới ảnh. */
async function dropUnused(ids: string[]) {
  if (!(await saved()) || trashNotRead()) return;
  const used = referencedIds(allNotes());
  for (const id of ids) if (!used.has(id)) { revokeMedia(id); await MediaDB.del(id).catch(() => {}); }
}

/* URL blob của ảnh, giữ lại để vẽ lại màn không tạo URL mới */
const urls: Record<string, string> = {};
export async function mediaURL(id: string): Promise<string | null> {
  if (urls[id]) return urls[id];
  try { const r = await MediaDB.get(id); if (!r || !r.blob) return null; urls[id] = URL.createObjectURL(r.blob); return urls[id]; } catch { return null; }
}
export function revokeMedia(id?: string) {
  for (const k of id ? [id] : Object.keys(urls)) { if (urls[k]) { URL.revokeObjectURL(urls[k]); delete urls[k]; } }
}
/** Số ảnh và tổng dung lượng trong kho (Cài đặt › Dữ liệu) */
export async function mediaUsage(): Promise<{ count: number; size: number }> {
  try { const all = await MediaDB.all(); return { count: all.length, size: all.reduce((s, r) => s + (r.size || 0), 0) }; } catch { return { count: 0, size: 0 }; }
}
/** Xoá mọi ảnh (Cài đặt, Xoá toàn bộ, Đặt lại dữ liệu mẫu) */
export async function clearMedia() { revokeMedia(); await MediaDB.clear().catch(() => {}); }
