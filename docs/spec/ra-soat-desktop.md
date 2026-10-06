# Rà soát Cú Nốt theo chuẩn app desktop

Ngày rà: 6/10/2026. Rà bằng cách đọc mã nguồn `index.html`, chưa mở preview.

## 1. Khung app desktop (từ 1024px)

| Phần | Trước | Sau |
|---|---|---|
| Cuộn | Cả trang cuộn, thanh bên cuộn theo | Thanh bên cố định cả chiều cao, cuộn riêng; vùng nội dung là nơi cuộn duy nhất |
| Tiêu đề màn | Cuộn mất | Dính ở trên cùng kèm nút chính, có vạch ngăn mỏng |
| Đổi màn | Trượt lên 10px trong 360ms | Mờ dần 160ms |
| Chữ khung | Chọn được bằng chuột | Thanh bên, toolbar, nút, chip, tab, thẻ chọn, thanh phiên bản không chọn được |
| Thanh cuộn | Mặc định trình duyệt | Mảnh, màu nhạt, cho vùng nội dung, thanh bên, panel, hộp thoại, khung chat |
| Cuộn quá đà | Nảy | Không nảy |
| Vị trí cuộn khi quay lại màn | Lưu theo cửa sổ | Lưu theo vùng nội dung, nên vẫn nhớ đúng chỗ |

Dưới 1024px giữ nguyên bố cục mobile: thanh dưới, cuộn cả trang.

## 2. Trạng thái tương tác, định nghĩa đúng một lần

Toàn bộ nằm ở khối "TRẠNG THÁI TƯƠNG TÁC" cuối CSS. Các luật hover, active cũ rải ở 16 chỗ đã xoá. Hover chỉ chạy trên chuột.

| Loại | Nghỉ | Hover | Bấm | Đang chọn | Vô hiệu |
|---|---|---|---|---|---|
| Nút | Bóng 3px | Nhấc 1px, bóng 5px | Lún 2px, bóng 1px | | Mờ 50%, bóng 1px |
| Nút nhỏ | Bóng 2px | Nhấc 1px, bóng 3px | Lún 2px | | Mờ 50% |
| Nút ghost | Phẳng | Nền xám nhạt | Nền xám đậm hơn | | Mờ 50%, không bóng |
| Chip lọc | Bóng 2px | Nhấc 1px, bóng 3px | Lún 2px | Nền mực, không nhấc | |
| Thẻ chọn | Bóng 2px | Nhấc 1px, bóng 3px | Lún 2px | Vàng, bóng 3px, hover bóng 5px | Mờ 55%, không bóng |
| Mục điều hướng | Phẳng | Nền xám nhạt | Nền xám đậm | Vàng, bóng 3px, bấm lún 1px | |
| Hàng danh sách | Phẳng | Nền xám rất nhạt | Nền xám nhạt | | |
| Tab | Chữ mờ | Chữ đậm, nền nhạt | Nền xám | Gạch chân mauve | |
| Ô nhập, ô chọn, ô tiêu đề, đoạn sửa trực tiếp | Viền xám | | | Khi focus: viền đổi sang màu focus + quầng mờ 3px; ô chọn giữ bóng cứng. Không dùng vòng outline nên không có hai vạch | |
| Ô ghi chú tay | Không viền | | | Khi focus: quầng mờ bên trong, viền panel đổi sang màu focus | |
| Ô tích, công tắc, thẻ chọn nguồn thu | Viền mực 2px | | | Vòng 3px cách viền 2px, vẽ quanh ô vuông hoặc viên thuốc, ô gốc của trình duyệt bị ẩn không vẽ vòng riêng | |
| Focus bàn phím (nút, chip, mục, hàng, tab) | | | | Vòng 3px cách viền 2px, một token `--ring` và `--ring-gap` dùng chung | |

## 3. Rà từng màn

