import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "notes". Đủ key như ../en/notes.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'notes'> = {
  title: 'Ghi chú',
  newNote: 'Ghi chú mới',
  tags: 'Nhãn',
  folders: 'Thư mục',
  all: 'Tất cả',
  folderHint: 'Tạo thư mục ở thanh bên để gom ghi chú.',
  searchLabel: 'Tìm ghi chú',
  searchPlaceholder: 'Tìm theo tiêu đề, nội dung, người tham dự…',
  // #74: mục của ghi chú khớp từ khoá tìm
  'hit.title': 'Tiêu đề',
  'hit.notes': 'Ghi chú',
  'hit.summary': 'Tóm tắt',
  'hit.tags': 'Nhãn',
  'hit.people': 'Người dự',
  'hit.transcript': 'Lời thoại',
  filters: 'Bộ lọc',
  'filter.raw': 'Chưa tóm tắt',
  'filter.enhanced': 'Đã tóm tắt',
  'filter.actions': 'Có việc mở',
  'filter.audio': 'Có ghi âm',
  'empty.searchTag': 'Không có ghi chú nào có nhãn “{tag}” khớp với “{query}”.',
  'empty.search': 'Không có ghi chú nào khớp với “{query}”.',
  'empty.tag': 'Không có ghi chú nào có nhãn “{tag}” trong bộ lọc hiện tại.',
  'empty.filter': 'Bộ lọc hiện tại không có ghi chú nào.',
  shown: 'Đang hiện {shown} trên {total} ghi chú',
  more: 'Xem thêm {count} ghi chú',
  'noMatch.title': 'Không tìm thấy ghi chú nào',
  'noMatch.hint': 'Thử từ khoá khác hoặc xoá bộ lọc.',
  clearFilters: 'Xoá bộ lọc',
  'empty.title': 'Chưa có ghi chú nào',
  'empty.body': 'Mỗi cuộc họp bạn ghi âm hoặc gõ ghi chú sẽ được lưu ở đây, nhóm theo ngày.',
  recordNow: 'Ghi âm ngay',
  otherActive: 'Đang ghi một cuộc họp khác',
};
export default vi;
