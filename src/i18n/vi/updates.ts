import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "updates". Đủ key như ../en/updates.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'updates'> = {
  nav: 'Cập nhật',
  title: 'Cập nhật',
  autoLabel: 'Tự kiểm tra bản mới',
  checkNow: 'Kiểm tra ngay',
  version: 'Phiên bản {version}',
  'status.disabled': 'Bản này không tự cập nhật được',
  'status.checking': 'Đang kiểm tra bản mới…',
  'status.none': 'Đang dùng bản mới nhất',
  'status.available': 'Đã có phiên bản {version}',
  'status.downloading': 'Đang tải phiên bản {version}…',
  'status.downloadingPct': 'Đang tải phiên bản {version}… {percent}%',
  'status.verifying': 'Đang kiểm tra phiên bản {version}…',
  'status.ready': 'Phiên bản {version} đã sẵn sàng để cài',
  'status.error': 'Chưa kiểm tra được bản mới. Thử lại sau nhé.',
  'error.network': 'Chưa tải được phiên bản {version}. Kiểm tra kết nối mạng rồi thử lại.',
  'error.verify': 'Phiên bản {version} không qua được bước kiểm tra nên chưa được cài.',
  'error.disk': 'Máy không đủ dung lượng trống để tải phiên bản {version}.',
  'error.install': 'Chưa cài được phiên bản {version}. Tawny giữ nguyên phiên bản đang dùng.',
  'error.signature': 'Phiên bản {version} không có chữ ký cập nhật hợp lệ của Tawny nên chưa được cài. Tải bản này từ trang phát hành.',
  restart: 'Khởi động lại để cập nhật',
  retry: 'Thử lại',
  download: 'Trang phát hành',
  unsavedBlocked: 'Có ghi chú chưa lưu được. Giải phóng dung lượng ổ đĩa, chờ Tawny lưu xong, rồi khởi động lại để cập nhật.',
  recordingBlocked: 'Dừng ghi âm trước, rồi khởi động lại để cập nhật.',
  'notifyHint.darwin': 'Bản này không tự cập nhật được. Mở trang phát hành, tải file DMG rồi kéo Tawny vào Applications.',
  'readyHint.darwin': 'Sau khi cập nhật, macOS có thể hỏi lại một số quyền.',
  'notifyHint.linux': 'Mở trang phát hành rồi cài gói .deb mới.',
  readyToast: 'Phiên bản {version} đã sẵn sàng. Khởi động lại Tawny để cập nhật.',
};
export default vi;
