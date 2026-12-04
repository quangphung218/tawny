import type { Template } from '../../data/types';

/* Mẫu tài liệu có sẵn bản tiếng Việt cho "Viết tài liệu" (src/docs/templates.ts). Để riêng với mẫu ghi chú trong
   state.templates để lưới Mẫu ghi chú không đổi. Id giống ../en/doc-templates.ts. */
export const viDocTemplates: Template[] = [
  { id: 'doc-minutes', name: 'Biên bản họp', desc: 'Ghi lại nội dung đã bàn và đã chốt', builtin: true,
    sections: ['Mục đích', 'Thành phần', 'Nội dung trao đổi', 'Quyết định', 'Việc cần làm', 'Cuộc họp tiếp theo'],
    guide: { 'Mục đích': 'Một hai câu về lý do tổ chức cuộc họp.', 'Thành phần': 'Danh sách người tham dự, mỗi dòng một người.', 'Nội dung trao đổi': 'Mỗi chủ đề một gạch đầu dòng: đã bàn gì, ai nói.', 'Quyết định': 'Mỗi quyết định một gạch đầu dòng: chốt gì, ai chốt, vì sao.', 'Việc cần làm': 'Mỗi việc một dòng "- [ ] việc (người làm, hạn)".', 'Cuộc họp tiếp theo': 'Ngày, giờ và chủ đề cuộc họp sau nếu có nhắc.' },
    style: 'Trung lập, thì quá khứ, ngôi thứ ba. Câu ngắn. Không nêu ý kiến riêng.' },
  { id: 'doc-prd', name: 'Spec/PRD ngắn', desc: 'Vấn đề, mục tiêu và phạm vi của một tính năng', builtin: true,
    sections: ['Vấn đề', 'Mục tiêu', 'Ngoài phạm vi', 'Người dùng và tình huống', 'Yêu cầu', 'Câu hỏi còn mở'],
    guide: { 'Vấn đề': 'Hiện đang sai ở đâu, ai bị ảnh hưởng, 2–4 câu.', 'Mục tiêu': 'Kết quả đo được, mỗi mục một gạch đầu dòng.', 'Ngoài phạm vi': 'Những gì không làm, mỗi mục một gạch đầu dòng.', 'Người dùng và tình huống': 'Ai dùng, dùng để làm gì, mỗi tình huống một gạch đầu dòng.', 'Yêu cầu': 'Danh sách đánh số, mỗi yêu cầu kiểm được.', 'Câu hỏi còn mở': 'Câu hỏi chưa trả lời, kèm người cần trả lời.' },
    style: 'Chính xác, cụ thể, thì hiện tại. Dùng con số thay cho tính từ.' },
  { id: 'doc-adr', name: 'Decision record (ADR)', desc: 'Một quyết định, bối cảnh và hệ quả', builtin: true,
    sections: ['Bối cảnh', 'Các phương án', 'Quyết định', 'Hệ quả', 'Trạng thái'],
    guide: { 'Bối cảnh': 'Các ràng buộc và lý do dẫn tới quyết định.', 'Các phương án': 'Mỗi phương án một gạch đầu dòng, kèm ưu và nhược chính.', 'Quyết định': 'Phương án được chọn và lý do chính, mở đầu bằng "Chúng ta sẽ".', 'Hệ quả': 'Điều gì dễ hơn, điều gì khó hơn.', 'Trạng thái': 'Đề xuất, đã chấp nhận, bị bác hay bị thay thế, theo đúng lời trong cuộc họp.' },
    style: 'Đúng sự việc, câu chủ động. Mỗi mục dưới 120 từ.' },
  { id: 'doc-weekly', name: 'Báo cáo tuần', desc: 'Tiến độ, rủi ro và kế hoạch tuần sau', builtin: true,
    sections: ['Điểm nổi bật', 'Tiến độ', 'Rủi ro và vướng mắc', 'Kế hoạch tuần sau'],
    guide: { 'Điểm nổi bật': 'Hai ba kết quả quan trọng nhất trong tuần.', 'Tiến độ': 'Mỗi mảng việc một gạch đầu dòng kèm trạng thái.', 'Rủi ro và vướng mắc': 'Mỗi rủi ro một gạch đầu dòng: ảnh hưởng và ai đang xử lý.', 'Kế hoạch tuần sau': 'Mỗi việc một gạch đầu dòng kèm người làm.' },
    style: 'Gọn, dễ lướt. Thì quá khứ cho tiến độ, tương lai cho kế hoạch.' },
  { id: 'doc-interview', name: 'Phỏng vấn', desc: 'Đánh giá ứng viên có cấu trúc', builtin: true,
    sections: ['Kinh nghiệm', 'Kỹ năng chuyên môn', 'Phối hợp và thái độ', 'Câu hỏi của ứng viên', 'Đề xuất'],
    guide: { 'Kinh nghiệm': 'Kinh nghiệm liên quan ứng viên đã kể.', 'Kỹ năng chuyên môn': 'Dẫn chứng ủng hộ và phản bác cho từng kỹ năng đã hỏi.', 'Phối hợp và thái độ': 'Hành vi quan sát được, kèm ví dụ trong cuộc trò chuyện.', 'Câu hỏi của ứng viên': 'Các câu ứng viên đã hỏi.', 'Đề xuất': 'Nhận / không nhận / chưa chắc theo lời người phỏng vấn, kèm lý do. Không tự quyết.' },
    style: 'Dựa trên dẫn chứng, công bằng. Trích lời ứng viên khi cần.' },
];