| Màn | Luồng chính | Nút chính | Đã sửa | Cố ý giữ |
|---|---|---|---|---|
| Onboarding | Chào, tên không bắt buộc → đồng ý chính sách → vào app | Tiếp tục, rồi Đồng ý và bắt đầu | Không đổi lượt này | 2 bước, chính sách bắt buộc |
| Trang chủ | Xem hôm nay → mở ghi chú → ghi âm hoặc tóm tắt | Ghi chú mới (hero) | Chữ trong hero, card, số liệu được xuống dòng | Hero không dính vì là phần mở đầu, không phải tiêu đề |
| Ghi chú | Tìm, lọc → mở ghi chú | Ghi chú mới | Tiêu đề dính; chữ trong hàng xuống dòng | Chip lọc là nút phụ, nằm dưới tiêu đề |
| Trình soạn | Gõ ý → Ghi âm → Tóm tắt → xem Việc cần làm | Ghi âm (khi chưa ghi), Dừng ghi (khi đang ghi); Tóm tắt là nút nhấn màu vàng | Toolbar dính sát mép trên vùng cuộn; ô tiêu đề không vượt cột | Hai nút nổi cùng lúc vì là hai việc khác nhau theo trạng thái |
| Việc cần làm | Lọc theo trạng thái → tick xong hoặc mở ghi chú gốc | Mới thêm: "Tóm tắt N cuộc họp còn dở", chỉ hiện khi còn cuộc họp chưa tóm tắt | Có nút chính có mục đích thay vì không có | Không có nút chính khi mọi cuộc họp đã tóm tắt |
| Ghi âm | Ghi mới hoặc tải lên → nghe, tạo lời thoại, tải, xoá | Ghi âm mới | Chữ tên file, dung lượng xuống dòng | Khi trống, nút chỉ còn trong khung trống |
| Mẫu ghi chú | Tạo, sửa, đặt mặc định | Tạo mẫu | Chữ trong card xuống dòng | |
| Cài đặt | Chỉnh mục hay dùng; Nâng cao gập lại | Không có; mỗi hàng tự có nút | Tiêu đề và thanh mục dính, vị trí cuộn tới mục không bị tiêu đề che | Không thêm nút chính giả |
| Model AI | Chọn nhà cung cấp → kết nối → chọn model → Lưu | Lưu của từng khối | Tiêu đề dính; cuộn tới khối không bị che | Không thêm nút chính ở đầu màn vì hai khối lưu riêng |
| Hộp thoại | Một việc một hộp | Nút chính bên phải chân hộp | Nội dung dài xuống dòng, không rộng hơn hộp | |

## 4. Xuống dòng an toàn đã áp thêm

Cùng bộ luật đã dùng cho Cài đặt và Model AI, nay áp cho: tiêu đề màn, tiêu đề mục, card, hàng danh sách, hàng ghi âm, hàng việc, mục xuất file, mục bảng lệnh, khung trống, hero, đoạn văn và danh sách trong hộp thoại, bong bóng chat, toolbar, nhãn trạng thái, ô tiêu đề ghi chú.

## 5. Còn lại, chưa làm

- Chưa có thanh tiêu đề cửa sổ kiểu desktop. Khi đóng gói Tauri hoặc Electron, phần này do khung app cung cấp.
- Chưa có menu chuột phải và phím tắt kiểu hệ điều hành ngoài các phím đã có.
- Hiệu ứng nhấc 1px thay cho 2px trước đây, theo chuẩn mới; nếu thấy nhẹ quá có thể đổi một dòng trong khối trạng thái.

## 6. Dark mode theo bảng trạng thái (rà ngày 6/10/2026)

| Trạng thái | Light | Dark | Ghi chú |
|---|---|---|---|
| Nền hover (mục điều hướng, hàng, tab, nút ghost) | `--hover-bg` #F4F1F8, tối hơn nền nghỉ một bậc | `--hover-bg` #2A2533, sáng hơn nền nghỉ một bậc | Trước đây dark dùng chung `--surface-2` nên hover lại tối hơn nghỉ, còn bấm lại sáng lên |
| Nền bấm | `--press-bg` #EAE5F1 | `--press-bg` #352E40 | Luôn đi tiếp cùng hướng với hover |
| Nút chính khi bấm | `--brand-press` #5F4382, đậm hơn | `--brand-press` #A684CC, đậm hơn | Trước đây dark dùng `--brand-strong` là màu sáng hơn, bấm xuống lại sáng lên |
| Bóng lệch cứng | mực #2F2838 | mauve #5D4B78 | Giữ nguyên, vẫn thấy rõ trên nền tối |
| Mục đang chọn | vàng #F4C24F, chữ #2F2838 | vàng #E8BB4E, chữ #1F1A10 | Giữ nguyên, tương phản trên 9:1 |
| Chip lọc đang chọn | nền mực, chữ trắng | nền sáng, chữ tối | Thêm viền `--outline` để chip không hoà vào nền card sáng |
| Vòng focus | #5B3FA0 | #D3BCF0 | Giữ nguyên |
| Vô hiệu | mờ 50% | mờ 50% | Giữ nguyên |

Chấm màu thư mục và avatar vẫn dùng màu pastel sáng từ dữ liệu ở cả hai chế độ, chữ trên đó cố định màu tối, nên không đổi.

## 7. Thứ tự Tab trên màn Trình soạn (rà ngày 6/10/2026)

Thứ tự trong mã trùng thứ tự nhìn thấy: Ghi chú (quay lại) → tiêu đề → thư mục → nhãn → Thêm nhãn → toolbar từ trái sang phải (Ghi âm, Mẫu, Hỏi về cuộc họp, Xuất file, ⋯, Tóm tắt) → tab của panel → nội dung panel trái → panel phải (Lời thoại hoặc Hỏi đáp). Trên mobile, panel đang ẩn dùng `display: none` nên không nhận Tab.

| Vấn đề | Trước | Sau |
|---|---|---|
| Focus mất sau mỗi lần vẽ lại màn (đổi tab, bỏ nhãn, dùng bản tóm tắt khác, đóng Hỏi đáp, xoá việc) | Focus rơi về đầu trang, phím Tab tiếp theo bắt đầu từ logo ở thanh bên | `render()` nhớ control đang focus và trả focus lại đúng chỗ. Không còn chỗ đó thì focus vùng nội dung, Tab tiếp theo bắt đầu từ đầu màn |
| Ba tab "Ghi chú của tôi, Bản tóm tắt, Phân tích" chiếm ba bước Tab | Tab 3 lần mới tới ô ghi chú | Chỉ tab đang chọn nằm trong thứ tự Tab; mũi tên trái/phải, Home, End chuyển tab |

