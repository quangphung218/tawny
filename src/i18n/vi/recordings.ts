import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "recordings". Đủ key như ../en/recordings.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'recordings'> = {
  upload: 'Tải file lên',
  newRec: 'Ghi âm mới',
  policy: 'File đã chép lời tự xoá sau {count} ngày. <a href="#/settings#privacy">Đổi trong Cài đặt</a>',
  delete: 'Xoá ghi âm',
  'empty.title': 'Chưa có file ghi âm nào',
  'empty.body': 'Ghi âm mới, hoặc tải lên file .mp3, .m4a, .wav, .webm, .ogg, .mp4, .mov, hay file lời thoại .vtt, .srt, .txt.',
};
export default vi;
