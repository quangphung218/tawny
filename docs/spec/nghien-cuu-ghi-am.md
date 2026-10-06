# Ghi âm và quyền ghi âm — nghiên cứu cho Cú Nốt

Ngày: 05/10/2026 · Phạm vi: bản cá nhân, chạy trên trình duyệt · File thiết kế: `index.html`

---

## 1. Thị trường đang làm gì

| Sản phẩm | Đáng học | Cần tránh |
|---|---|---|
| Granola | Không có bot vào cuộc họp; thu cả micro và âm thanh máy; xoá audio sau khi có lời thoại | Mặc định không báo cho người khác. Bị kiện ngày 30/7/2026 vì điều này |
| Fathom | Luật tự ghi: mọi cuộc họp, chỉ họp với người ngoài, hoặc chỉ ghi tay; ẩn cuộc họp nhạy cảm bằng nhãn lịch | |
| Fireflies | Tự xoá cuộc họp; luật ghi theo từ khoá; giới hạn ai xem được bản tóm tắt | |
| Otter | | Mặc định tự vào và ghi mọi cuộc họp trong lịch, gửi bản ghi cho mọi người. Nhiều trường đại học đã cảnh báo |
| Plaud | Chế độ ghi trực tiếp và ghi cuộc gọi; từ điển theo ngành; tách người nói; tự nhận ngôn ngữ | |

**Bài học cho Cú Nốt**

- Quyền riêng tư phải là **mặc định**, không phải tuỳ chọn ẩn.
- Người dùng cần biết rõ **đang thu tiếng từ đâu**, **file nằm ở đâu**, **bao giờ thì file bị xoá**.
- Không tự ghi theo lịch. Với bản cá nhân, luôn để người dùng tự bấm ghi.

---

## 2. Luồng ghi âm

```
Bấm Ghi âm
  → (1) Giải thích quyền micro      chỉ hiện khi trình duyệt chưa được cho phép
  → (2) Kiểm tra trước khi ghi       micro, mức âm, nguồn thu, bộ nhớ, báo người dự
  → (3) Đếm ngược 3 giây             có nút Huỷ, phím Esc
  → (4) Đang ghi                     tạm dừng, đánh dấu, đổi người nói
  → (5) Xem lại sau khi ghi          đặt tên người nói, giữ hay xoá file
  → Tóm tắt cuộc họp
```

| Bước | Vì sao cần | Xử lý lỗi |
|---|---|---|
| 1. Giải thích quyền | Trình duyệt chỉ hỏi một lần. Nếu người dùng bấm Chặn thì rất khó mở lại, nên phải giải thích trước khi trình duyệt hỏi | Bị chặn: hướng dẫn mở lại theo đúng trình duyệt đang dùng (Chrome, Edge, Firefox, Safari) |
| 2. Kiểm tra | Tránh họp xong mới biết micro bị tắt tiếng hoặc chọn nhầm micro | Không nghe thấy tiếng trong 4 giây: báo ngay. Micro đã chọn bị rút: chuyển về micro mặc định |
| 3. Đếm ngược | Có thời gian nói câu xin phép và chuẩn bị | Tắt được trong Cài đặt |
| 4. Đang ghi | Ghi dài rất dễ gặp sự cố | Xem mục 4 |
| 5. Xem lại | Trình duyệt chưa tách được giọng nên cần đặt tên người nói; người dùng chủ động chọn giữ hay xoá audio | Lưu file thất bại: tự tải file về máy |

---

## 3. Cấu hình

