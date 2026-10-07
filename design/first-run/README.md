# Trải nghiệm lần đầu của Cú Nốt: vì sao thiết kế như vậy

Tài liệu giải thích (explanation) cho bản mockup `index.html` cùng thư mục. Câu chữ chốt, quy tắc hiện/ẩn và hành vi focus cho dev nằm ở `../first-run.md`.

## Mục tiêu

Người mới vào Trang chủ sau onboarding gặp hai vướng mắc:

1. **Không biết làm gì trước.** Trang chủ đầy dữ liệu (4 cuộc họp, 9 ghi chú, 4 việc) nhưng không chỉ đường.
2. **Lẫn dữ liệu mẫu với dữ liệu thật.** Không có dấu hiệu nào cho biết Standup, Sao Mai, VinaTech… là ví dụ, và không có cách xoá riêng phần mẫu.

Ngoài ra, khi kho trống, Trang chủ báo "Xong hết việc!" và màn Việc cần làm báo "Không còn việc nào đang mở", nghe như đã làm xong thay vì chưa bắt đầu.

## Người dùng và bối cảnh

Một người dùng cá nhân, vừa cài app desktop (Electron), giao diện tiếng Việt, vừa qua 2 bước onboarding. Dùng chủ yếu trên desktop (1280 px trở lên), cửa sổ có thể thu hẹp tới khổ tablet (900 px) hay mobile (390 px).

## Luồng

```
Onboarding › Đồng ý và bắt đầu
  └─ Trang chủ: dải mẫu + thẻ Bắt đầu 0/3
       ├─ Ghi âm thử ─ dừng ─ tự tóm tắt ─ quay lại: 2/3
       │     └─ Mở Việc cần làm: 3/3 ─ thẻ chúc mừng ─ Đóng hướng dẫn
       ├─ Ẩn hướng dẫn ─ thông báo + Hoàn tác
       └─ Xoá dữ liệu mẫu ─ hộp xác nhận
             ├─ Huỷ / Esc ─ về dải
             └─ Xoá ─ thông báo + Hoàn tác ─ Trang chủ rỗng (màn 5)
                    ├─ Ghi chú rỗng (màn 6)
                    └─ Việc cần làm rỗng (màn 7)
Đường lỗi: ghi bộ nhớ thất bại khi xoá ─ thông báo lỗi, dải giữ nguyên
```

## Quyết định chính và lý do

- **Thẻ dưới hero, trên số liệu.** Hero vẫn là lời chào và nút chính; thẻ ở ngay sau đó nên nằm trong màn đầu tiên ở cả 3 khổ mà không đẩy lời chào xuống. Số liệu của dữ liệu mẫu ít giá trị với người mới nên xuống dưới là hợp lý.
- **Ba bước khớp đúng giá trị đã hứa ở onboarding** (Ghi âm › Tóm tắt › Theo dõi việc), nên người dùng nhận ra ngay (Jakob's law, nhất quán). Chỉ một bước được nhấn mạnh bằng nút chính và nhãn "Tiếp theo" để giảm lựa chọn (Hick's law).
- **Bước 2 khoá kèm lý do bằng chữ**, bước 3 làm được bất cứ lúc nào. Tóm tắt cần có ghi chú tự tạo; còn xem Việc cần làm thì không cần, nên không ép thứ tự ở chỗ không cần.
- **Không chỉ dùng màu.** Bước xong có tick và nhãn chữ "Xong"; bước tiếp theo có nhãn "Tiếp theo"; dữ liệu mẫu có nhãn chữ "Mẫu" viền nét đứt; tiến độ có chữ "Đã xong n/3 bước" cạnh thanh.
- **Dải mẫu dùng vai trò "Nền"** (card-soft, nền trời nhạt, viền mảnh): là thông tin, không phải cảnh báo. Câu mô tả nói rõ ghi chú tự tạo không bị xoá để người dùng dám bấm.
- **Xoá có xác nhận và Hoàn tác**, focus mặc định ở "Huỷ". Xác nhận vì xoá 9 ghi chú một lúc; Hoàn tác vì app đã có sẵn cơ chế Mod + Z cho thao tác xoá.
- **Ẩn hướng dẫn không hỏi lại**, chỉ có Hoàn tác trong thông báo. Ẩn không mất dữ liệu nên không cần hộp xác nhận.
- **Trạng thái rỗng phân biệt "chưa có" với "lọc không ra"**: chưa có thì mascot idle mời làm và ẩn công cụ lọc; lọc không ra thì giữ nguyên bản cũ (mascot ngủ, Xoá bộ lọc). Trên Trang chủ dùng bản gọn không mascot vì hero đã có mascot.
- **Không thêm token màu.** Mọi màu lấy từ `src/styles/tokens.css`. Chỉ đặt tên cho hai độ dày viền đang viết thẳng trong CSS (1.5 px, 1 px) để mockup dùng biến.
- **Parity xanh**: thẻ, dải và nhãn chỉ hiện khi có `settings.firstRun`, mà nhóm này chỉ được tạo ở `ob-finish`.

