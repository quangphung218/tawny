import { load } from '../data/store';
import type { AppState } from '../data/types';

/* Các đối tượng dùng chung, mọi module cùng tham chiếu một bản. Không gán lại biến, chỉ sửa thuộc tính. */
export const state: AppState = load();
if (!state.settings.theme) state.settings.theme = 'system';

/** Thay toàn bộ nội dung state (đặt lại dữ liệu demo) mà vẫn giữ nguyên đối tượng đang được tham chiếu. */
export function replaceState(next: AppState) {
  Object.keys(state).forEach(k => { delete state[k]; });
  Object.assign(state, next);
}

/* ---------- Trạng thái ghi âm (toàn cục, giữ khi chuyển màn) ---------- */
export const rec: Record<string, any> = { noteId: null, active: false, paused: false, seconds: 0, lineIdx: 0, timer: null, lineTimer: null };
export const ui: Record<string, any> = { noteTab: 'mine', chatOpen: false, searchQuery: '', notesFilter: 'all', notesFolder: 'all', scroll: {}, editorPane: 'notes', tasksStatus: 'open' };
