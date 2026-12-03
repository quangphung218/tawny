import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "shell". Đủ key như ../en/shell.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'shell'> = {
  docTitle: '{app} — Ghi chú cuộc họp bằng AI',
  'top.openMenu': 'Mở menu',
  'top.home': 'Về trang chủ',
  'top.search': 'Tìm nhanh',
  'top.newNote': 'Ghi chú mới',
  'nav.main': 'Điều hướng chính',
  'nav.quick': 'Điều hướng nhanh',
};
export default vi;