Cố ý giữ: mỗi dòng lời thoại có một nút mốc thời gian nên lời thoại dài sẽ có nhiều bước Tab; nút Phiên bản trước/sau khi hết bản vẫn nhận focus nhưng không làm gì (theo mẫu aria-disabled).

## 8. Thứ tự Tab trong lớp phủ (rà ngày 6/10/2026)

| Lớp phủ | Trước | Sau |
|---|---|---|
| Hộp thoại (mọi hộp đều qua một hàm mở chung) | Tab ở nút cuối chạy ra khỏi hộp, xuống thanh dưới rồi lên thanh bên phía sau lớp phủ; Shift+Tab ở nút đầu cũng lọt ra | Nền bị khoá bằng `inert`, Tab và Shift+Tab chạy vòng trong hộp. Đóng hộp bằng mọi cách (nút Đóng, Huỷ, Esc, bấm nền, chuyển sang hộp khác) đều trả focus về nút đã mở |
| Bảng lệnh Ctrl + K | Tab đã bị giữ ở ô tìm; nền vẫn nhận focus bằng chuột | Nền bị khoá, đóng trả focus về chỗ cũ |
| Menu kéo trên mobile | Tab lọt ra nội dung phía sau; đóng không trả focus về nút menu | Nền bị khoá, Tab chạy vòng trong menu, đóng trả focus về nút menu |
| Đếm ngược trước khi ghi | Chỉ có nút Huỷ, Tab lọt ra nền | Nền bị khoá trong 3 giây đếm ngược |

Thứ tự trong hộp thoại giữ nguyên: nội dung từ trên xuống, chân hộp có nút phụ bên trái và nút chính bên phải; focus ban đầu vào ô nhập hoặc nút đầu tiên của thân hộp, không vào nút Đóng ở góc.

Bổ sung (6/10/2026): thanh thông báo có Hoàn tác giờ có thêm nút Đóng ở cuối và đóng được bằng Esc. Thứ tự Esc: bảng lệnh → hộp thoại → menu kéo → thông báo có Hoàn tác → khung Hỏi đáp. Thông báo thường (không có Hoàn tác) vẫn tự tắt như cũ.

## 9. Trình đọc màn hình: tên hộp thoại và lỗi trong form (rà ngày 6/10/2026)

| Chỗ | Trước | Sau |
|---|---|---|
| Tên hộp thoại | Đã đúng: mọi hộp dùng chung một hàm mở, tiêu đề h2 được gắn làm tên hộp; bảng lệnh, menu kéo và đếm ngược có nhãn riêng | Giữ nguyên. Hộp xác nhận (xoá, đặt lại) có thêm phần mô tả là chính câu hỏi trong thân hộp, nên trình đọc đọc luôn "Xoá ghi chú? … Không thể hoàn tác" khi hộp mở |
| Thông báo lỗi trong form | Có chữ lỗi dưới ô nhưng ẩn bằng CSS và chỉ hiện khi có lỗi; ô nhập không được đánh dấu là sai và không trỏ tới câu lỗi, nên trình đọc thường bỏ qua | Một vùng thông báo chung đọc ngay câu lỗi khi lỗi xuất hiện; ô nhập được đánh dấu `aria-invalid` và trỏ tới câu lỗi cùng dòng gợi ý, nên khi focus quay về ô đó trình đọc đọc đủ tên ô, trạng thái sai, gợi ý và lý do |
| Ô bắt buộc | Dấu sao chỉ là hình | Ô có nhãn kèm dấu sao được đánh dấu bắt buộc cho trình đọc |

Cách làm chung: mọi khối `.field` được nối tự động khi xuất hiện trên màn, không phải sửa từng form. Áp cho: tên mẫu, các mục mẫu, tên hiển thị, nhãn, API key, ô đồng ý ở Onboarding và ô "đã báo mọi người" trước khi ghi.

## 10. Đi trong lời thoại bằng bàn phím (6/10/2026)

| Phím | Làm gì |
|---|---|
| Tab | Vào khung lời thoại: dừng ở đúng một đoạn, không đi qua từng nút mốc thời gian nữa |
| Mũi tên lên, xuống | Đi từng đoạn, khung tự cuộn theo |
| Home, End | Về đoạn đầu hoặc đoạn cuối |
| Enter hoặc Space | Nghe lại từ đoạn đang đứng, nếu ghi chú có file ghi âm |

Bấm mốc thời gian trong bản tóm tắt cũng đưa vị trí bàn phím tới đúng đoạn lời thoại. Mục "nhiều bước Tab trong lời thoại" ở mục 7 không còn.

## 11. Nhảy nhanh giữa ô ghi chú và khung Lời thoại (6/10/2026)

