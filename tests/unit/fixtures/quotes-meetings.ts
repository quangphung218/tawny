/* Bộ dữ liệu thử cố định của luật tìm câu gốc (#394). Nội dung bịa. Mỗi quyết định ghi các dòng được coi là đúng (chỉ số trong lines);
   [] là trong lời thoại không có câu nào nói điều đó, chỉ "Chưa tìm thấy" mới đúng. Giờ của AI là mm:ss in của dòng đúng đầu tiên.
   Hai cuộc họp đầu dùng để chọn ngưỡng; ba cuộc họp sau (held) chỉ để đo, không chỉnh ngưỡng theo chúng. */
type Line = [who: string, text: string, from?: number, to?: number];
export interface Case { text: string; right: number[] }
export interface Meeting { name: string; held: boolean; lines: Line[]; cases: Case[] }

/** Xếp giờ: mỗi dòng dài theo số chữ, mốc lẻ như whisper */
function timed(rows: [string, string][], start = 1.3): Line[] {
  let t = start; return rows.map(([who, text]) => { const len = Math.max(0.8, text.split(' ').length * 0.42); const l: Line = [who, text, Math.round(t * 10) / 10, Math.round((t + len) * 10) / 10]; t += len + 0.7; return l; });
}

const booking: Meeting = { name: 'Đặt bàn, tiếng Việt lẫn tiếng Anh', held: false, lines: timed([
  ['me', 'Chào mọi người, hôm nay mình xem ba phần, màn đặt bàn, ngày ra mắt và quảng cáo.'], ['spk3', 'Em chia sẻ màn hình nhé.'], ['spk2', 'Sure, go ahead.'],
  ['spk3', 'Phương án một là lịch cả tháng, khách chọn ngày nào cũng được.'], ['spk3', 'Phương án hai chỉ hiện bảy ngày tới, gọn hơn nhiều.'], ['spk2', 'I like the second one, it is simpler for the shop owners.'],
  ['me', 'Khách lớn tuổi hay gọi điện lắm, chị Hương nói vậy.'], ['spk3', 'Vâng, em thêm được một dòng gọi điện.'], ['me', 'Mình chốt phương án hai nhé, bảy ngày tới,'], ['me', 'thêm dòng gọi điện cho cửa hàng.'], ['spk2', 'Great.'],
  ['spk2', 'The payment bug took me two days, some customers were charged twice.'], ['me', 'Có bao nhiêu khách bị trừ tiền hai lần?'], ['spk2', 'Eleven customers, and we already returned the money.'], ['me', 'Vậy trước khi ra mắt phải thử lại ba trăm lần trên mạng chậm.'], ['spk2', 'Okay, three hundred times on a slow network.'],
  ['spk3', 'Tết năm nay rơi vào giữa tháng, cửa hàng nào cũng bận.'], ['spk2', 'So we should not launch before the holiday.'], ['me', 'Vậy mình chốt ra mắt ngày hai mươi bốn tháng hai,'], ['me', 'không ra mắt trước Tết nữa.'], ['spk3', 'Vâng ạ.'],
  ['me', 'Còn giá thì sao, mình tính theo tháng hay theo lượt đặt?'], ['spk2', 'Per month is easier to explain.'], ['me', 'Đồng ý, tính theo tháng, ba trăm nghìn một cửa hàng.'], ['spk3', 'Ba tháng đầu có miễn phí không anh?'], ['me', 'Miễn phí một tháng đầu thôi, sau đó mới thu.'],
  ['spk3', 'Quảng cáo thì em có bốn ý tưởng, em gửi trong nhóm rồi.'], ['me', 'Lần này mình thử nhỏ trước, chạy hai mẫu quảng cáo trong một tuần.'], ['spk2', 'Ten million for the test, and we keep the rest until we see the result.'], ['me', 'Ừ, tổng cộng mười triệu, phần còn lại giữ lại.'],
  ['spk3', 'Em làm hai mẫu xong vào thứ Tư.'], ['me', 'Chữ trên màn hình thì dùng tiếng Việt hết, bỏ tiếng Anh đi.'], ['spk3', 'Cả nút thanh toán luôn ạ?'], ['me', 'Cả nút thanh toán.'],
  ['spk2', 'Who will write to the shop owners?'], ['me', 'Mình viết thư cho các chủ cửa hàng, mai gửi.'], ['spk2', 'And we use the same server in Singapore?'], ['me', 'Giữ máy chủ ở Singapore, năm sau xem lại.'], ['spk3', 'Họp tuần sau vẫn thứ Hai chín giờ ạ?'], ['me', 'Tuần sau dời sang thứ Ba, mười giờ sáng nhé.'], ['spk2', 'Works for me.'],
]), cases: [
  { text: 'Màn đặt bàn dùng phương án hai: lịch 7 ngày tới, thêm dòng gọi điện', right: [8, 9] }, { text: 'Thử thanh toán 300 lần trên mạng chậm trước khi ra mắt', right: [14] }, { text: 'Ra mắt ngày 24/02, không ra mắt trước Tết', right: [18, 19] },
  { text: 'Tính phí 300.000 đồng một tháng cho mỗi cửa hàng', right: [23] }, { text: 'Miễn phí tháng đầu tiên', right: [25] }, { text: 'Chạy thử hai mẫu quảng cáo trong một tuần', right: [27] }, { text: 'Ngân sách quảng cáo tổng cộng 10 triệu, phần còn lại giữ lại', right: [28, 29] },
  { text: 'Toàn bộ chữ trên màn hình dùng tiếng Việt, bỏ tiếng Anh', right: [31] }, { text: 'Giữ máy chủ ở Singapore, năm sau xem lại', right: [37] }, { text: 'Họp tuần sau dời sang thứ Ba, 10 giờ', right: [39] },
  { text: 'Tuyển thêm hai lập trình viên iOS trong quý 3', right: [] },
] };

