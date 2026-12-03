import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "tags". Đủ key như ../en/tags.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'tags'> = {
  add: 'Thêm nhãn',
  removeLabel: 'Bỏ nhãn {name}',
  placeholder: 'Tên nhãn',
  inputLabel: 'Tên nhãn mới',
  suggestions: 'Gợi ý nhãn',
  added: 'Đã thêm nhãn “{name}”.',
  removed: 'Đã bỏ nhãn “{name}”.',
};
export default vi;
