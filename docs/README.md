# Tài liệu Tawny

Trang này là mục lục mọi tài liệu trong `docs/`, cho người dùng và người phát triển. Mỗi dòng ghi trang dùng để làm gì, trang nào chỉ là spec gốc. Cài đặt và lệnh phát triển nằm ở [phat-trien.md](phat-trien.md) (tiếng Việt) và [README của repo](../README.md) (tiếng Anh).

## Tài liệu đang dùng

| Trang | Dành cho | Nội dung |
| --- | --- | --- |
| [install.md](install.md) | Người dùng | Tải, cài và mở Tawny lần đầu trên Mac, kèm đúng chữ macOS hiện (tiếng Việt, tiếng Anh) |
| [user-guide.md](user-guide.md) | Người dùng (tiếng Anh) | Bản tiếng Anh của hướng dẫn sử dụng |
| [architecture.md](architecture.md) | Người phát triển (tiếng Anh) | Tiến trình, kênh IPC, luồng ghi âm → whisper → tách người nói → tóm tắt, nơi lưu dữ liệu, ranh giới bảo mật |
| [phat-trien.md](phat-trien.md) | Người phát triển | Yêu cầu, cài đặt, lệnh dev, whisper.cpp, model tóm tắt, đóng gói macOS, kiểm thử, cấu trúc thư mục, lỗi hay gặp (trước đây là README) |
| [huong-dan-su-dung.md](huong-dan-su-dung.md) | Người dùng | Cài app, cấp quyền (micro, âm thanh của máy, lịch), chọn model AI, ghi âm, lịch và thẻ app họp, người nói, tóm tắt, xuất, phím tắt, xử lý sự cố |
| [desktop.md](desktop.md) | Người phát triển | Tham chiếu kỹ thuật bản desktop: whisper.cpp đóng gói, `dist:mac`, model AI trên mạng và cách lưu key, `tawny-helper` và quyền macOS, tách người nói, các bước kiểm thủ công |
| [reports/wer-2026-12-04.md](reports/wer-2026-12-04.md) | Người phát triển | Đo WER whisper.cpp tiếng Việt (`npm run test:wer`): model, ngôn ngữ, VAD, từ vựng; lý do giữ model và ngôn ngữ mặc định |
| [reports/live-latency-2026-12-23.md](reports/live-latency-2026-12-23.md) | Người phát triển | Độ trễ và WER của lời thoại trực tiếp trước và sau #330 (`npm run test:live-latency`) |
| [reports/live-latency-2026-12-29.md](reports/live-latency-2026-12-29.md) | Người phát triển | Độ trễ và WER khi cắt sớm và gửi kèm câu trước (#330), model lớn thật, bản ghi 30 phút, CPU của màn đang ghi (#329) |
| [reports/live-translation-2026-12-28.md](reports/live-translation-2026-12-28.md) | Người phát triển | Độ trễ, câu dịch, RAM và GPU của dịch trực tiếp với model thật (`npm run test:translate-latency`) |
| [reports/translate-after-meeting-2026-12-28.md](reports/translate-after-meeting-2026-12-28.md) | Người phát triển | Câu dịch ba chiều, thời gian dịch một giờ lời thoại và RAM với model thật (`npm run test:translate-note`) |
| [qa/test-plan.md](qa/test-plan.md), [qa/bugs.md](qa/bugs.md) | Người phát triển, QA | Kịch bản E2E theo nghiệp vụ trên bản desktop (`npm run test:e2e:qa`) và lỗi tìm được, mã QA-NNN |
| [icon-preview.html](icon-preview.html) | Người phát triển | So 3 mẫu icon trong `assets/icon/` |
| [writing-style.md](writing-style.md) | Người đóng góp | Luật viết tài liệu (STE, Google developer docs style) và lệnh kiểm câu dài |

## Spec gốc

Nguồn sự thật cho giao diện và hành vi. Không sửa các file này.

| Trang | Nội dung |
| --- | --- |
| [spec/index.html](spec/index.html) | Prototype giao diện |
| [spec/ban-giao-dev.md](spec/ban-giao-dev.md) | Bàn giao cho dev: màn hình, luồng, mô hình dữ liệu, ca kiểm thử |
| [spec/ca-kiem-thu.csv](spec/ca-kiem-thu.csv) | 118 ca kiểm thử (mục 10 của bàn giao), kèm mức ưu tiên |
| [spec/quyen-va-chinh-sach.md](spec/quyen-va-chinh-sach.md) | Quyền trình duyệt và hệ điều hành, cấu hình Electron, Luật Bảo vệ dữ liệu cá nhân, bản nháp chính sách |
| [spec/nghien-cuu-ghi-am.md](spec/nghien-cuu-ghi-am.md) | So sánh sản phẩm cùng loại, lý do chọn từng mặc định của phần ghi âm |
| [spec/ra-soat-desktop.md](spec/ra-soat-desktop.md) | Lịch sử 24 lượt rà soát: trạng thái tương tác, focus, phím tắt, trình đọc màn hình, tự phát hiện |

Spec viết cho prototype mở bằng Chrome, trước khi có bản desktop. Chỗ nào spec nói về trình duyệt, bản desktop có thể đã khác. Hành vi hiện tại của bản desktop: xem [desktop.md](desktop.md).

## Truy vết ca kiểm thử

Bảng ca kiểm thử với test và lỗi đã biết nằm ngoài `docs/`: [tests/TRACEABILITY.md](../tests/TRACEABILITY.md) và [tests/KNOWN_ISSUES.md](../tests/KNOWN_ISSUES.md).
