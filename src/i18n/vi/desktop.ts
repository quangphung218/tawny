import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "desktop". Đủ key như ../en/desktop.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'desktop'> = {
  'crash.reloaded': 'Tawny vừa bị lỗi nên đã tự tải lại.',
  'crash.recovering': 'Tawny vừa bị lỗi nên đã tự tải lại. Bản ghi đang dở đã dừng, phần đã ghi được giữ lại để khôi phục.',
  'crash.lost': 'Tawny vừa bị lỗi nên đã tự tải lại. Bản ghi đang dở đã dừng trước khi kịp lưu phần nào.',
  finishOnboarding: 'Hoàn tất phần làm quen trước khi ghi nhé.',
  quickNote: 'Ghi nhanh {time}',
  preparingRec: 'Đang chuẩn bị ghi. Chờ một chút nhé.',
  shortcutFailed: 'Chưa đổi được phím tắt. Phím cũ vẫn dùng được.',
  'menu.closeDialogFirst': 'Hãy đóng hộp thoại đang mở trước.',
  'menu.openNoteFirst': 'Hãy mở một ghi chú trước.',
  'notify.transcript': 'Đã có lời thoại',
  'notify.summary': 'Đã có bản tóm tắt',
  'notify.transcriptFail': 'Chưa tạo được lời thoại',
  'notify.summaryFail': 'Chưa tạo được bản tóm tắt',
  'notify.unsaved': 'Chưa lưu được. Hãy giải phóng ổ đĩa',
  'notify.untitled': 'Ghi chú không có tiêu đề',
};
export default vi;