| Nhóm | Mục | Mặc định | Lý do chọn mặc định |
|---|---|---|---|
| Micro và quyền | Trạng thái quyền micro | Đọc từ trình duyệt | Người dùng thấy ngay vì sao không ghi được |
| | Micro dùng để ghi | Mặc định của máy | Đổi tai nghe thì vẫn ghi được |
| | Nguồn thu | Chỉ micro | Thu âm thanh tab cần thêm quyền chia sẻ tab, chỉ bật khi cần |
| Ghi âm | Chất lượng | Chuẩn (64 kbps, khoảng 28 MB mỗi giờ) | Đủ rõ lời nói, một năm họp vẫn vừa bộ nhớ |
| | Lọc tiếng ồn, khử vọng, tự cân âm lượng | Bật | Phù hợp họp bằng loa laptop |
| | Kiểm tra trước khi ghi | Bật | Có thể bỏ qua ngay trong bước kiểm tra |
| | Đếm ngược 3 giây | Bật | |
| | Tự dừng khi im lặng | 10 phút | Lỡ quên tắt sau họp. Báo trước 30 giây |
| | Giới hạn mỗi lần ghi | 3 giờ | Chặn file quá lớn |
| Lời thoại | Ngôn ngữ | Tiếng Việt | |
| | Phân biệt người nói | Bật | Đổi người nói ngay khi ghi; đặt tên lại khi xem lại |
| | Từ điển riêng | Trống | Tên riêng, thuật ngữ hay bị nghe nhầm |
| Quyền riêng tư | Nhắc báo người dự họp | Bật | Bắt buộc tích "đã báo" mới bắt đầu ghi được |
| | Câu thông báo | Có sẵn, sửa được | Sao chép vào khung chat cuộc họp |
| | Tự xoá file ghi âm | Không bao giờ | Không xoá dữ liệu khi người dùng chưa chọn |
| | Bộ nhớ trình duyệt | Đọc từ trình duyệt | Biết lúc nào sắp đầy |

---

## 4. Bảo vệ trong lúc ghi

| Sự cố | Cách xử lý trong prototype |
|---|---|
| Đóng tab hoặc tải lại trang | Trình duyệt hỏi xác nhận trước khi rời trang |
| Trình duyệt bị tắt đột ngột | Cứ 5 giây lưu phần đã ghi một lần. Mở lại app sẽ hỏi có khôi phục không |
| Máy tắt màn hình khi họp lâu | Giữ màn hình sáng trong lúc ghi |
| Rút micro | Dừng và lưu phần đã ghi, rồi báo cho người dùng |
| Quên tắt ghi | Im lặng quá lâu thì hỏi, 30 giây không trả lời thì tự dừng |
| Ghi quá dài | Đến giới hạn thì tự dừng và lưu |
| Micro đang được app khác dùng | Thông báo riêng, hướng dẫn đóng app đó |
| Ngừng chia sẻ tab giữa chừng | Ghi tiếp bằng micro và báo cho người dùng |

---

## 5. Những gì chạy thật và những gì là mô phỏng

| Chạy thật trên trình duyệt | Mô phỏng (dữ liệu mẫu) |
|---|---|
| Đọc trạng thái quyền, chọn micro, đo mức âm | Tự tách người nói (hiện đổi người nói bằng tay) |
| Lọc tiếng ồn, khử vọng, tự cân âm lượng, chất lượng ghi | Từ điển riêng tác động lên kết quả của model |
| Thu thêm âm thanh tab (Chrome, Edge) | Lời thoại của file tải lên |
| Bộ nhớ trống, giữ màn hình sáng, cảnh báo đóng tab | Kết nối tới model AI |
| Lưu từng phần, khôi phục, tự dừng, giới hạn thời lượng | |
| Đánh dấu khoảnh khắc, tải file lên, tự xoá theo hạn | |

---

## 6. Gợi ý cho giai đoạn sau

| Ưu tiên | Đề xuất |
|---|---|
| P1 | Gọi API thật cho model chuyển giọng nói khi đã nhập key. Gửi kèm từ điển riêng |
| P1 | Tách người nói tự động (Deepgram, AssemblyAI hoặc pyannote chạy trên máy) |
| P2 | Bản desktop (Tauri hoặc Electron) để thu âm thanh hệ thống mà không cần chia sẻ tab |
| P2 | Mã hoá file ghi âm trên máy bằng mật khẩu |
| P3 | Cắt đoạn đầu và cuối file sau khi ghi |

---

## Nguồn

- [Granola — Getting consent](https://docs.granola.ai/help-center/consent-security-privacy/getting-consent)
- [Granola bị kiện vì ghi âm không báo](https://runtimewire.com/article/granola-sued-bot-free-meeting-capture-ai-training)
- [Avoma — Luật đồng ý ghi âm và các lựa chọn thay Granola](https://www.avoma.com/blog/best-granola-alternatives)
- [Fireflies — Advanced Settings](https://guide.fireflies.ai/collections/9331087199-advanced-settings)
- [Fathom — Settings](https://help.fathom.video/en/articles/3239617)
- [Carleton — Otter notetaker](https://www.carleton.edu/ai/blog/an-uninvited-guest-what-you-should-know-about-otter-ais-notetaker/)
- [Plaud Note](https://global.plaud.ai/pages/plaud-note)
