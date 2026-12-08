import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "exporter". Đủ key như ../en/exporter.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'exporter'> = {
  attendees: 'Người dự:',
  folder: 'Thư mục:',
  tags: 'Nhãn:',
  overview: 'Tổng quan',
  points: 'Điểm chính',
  decisions: 'Quyết định',
  tasks: 'Việc cần làm',
  questions: 'Câu hỏi còn mở',
  notSummarized: 'Chưa tóm tắt.',
  myNotes: 'Ghi chú của tôi',
  transcript: 'Lời thoại',
  'file.summarySuffix': 'tom-tat',
  'file.all': 'tawny-tat-ca',
  'md.generated': 'Tawny tự cập nhật file này từ app. Sửa ở đây sẽ bị ghi đè; hãy sửa ghi chú trong Tawny.',
  'md.on': 'Đang lưu bản Markdown của mọi ghi chú vào {dir}.',
  'md.off': 'Đã dừng lưu bản Markdown. File đã có trong thư mục giữ nguyên.',
  'md.missing': 'Không thấy thư mục Markdown. Hãy chọn lại ở Cài đặt › Dữ liệu.',
  'md.notPicked': 'Hãy chọn lại thư mục Markdown ở Cài đặt › Dữ liệu.',
  'md.failed': 'Không ghi được một số bản Markdown. Hãy kiểm tra quyền ghi của thư mục.',
  'md.appData': 'Hãy chọn thư mục nằm ngoài thư mục dữ liệu của Tawny.',
  'md.trashTitle': 'Chuyển bản Markdown vào .trash?',
  'md.trashText': '{count} ghi chú không còn trong Tawny, có thể do vừa khôi phục bản sao lưu cũ. Chuyển bản Markdown của chúng vào thư mục .trash trong thư mục Markdown?',
  'md.trashOk': 'Chuyển vào .trash',
};
export default vi;
