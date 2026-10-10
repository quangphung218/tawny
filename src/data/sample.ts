import { dayOffsetISO, todayISO } from '../core/clock';
import type { Folder, Note, Person, Template } from './types';

export const PEOPLE: Record<string, Person> = {
  me:     { name: 'Tuấn Anh',   short: 'TA', color: '#F3C14B', role: 'Product Manager' },
  minh:   { name: 'Văn Minh',   short: 'VM', color: '#E9EFF9', role: 'Tech Lead' },
  thu:    { name: 'Minh Thu',   short: 'MT', color: '#F8E6EF', role: 'Designer' },
  quan:   { name: 'Anh Quân',   short: 'AQ', color: '#EFE8F5', role: 'Backend' },
  hung:   { name: 'Việt Hùng',  short: 'VH', color: '#FAE3D4', role: 'Sales Lead' },
  ha:     { name: 'Thu Hà',     short: 'TH', color: '#FAEDC8', role: 'QA' },
  lananh: { name: 'Lan Anh',    short: 'LA', color: '#ECE5F2', role: 'Ứng viên Frontend' },
  binh:   { name: 'Chị Bình',   short: 'CB', color: '#E9EFF9', role: 'Công ty Bình Minh' },
  vinatech:{ name: 'Anh Dũng',  short: 'AD', color: '#FAE3D4', role: 'VinaTech' },
};

/* Bốn thư mục của dữ liệu mẫu (prototype). Dữ liệu thật dùng thư mục người dùng tự tạo (state.folders, data/folders.ts);
   fresh() chép danh sách này vào state.folders, migration v4 chỉ tạo lại thư mục nào có ghi chú cũ đang dùng. */
export const SAMPLE_FOLDERS: Folder[] = [
  { id: 'san-pham', name: 'Sản phẩm', color: '#DCCBEE' },
  { id: 'tuyen-dung', name: 'Tuyển dụng', color: '#F9D3BE' },
  { id: 'khach-hang', name: 'Khách hàng', color: '#CFE0F6' },
  { id: 'ca-nhan', name: 'Cá nhân', color: '#F6CFE0' },
];

export const TEMPLATES: Template[] = [
  { id: 'standup', name: 'Standup hằng ngày', desc: 'Nhanh gọn cho họp đầu ngày', sections: ['Hôm qua đã làm', 'Hôm nay sẽ làm', 'Vướng mắc'], builtin: true },
  { id: 'one-on-one', name: 'Họp 1:1', desc: 'Theo dõi và hỗ trợ từng thành viên', sections: ['Tình hình chung', 'Khó khăn', 'Mục tiêu tuần tới', 'Phản hồi hai chiều'], builtin: true },
  { id: 'interview', name: 'Phỏng vấn', desc: 'Đánh giá ứng viên có cấu trúc', sections: ['Kinh nghiệm nổi bật', 'Kỹ năng chuyên môn', 'Văn hoá và thái độ', 'Câu hỏi của ứng viên', 'Đánh giá chung'], builtin: true },
  { id: 'sales', name: 'Gọi bán hàng', desc: 'Nắm nhu cầu và bước tiếp theo', sections: ['Bối cảnh khách hàng', 'Nhu cầu và nỗi đau', 'Phản đối', 'Ngân sách và thời gian', 'Bước tiếp theo'], builtin: true },
  { id: 'brainstorm', name: 'Brainstorm', desc: 'Gom ý tưởng rồi chọn lọc', sections: ['Vấn đề cần giải', 'Ý tưởng', 'Ý tưởng được chọn', 'Việc cần làm'], builtin: true },
  { id: 'general', name: 'Tổng quát', desc: 'Dùng cho mọi loại cuộc họp', sections: ['Nội dung chính', 'Quyết định', 'Việc cần làm'], builtin: true },
];

// Id của ghi chú mẫu không đổi theo ngày, nên lấy một lần từ makeNotes().
// Đặt ở đây thay vì screens/first-run để detect dùng được mà không tạo import vòng qua processing.
let sampleIds: Set<string> | null = null;
export function isSampleNote(id: string) { if (!sampleIds) sampleIds = new Set(makeNotes().map(n => n.id)); return sampleIds.has(id); }

