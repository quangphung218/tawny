import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "config". Đủ key như ../en/config.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'config'> = {
  'consent.default': 'Mình xin phép ghi âm cuộc họp này để ghi chú cho chính xác. Ai không đồng ý cứ báo nhé.',
  // Câu mặc định trước #281: chỉ để so với câu đã lưu (isDefaultConsent), không hiện
  'consent.legacy': 'Mình xin phép ghi âm cuộc họp này để ghi chú cho chính xác. File chỉ lưu trên máy mình. Ai không đồng ý cứ báo nhé.',
  'stt.browserName': 'Trình duyệt',
  'stt.browserDesc': 'Chrome, Edge. Chạy thật, miễn phí',
  'stt.deepgramDesc': 'Tách người nói',
  localDesc: 'Không cần mạng',
  'llm.oaiLocalDesc': 'Hoặc llama.cpp, Jan. API tương thích OpenAI',
  'llm.cliDesc': 'CLI đã đăng nhập, không cần API key',
  'shortcut.noMainKey': 'Cần thêm một phím chính (chữ, số hoặc F1–F24) ngoài các phím bổ trợ.',
  'shortcut.invalidCombo': 'Tổ hợp này chưa dùng được. Hãy chọn một chữ, số hoặc phím F1–F24 kèm phím bổ trợ.',
  'shortcut.dupModifier': 'Tổ hợp phím bị lặp phím bổ trợ.',
  'shortcut.needMainModifier': 'Cần giữ Ctrl, Alt hoặc ⌘ cùng với phím chính (chỉ Shift thì dễ trùng khi gõ chữ).',
  'shortcut.badKey': 'Phím này chưa dùng được làm phím tắt. Hãy chọn chữ, số hoặc F1–F24.',
};
export default vi;
