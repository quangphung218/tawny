import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "person". Đủ key như ../en/person.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'person'> = {
  last: 'Họp gần nhất: {date}',
  tasks: 'Việc còn mở',
  'tasks.empty': 'Không có việc nào đang mở.',
  decisions: 'Quyết định',
  'decisions.empty': 'Chưa có quyết định nào.',
  meetings: 'Cuộc họp chung',
  'meetings.empty': 'Chưa có cuộc họp chung nào.',
  more: 'Xem thêm {count} dòng',
  shown: 'Đang hiện {count} dòng',
  'notFound.title': 'Không tìm thấy người này',
  'notFound.body': 'Không có cuộc họp nào có người mang tên này. Có thể tên đã được đổi.',
  open: 'Mở trang của {name}',
  group: 'Người',
  count: '{count} cuộc họp chung',
};
export default vi;