const release: Meeting = { name: 'Release planning, English', held: false, lines: timed([
  ['me', 'Thanks for joining, we need to close the scope of the release today.'], ['spk2', 'Support has forty two open tickets, most of them are about sign in.'], ['me', 'Which ones block the release?'], ['spk2', 'Only the password reset one.'], ['me', 'Then we fix password reset first and move the other tickets to the next sprint.'], ['spk3', 'Makes sense.'],
  ['spk3', 'The export button is ready but the design is not final.'], ['me', 'Can we ship it behind a flag?'], ['spk3', 'Yes, behind a flag is fine, we can turn it on for ten customers.'], ['me', 'Okay, export goes behind a flag for ten customers.'], ['spk2', 'I will pick the customers.'],
  ['spk2', 'What about the date? I heard March the third.'], ['spk3', 'That is a Wednesday, I prefer a Tuesday.'], ['me', 'Let us release on Tuesday the second of March then.'], ['spk2', 'Fine.'], ['spk3', 'The old phones are slow with the new list, anything before iOS sixteen.'], ['me', 'We drop support for iOS fifteen and older in this release.'], ['spk2', 'I will tell the support team.'],
  ['spk3', 'And the price page?'], ['me', 'The price stays the same until the summer.'], ['spk2', 'Good, fewer questions for us.'], ['me', 'Anna owns the release notes, she sends a draft by Friday.'], ['spk3', 'Got it.'], ['me', 'Last thing, the daily meeting moves to half past nine.'], ['spk2', 'Finally.'],
]), cases: [
  { text: 'Fix password reset first; move the other tickets to the next sprint', right: [4] }, { text: 'Ship export behind a flag for 10 customers', right: [8, 9] }, { text: 'Release on Tuesday, 2 March', right: [13] }, { text: 'Drop support for iOS 15 and older', right: [16] },
  { text: 'Keep the current price until summer', right: [19] }, { text: 'Anna writes the release notes, draft by Friday', right: [21] }, { text: 'Move the daily meeting to 9:30', right: [23] }, { text: 'Hire a second designer in April', right: [] },
] };

const school: Meeting = { name: 'Họp phụ huynh, nhiều câu ngắn', held: true, lines: timed([
  ['spk2', 'Cảm ơn các bác đã tới, lớp mình có ba mươi hai cháu.'], ['me', 'Chào cô ạ.'], ['spk2', 'Chuyến đi thực tế dự kiến vào tháng mười một,'], ['spk2', 'có hai nơi, bảo tàng hoặc nông trại.'], ['spk3', 'Bảo tàng tháng trước các cháu đi rồi.'], ['me', 'Nông trại thì mùa này hay mưa.'], ['spk2', 'Nếu mưa thì mình lùi một tuần.'], ['spk3', 'Thế thì đi nông trại đi cô.'],
  ['spk2', 'Vâng, lớp mình đi nông trại, thứ Bảy ngày mười lăm tháng mười một.'], ['me', 'Chi phí thế nào ạ?'], ['spk2', 'Mỗi cháu hai trăm năm mươi nghìn, gồm xe và ăn trưa.'], ['spk3', 'Quỹ lớp còn bao nhiêu cô?'], ['spk2', 'Còn bốn triệu hai.'], ['me', 'Hay lấy quỹ trả tiền xe, phụ huynh chỉ đóng tiền ăn.'], ['spk3', 'Được đấy.'], ['spk2', 'Vậy quỹ lớp trả tiền xe, mỗi nhà đóng tiền ăn một trăm nghìn.'], ['me', 'Đồng ý.'],
  ['spk2', 'Về điện thoại, nhiều cháu mang lên lớp.'], ['spk3', 'Con nhà tôi cũng mang.'], ['spk2', 'Từ thứ Hai các cháu gửi điện thoại ở phòng cô, cuối giờ lấy lại.'], ['me', 'Thế có việc gấp thì gọi ai ạ?'], ['spk2', 'Các bác gọi số của văn phòng.'], ['spk3', 'Còn học thêm toán?'], ['spk2', 'Lớp toán chiều thứ Năm vẫn giữ, chưa tăng buổi.'], ['me', 'Vâng.'], ['spk2', 'Lần họp sau là đầu tháng một, tôi sẽ nhắn giờ cụ thể.'],
]), cases: [
  { text: 'Đi thực tế ở nông trại vào thứ Bảy, 15/11', right: [8] }, { text: 'Trời mưa thì lùi chuyến đi một tuần', right: [6] }, { text: 'Quỹ lớp trả tiền xe, mỗi gia đình đóng 100.000 đồng tiền ăn', right: [15] }, { text: 'Học sinh gửi điện thoại ở phòng cô từ thứ Hai, cuối giờ lấy lại', right: [19] },
  { text: 'Giữ lớp toán chiều thứ Năm, chưa tăng buổi', right: [23] }, { text: 'Họp phụ huynh lần sau vào đầu tháng 1', right: [25] }, { text: 'Mua máy chiếu mới cho phòng học', right: [] },
] };

