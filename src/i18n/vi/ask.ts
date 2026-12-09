import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "ask": hỏi nhiều cuộc họp ở Trang chủ, thư mục, nhãn (#64). Đủ key như ../en/ask.ts. */
const vi: AreaShape<'ask'> = {
  title: 'Hỏi nhiều cuộc họp',
  screenTitle: 'Hỏi Tawny',
  'noNotes.title': 'Chưa có ghi chú nào để hỏi',
  'noNotes.body': 'Ghi âm hoặc nhập một cuộc họp trước. Sau đó hỏi đã chốt gì, ai làm việc gì, việc nào còn mở.',
  scopeAll: 'Tìm trong {count} cuộc họp của bạn',
  scopeView: '{name} · {count} cuộc họp',
  placeholder: 'Ví dụ: tuần này đã chốt gì về ngày ra mắt?',
  label: 'Câu hỏi về các cuộc họp',
  send: 'Hỏi',
  typing: 'Đang trả lời',
  clear: 'Xoá các câu hỏi',
  suggestLabel: 'Câu hỏi gợi ý',
  suggest1: 'Tuần này mình bỏ lỡ gì?',
  suggest2: 'Đã chốt những quyết định nào?',
  suggest3: 'Việc nào còn chưa xong?',
  searched: 'Đã tìm {count}/{total} cuộc họp: các cuộc họp còn lại không vừa ngữ cảnh của model.',
  sources: 'Cuộc họp đã dùng:',
  deleted: '(đã xoá)',
  /** Từ phổ biến bỏ qua khi tìm cuộc họp (src/ai/ask.ts), cách nhau bằng dấu cách; không hiện ra giao diện */
  stopwords: 'là và của cho với về gì nào ai khi đâu sao thế có không đã đang sẽ được bị này kia đó những các một trong ngoài tôi mình bạn anh chị em họ thì mà nhé nhỉ ạ à ra vào lên xuống rồi',
  busy: 'Đang trả lời câu trước. Câu này vẫn giữ trong ô: gửi lại khi có câu trả lời.',
  noReply: '(model không trả lời)',
};
export default vi;
