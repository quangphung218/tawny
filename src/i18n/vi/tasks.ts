import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "tasks". Đủ key như ../en/tasks.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'tasks'> = {
  title: 'Việc cần làm',
  eyebrow: '{count} việc đang mở',
  subtitle: 'Gom từ mọi cuộc họp đã tóm tắt.',
  summarizePending: 'Tóm tắt {count} cuộc họp còn dở',
  status: 'Trạng thái',
  'status.open': 'Đang mở',
  'status.done': 'Đã xong',
  'status.all': 'Tất cả',
  remove: 'Xoá việc: {text}',
  'empty.openTitle': 'Không còn việc nào đang mở',
  'empty.openBody': 'Mọi việc trong bộ lọc này đã xong.',
  'empty.doneTitle': 'Chưa có việc nào xong',
  'empty.doneBody': 'Đánh dấu một việc là xong để thấy ở đây.',
  'empty.allTitle': 'Chưa có việc cần làm',
  'empty.allBody': 'Tóm tắt một cuộc họp để gom việc vào đây.',
  shown: 'Đang hiện {shown} trên {total} việc',
  more: 'Xem thêm {count} việc',
  showAll: 'Xem tất cả việc',
  openNotes: 'Mở ghi chú',
  recordNow: 'Ghi âm ngay',
  otherActive: 'Đang ghi một cuộc họp khác',
  'none.body': 'Mỗi lần tóm tắt một cuộc họp, Tawny rút ra việc cần làm và gom về đây để bạn tick khi xong.',
};
export default vi;
