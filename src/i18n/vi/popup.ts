import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "popup". Đủ key như ../en/popup.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'popup'> = {
  'cal.title': 'Sắp họp: {title}',
  'cal.start': 'Bắt đầu lúc {time}',
  'cal.startLeft': 'Bắt đầu lúc {time} · còn {count} phút',
  'app.title': '{app} đang dùng micro',
  'app.sub': 'Có vẻ bạn đang vào họp',
  'app.mute': 'Không hỏi với {app}',
  'consent': 'Nhớ báo mọi người trước khi ghi.',
  'dismiss': 'Bỏ qua',
  'record': 'Ghi âm',
};
export default vi;
