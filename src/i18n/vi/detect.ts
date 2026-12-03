import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "detect". Đủ key như ../en/detect.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'detect'> = {
  'mic.unplugged': 'Micro đang dùng vừa được rút ra. Mình về micro mặc định của máy.',
  'mic.nextRecording': 'Đã nhận “{label}”. Micro này dùng từ lần ghi sau.',
  'mic.switched': 'Đã chuyển sang micro mới: “{label}”.',
  'mic.restored': 'Đã dùng lại “{label}”.',
  'sim.recording': 'Đang ghi rồi, mình không nhắc thêm.',
  'sim.off': 'Bật “App họp dùng micro” trong Cài đặt › Tự phát hiện trước đã.',
  'sim.muted': '{app} đang nằm trong danh sách không hỏi.',
  'endStop': 'Mình đã tự dừng ghi vì {app} đã tắt micro.',
  'announce.cal': 'Sắp họp: {title}, lúc {time}. Có nút Ghi âm ở góc màn hình.',
  'announce.app': '{app} đang dùng micro. Có nút Ghi âm ở góc màn hình.',
  'card.calTitle': 'Sắp họp: {title}',
  'card.calStart': 'Bắt đầu lúc {time}',
  'card.calStartLeft': 'Bắt đầu lúc {time} · còn {count} phút',
  'card.openNote': 'Mở ghi chú',
  'card.openNoteSr': '{title} để chuẩn bị',
  'card.appTitle': '{app} đang dùng micro',
  'card.appSub': 'Có vẻ bạn đang vào họp',
  'card.mute': 'Không hỏi với {app}',
  'card.dismiss': 'Bỏ qua',
  'card.record': 'Ghi âm',
  'card.simulated': 'Mô phỏng',
  'card.consent': 'Nhớ báo mọi người trước khi ghi.',
  'muted': 'Sẽ không hỏi khi {app} dùng micro.',
  'recOpening': 'Đang chuẩn bị ghi. Chờ một chút nhé.',
  'quickTitle': 'Họp {app} {time}',
};
export default vi;