| Phím | Làm gì |
|---|---|
| Ctrl + J (⌘ + J trên macOS) | Đang ở ô ghi chú thì sang khung bên; đang ở khung bên thì về ô ghi chú. Chạy được cả khi đang gõ |

- Khung bên là Lời thoại (focus vào đoạn đang đứng, hoặc đoạn đầu) hay Hỏi đáp (focus vào ô hỏi), tuỳ khung nào đang mở.
- Khi tab bên trái là Bản tóm tắt hoặc Phân tích, không có ô ghi chú thì focus về tab đang chọn.
- Trên mobile, phím này tự mở đúng khung rồi mới focus.
- Trình đọc màn hình được báo tên khung vừa tới, ví dụ "Lời thoại, đoạn 3 trên 12".
- Có trong bảng phím tắt (phím ?) và Cài đặt › Phím tắt.

Sửa lỗi kèm theo: hai chỗ ở mục 10 gọi nhầm `$` thay vì `$$`, nên mũi tên lên xuống trong lời thoại chưa chạy. Đã sửa.

## 12. Phím tắt đối chiếu với phím của trình duyệt và hệ điều hành (6/10/2026)

| Phím của app | Chrome | Firefox | Safari | macOS trong ô nhập | Kết luận |
|---|---|---|---|---|---|
| N, R, C, M, ?, G rồi H/N/T/R/A | Không dùng | Không dùng (tìm nhanh chỉ bật với `/` và `'`) | Không dùng | Không chạy khi đang gõ | Giữ nguyên |
| Ctrl/⌘ + K | Windows: tìm trên thanh địa chỉ. App chặn được | Tìm trên thanh địa chỉ. App chặn được | Không dùng | **Ctrl + K xoá tới cuối dòng** trong ô nhập | Trên macOS chỉ nhận ⌘ + K, trả Ctrl + K lại cho hệ điều hành |
| Ctrl/⌘ + J | Windows: trang Tải xuống. App chặn khi ở màn ghi chú | Trang Tải xuống. App chặn khi ở màn ghi chú | Không dùng | Không dùng | Giữ; ngoài màn ghi chú trình duyệt vẫn mở Tải xuống như bình thường |
| Ctrl/⌘ + Enter | Không dùng trong trang | Không dùng | Không dùng | Không dùng | Giữ |
| Esc | Dừng tải trang, thoát toàn màn hình | Như Chrome | Như Chrome | | Giữ, không gây hại |
| Ctrl + Shift + K, Ctrl + Shift + J | DevTools (Windows) | Web Console | | | App bỏ qua khi có Shift, không chặn DevTools |

Không chặn được và cũng không dùng: Ctrl/⌘ + T, W, N, Tab, số 1–9, Shift + T. App không khai báo phím nào trong nhóm này.

Đã sửa trong lượt này:

- Trên macOS, phím bổ trợ chỉ nhận ⌘, không nhận Ctrl, để Ctrl + K và Ctrl + J trong ô nhập vẫn là phím sửa chữ của macOS. Trên Windows và Linux chỉ nhận Ctrl, không nhận phím Windows.
- Phím đơn (N, R, C…) không chạy khi đang giữ bất kỳ phím bổ trợ nào, kể cả Ctrl trên macOS.
- Ctrl/⌘ + K bỏ qua khi có thêm Shift hoặc Alt, để không đè lên phím mở console của trình duyệt.
- Nhãn phím hiển thị theo máy: macOS thấy ⌘ K, máy khác thấy Ctrl K, ở thanh bên, Mẹo nhanh, tooltip nút Tóm tắt và bảng phím tắt. Bỏ dòng "macOS dùng ⌘ thay Ctrl".

Lưu ý khi đóng gói desktop: menu mặc định của Electron gắn Ctrl/⌘ + R (tải lại) và Ctrl/⌘ + Shift + I (DevTools). Khi phát hành nên thay bằng menu riêng để người dùng không tải lại app giữa lúc đang ghi âm.

## 13. Sửa lỗi: đầu màn Trình soạn bị dán sát mép trên (6/10/2026)

- Nguyên nhân: từ 1024px, `.screen` bỏ đệm trên vì tiêu đề dính (`.screen-head`) tự có đệm. Màn Trình soạn không dùng tiêu đề dính nên nút Ghi chú, tiêu đề và dòng thông tin bị đẩy sát mép trên vùng cuộn.
- Sửa: `.editor` nhận đệm trên 24px ở desktop, cùng mức với hero Trang chủ, trong khối `@media (min-width: 1024px)`.
- Đã rà: Trang chủ (hero đã có lề trên), các màn còn lại đều có tiêu đề dính nên không bị.

## 14. Tên đọc của nút chỉ có icon: toolbar và thanh phiên bản (6/10/2026)

