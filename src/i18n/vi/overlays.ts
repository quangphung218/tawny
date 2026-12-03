import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "overlays". Đủ key như ../en/overlays.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'overlays'> = {
  confirm: 'Xác nhận',
  'palette.groupNotes': 'Ghi chú',
  'palette.groupTasks': 'Việc cần làm',
  'palette.groupCommands': 'Lệnh',
  'palette.people': '{count} người',
  'palette.stopRec': 'Dừng ghi âm',
  'palette.recNow': 'Ghi âm ngay',
  'palette.newNote': 'Tạo ghi chú mới',
  'palette.tasks': 'Mở Việc cần làm',
  'palette.home': 'Về Trang chủ',
  'palette.notes': 'Danh sách ghi chú',
  'palette.recordings': 'Mở Ghi âm',
  'palette.ai': 'Cấu hình Model AI',
  'palette.templates': 'Quản lý mẫu ghi chú',
  'palette.light': 'Chuyển sang giao diện sáng',
  'palette.dark': 'Chuyển sang giao diện tối',
  'palette.settings': 'Mở Cài đặt',
  'palette.detectSim': 'Chạy thử phát hiện cuộc họp (Zoom, mô phỏng)',
  'palette.shortcuts': 'Xem phím tắt',
  'palette.empty': 'Không tìm thấy kết quả cho “{q}”. Thử tên cuộc họp, tên người hoặc một lệnh như “tạo”.',
  'palette.dialog': 'Tìm nhanh',
  'palette.inputLabel': 'Tìm ghi chú, việc hoặc lệnh',
  'palette.placeholder': 'Tìm ghi chú, việc cần làm, lệnh…',
  'palette.results': 'Kết quả',
  'palette.select': 'chọn',
  'palette.open': 'mở',
  'palette.close': 'đóng',
};
export default vi;