const clinic: Meeting = { name: 'Phòng khám, máy nghe sai số và chữ, không dấu câu', held: true, lines: timed([
  ['me', 'anh em mình bàn về lịch trực và phần mềm mới nhé'], ['spk2', 'phần mềm cũ hết hạn vào cuối tháng này rồi'], ['me', 'bên bán báo giá bao nhiêu'], ['spk2', 'sáu mươi lăm triệu một năm cho mười hai máy'], ['spk3', 'đắt hơn năm ngoái đấy'], ['me', 'mình ký một năm thôi sang năm so lại với bên khác'], ['spk2', 'ok để em báo họ'],
  ['spk3', 'lịch trực tối đang thiếu người thứ sáu'], ['me', 'bác sĩ Lan trực tối thứ sáu được không'], ['spk3', 'chị Lan bận con nhỏ'], ['me', 'thế thuê thêm một bác sĩ trực tối thứ sáu và chủ nhật'], ['spk2', 'lương ca tối bao nhiêu ạ'], ['me', 'tám trăm nghìn một ca'], ['spk3', 'vậy ổn'],
  ['spk2', 'phòng xét nghiệm muốn đổi máy ly tâm'], ['me', 'máy đó mới sửa hồi tháng tư mà'], ['spk2', 'vâng nhưng lại kêu to'], ['me', 'gọi hãng tới kiểm tra trước chưa mua máy mới'], ['spk3', 'mình mở cửa ngày mùng hai tháng chín không anh'], ['me', 'nghỉ hai ngày mùng một và mùng hai tháng chín'], ['spk2', 'để em dán thông báo'], ['me', 'khách đặt lịch qua điện thoại thì chuyển sang đặt trên web từ tháng mười'], ['spk3', 'người già không quen đâu anh'], ['me', 'thì vẫn giữ một số điện thoại cho người già'],
]), cases: [
  { text: 'Ký phần mềm một năm, năm sau so sánh với nhà cung cấp khác', right: [5] }, { text: 'Thuê thêm một bác sĩ trực tối thứ Sáu và Chủ nhật', right: [10] }, { text: 'Lương ca tối 800.000 đồng', right: [12] }, { text: 'Chưa mua máy ly tâm mới, gọi hãng kiểm tra trước', right: [17] },
  { text: 'Nghỉ hai ngày 1 và 2 tháng 9', right: [19] }, { text: 'Từ tháng 10 khách đặt lịch trên web', right: [21] }, { text: 'Giữ một số điện thoại cho khách lớn tuổi', right: [23] }, { text: 'Mở thêm chi nhánh ở Đà Nẵng', right: [] },
] };

/** File chữ nhập vào, không dòng nào có giờ */
const imported: Meeting = { name: 'File chữ không có giờ', held: true, lines: ([
  ['me', 'Mục đầu tiên là hợp đồng với nhà in.'], ['spk2', 'Nhà in cũ giao trễ ba lần trong năm nay.'], ['me', 'Mình đổi sang nhà in Minh Khai từ số tháng sau.'], ['spk3', 'Giá của họ cao hơn năm phần trăm.'], ['me', 'Chấp nhận được.'], ['spk3', 'Bìa số này dùng ảnh hay tranh vẽ ạ?'], ['spk2', 'Em thích tranh vẽ.'], ['me', 'Bìa dùng tranh vẽ của Hoài An.'], ['spk2', 'Vâng.'],
  ['spk3', 'Số trang thì vẫn sáu mươi tư trang chứ ạ?'], ['me', 'Giảm còn bốn mươi tám trang, bỏ mục đọc thêm.'], ['spk2', 'Còn bản điện tử?'], ['me', 'Bản điện tử phát hành cùng ngày với bản giấy.'], ['spk3', 'Em xin nghỉ thứ Sáu tuần này.'], ['me', 'Được, em bàn giao cho Tuấn.'],
] as [string, string][]), cases: [
  { text: 'Đổi sang nhà in Minh Khai từ tháng sau', right: [2] }, { text: 'Dùng tranh vẽ của Hoài An cho bìa', right: [7] }, { text: 'Giảm số trang xuống 48, bỏ mục đọc thêm', right: [10] }, { text: 'Phát hành bản điện tử cùng ngày với bản giấy', right: [12] }, { text: 'Tăng giá bán lên 45.000 đồng', right: [] },
] };

export const MEETINGS: Meeting[] = [booking, release, school, clinic, imported];
