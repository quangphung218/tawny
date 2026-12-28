/* Kiểm dạng ghi chú đọc từ ngoài vào: file sao lưu (data/backup.ts), thùng rác trong localStorage (data/store.ts). Không import gì
   của app, để store.ts dùng được lúc khởi tạo state. */
export const isStr = (x: unknown): x is string => typeof x === 'string';
export const isObj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
/** Id ghi chú, thư mục, mẫu, media: chữ, số, gạch nối, gạch dưới (uid(), id mẫu, calNoteId). Id đi vào thuộc tính HTML
    (data-note, data-folder, href) nên file sao lưu không được mang ký tự khác (#135). */
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const isId = (x: unknown) => isStr(x) && ID_RE.test(x);
const optId = (x: unknown) => x === undefined || x === null || x === '' || isId(x);
export const strList = (x: unknown) => Array.isArray(x) && x.every(isStr);
const optTime = (x: unknown) => x === undefined || x === null || typeof x === 'number';
/** Bản dịch của một dòng (#287) */
export const trOk = (x: any) => isObj(x) && isStr(x.s) && isStr(x.t) && (x.c === undefined || x.c === 1) && (x.old === undefined || x.old === 1);
/** Phụ đề đã hiện lúc họp, tên và thuật ngữ, trạng thái dịch của ghi chú (#287) */
export const captionsOk = (x: unknown) => Array.isArray(x) && x.every(c => Array.isArray(c) && c.length === 3 && Number.isFinite(c[0]) && Number.isFinite(c[1]) && isStr(c[2]));
export const termsOk = (x: any) => isObj(x) && (x.add === undefined || strList(x.add)) && (x.del === undefined || strList(x.del));
export const noteTrOk = (x: any) => isObj(x) && ['on', 'stopped', 'done', 'open'].every(k => x[k] === undefined || x[k] === true) && (x.view === undefined || x.view === 'tr' || x.view === 'both');
/** Dòng lời thoại [người nói, câu, giây bắt đầu?, giây kết thúc?, cờ sửa?]: lời thoại mẫu chỉ có 2 phần tử, whisper có 4,
    dòng đã sửa tay có 5 (#153), dòng đã dịch có 6 (#287); mốc có thể là null (NaN của whisper-lines qua JSON, hay dòng mẫu được sửa) */
const lineOk = (l: unknown) => Array.isArray(l) && l.length >= 2 && l.length <= 6 && isStr(l[0]) && isStr(l[1]) && optTime(l[2]) && optTime(l[3]) && optTime(l[4]) && (l[5] == null || trOk(l[5]));
/** Ảnh chụp và clip của ghi chú: id trong kho ảnh, mốc giây, chữ đọc được (#265) */
const shotOk = (s: unknown) => isObj(s) && isId((s as any).id) && typeof (s as any).t === 'number' && ((s as any).text === undefined || isStr((s as any).text)) && ((s as any).auto === undefined || (s as any).auto === true) && ((s as any).slide === undefined || isId((s as any).slide));
/** Ghi chú đủ các trường màn hình đọc thẳng (n.raw.trim(), n.transcript.length…), đúng dạng */
function noteOk(n: any): boolean {
  if (!isObj(n) || !isId(n.id)) return false;
  if (!isStr(n.title) || !isStr(n.raw) || !isStr(n.date)) return false;
  if (!Array.isArray(n.transcript) || !n.transcript.every(lineOk) || !strList(n.attendees)) return false;
  if (n.tags !== undefined && !strList(n.tags)) return false;
  if (!optId(n.folder) || !optId(n.template) || (isObj(n.folderSuggest) && !optId(n.folderSuggest.folderId))) return false;
  if (n.enhanced != null && !isObj(n.enhanced)) return false;
  if ((n.tr !== undefined && !noteTrOk(n.tr)) || (n.captions !== undefined && !captionsOk(n.captions)) || (n.terms !== undefined && !termsOk(n.terms))) return false;
  return !(n.shots != null && !(Array.isArray(n.shots) && n.shots.every(shotOk)));
}
/** Ghi chú trong thùng rác (#316): như ghi chú, thêm lúc xoá (ms) */
export const trashedOk = (n: any): boolean => noteOk(n) && Number.isFinite(n.deletedAt);
/** Mọi ghi chú đúng dạng, id không trùng, kể cả giữa danh sách chính và thùng rác. trash thiếu: file của bản trước #316 */
export function notesOk(notes: unknown, trash: unknown = []): boolean {
  if (!Array.isArray(notes) || !notes.every(noteOk) || !Array.isArray(trash) || !trash.every(trashedOk)) return false;
  return new Set([...notes, ...trash].map(n => n.id)).size === notes.length + trash.length;
}
/** Id chưa dùng, dựa trên id cũ (id dài nhất 64 ký tự) */
export function freeId(id: string, taken: (id: string) => boolean): string {
  let out = id; for (let i = 2; taken(out); i++) out = `${id.slice(0, 58)}-r${i}`;
  return out;
}
