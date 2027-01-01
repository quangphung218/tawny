import { load, useStoredPeople } from '../data/store';
import { setLocale } from '../i18n';
import type { AppState } from '../data/types';

/* Các đối tượng dùng chung, mọi module cùng tham chiếu một bản. Không gán lại biến, chỉ sửa thuộc tính. */
export const state: AppState = load();

/** Thay toàn bộ nội dung state (đặt lại dữ liệu demo, khôi phục bản sao lưu) mà vẫn giữ nguyên đối tượng đang được tham chiếu.
    Ngôn ngữ giao diện và tên người mẫu đặt lại theo state mới như load() lúc mở app. */
export function replaceState(next: AppState) {
  Object.keys(state).forEach(k => { delete state[k]; });
  Object.assign(state, next);
  setLocale(state.settings?.uiLang);
  useStoredPeople(state);
}

/* ---------- Trạng thái ghi âm (toàn cục, giữ khi chuyển màn) ---------- */
export const rec: Record<string, any> = { noteId: null, active: false, paused: false, seconds: 0, lineIdx: 0, timer: null, lineTimer: null };
/** Đã có một lần bắt đầu ghi đang trên đường (QA-004): recStart đang chạy, router đã hẹn recStart (rec.opening),
    hoặc địa chỉ còn ?rec=1 chưa được router xử lý. Nút Ghi âm ngay, menubar, phím tắt, thẻ phát hiện kiểm trước khi tạo ghi chú mới. */
export function recOpening(): boolean { return !!rec.starting || !!rec.opening || /[?&]rec=1(&|$)/.test(location.hash); }
/* notesTag: nhãn đang lọc ở màn Ghi chú, '' là không lọc (P9).
   enterInstant: lần đổi màn kế tiếp hiện danh sách đủ ngay, không chạy nhịp so le .stagger (bấm thư mục ở thanh bên từ màn khác, T115). router/index.ts đọc rồi xoá.
   notesPage: số dòng đang hiện ở màn Ghi chú ({ view, n }, #72); đổi thư mục, bộ lọc, nhãn hay từ khoá (view) thì về trang đầu.
   chatDraft: câu hỏi đang gõ dở ở Hỏi đáp, theo id ghi chú; gửi thì xoá.
   tasksPage: số việc đang hiện ở màn Việc cần làm ({ view: tasksStatus, n }, #138). */
/** Ghi chú chờ mở hộp Xem lại (recStop: người dùng đang gõ hay đang mở hộp khác) */
export const reviewWait = new Set<string>();
/** Hộp Xem lại của ghi chú này đang mở hay sắp mở: lựa chọn ở đó quyết định bước sau, nên chưa chép lời, chưa dịch */
export const inReview = (id: string): boolean => ui.reviewing?.id === id || reviewWait.has(id);
export const ui: Record<string, any> = { noteTab: 'mine', chatOpen: false, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '', notesPage: null, tasksPage: null, scroll: {}, editorPane: 'notes', tasksStatus: 'open', enterInstant: false };
