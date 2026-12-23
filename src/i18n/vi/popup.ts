import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "popup". Đủ key như ../en/popup.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'popup'> = {
  'ask.title': 'Ghi lại cuộc họp này?',
  'record': 'Ghi lại',
  'dismiss': 'Bỏ qua',
  'always': 'Luôn ghi',
  'alwaysApp': 'Luôn ghi với {app}',
  'live.listening': 'Đang nghe…',
  'live.both': 'Bạn và người khác',
  'live.writing': 'Đang chép…',
  'live.onlyYou': 'Chỉ giọng bạn',
  'live.lines': 'Lời thoại',
  'mark': 'Đánh dấu khoảnh khắc',
  'stop': 'Dừng ghi',
  'hide': 'Ẩn trong cuộc họp này',
  'expand': 'Mở rộng',
  'collapse': 'Thu gọn',
  'end.title': 'Cuộc họp đã kết thúc?',
  'end.sub': 'Tawny vẫn đang ghi.',
  'end.keep': 'Ghi tiếp',
  'after.busy': 'Đang viết biên bản',
  'after.notes': 'Biên bản đã sẵn sàng',
  'after.openNotes': 'Mở biên bản',
  'after.later': 'Để sau',
  'after.transcript': 'Lời thoại đã sẵn sàng',
  'after.openNote': 'Mở ghi chú',
  'after.failed': 'Chưa viết được biên bản',
  'after.savedAll': 'Bản ghi và lời thoại đã lưu.',
  'after.savedAudio': 'Bản ghi đã lưu.',
  'after.retry': 'Thử lại',
};
export default vi;
