import type { AreaShape } from '../types';

/* Prompt tiếng Việt gửi model, vùng "prompts": chọn theo ngôn ngữ cuộc họp (src/ai/prompts.ts meetingLang).
   `default` giữ đúng DEFAULT_PROMPT cũ để nhận ra prompt mặc định đã lưu trong dữ liệu người dùng cũ. */
const vi: AreaShape<'prompts'> = {
  default: 'Bạn là trợ lý ghi chú cuộc họp. Dựa trên ghi chú tay và lời thoại, viết bằng tiếng Việt: tổng quan 3 câu, các điểm chính, quyết định, việc cần làm kèm hạn chót, câu hỏi còn mở. Ngắn gọn, không bịa thông tin.',
  outputLang: 'Viết toàn bộ bằng tiếng Việt.',
  timeRule: 'Mỗi mục trong diem_chinh, quyet_dinh, cau_hoi và trường viec bắt đầu bằng mốc thời gian [mm:ss] của dòng lời thoại tương ứng, ví dụ "[12:40] Chốt dùng phương án hai". Không rõ mốc thì bỏ phần [mm:ss].',
  jsonOnly: 'Chỉ trả lời bằng một đối tượng JSON hợp lệ theo đúng cấu trúc sau, không thêm chữ nào khác:',
  schema: '{"tong_quan":"3 câu","diem_chinh":["..."],"quyet_dinh":["..."],"viec_can_lam":[{"viec":"...","nguoi":"tên hoặc rỗng","han":"hạn hoặc rỗng"}],"cau_hoi":["..."],"thu_muc":"tên thư mục hoặc rỗng"}',
  rewriteJson: 'Viết lại CHỈ bằng JSON hợp lệ theo cấu trúc {schema}',
  context: 'Cuộc họp: {title}\nNgày: {date}\nNgười dự: {people}\n\nGhi chú tay:\n{raw}',
  transcript: 'Lời thoại:\n{body}',
  empty: '(trống)',
  none: '(chưa có)',
  cut: '[… lược bớt phần giữa vì quá dài …]',
  chunkSystem: 'Tóm tắt phần lời thoại cuộc họp dưới đây bằng tiếng Việt, dạng gạch đầu dòng: ý chính, quyết định, việc cần làm (ai làm, hạn nếu có), câu hỏi còn mở. Mỗi gạch đầu dòng giữ mốc thời gian [mm:ss] của dòng lời thoại tương ứng. Không bịa thông tin.',
  chunkUser: 'Lời thoại phần {i}/{n}:\n{text}',
  mergeSystem: 'Gộp các bản tóm tắt phần lời thoại cuộc họp dưới đây thành một bản gạch đầu dòng bằng tiếng Việt: ý chính, quyết định, việc cần làm (ai làm, hạn nếu có), câu hỏi còn mở. Giữ mốc thời gian [mm:ss] của từng gạch đầu dòng. Không bịa thông tin.',
  partSummaries: 'Tóm tắt từng phần của lời thoại:\n{parts}',
  partHeader: '--- Phần {i} ---',
  due: '{task} (hạn: {due})',
  chatSystem: 'Bạn trả lời câu hỏi về một cuộc họp, bằng tiếng Việt, ngắn gọn. Chỉ dựa trên nội dung dưới đây; nếu không có thông tin thì nói rõ là cuộc họp không nhắc tới.',
  currentSummary: 'Bản tóm tắt hiện có:\n{summary}',
  folderRuleSome: 'Trường thu_muc: các thư mục hiện có là {names}. Ghi đúng tên một thư mục có sẵn nếu cuộc họp hợp với thư mục đó, nếu không cái nào hợp thì ghi tên một thư mục mới ngắn gọn (tối đa {max} ký tự) cho cuộc họp, không chắc thì để chuỗi rỗng.',
  folderRuleNone: 'Trường thu_muc: chưa có thư mục nào. Ghi tên một thư mục mới ngắn gọn (tối đa {max} ký tự) cho cuộc họp, không chắc thì để chuỗi rỗng.',
  docSystem: 'Bạn viết một mục của tài liệu từ một cuộc họp. Chỉ dùng thông tin có trong cuộc họp dưới đây: ghi chú tay, lời thoại và bản tóm tắt. Không bịa tên người, con số, ngày tháng hay quyết định. Nếu cuộc họp không có thông tin cho mục này, trả lời đúng một chữ NONE và không gì khác.',
  docStyle: 'Văn phong của tài liệu: {style}',
  docVocab: 'Viết đúng chính tả các từ sau: {vocab}',
  docSection: 'Tài liệu: {doc}\nCác mục theo thứ tự: {all}\n\nChỉ viết mục "{section}". Hướng dẫn cho mục này: {guide}\nTrả lời bằng nội dung của mục dạng Markdown (danh sách, bảng hay ô đánh dấu nếu hợp), không kèm tiêu đề mục, không thêm chữ nào khác.',
  docNoGuide: 'Viết đúng điều tên mục yêu cầu.',
};
export default vi;