| Nút | Tên đọc trước | Sau | Lý do |
|---|---|---|---|
| Toolbar · ⋯ | "Thêm tuỳ chọn" | "Tuỳ chọn khác của ghi chú", kèm báo mở hộp thoại | Tên cũ không nói mở cái gì |
| Toolbar · Tạm dừng / Tiếp tục | "Tạm dừng" | "Tạm dừng ghi" (phần "ghi" chỉ trình đọc nghe) | Rõ là dừng ghi âm, không phải dừng phát |
| Toolbar · Tóm tắt cuộc họp khi đang mờ | "Tóm tắt cuộc họp" (lý do chỉ nằm trong tooltip) | Đọc thêm lý do: "Gõ ghi chú hoặc ghi âm trước" hoặc "Dừng ghi trước khi tóm tắt" | Tooltip không được trình đọc đọc |
| Toolbar · Ghi âm, Đánh dấu, Hỏi về cuộc họp, Tóm tắt | Không báo phím tắt | Khai báo phím tắt R, M, C, Ctrl/⌘ + Enter cho trình đọc | Người dùng bàn phím biết phím ngay tại nút |
| Bản tóm tắt · ô tích việc | Mọi ô đều đọc "Đánh dấu xong" | "Đánh dấu xong: nội dung việc" | Nhiều ô cùng tên thì không phân biệt được |
| Bản tóm tắt và màn Việc cần làm · nút Xoá | Mọi nút đều đọc "Xoá việc" | "Xoá việc: nội dung việc" | Như trên |
| Thanh bên · nút bàn phím | "Phím tắt" | "Xem phím tắt", kèm phím ? | Nói rõ là mở bảng |

Đã rà và giữ nguyên: Phiên bản trước / sau, Sao chép lời thoại, Đóng hỏi đáp, Bỏ nhãn (kèm tên nhãn), mốc nghe lại (kèm thời điểm), Tạm dừng / Đánh dấu / Dừng trên thanh "Đang họp", Mở menu, Tìm nhanh, Ghi chú mới, Đóng thông báo, Ẩn / Hiện key. Các nút toolbar có chữ bị ẩn ở màn hẹp vẫn giữ chữ cho trình đọc.

Cố ý giữ: toolbar có vai trò `toolbar` nhưng đi bằng Tab qua từng nút, chưa đi bằng mũi tên trái phải. Số nút ít nên Tab vẫn nhanh.

## 15. Tên đọc của nút ở màn Ghi âm và Mẫu ghi chú (6/10/2026)

Hai màn này không có nút chỉ có icon: mọi nút đều có chữ. Vấn đề là chữ giống nhau lặp lại ở từng thẻ, nên trong danh sách nút của trình đọc màn hình sẽ nghe "Sửa, Sửa, Sửa…" mà không biết của mẫu nào.

| Nút | Trước | Sau (trình đọc nghe) |
|---|---|---|
| Ghi âm · Tạo lời thoại | "Tạo lời thoại" | "Tạo lời thoại: tên ghi chú" |
| Ghi âm · Tải file | "Tải file" | "Tải file ghi âm: tên ghi chú" |
| Ghi âm · Xoá file | "Xoá file" | "Xoá file ghi âm: tên ghi chú", báo mở hộp thoại |
| Ghi âm · Tải file lên | Icon tải xuống, chỉ "Tải file lên" | Icon tải lên mới; đọc thêm các định dạng nhận |
| Mẫu · Đặt mặc định | "Đặt mặc định" | "Đặt mặc định: tên mẫu" |
| Mẫu · Sửa | "Sửa" | "Sửa mẫu tên mẫu", báo mở hộp thoại |
| Mẫu · Xoá | "Xoá" | "Xoá mẫu tên mẫu" |
| Mẫu · Tạo mẫu | "Tạo mẫu" | Báo mở hộp thoại |

Thêm: mỗi thẻ file ghi âm và thẻ mẫu được gắn tên theo tiêu đề, nên khi đi theo vùng trình đọc đọc đúng tên thẻ. Chữ hiển thị không đổi.

## 16. Phím mũi tên giữa các thẻ mẫu ghi chú (6/10/2026)

| Phím (khi đang đứng trên một thẻ) | Làm gì |
|---|---|
| Tab | Vào lưới mẫu, dừng ở đúng một thẻ (thẻ vừa đứng lần trước, hoặc thẻ đầu) |
| Mũi tên trái, phải | Sang thẻ trước hoặc sau |
| Mũi tên lên, xuống | Lên hoặc xuống một hàng của lưới; số cột đọc theo bố cục thật nên đúng ở mọi độ rộng cửa sổ |
| Home, End | Về thẻ đầu hoặc thẻ cuối |
| Enter | Mở hộp Sửa mẫu |
| Tab tiếp theo | Đi vào các nút của thẻ đó: Đặt mặc định, Sửa, Xoá |

- Thẻ đang đứng có vòng focus chung `--ring`. Trình đọc nhận lưới là một danh sách, kèm hướng dẫn phím trên tên danh sách.
- Bấm chuột hoặc Tab vào một nút trong thẻ cũng đổi thẻ "đang đứng" theo, nên lần sau Tab vào lưới sẽ quay đúng chỗ.
- Đặt mặc định xong, nút đó biến mất; focus giờ về lại chính thẻ đó thay vì rơi ra vùng nội dung.
- Mũi tên không chạy khi đang giữ Ctrl, ⌘ hoặc Alt, để không đè phím của trình duyệt.

## 17. Phím Delete xoá mẫu đang đứng (6/10/2026)

