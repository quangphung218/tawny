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
};
export default vi;
