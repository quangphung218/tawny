import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "popup". Đủ key như ../en/popup.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'popup'> = {
  'card.calendar': 'Theo lịch lúc {time}',
  'card.people': '{count} người',
  'card.joining': 'Có vẻ bạn đang vào họp',
  'always': 'Luôn ghi với {app}',
  'dismiss': 'Bỏ qua',
  'record': 'Ghi lại',
  'stop': 'Dừng ghi',
  'bar.onlyYou': 'Chỉ giọng bạn',
  'bar.collapse': 'Thu gọn',
  'bar.expand': 'Mở rộng',
  'notice.body': 'Ghi lại cuộc họp này?',
  'end.title': 'Cuộc họp đã kết thúc?',
  'end.sub': '{app} đã tắt micro.',
  'end.keep': 'Ghi tiếp',
};
export default vi;
