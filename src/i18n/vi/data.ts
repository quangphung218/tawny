import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "data". Đủ key như ../en/data.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'data'> = {
  'backup.fileName': 'tawny-sao-luu-{date}.json',
  'backup.bad': 'File này không phải bản sao lưu của Tawny, hoặc đã hỏng. Dữ liệu hiện có giữ nguyên.',
  'backup.newer': 'Bản sao lưu này làm từ bản Tawny mới hơn. Cập nhật Tawny rồi khôi phục lại.',
  'folder.nameEmpty': 'Nhập tên thư mục.',
  'folder.nameTaken': 'Đã có thư mục “{folder}”. Chọn tên khác.',
  'tag.empty': 'Nhập tên nhãn.',
  'tag.exists': 'Ghi chú đã có nhãn “{tag}”.',
  'date.today': 'Hôm nay',
  'date.yesterday': 'Hôm qua',
  'date.thisWeek': 'Tuần này',
  'date.thisMonth': 'Tháng này',
  'date.earlier': 'Trước đó',
  'greet.morning': 'Chào buổi sáng',
  'greet.noon': 'Chào buổi trưa',
  'greet.afternoon': 'Chào buổi chiều',
  'greet.evening': 'Chào buổi tối',
  'lastTime.heading': 'Từ lần trước',
  'save.full': 'Chưa lưu được thay đổi vì bộ nhớ ghi chú đã đầy. Sao lưu ở Cài đặt › Dữ liệu rồi xoá bớt ghi chú hoặc lời thoại cũ.',
  'save.corruptBackup': 'Dữ liệu ghi chú bị hỏng nên chưa mở được. Mình đã giữ bản cũ ở khoá {key} và mở dữ liệu mới.',
  'save.templatesRestored': 'Đã thêm lại các mẫu ghi chú bị thiếu. Ghi chú của bạn vẫn giữ nguyên.',
  'save.diskFail': 'Chưa ghi được thay đổi xuống đĩa. Kiểm tra máy còn chỗ trống; Tawny sẽ thử lại.',
  'save.legacy': 'Ghi chú do bản Tawny cũ lưu đã được giữ ở khoá {key}. Ghi chú hiện tại vẫn giữ nguyên.',
  'save.filesBlocked': 'Tawny chưa đọc được ghi chú trên đĩa. Mình tạm không lưu để không ghi đè gì. Thoát rồi mở lại Tawny; vẫn lỗi thì khôi phục bản sao lưu.',
  'save.blocked': 'Dữ liệu ghi chú bị hỏng và bộ nhớ đầy nên chưa sao lưu được. Mình tạm không lưu thay đổi để giữ bản cũ.',
};
export default vi;
