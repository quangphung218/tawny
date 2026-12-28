import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "onboarding". Đủ key như ../en/onboarding.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'onboarding'> = {
  hello: 'Chào bạn, mình là Tawny',
  lead: 'Họp xong là có ghi chú, việc cần làm và lời thoại.',
  'fact.mic': '<strong>Micro chỉ bật khi bạn bấm Ghi âm.</strong> Luôn có chấm đỏ và đồng hồ khi đang ghi.',
  'fact.tell': '<strong>Báo người dự họp trước khi ghi.</strong> Tawny có sẵn câu thông báo để bạn dán vào chat.',
  readPolicy: 'Đọc chính sách đầy đủ',
  policyLabel: 'Chính sách quyền riêng tư',
  nameLabel: 'Tên của bạn',
  optional: '(không bắt buộc)',
  namePlaceholder: 'Ví dụ: Tuấn Anh',
  'lang.label': 'Bạn thường họp bằng tiếng gì?',
  'lang.vi': 'Tiếng Việt',
  'lang.en': 'Tiếng Anh',
  'lang.ja': 'Tiếng Nhật',
  'lang.auto': 'Nhiều thứ tiếng',
  statusLabel: 'Đã tìm thấy',
  'stt.title': 'Lời thoại',
  'stt.ready': '{name}, sẵn sàng.', // {name} = sttLabel() (#215, #222)
  'stt.browser': 'Dùng nhận dạng giọng nói của trình duyệt.',
  'stt.needModel': 'Cần model chép lời (~{size} MB), tải một lần.',
  'stt.getting': 'Đang tải {part}… {pct}%',
  'llm.title': 'Tóm tắt',
  'llm.using': 'Dùng {model}. Đổi sau ở Cài đặt › Model AI.',
  'llm.checking': 'Đang tìm Ollama và LM Studio…',
  'llm.found': 'Tìm thấy {name}. Chọn model khi tóm tắt lần đầu hoặc ở Cài đặt › Model AI.',
  'llm.none': 'Chưa thấy Ollama. Vẫn tóm tắt nhanh được; đổi sau ở Cài đặt › Model AI.',
  'llm.web': 'Tóm tắt nhanh không cần AI. Chọn model sau ở Cài đặt › Model AI.',
  consent: 'Bấm Bắt đầu là đồng ý với chính sách quyền riêng tư.',
  start: 'Bắt đầu dùng Tawny',
  regionLabel: 'Thiết lập lần đầu',
};
export default vi;
