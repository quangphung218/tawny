import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "updates". Đủ key như ../en/updates.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'updates'> = {
  nav: 'Cập nhật',
  title: 'Cập nhật',
  autoLabel: 'Tự kiểm tra bản mới',
  autoHint: 'Kiểm GitHub Releases 30 giây sau khi mở app, rồi mỗi 6 giờ. Không gửi gì khác.',
  checkNow: 'Kiểm tra ngay',
  version: 'Phiên bản {version}',
  'status.disabled': 'Bản này không tự cập nhật được',
  'status.checking': 'Đang kiểm tra bản mới…',
  'status.none': 'Đang dùng bản mới nhất',
  'status.available': 'Đã có phiên bản {version}',
  'status.downloading': 'Đang tải phiên bản {version}…',
  'status.ready': 'Phiên bản {version} đã sẵn sàng để cài',
  'status.error': 'Chưa kiểm tra được bản mới. Thử lại sau nhé.',
  restart: 'Khởi động lại để cập nhật',
  download: 'Tải về',
  recordingBlocked: 'Dừng ghi âm trước, rồi khởi động lại để cập nhật.',
  'notifyHint.darwin': 'Mở trang phát hành, tải file DMG rồi kéo Tawny vào Applications.',
  'notifyHint.linux': 'Mở trang phát hành rồi cài gói .deb mới.',
  readyToast: 'Phiên bản {version} đã sẵn sàng. Khởi động lại Tawny để cập nhật.',
};
export default vi;
