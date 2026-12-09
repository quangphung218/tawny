import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "platform". Đủ key như ../en/platform.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'platform'> = {
  keySavedEnding: 'Đã lưu key kết thúc bằng {tail}',
  keySaved: 'Đã lưu key',
  keysUnreadable: 'Tawny không đọc được API key đã lưu trước khi cập nhật ({providers}). Nhập lại key ở <a href="#/settings/ai">Model AI</a>.',
};
export default vi;
