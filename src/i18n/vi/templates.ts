import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "templates". Đủ key như ../en/templates.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'templates'> = {
  count: '{count} mẫu',
  title: 'Mẫu ghi chú',
  lead: 'Bộ mục có sẵn để gõ nhanh khi họp.',
  create: 'Tạo mẫu',
  gridLabel: 'Mẫu ghi chú. Mũi tên để đi giữa các mẫu, Enter để sửa, Delete để xoá',
  default: 'Mặc định',
  setDefault: 'Đặt mặc định',
  srName: ' mẫu {name}',
  'form.titleNew': 'Tạo mẫu mới',
  'form.titleEdit': 'Sửa mẫu',
  'form.name': 'Tên mẫu',
  'form.namePlaceholder': 'Ví dụ: Họp khách hàng',
  'form.nameHint': 'Tối đa 40 ký tự.',
  'form.nameError': 'Bạn chưa đặt tên mẫu.',
  'form.desc': 'Mô tả ngắn',
  'form.descPlaceholder': 'Dùng khi nào?',
  'form.sections': 'Các mục',
  'form.sectionsPlaceholder': 'Mỗi dòng là một mục, ví dụ:&#10;Bối cảnh&#10;Quyết định&#10;Việc cần làm',
  'form.sectionsHint': 'Mỗi dòng một mục.',
  'form.sectionsError': 'Cần ít nhất một mục, ví dụ “Nội dung chính”.',
  'form.create': 'Tạo mẫu',
  'form.save': 'Lưu thay đổi',
};
export default vi;