## Trạng thái đã vẽ

| Màn | Trạng thái |
|---|---|
| 1 | Trang chủ: dải mẫu + thẻ 0/3, nhãn Mẫu trên hàng |
| 2 | Thẻ 2/3 |
| 3 | Thẻ 3/3 chúc mừng |
| 4 | Hộp "Xoá dữ liệu mẫu?" (focus ở Huỷ) |
| 5 | Trang chủ rỗng sau khi xoá mẫu |
| 6 | Ghi chú rỗng, kèm bản "lọc không ra kết quả" để so sánh |
| 7 | Việc cần làm rỗng |
| 8 | Nút: mặc định, hover, focus, nhấn, vô hiệu; ba trạng thái bước; thông báo thành công/lỗi |

Không có trạng thái đang tải: dữ liệu đọc từ máy ngay khi vẽ màn và ghi chú mẫu không có file ghi âm, nên xoá là thao tác tức thời.

Mỗi màn có ở 1280, 900, 390 px, sáng và tối. Để file gọn, một số khung chỉ vẽ phần liên quan (ghi rõ ở chú thích từng màn), và từ màn 2 thanh bên chỉ để khung trống.

## Kết quả tự soát

| Tiêu chí | Kết quả |
|---|---|
| Tương phản (SC 1.4.3, 1.4.11) | Mọi cặp chữ/nền, viền, biểu tượng, vòng focus đã khai trong `tokens.json` › `contrastPairs` cho cả hai chế độ. Tự tính các cặp chính: ink-2 trên surface-2 ≈ 7:1, on-brand trên brand ≈ 5.8:1 (sáng) và 7.2:1 (tối), brand-strong trên brand-soft ≈ 6.8:1, on-danger trên danger ≈ 5.8:1. Viền `line-strong` của ô bước, dải mẫu và ô rỗng dưới 3:1, chấp nhận vì là viền trang trí: ô được nhận ra bằng chữ, số và nhãn, không phải thành phần bấm được |
| Đích bấm (SC 2.5.8) | Nút nhỏ cao 36 px (44 px trên cảm ứng như app), nút thường 44 px |
| Focus (SC 2.4.7, 2.4.11) | Dùng vòng `--ring` 3 px chung của app; vẽ sẵn ở màn 4 và 8. Không có lớp nổi nào che control đang focus |
| Reflow 320 px (SC 1.4.10) | Mọi khối mới xuống dòng (flex-wrap, lưới 1 cột dưới 768 px); chữ dài dùng `od-truncate` như app. Khung mockup 1280/900 cuộn ngang được vì là bản vẽ, không phải app |
| Không chỉ dùng màu (SC 1.4.1) | Đạt: nhãn chữ Xong, Tiếp theo, Mẫu; chữ tiến độ |
| Nhãn trường nhập (SC 3.3.2) | Không thêm trường mới; ô tìm (màn so sánh) có nhãn ẩn "Tìm ghi chú" như app |
| Nielsen 1, trạng thái hệ thống | Đạt: tiến độ n/3, nhãn Xong, thông báo sau thao tác |
| Nielsen 3, quyền kiểm soát | Đạt: Ẩn và Xoá đều có Hoàn tác. Chưa có chỗ mở lại thẻ sau khi Hoàn tác hết hạn: ghi ở việc cần anh quyết |
| Nielsen 5, phòng lỗi | Đạt: xác nhận trước khi xoá, focus mặc định ở Huỷ |
| Nielsen 8, tối giản | Đạt: ẩn công cụ lọc khi trống, ô rỗng gọn trên Trang chủ |
| Nielsen 9, phục hồi lỗi | Đạt: thông báo lỗi nói rõ chưa xoá được và cần thử lại |
| Nhất quán token | Màu, cỡ chữ, khoảng cách, bo góc, bóng trong mockup đều qua biến CSS. Ngoại lệ: màu vẽ của mascot (chép nguyên từ `#tpl-mascot`), chữ thanh dưới 12 px và kích thước thành phần (icon, mascot, avatar, chiều cao tối thiểu) là giá trị sẵn có của app |

## Nguồn đã đọc

- `docs/spec/ban-giao-dev.md` mục 3, 7, 8, 10.10
- `src/styles/tokens.css`, `components.css`, `screens.css`, `overrides.css`, `layout.css`
- `src/screens/home.ts`, `notes.ts`, `tasks.ts`, `onboarding.ts`; `src/shell/index.ts`, `widgets.ts`; `src/overlays/modal.ts`; `src/core/toast.ts`, `announce.ts`; `src/data/sample.ts`; `index.html`
- Chuẩn tham chiếu theo hiểu biết sẵn có (không mở lại trang web trong phiên này): WCAG 2.2, WAI-ARIA APG (Dialog Modal), NN/g 10 Usability Heuristics, Laws of UX (Hick, Jakob), Design Tokens Format Module
