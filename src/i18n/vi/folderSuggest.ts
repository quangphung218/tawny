import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "folderSuggest". Đủ key như ../en/folderSuggest.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'folderSuggest'> = {
  newFolder: 'Thư mục mới “{name}”',
  by: 'Gợi ý bởi {by}',
  label: 'AI gợi ý:',
  accept: 'Nhận',
  dismiss: 'Bỏ',
  dismissLabel: 'Bỏ gợi ý thư mục {name}',
  createdMoved: 'Đã tạo thư mục “{name}” và chuyển ghi chú vào.',
  moved: 'Đã chuyển vào thư mục “{name}”.',
  announce: 'AI gợi ý thư mục {name}',
};
export default vi;
