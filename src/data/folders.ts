import { state } from '../core/state';
import { uid } from './query';
import { repickOnMove } from '../docs/templates';
import type { Folder, FolderSuggest, Note } from './types';
import { t } from '../i18n';

/* ---------- Thư mục do người dùng tự quản ----------
   Lưu ở state.folders (cùng localStorage với ghi chú), id ổn định, thứ tự trong mảng là thứ tự tạo.
   Ghi chú trỏ tới thư mục bằng note.folder (id); rỗng là không thư mục. Các hàm ở đây chỉ sửa state, nơi gọi tự save(). */

/** Màu chấm cho thư mục mới: bốn màu của prototype rồi tới các màu nhạt khác đã có trong app (thẻ, avatar). */
export const FOLDER_COLORS = ['#DCCBEE', '#F9D3BE', '#CFE0F6', '#F6CFE0', '#FAEDC8', '#D6F0E3', '#E9EFF9', '#FAE3D4'];
export const FOLDER_NAME_MAX = 30;

export function folders(): Folder[] { return state.folders || (state.folders = []); }
export function folderCount(id: string) { return state.notes.filter(n => n.folder === id).length; }

/** Lỗi của tên thư mục (rỗng hoặc trùng, không phân biệt hoa thường), rỗng là hợp lệ. exceptId: thư mục đang đổi tên. */
export function folderNameError(name: string, exceptId = ''): string {
  const v = name.trim();
  if (!v) return t('data.folder.nameEmpty');
  const key = v.toLocaleLowerCase('vi');
  const dup = folders().find(f => f.id !== exceptId && f.name.toLocaleLowerCase('vi') === key);
  return dup ? t('data.folder.nameTaken', { folder: dup.name }) : '';
}

/* Màu ít dùng nhất, giữ thứ tự bảng khi bằng nhau: thư mục liền nhau khác màu, tới thư mục thứ 9 mới lặp */
function nextColor() {
  const used = folders().map(f => f.color);
  return FOLDER_COLORS.map(c => ({ c, n: used.filter(u => u === c).length })).sort((a, b) => a.n - b.n)[0].c;
}
export function createFolder(name: string): Folder {
  const f = { id: uid('f'), name: name.trim(), color: nextColor() };
  folders().push(f);
  return f;
}
export function renameFolder(f: Folder, name: string) { f.name = name.trim(); }

export interface RemovedFolder { index: number; folder: Folder; noteIds: string[]; tplIds?: string[] }
/** Xoá thư mục: ghi chú bên trong KHÔNG bị xoá, chỉ về không thư mục. Trả về dữ liệu để hoàn tác bằng undeleteFolder(). */
export function deleteFolder(id: string): RemovedFolder | null {
  const list = folders(); const index = list.findIndex(f => f.id === id); if (index < 0) return null;
  const [folder] = list.splice(index, 1);
  const noteIds = state.notes.filter(n => n.folder === id).map(n => n.id);
  state.notes.forEach(n => { if (n.folder === id) n.folder = ''; });
  // Mẫu tự áp dụng cho thư mục này (#159) không còn thư mục để khớp
  const tplIds = state.templates.filter(tp => tp.folder === id).map(tp => tp.id);
  state.templates.forEach(tp => { if (tp.folder === id) delete tp.folder; });
  return { index, folder, noteIds, tplIds };
}
/** Đưa thư mục đã xoá về chỗ cũ và gắn lại những ghi chú vẫn chưa thuộc thư mục nào. */
export function undeleteFolder(r: RemovedFolder) {
  const list = folders();
  if (!list.some(f => f.id === r.folder.id)) list.splice(Math.min(r.index, list.length), 0, r.folder);
  const ids = new Set(r.noteIds);
  state.notes.forEach(n => { if (ids.has(n.id) && !n.folder) n.folder = r.folder.id; });
  const tpls = new Set(r.tplIds || []);
  state.templates.forEach(tp => { if (tpls.has(tp.id) && !tp.folder) tp.folder = r.folder.id; });
}
/** Chuyển ghi chú vào thư mục (id) hoặc ra khỏi thư mục (rỗng). Id không tồn tại coi như không thư mục. */
export function moveNote(n: Note, folderId: string) {
  n.folder = folderId && folders().some(f => f.id === folderId) ? folderId : '';
  // Ghi chú còn trống, mẫu do mặc định chọn: mẫu gắn với thư mục này áp vào (#159)
  repickOnMove(n);
}

/* ---------- Gợi ý thư mục sau khi tóm tắt (note.folderSuggest) ---------- */
const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase('vi') === b.trim().toLocaleLowerCase('vi');

/** Chuỗi thư mục model trả về → thư mục đã có (khớp tên, không phân biệt hoa thường), tên thư mục mới hợp lệ,
    hoặc null (không phải chuỗi, rỗng, dài quá FOLDER_NAME_MAX): khi đó coi như không có gợi ý. */
export function resolveFolderSuggest(raw: unknown, list: Folder[]): Pick<FolderSuggest, 'folderId' | 'name'> | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (!name) return null;
  const hit = list.find(f => sameName(f.name, name));
  if (hit) return { folderId: hit.id, name: hit.name };
  return name.length <= FOLDER_NAME_MAX && !folderNameError(name) ? { name } : null;
}

export interface AcceptedSuggest { created: Folder | null; prevFolder: string; suggest: FolderSuggest }
/** Nhận gợi ý: tạo thư mục khi cần (đã có thư mục trùng tên thì dùng luôn), chuyển ghi chú vào, xoá gợi ý.
    Trả về dữ liệu để hoàn tác bằng undoAcceptFolderSuggest(); null khi không có gợi ý dùng được. */
export function acceptFolderSuggest(n: Note): AcceptedSuggest | null {
  const suggest = n.folderSuggest;
  if (!suggest) return null;
  let target = suggest.folderId ? folders().find(f => f.id === suggest.folderId) : undefined;
  if (!target) target = folders().find(f => sameName(f.name, suggest.name || ''));
  let created: Folder | null = null;
  if (!target) {
    if (folderNameError(suggest.name || '') || suggest.name.trim().length > FOLDER_NAME_MAX) return null;
    target = created = createFolder(suggest.name);
  }
  const prevFolder = n.folder;
  moveNote(n, target.id);
  delete n.folderSuggest;
  return { created, prevFolder, suggest };
}
/** Hoàn tác nhận gợi ý: ghi chú về thư mục cũ, gợi ý hiện lại; thư mục vừa tạo bị bỏ nếu chưa ghi chú nào khác dùng. */
export function undoAcceptFolderSuggest(n: Note, r: AcceptedSuggest) {
  moveNote(n, r.prevFolder);
  n.folderSuggest = r.suggest;
  if (r.created && !folderCount(r.created.id)) {
    const list = folders(); const i = list.findIndex(f => f.id === r.created!.id);
    if (i >= 0) list.splice(i, 1);
  }
}