/* Ngày mẫu tính theo hôm nay, giữ khoảng cách ngày của prototype (gốc lấy hôm nay = 2026-10-02). */
export function makeNotes(): Note[] {
  const today = todayISO();
  return [
    {
      id: 'n-standup-0210', title: 'Standup nhóm sản phẩm', date: today, start: '09:00', end: '09:15', calendar: true,
      attendees: ['me', 'minh', 'thu', 'quan'], folder: 'san-pham', tags: ['standup'], template: 'standup', duration: 14,
      raw: 'Hôm qua đã làm\n- Minh: xong API xuất file\n- Thu: mock màn chia sẻ\n- Quân: fix lỗi đồng bộ lịch\n\nHôm nay sẽ làm\n- Review PR xuất file\n- Chốt flow chia sẻ với Thu\n\nVướng mắc\n- Máy test của Hà bị lỗi mic',
      transcript: [
        ['minh', 'Hôm qua mình đã xong phần API xuất file Markdown, hôm nay sẽ gửi PR để mọi người review.'],
        ['thu', 'Mình đã mock xong màn chia sẻ ghi chú, có hai phương án, chiều nay muốn chốt với Tuấn Anh.'],
        ['quan', 'Lỗi đồng bộ lịch Google đã fix, đang chạy thử trên máy của Hà.'],
        ['me', 'Ok, vậy chiều nay 15h mình với Thu chốt flow chia sẻ nhé. Vấn đề mic máy test của Hà thì Quân hỗ trợ giúp.'],
        ['quan', 'Được, mình sẽ xem ngay sau standup.'],
      ],
      enhanced: {
        summary: 'Standup 14 phút với bốn người. Nhóm đã hoàn thành API xuất file Markdown và sửa lỗi đồng bộ lịch Google. Việc còn lại trong ngày là review PR và chốt flow chia sẻ ghi chú với Thu vào 15h.',
        points: ['API xuất file Markdown đã xong, chờ review PR', 'Màn chia sẻ ghi chú có hai phương án mock', 'Lỗi đồng bộ lịch Google đã được xử lý, đang test trên máy Hà'],
        decisions: ['Chốt flow chia sẻ ghi chú lúc 15h hôm nay giữa Tuấn Anh và Thu'],
        actions: [
          { text: 'Review PR xuất file Markdown', owner: 'me', done: false },
          { text: 'Hỗ trợ Hà sửa lỗi mic trên máy test', owner: 'quan', done: true },
          { text: 'Chuẩn bị hai phương án màn chia sẻ để chốt lúc 15h', owner: 'thu', done: false },
        ],
        questions: ['Có cần hỗ trợ xuất PDF ngay trong sprint này không?'],
      },
    },
    {
      id: 'n-1on1-minh', title: '1:1 với Minh', date: today, start: '10:30', end: '11:00', calendar: true,
      attendees: ['me', 'minh'], folder: 'san-pham', tags: ['1:1'], template: 'one-on-one', duration: 27,
      raw: 'Tình hình chung\n- Minh thấy workload ổn, hơi nhiều họp\n\nKhó khăn\n- Muốn có thêm 1 backend cho tính năng transcript\n\nMục tiêu tuần tới\n- Hoàn thành pipeline transcript tiếng Việt\n\nPhản hồi hai chiều\n- Minh góp ý: nên gộp standup với sync thiết kế',
      transcript: [
        ['me', 'Dạo này Minh thấy khối lượng công việc thế nào?'],
        ['minh', 'Ổn, nhưng tuần này hơi nhiều cuộc họp, mình mất khoảng hai tiếng mỗi ngày.'],
        ['me', 'Mình sẽ xem lại lịch. Pipeline transcript tiếng Việt thì sao?'],
        ['minh', 'Cần thêm một bạn backend nữa mới kịp tuần sau. Hiện Quân đang bận phần đồng bộ lịch.'],
        ['me', 'Ok, mình sẽ hỏi Hùng xem có thể mượn người bên sales-eng không.'],
        ['minh', 'À, mình nghĩ nên gộp standup với buổi sync thiết kế để đỡ họp.'],
      ],
      enhanced: null,
    },
    {
      id: 'n-interview-lananh', title: 'Phỏng vấn Frontend – Lan Anh', date: today, start: '14:00', end: '15:00', calendar: true,
      attendees: ['me', 'thu', 'lananh'], folder: 'tuyen-dung', tags: ['phỏng vấn'], template: 'interview', duration: 0,
      raw: '', transcript: [], enhanced: null,
      script: [
        ['me', 'Chào Lan Anh, cảm ơn bạn đã dành thời gian. Bạn giới thiệu ngắn về bản thân nhé.'],
        ['lananh', 'Em chào anh chị. Em có ba năm làm frontend, chủ yếu React và TypeScript, gần nhất làm ở một công ty fintech.'],
        ['thu', 'Dự án nào bạn tự hào nhất?'],
        ['lananh', 'Em từng dẫn dắt việc chuyển dashboard từ class component sang hooks, giảm 40% thời gian tải trang.'],
        ['me', 'Bạn xử lý thế nào khi designer đưa thiết kế khó implement?'],
        ['lananh', 'Em thường ngồi lại với designer để tìm phương án gần nhất, kèm bản demo nhanh để cả hai cùng thấy.'],
        ['thu', 'Bạn có quen với hệ thống design token không?'],
        ['lananh', 'Có ạ, bên em dùng Style Dictionary để sinh token cho web và mobile.'],
        ['me', 'Bạn có câu hỏi gì cho bọn mình không?'],
        ['lananh', 'Em muốn biết lộ trình sản phẩm sáu tháng tới và cách nhóm review code ạ.'],
      ],
    },
    {
      id: 'n-sales-binhminh', title: 'Gọi bán hàng – Công ty Bình Minh', date: today, start: '16:00', end: '16:45', calendar: true,
      attendees: ['me', 'hung', 'binh'], folder: 'khach-hang', tags: ['sales'], template: 'sales', duration: 0,
      raw: '', transcript: [], enhanced: null,
      script: [
        ['hung', 'Chào chị Bình, hôm nay bọn em muốn nghe thêm về cách đội chị đang ghi chú cuộc họp.'],
        ['binh', 'Hiện bên chị có 40 người, họp khách hàng mỗi ngày nhưng ghi chú rải rác trong Zalo và Excel.'],
        ['me', 'Khó khăn lớn nhất của chị là gì ạ?'],
        ['binh', 'Việc cần làm sau họp hay bị rơi rớt, và nhân viên mới không biết lịch sử khách hàng.'],
        ['hung', 'Bên em có thể chia sẻ ghi chú theo nhóm và tự động gom việc cần làm.'],
        ['binh', 'Chị cần triển khai trước cuối tháng 11, ngân sách khoảng 60 triệu một năm.'],
        ['me', 'Bọn em sẽ gửi bản demo cho nhóm chị dùng thử một tuần nhé.'],
      ],
    },
    {
      id: 'n-retro', title: 'Sprint retro 18', date: dayOffsetISO(-3), start: '15:00', end: '16:00', calendar: true,
      attendees: ['me', 'minh', 'thu', 'quan', 'ha'], folder: 'san-pham', tags: ['retro'], template: 'general', duration: 55,
      raw: 'Nội dung chính\n- Sprint 18 hoàn thành 9/11 story\n- Lỗi mic trên Windows phát hiện muộn\n\nQuyết định\n- Thêm bước test âm thanh vào checklist release\n\nViệc cần làm\n- Hà viết checklist test âm thanh',
      transcript: [['minh', 'Sprint này mình xong 9 trên 11 story.'], ['ha', 'Lỗi mic trên Windows phát hiện hơi muộn, nên có bước test riêng.'], ['me', 'Đồng ý, mình thêm vào checklist release nhé.']],
      enhanced: {
        summary: 'Sprint 18 hoàn thành 9 trên 11 story. Nhóm thống nhất bổ sung bước kiểm tra âm thanh vào checklist release sau sự cố mic trên Windows.',
        points: ['9/11 story hoàn thành, 2 story chuyển sang sprint 19', 'Lỗi mic Windows phát hiện muộn do thiếu bước test'],
        decisions: ['Thêm bước test âm thanh vào checklist release'],
        actions: [{ text: 'Viết checklist test âm thanh cho Windows và macOS', owner: 'ha', done: true }, { text: 'Chuyển 2 story còn lại sang sprint 19', owner: 'minh', done: true }],
        questions: [],
      },
    },
    {
      id: 'n-kickoff', title: 'Kickoff dự án Sao Mai', date: dayOffsetISO(-6), start: '10:00', end: '11:30', calendar: true,
      attendees: ['me', 'minh', 'thu', 'hung'], folder: 'san-pham', tags: ['kickoff'], template: 'general', duration: 82,
      raw: 'Nội dung chính\n- Mục tiêu: bản dùng thử cho 3 khách hàng đầu tiên trước 15/11\n- Phạm vi: ghi âm, transcript, tóm tắt cuộc họp, chia sẻ\n\nQuyết định\n- Ưu tiên macOS trước, Windows sau\n\nViệc cần làm\n- Thu: wireframe toàn bộ luồng\n- Minh: kiến trúc pipeline âm thanh',
      transcript: [['me', 'Mục tiêu của Sao Mai là có bản dùng thử cho ba khách hàng đầu tiên trước 15 tháng 11.'], ['hung', 'Ba khách hàng đó mình đã có danh sách, Bình Minh là một.'], ['minh', 'Mình đề xuất làm macOS trước vì pipeline âm thanh ổn định hơn.']],
      enhanced: {
        summary: 'Buổi kickoff xác định mục tiêu dự án Sao Mai: bản dùng thử cho ba khách hàng đầu tiên trước 15/11, phạm vi gồm ghi âm, transcript, tóm tắt cuộc họp và chia sẻ. Nhóm ưu tiên macOS trước.',
        points: ['Mốc 15/11 cho bản dùng thử', 'Phạm vi 4 tính năng cốt lõi', 'Hùng đã có danh sách ba khách hàng'],
        decisions: ['Ưu tiên macOS trước, Windows sau'],
        actions: [{ text: 'Wireframe toàn bộ luồng chính', owner: 'thu', done: true }, { text: 'Thiết kế kiến trúc pipeline âm thanh', owner: 'minh', done: true }, { text: 'Xác nhận lịch demo với ba khách hàng', owner: 'hung', done: false }],
        questions: ['Có cần hỗ trợ tiếng Anh ngay trong bản dùng thử không?'],
      },
    },
    {
      id: 'n-vinatech', title: 'Họp với khách hàng VinaTech', date: dayOffsetISO(-8), start: '14:00', end: '14:40', calendar: true,
      attendees: ['me', 'hung', 'vinatech'], folder: 'khach-hang', tags: ['sales', 'demo'], template: 'sales', duration: 38,
      raw: 'Bối cảnh khách hàng\n- 120 nhân sự, nhiều họp với đối tác nước ngoài\n\nNhu cầu và nỗi đau\n- Cần transcript song ngữ Việt Anh\n\nBước tiếp theo\n- Gửi báo giá gói nhóm',
      transcript: [['vinatech', 'Bên mình họp với đối tác Nhật và Mỹ nhiều nên cần transcript song ngữ.'], ['hung', 'Hiện tại bọn em hỗ trợ tiếng Việt và tiếng Anh, có thể chuyển đổi tự động.']],
      enhanced: {
        summary: 'VinaTech có 120 nhân sự và họp nhiều với đối tác nước ngoài, nhu cầu chính là transcript song ngữ Việt Anh. Bước tiếp theo là gửi báo giá gói nhóm.',
        points: ['Khách cần transcript song ngữ', 'Quy mô 120 nhân sự'],
        decisions: [],
        actions: [{ text: 'Gửi báo giá gói nhóm cho VinaTech', owner: 'hung', done: false }],
        questions: ['Có cần hỗ trợ tiếng Nhật trong năm nay không?'],
      },
    },
    {
      id: 'n-brainstorm', title: 'Brainstorm tính năng hỏi đáp', date: dayOffsetISO(-10), start: '16:00', end: '17:00', calendar: false,
      attendees: ['me', 'thu', 'minh'], folder: 'san-pham', tags: ['ý tưởng'], template: 'brainstorm', duration: 48,
      raw: 'Vấn đề cần giải\n- Người dùng khó tìm lại thông tin trong ghi chú dài\n\nÝ tưởng\n- Hỏi đáp tự nhiên với cuộc họp\n- Gợi ý câu hỏi sẵn\n- Tìm kiếm theo người nói\n\nÝ tưởng được chọn\n- Hỏi đáp kèm gợi ý sẵn',
      transcript: [['thu', 'Mình thấy người dùng hay hỏi: ai nhận việc gì, deadline khi nào.'], ['minh', 'Vậy mình làm gợi ý sẵn cho mấy câu đó.']],
      enhanced: null,
    },
    {
      id: 'n-canhan', title: 'Ghi chú ý tưởng cuối tuần', date: dayOffsetISO(-5), start: '', end: '', calendar: false,
      attendees: ['me'], folder: 'ca-nhan', tags: ['ý tưởng'], template: 'general', duration: 0,
      raw: '- Linh vật bát granola cho app\n- Màu xanh lá làm màu chính\n- Thử font tròn cho tiêu đề',
      transcript: [], enhanced: null,
    },
  ];
}
