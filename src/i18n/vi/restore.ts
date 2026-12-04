import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "restore". Đủ key như ../en/restore.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'restore'> = {
  busyRec: 'Đang ghi âm. Dừng ghi rồi khôi phục.',
  busyProc: 'Tawny đang xử lý một ghi chú. Đợi xử lý xong rồi khôi phục.',
  readFailed: 'Không đọc được file này. Dữ liệu hiện có giữ nguyên.',
  title: 'Khôi phục bản sao lưu?',
  text: 'Bản sao lưu có {backup} ghi chú. {count} ghi chú, thư mục, mẫu và cài đặt hiện có sẽ bị thay bằng bản này.</p><p>File ghi âm không nằm trong bản sao lưu: ghi chú nào có file trên máy này thì vẫn nghe được.',
  ok: 'Khôi phục',
  failed: 'Không khôi phục được bản sao lưu này. Dữ liệu hiện có giữ nguyên.',
  done: 'Đã khôi phục {count} ghi chú.',
  notSaved: 'Đã khôi phục nhưng chưa lưu được vì bộ nhớ ghi chú đã đầy. Xoá bớt file ghi âm rồi khôi phục lại.',
  mediaFailed: 'Một số ảnh hay clip trong bản sao lưu không lưu được vào máy này.',
};
export default vi;
