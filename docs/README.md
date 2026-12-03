# Tài liệu Cú Nốt

Mục lục mọi tài liệu trong `docs/`: trang nào đang dùng để làm gì, trang nào chỉ là spec gốc hay báo cáo lịch sử. Cài đặt và lệnh phát triển nằm ở [phat-trien.md](phat-trien.md) (tiếng Việt) và [README của repo](../README.md) (tiếng Anh).

## Tài liệu đang dùng

| Trang | Dành cho | Nội dung |
| --- | --- | --- |
| [user-guide.md](user-guide.md) | Người dùng (tiếng Anh) | Bản tiếng Anh của hướng dẫn sử dụng |
| [architecture.md](architecture.md) | Người phát triển (tiếng Anh) | Tiến trình, kênh IPC, luồng ghi âm → whisper → tách người nói → tóm tắt, nơi lưu dữ liệu, ranh giới bảo mật |
| [phat-trien.md](phat-trien.md) | Người phát triển | Yêu cầu, cài đặt, lệnh dev, whisper.cpp, model tóm tắt, đóng gói macOS, kiểm thử, cấu trúc thư mục, lỗi hay gặp (trước đây là README) |
| [huong-dan-su-dung.md](huong-dan-su-dung.md) | Người dùng | Cài app, cấp quyền (micro, âm thanh của máy, lịch), chọn model AI, ghi âm, lịch và thẻ app họp, người nói, tóm tắt, xuất, phím tắt, xử lý sự cố |
| [desktop.md](desktop.md) | Người phát triển | Tham chiếu kỹ thuật bản desktop: whisper.cpp đóng gói, `dist:mac`, model AI trên mạng và cách lưu key, `cunot-helper` và quyền macOS, tách người nói, các bước kiểm thủ công |
| [thu-nghiem/hop-60-phut.md](thu-nghiem/hop-60-phut.md) | Người phát triển | Hướng dẫn và bảng ghi buổi thử họp 60 phút trên CuNot.app: bộ nhớ renderer phút 0/15/30/60, script `scripts/mem-sample.mjs` |
| [thu-nghiem/v02-may-that.md](thu-nghiem/v02-may-that.md) | Người phát triển | Checklist thử 0.2 trên CuNot.app: âm thanh Zoom/Meet, quyền sau khi build lại, dán Slack, lịch Mac, thẻ app họp, RAM/CPU họp 60 phút có tách người nói |
| [qa/test-plan.md](qa/test-plan.md), [qa/bugs.md](qa/bugs.md) | Người phát triển, QA | Kịch bản E2E theo nghiệp vụ trên bản desktop (`npm run test:e2e:qa`) và lỗi tìm được, mã QA-NNN |
| [icon-preview.html](icon-preview.html) | Người phát triển | So 3 mẫu icon trong `assets/icon/` |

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

Spec viết cho prototype mở bằng Chrome, trước khi có bản desktop. Chỗ nào spec nói về trình duyệt, bản desktop có thể đã khác; hành vi hiện tại của bản desktop xem [desktop.md](desktop.md).

## Báo cáo và bằng chứng (lịch sử)

Ghi lại kết quả của từng việc tại thời điểm làm. Không cập nhật theo code mới; muốn biết hành vi hiện tại, đọc tài liệu đang dùng ở trên.

| Trang | Việc | Nội dung |
| --- | --- | --- |
| [e2e-gap-audit.md](e2e-gap-audit.md) | T104 đến T106 | Đối chiếu 118 ca CSV với test e2e, lỗi tìm được và trạng thái sửa |
| [audit-real-pipeline-packaging.md](audit-real-pipeline-packaging.md) | T99, T100 | Rà luồng ghi âm → whisper → tóm tắt và bản đóng gói macOS, checklist kiểm tay |
| [reports/p6-kiem-tra-offline.md](reports/p6-kiem-tra-offline.md) | P6 | Kết quả e2e offline (≥114/118 ca CSV, `main-flow.spec.ts`), `npm test`, typecheck |
| [reports/p7-het-phan-gia.md](reports/p7-het-phan-gia.md) | P7 | Bằng chứng hết phần giả: xoá `src/ai/sample.ts`, ẩn OpenAI Whisper và Deepgram, Kết nối thử lại khi 503/429, e2e ≥114/118 ca CSV |
| [reports/p28/tong-hop.md](reports/p28/tong-hop.md) | P28 | Review bản 0.1: bảng lỗi P0/P1/P2, ảnh khoanh lỗi, số đo hiệu năng, kế hoạch sửa theo đợt, checklist chạy tay |
| [NOTES-refactor.md](NOTES-refactor.md) | Giai đoạn 1 | Ghi chú khi tách module từ prototype, các điểm nghi là lỗi lúc đó |
| [p3-evidence/README.md](p3-evidence/README.md) | P3 | Ảnh lỗi bản desktop trước khi sửa |
| [p4-evidence/README.md](p4-evidence/README.md) | P4 | Kết quả thử trên máy thật: âm thanh của máy, whisper, Ollama |
| [p5-evidence/README.md](p5-evidence/README.md) | P5 | Ảnh trước, sau của màn Model AI (bỏ model mặc định) |
| [p9-evidence/README.md](p9-evidence/README.md) | P9 | Ảnh trước, sau của nhãn nhập tại chỗ, dải AI gợi ý thư mục và mục Nhãn ở màn Ghi chú |
| [p13-evidence/README.md](p13-evidence/README.md) | P13 | Ảnh sau của tự dừng 3 giây khi app họp tắt micro, popup nổi sáng/tối và ảnh trước, sau của công tắc popup trong Cài đặt |
| [t96-evidence/README.md](t96-evidence/README.md) | T96 | Ảnh trước, sau của trạng thái focus và viền (`src/styles/states.css`) |
| [t101-evidence/README.md](t101-evidence/README.md) | T101 | Ảnh trước, sau của lỗi vỡ khung app sau khi Lưu model |
| [t111-evidence/README.md](t111-evidence/README.md) | T111 | Ảnh trước, sau của hộp So sánh hai bản tóm tắt bị tràn cột khi tên model dài |
| [t112-evidence/README.md](t112-evidence/README.md) | T112 | Ảnh trước, sau khi thay bốn thư mục cố định bằng thư mục người dùng tự tạo |
| [t113-evidence/README.md](t113-evidence/README.md) | T113 | Ảnh trước, sau khi thao tác thư mục chuyển từ hộp thoại sang menu sổ cạnh nút … và sửa tại chỗ |
| [t114-evidence/README.md](t114-evidence/README.md) | T114 | Dãy khung hình trước, sau khi chuyển thư mục ở màn Ghi chú không còn chớp trắng hay giật danh sách |
| [t115-evidence/README.md](t115-evidence/README.md) | T115 | Dãy khung hình trước, sau khi bấm thư mục ở thanh bên từ Trang chủ: danh sách hiện đủ ngay, không so le từng dòng |

Truy vết ca kiểm thử với test nằm ngoài `docs/`: `tests/TRACEABILITY.md` và `tests/KNOWN_ISSUES.md`.
