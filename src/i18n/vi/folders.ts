import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "folders". Đủ key như ../en/folders.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'folders'> = {
  section: 'Thư mục',
  empty: 'Gom ghi chú theo dự án, khách hàng hay chủ đề.',
  newFolder: 'Thư mục mới',
  renameHint: 'Nhấp đúp để đổi tên',
  moreLabel: 'Tuỳ chọn thư mục {name}',
  menuLabel: 'Thư mục {name}',
  placeholder: 'Tên thư mục',
  renameLabel: 'Tên mới của thư mục',
  newLabel: 'Tên thư mục mới',
  delete: 'Xoá thư mục',
  noFolder: 'Không thư mục',
  renamed: 'Đã đổi tên thư mục thành “{name}”.',
  created: 'Đã tạo thư mục “{name}”.',
  createdMoved: 'Đã tạo thư mục “{name}” và chuyển ghi chú vào.',
  deleted: 'Đã xoá thư mục “{name}”.',
  deletedMoved: 'Đã xoá thư mục “{name}”. {count} ghi chú về không thư mục.',
};
export default vi;
