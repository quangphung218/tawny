import { state } from '../core/state';
import { uid } from './query';
import type { Folder, Note } from './types';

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
  if (!v) return 'Nhập tên thư mục.';
  const key = v.toLocaleLowerCase('vi');
  const dup = folders().find(f => f.id !== exceptId && f.name.toLocaleLowerCase('vi') === key);
  return dup ? `Đã có thư mục “${dup.name}”. Chọn tên khác.` : '';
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

export interface RemovedFolder { index: number; folder: Folder; noteIds: string[] }
/** Xoá thư mục: ghi chú bên trong KHÔNG bị xoá, chỉ về không thư mục. Trả về dữ liệu để hoàn tác bằng undeleteFolder(). */
export function deleteFolder(id: string): RemovedFolder | null {
  const list = folders(); const index = list.findIndex(f => f.id === id); if (index < 0) return null;
  const [folder] = list.splice(index, 1);
  const noteIds = state.notes.filter(n => n.folder === id).map(n => n.id);
  state.notes.forEach(n => { if (n.folder === id) n.folder = ''; });
  return { index, folder, noteIds };
}
/** Đưa thư mục đã xoá về chỗ cũ và gắn lại những ghi chú vẫn chưa thuộc thư mục nào. */
export function undeleteFolder(r: RemovedFolder) {
  const list = folders();
  if (!list.some(f => f.id === r.folder.id)) list.splice(Math.min(r.index, list.length), 0, r.folder);
  const ids = new Set(r.noteIds);
  state.notes.forEach(n => { if (ids.has(n.id) && !n.folder) n.folder = r.folder.id; });
}
/** Chuyển ghi chú vào thư mục (id) hoặc ra khỏi thư mục (rỗng). Id không tồn tại coi như không thư mục. */
export function moveNote(n: Note, folderId: string) { n.folder = folderId && folders().some(f => f.id === folderId) ? folderId : ''; }
