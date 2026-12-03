import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "platform". Đủ key như ../en/platform.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'platform'> = {
  keySavedEnding: 'Đã lưu key kết thúc bằng {tail}',
  keySaved: 'Đã lưu key',
};
export default vi;
