import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "reminders" (#156). Đủ key như ../en/reminders.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'reminders'> = {
  title: 'Gửi việc của tôi sang Lời nhắc',
  hintOff: 'Xem việc và hạn trên iPhone, Apple Watch',
  hintIdle: 'Đang kiểm tra quyền Lời nhắc…',
  hintAsking: 'Đang xin quyền Lời nhắc… Chọn Cho phép trong hộp của macOS.',
  hintOk: 'Đã kết nối · việc mới tự sang Lời nhắc. Việc có từ trước thì gửi từng việc ở màn Việc cần làm.',
  hintPrompt: 'Tawny cần quyền dùng Lời nhắc. Tắt rồi bật lại để cho phép.',
  hintNoList: 'Danh sách đã chọn không còn. Hãy chọn danh sách khác.',
  hintDenied: 'macOS đang chặn quyền Lời nhắc',
  hintMissing: 'Bản Tawny này chưa dùng được Lời nhắc. Hãy cài bản mới nhất.',
  hintError: 'Chưa đọc được Lời nhắc. Mình sẽ thử lại sau ít phút.',
  deniedHelp: 'Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Lời nhắc, bật Tawny rồi quay lại app.',
  listTitle: 'Danh sách lời nhắc',
  listHint: 'Lời nhắc mới vào danh sách này',
  listGone: 'Không thấy danh sách',
  from: 'Từ cuộc họp “{title}” trong Tawny',
  linked: 'Có trong Lời nhắc',
  send: 'Gửi sang Lời nhắc',
  sendTask: 'Gửi sang Lời nhắc: {text}',
  removeToo: 'Xoá cả {count} lời nhắc trong app Lời nhắc',
  removeTask: 'Xoá việc này?',
  removeTaskOk: 'Xoá việc',
  removeFailed: 'Chưa xoá được lời nhắc. Hãy xoá trong app Lời nhắc.',
  stale: '{count} lời nhắc thuộc bản tóm tắt cũ',
  staleTitle: 'Xoá {count} lời nhắc?',
  staleText: 'Việc của các lời nhắc này không còn trong bản tóm tắt đang dùng. Lời nhắc khác giữ nguyên.',
  staleOk: 'Xoá khỏi Lời nhắc',
};
export default vi;
