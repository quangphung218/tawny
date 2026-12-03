import { load } from '../data/store';
import type { AppState } from '../data/types';

/* Các đối tượng dùng chung, mọi module cùng tham chiếu một bản. Không gán lại biến, chỉ sửa thuộc tính. */
export const state: AppState = load();

/** Thay toàn bộ nội dung state (đặt lại dữ liệu demo) mà vẫn giữ nguyên đối tượng đang được tham chiếu. */
export function replaceState(next: AppState) {
  Object.keys(state).forEach(k => { delete state[k]; });
  Object.assign(state, next);
}

/* ---------- Trạng thái ghi âm (toàn cục, giữ khi chuyển màn) ---------- */
export const rec: Record<string, any> = { noteId: null, active: false, paused: false, seconds: 0, lineIdx: 0, timer: null, lineTimer: null };
/* notesTag: nhãn đang lọc ở màn Ghi chú, '' là không lọc (P9).
   enterInstant: lần đổi màn kế tiếp hiện danh sách đủ ngay, không chạy nhịp so le .stagger (bấm thư mục ở thanh bên từ màn khác, T115). router/index.ts đọc rồi xoá.
   notesPage: số dòng đang hiện ở màn Ghi chú ({ view, n }, #72); đổi thư mục, bộ lọc, nhãn hay từ khoá (view) thì về trang đầu. */
export const ui: Record<string, any> = { noteTab: 'mine', chatOpen: false, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '', notesPage: null, scroll: {}, editorPane: 'notes', tasksStatus: 'open', enterInstant: false };
