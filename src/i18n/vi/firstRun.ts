import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "firstRun". Đủ key như ../en/firstRun.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'firstRun'> = {
  firstSummary: 'Bản tóm tắt đầu tiên đã xong. Việc cần làm của mọi cuộc họp gom ở mục Việc cần làm.',
  'sample.label': 'Dữ liệu mẫu',
  'sample.text': 'Đang xem {count} ghi chú mẫu. Ghi chú bạn tự tạo sẽ không bị xoá.',
  'sample.clear': 'Xoá dữ liệu mẫu',
  'model.label': 'Model chép lời',
  'model.text': 'Tạo lời thoại cần một model chép lời. Tải model nên dùng (~{size} MB) một lần.',
  'model.getting': 'Đang tải model chép lời… {pct}%',
  'model.partVi': 'phần nghe tiếng Việt',
  'model.partEn': 'phần nghe tiếng Anh',
  'model.partAuto': 'phần nghe',
  'model.get': 'Tải về',
  'model.resume': 'Tải tiếp',
};
export default vi;