| Tình huống | Kết quả |
|---|---|
| Đứng trên thẻ mẫu tự tạo, bấm Delete (hoặc Backspace, phím xoá trên bàn phím Mac) | Xoá mẫu ngay, thông báo có nút Hoàn tác trong 10 giây, giống hệt bấm nút Xoá |
| Sau khi xoá | Focus chuyển sang thẻ kế tiếp (hết thẻ thì thẻ trước), đi tiếp bằng mũi tên được ngay |
| Bấm Hoàn tác | Mẫu về đúng vị trí cũ, nếu từng là mặc định thì vẫn là mặc định, focus quay về chính thẻ đó |
| Đứng trên mẫu có sẵn | Không xoá, thông báo "… là mẫu có sẵn, không xoá được." |

- Phím chỉ chạy khi focus nằm trên chính thẻ, không chạy khi đang ở nút bên trong hay trong ô nhập, nên không xoá nhầm lúc gõ chữ.
- Tên lưới mẫu cho trình đọc màn hình có thêm "Delete để xoá".

## 18. Ctrl + Z (⌘ + Z) hoàn tác lần xoá gần nhất (6/10/2026)

| Tình huống | Kết quả |
|---|---|
| Vừa xoá mẫu, việc, nhãn… và thông báo Hoàn tác còn hiện | Ctrl + Z (⌘ + Z trên Mac) chạy đúng nút Hoàn tác của thông báo mới nhất |
| Nhiều thông báo Hoàn tác cùng lúc | Mỗi lần bấm hoàn tác một lần xoá, từ mới nhất về cũ |
| Thông báo đã tắt (sau 10 giây hoặc đã đóng) | Không làm gì, vì lần xoá đó đã được chốt |
| Đang gõ trong ô nhập, ô ghi chú, đoạn sửa trực tiếp | Không chặn: trình duyệt hoàn tác chữ như bình thường |
| Đang mở hộp thoại hoặc bảng lệnh | Không chạy, để không đổi dữ liệu phía sau lớp phủ |

- Nút Hoàn tác có tooltip và khai báo phím cho trình đọc màn hình.
- Phím mới có trong bảng phím tắt (phím ?) và Cài đặt › Phím tắt.
- Ctrl + Shift + Z không làm lại, vì app chưa có lịch sử làm lại.
- Sửa kèm: phím Esc đóng thông báo Hoàn tác (mục thêm ở lượt trước) gọi nhầm hàm chọn một phần tử nên chưa bao giờ chạy. Giờ đã dùng đúng hàm chọn nhiều và bỏ qua thông báo đang mờ dần.

## 19. Thông báo Hoàn tác hiện 10 giây (6/10/2026)

- Mọi thông báo có Hoàn tác (xoá mẫu, việc, nhãn…) giờ hiện 10 giây thay vì 5 giây. Thời gian nằm ở một hằng số `UNDO_TOAST_MS` trong mã, đổi một chỗ là áp cho tất cả.
- Đồng hồ tạm dừng khi rê chuột lên thông báo hoặc khi focus bàn phím đang ở trong thông báo; rời ra thì đếm tiếp phần còn lại (ít nhất 1,5 giây), để không biến mất ngay lúc đang định bấm.
- Ctrl/⌘ + Z và Esc dùng được suốt 10 giây đó. Thông báo thường (không có Hoàn tác) giữ thời gian cũ.

## 20. Rà toàn bộ hàm chọn phần tử `$` và `$$` (6/10/2026)

`$(sel)` trả về **một** phần tử (hoặc `null`), `$$(sel)` trả về **mảng** mọi phần tử khớp. Lỗi ở mục 11 và 18 đều do dùng `$` ở chỗ cần mảng.

| Kiểu kiểm tra | Số chỗ đã quét | Lỗi tìm thấy |
|---|---|---|
| `$(...)` rồi dùng như mảng (`.length`, `.forEach`, `.pop`, `[0]`…), kể cả qua biến trung gian | 151 lần gọi `$` | 0 |
| `$$(...)` rồi dùng như một phần tử (`.focus`, `.classList`, `.click`, `.value`…), kể cả qua biến | 27 lần gọi `$$` | 0 |
| `$$(...)` đặt trong điều kiện `if` (mảng rỗng vẫn là đúng) | 3 chỗ | 0, cả 3 đều đã `.pop()` hoặc `.length` trước |
| Truyền sai thứ tự đối số (gốc trước, bộ chọn sau) | toàn file | 0 |
| `$` trên bộ chọn theo class có thể khớp nhiều phần tử mà chỉ sửa phần tử đầu | 21 bộ chọn | 0, mỗi bộ chọn chỉ có một phần tử trên màn tại một thời điểm |

Kết luận: không còn chỗ nào gọi nhầm. Hai lỗi cũ (mũi tên lời thoại ở mục 11, Esc đóng thông báo ở mục 18) đã được sửa trước đó.

## 21. Phím tắt khi đang mở hộp thoại (6/10/2026)

App có 6 trình xử lý phím. Kết quả rà từng cái khi đang mở hộp thoại, menu kéo (mobile) hoặc màn đếm ngược trước khi ghi:

