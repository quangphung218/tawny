import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "core". Đủ key như ../en/core.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'core'> = {
  'select.openSuggestions': 'Mở danh sách gợi ý',
  'copy.done': 'Đã sao chép vào clipboard.',
  'copy.blocked': 'Trình duyệt chặn sao chép. Hãy chọn chữ và sao chép tay.',
  'download.failed': 'Chưa tải được “{name}”. Kiểm tra ổ đĩa còn chỗ trống.',
  'theme.nowDark': 'Đã chuyển sang giao diện tối.',
  'theme.nowLight': 'Đã chuyển sang giao diện sáng.',
};
export default vi;
