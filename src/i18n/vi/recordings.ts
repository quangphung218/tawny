import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "recordings". Đủ key như ../en/recordings.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'recordings'> = {
  title: 'Ghi âm',
  subtitleDesktop: 'Lưu trên máy này. Tải về những file quan trọng.',
  subtitleWeb: 'Lưu trong trình duyệt trên máy này. Tải về những file quan trọng.',
  upload: 'Tải file lên',
  newRec: 'Ghi âm mới',
  policy: 'File tự xoá sau {count} ngày. <a href="#/settings#privacy">Đổi trong Cài đặt</a>',
  segments: '{count} đoạn lời thoại',
  uploaded: 'tải lên',
  recovered: 'khôi phục',
  listen: 'Nghe {title}',
  retranscribe: 'Tạo lại lời thoại',
  transcribe: 'Tạo lời thoại',
  download: 'Tải file',
  delete: 'Xoá file',
  srRecording: 'ghi âm: {title}',
  'empty.title': 'Chưa có file ghi âm nào',
  'empty.body': 'Ghi âm mới, hoặc tải lên file .mp3, .m4a, .wav, .webm, .ogg, .mp4, .mov, hay file lời thoại .vtt, .srt, .txt.',
  missingDesktop: 'Không tìm thấy file trên máy này.',
  missingWeb: 'Không tìm thấy file trong trình duyệt này.',
};
export default vi;