| Trình xử lý | Trước | Sau |
|---|---|---|
| Vòng Tab trong lớp phủ | Đúng, chỉ chạy trong lớp phủ trên cùng | Giữ nguyên |
| Esc của màn đếm ngược | Đúng, chặn Esc lại để chỉ huỷ đếm ngược | Giữ nguyên |
| Mũi tên trong khung Lời thoại, lưới Mẫu ghi chú, thanh tab | Đúng. Chỉ chạy khi focus nằm trên chính dòng, thẻ hoặc tab đó; nền phía sau đã bị khoá nên không thể có focus | Giữ nguyên |
| Phím tắt chung: **N, R, C, M, ?, G + chữ, Ctrl/⌘ + Enter, Ctrl/⌘ + K** | **Lỗi:** vẫn chạy khi focus đang ở nút trong hộp thoại. Ví dụ bấm R ở hộp "Kiểm tra trước khi ghi" hoặc trong lúc đếm ngược là bắt đầu ghi thêm một lần; bấm N là chuyển sang ghi chú mới phía sau hộp; bấm ? mở chồng hộp Phím tắt; Ctrl/⌘ + K mở bảng lệnh đè lên hộp thoại | Tạm nghỉ toàn bộ khi có hộp thoại, menu kéo hoặc đếm ngược. Chuỗi G đang gõ dở cũng bị huỷ |
| Ctrl/⌘ + J, Ctrl/⌘ + Z | Đã tự kiểm tra nền bị khoá từ trước | Giữ nguyên, nay có thêm lớp chặn chung |

Vẫn chạy khi có lớp phủ: Esc (đóng lớp trên cùng), Tab, Enter/Space trên nút, gõ chữ trong ô nhập của hộp thoại, Enter để chốt đoạn sửa trực tiếp. Bảng lệnh Ctrl/⌘ + K có bộ phím riêng (mũi tên, Enter, Esc) nên không bị ảnh hưởng.

## 22. Tự phát hiện và rà soát nút kiểu product owner (6/10/2026)

Bản trước khi sửa: `/tmp/index.before-autodetect.html`. Em chỉ đọc mã, chưa chạy thử.

### Tự phát hiện

| Phát hiện | Cách làm | Thật hay mô phỏng |
|---|---|---|
| Cắm micro mới | Tự chuyển sang micro đó, thông báo có Hoàn tác (Ctrl/⌘ + Z cũng được). Đang ghi thì micro mới dùng từ lần ghi sau | Thật, cần đã cấp quyền micro |
| Rút micro đang chọn | Không ghi: về micro mặc định. Đang ghi: dừng và lưu phần đã ghi như trước | Thật |
| Micro im lặng hoàn toàn | Khi bấm ghi, đo micro khoảng 1 giây. Nếu không có tiếng thì thử tối đa 3 micro khác, chọn micro có tiếng và báo lại | Thật |
| Cuộc họp trong lịch | Thẻ **Sắp họp** ở góc màn hình, mặc định nhắc trước 15 phút (đổi được 1, 5, 15). Mỗi cuộc họp nhắc một lần | Thật, trên lịch mẫu |
| Zoom, Meet, Teams dùng micro | Cùng kiểu thẻ, có nhãn **Mô phỏng**. Chạy thử ở Cài đặt › Tự phát hiện | Mô phỏng |

Thẻ phát hiện có các nút:

- **Ghi âm** (nút chính).
- **Bỏ qua**.
- **Không hỏi với app này**, chỉ có ở thẻ app họp.

Trên thẻ có sẵn dòng nhắc báo người dự họp. Thẻ tự ẩn khi đang ghi, bị khoá khi có hộp thoại mở, đóng được bằng Esc khi focus đang ở trong thẻ, và đẩy thông báo lên trên để không đè nhau.

### Bớt thao tác

| Trước | Sau |
|---|---|
| Lần ghi nào cũng qua hộp Kiểm tra trước khi ghi | Chỉ hiện lần đầu, hoặc khi micro hay nguồn thu đã đổi. Khi bỏ qua, thông báo bắt đầu ghi kèm câu nhắc báo mọi người |
| Dừng ghi luôn mở màn Xem lại, phải bấm Lưu và tóm tắt | **Tự xử lý sau khi ghi** (bật mặc định): whisper.cpp tạo lời thoại nếu đang dùng, rồi tóm tắt. Đặt tên người nói chuyển vào menu ⋯ › Đặt tên người nói |

### Bỏ hoặc đổi nút

