import type { en } from './en.js';

/* Chữ tiếng Việt của tiến trình chính. Đủ key như ./en.ts (thiếu hay thừa key là lỗi TypeScript). */
export const vi: Record<keyof typeof en, string> = {
  'tray.untitled': 'Không có tiêu đề',
  'tray.recording': 'Đang ghi: {title}',
  'tray.paused': 'Tạm dừng: {title}',
  'tray.idle': 'Không ghi',
  'tray.start': 'Bắt đầu ghi',
  'tray.stop': 'Dừng ghi',
  'tray.open': 'Mở Tawny',
  'tray.quit': 'Thoát Tawny',

  'closeRec.stay': 'Ở lại',
  'closeRec.close': 'Vẫn đóng',
  'closeRec.message': 'Tawny đang ghi âm',
  'closeRec.detail': 'Đóng cửa sổ bây giờ thì việc ghi âm sẽ dừng.',

  'crash.reload': 'Tải lại',
  'crash.quit': 'Thoát',
  'crash.message': 'Tawny gặp lỗi và phải tải lại',
  'crash.detail': 'Trang của Tawny bị lỗi nhiều lần trong vài phút. Tải lại để dùng tiếp, hoặc thoát rồi mở lại app.',

  'hang.wait': 'Chờ thêm',
  'hang.reload': 'Tải lại',
  'hang.message': 'Tawny đang không phản hồi',
  'hang.detailRecording': 'Trang có thể đang xử lý việc nặng. Tải lại thì bản ghi đang dở sẽ dừng; phần đã lưu sẽ có ở hộp Khôi phục.',
  'hang.detail': 'Trang có thể đang xử lý việc nặng, ví dụ một bản ghi dài. Chờ thêm, hoặc tải lại trang.',

  'shortcut.invalid': 'Phím tắt không hợp lệ. Hãy dùng ít nhất một phím Ctrl/Cmd/Alt/Shift cùng một phím chính, ví dụ Ctrl+Alt+Shift+R.',
  'shortcut.taken': 'Không đăng ký được phím tắt {acc}. Có thể app khác đang dùng phím này, hãy thử tổ hợp khác.',
  'shortcut.keeping': 'Mình vẫn giữ phím {acc}.',
  'shortcut.off': 'Phím tắt đang tắt.',
  'shortcut.notAllowed': 'Không đổi được phím tắt từ trang này.',

  'detect.browserMeet': '{browser} (có thể là Google Meet)',
};