| Chỗ | Trước | Sau | Lý do |
|---|---|---|---|
| Trang chủ, hero | Nút chính "Ghi chú mới" | **Ghi âm ngay** | Thanh bên đã có "Ghi chú mới", nên trước đây có 2 nút chính cùng việc trên một màn |
| Trang chủ, Hôm nay | Luôn có nút "Lịch" | Chỉ hiện "Kết nối lịch" khi chưa kết nối | Đã kết nối thì nút không có việc gì để làm |
| Trang chủ, lịch trống | Thêm một nút "Ghi chú mới" | Bỏ | Trùng với hero |
| Trang chủ, Việc cần làm | Nhãn "N mở" bên cạnh "Tất cả" | Bỏ nhãn | Trùng với thẻ số liệu ngay phía trên |
| Card cuộc họp sắp tới | "Bắt đầu ghi chú" | "Ghi âm" | Nút thật ra là bắt đầu ghi âm, giờ cùng tên với thẻ phát hiện |
| Màn Ghi âm | Luôn ghi "Tạo lời thoại" | Ghi "Tạo lại lời thoại" khi đã có lời thoại từ whisper.cpp | Nói đúng việc nút sẽ làm |
| Cài đặt › Quyền riêng tư | "Bản demo chưa gửi lời thoại hay ghi chú tới model AI nào" | "Lời thoại và ghi chú chỉ gửi tới model bạn chọn trong Model AI" | Câu cũ sai, vì Ollama và LM Studio đã chạy thật |
| Mã Cài đặt | Hàm vẽ nút kết nối Slack, Notion còn sót | Bỏ | Mã không còn được dùng |

## 23. Bảng lệnh, thanh xử lý sau khi ghi, chuẩn bị trước giờ họp (6/10/2026)

Bản trước khi sửa: `/tmp/index.before-procbar.html`. Em chỉ đọc mã, chưa chạy thử.

| Đề xuất | Đánh giá PO | Đã làm |
|---|---|---|
| Thêm "Ghi âm ngay" và "Chạy thử phát hiện" vào bảng lệnh Ctrl/⌘ + K | Phù hợp. Ghi âm là việc làm nhiều nhất nên cần 1 phím tới được từ mọi màn | "Ghi âm ngay" đứng đầu danh sách lệnh, đổi thành "Dừng ghi âm" khi đang ghi. "Chạy thử phát hiện cuộc họp (Zoom, mô phỏng)" chỉ hiện khi bật "App họp dùng micro" và đang không ghi |
| Hiện tiến độ tạo lời thoại và tóm tắt trên thanh Đang họp | Phù hợp, và cần thiết. Trước đây "Tự xử lý sau khi ghi" mở hộp thoại chặn cả màn, trái với mục tiêu bớt thao tác | Khi tự xử lý, các bước chạy nền. Thanh dưới cùng hiện: vòng quay, "Đang tạo lời thoại" hoặc "Đang tóm tắt" kèm tên ghi chú, bước hiện tại (ví dụ "Phần 2/4…"), thời gian đã chạy, nút **Mở ghi chú** (ẩn khi đang ở chính ghi chú đó) và **Huỷ** (chỉ hiện với whisper.cpp, Ollama, LM Studio) |
| Thẻ Sắp họp nhảy tới ghi chú để chuẩn bị | Phù hợp. Người dùng hay muốn ghi sẵn vài ý trước khi vào họp | Thẻ lịch có thêm nút **Mở ghi chú**. Thứ tự nút: Bỏ qua (nhẹ nhất), Mở ghi chú, Ghi âm (nút chính). Thẻ app họp: Bỏ qua, Không hỏi với app này, Ghi âm |

### Hành vi đi kèm

- Bấm Tóm tắt hoặc Tạo lời thoại bằng tay vẫn dùng hộp thoại như cũ, vì lúc đó người dùng đang chờ kết quả.
- Khi xử lý xong, app không tự chuyển màn. Nếu người dùng đang ở chính ghi chú đó thì mở sẵn tab Bản tóm tắt, còn ở màn khác thì chỉ báo bằng thông báo.
- Gặp lỗi (không kết nối được, model trả sai định dạng) thì vẫn mở hộp lỗi kèm nút Thử lại, vì lỗi cần người dùng xử lý.
- Trong lúc đang xử lý, thẻ phát hiện tạm ẩn để không đè lên thanh, xử lý xong thì hiện lại.
- Trình đọc màn hình được báo khi một bước bắt đầu. Thời gian đã chạy không được đọc lên, để không đọc liên tục mỗi giây.

## 24. Nhớ cuộc họp đã Bỏ qua (6/10/2026)

| Trước | Sau |
|---|---|
| Bấm Bỏ qua trên thẻ Sắp họp chỉ có tác dụng trong phiên. Tải lại trang thì thẻ hiện lại | Bỏ qua hoặc Esc lưu cuộc họp vào `detect.dismissed` theo ngày. Tải lại trang không nhắc lại. Sang ngày khác danh sách tự làm mới |
| Không có cách gỡ khi lỡ bấm Bỏ qua | Cài đặt › Tự phát hiện có hàng "Đã bỏ qua hôm nay: N cuộc họp trong lịch" với nút **Nhắc lại**. Hàng này chỉ hiện khi có cuộc họp đã bỏ qua |

- **Mở ghi chú** vẫn chỉ ẩn thẻ trong phiên, không lưu, vì người dùng vẫn có thể cần nút Ghi âm khi tới giờ họp.
- Không thêm thông báo Hoàn tác sau Bỏ qua, để không hiện thêm một thông báo mỗi lần đóng thẻ. Gỡ bằng nút Nhắc lại trong Cài đặt.
