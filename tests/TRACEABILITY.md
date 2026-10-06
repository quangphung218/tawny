# Truy vết ca kiểm thử

Mã ca lấy từ `docs/spec/ca-kiem-thu.csv` (chi tiết ở `docs/spec/ban-giao-dev.md` mục 10). Cột "Còn thủ công" ghi phần mà test tự động chỉ giả lập được, cần kiểm lại bằng tay trên máy thật trước khi phát hành.

## P1 · Ghi âm (GA) và Tự phát hiện (PH)

Chạy: `npm run test:e2e -- tests/e2e/recording/`. Môi trường chung ở `tests/e2e/recording/helpers.ts`: Chromium với micro giả (`--use-fake-device-for-media-stream`, `--use-fake-ui-for-media-stream`), quyền micro cấp qua context, giờ đặt ở 2026-10-02 13:45 bằng `clock`, đặt lại dữ liệu rồi qua onboarding bằng giao diện, whisper.cpp `/inference` và Ollama `/api/chat` giả lập bằng `page.route`.

| Mã ca | Nhánh | Test | Còn thủ công |
|---|---|---|---|
| GA-01 | Chưa hỏi → Cho phép | `e2e/recording/permission.spec.ts` | Hộp xin quyền thật của trình duyệt (cờ fake-ui tự chọn Cho phép) |
| GA-03 | Chưa hỏi → Từ chối | `e2e/recording/permission.spec.ts` | Bấm Chặn ở hộp thật của trình duyệt: Chromium không cho context đặt quyền "Chặn", test giả lập bằng `getUserMedia` ném `NotAllowedError` |
| GA-08 | Lần ghi đầu | `e2e/recording/precheck.spec.ts` | Thanh mức âm theo giọng nói thật (test dùng tiếng bíp của micro giả) |
| GA-09 | Chưa tích "đã báo mọi người" | `e2e/recording/precheck.spec.ts` | Nghe VoiceOver/NVDA đọc câu lỗi (test kiểm nội dung `#sr-live`, focus và `aria-invalid`) |
| GA-10 | Lần ghi sau, không đổi gì | `e2e/recording/precheck.spec.ts` | |
| GA-15 | Ghi từ thẻ phát hiện | `e2e/recording/precheck.spec.ts` | |
| GA-17 | Đếm ngược → hết giờ | `e2e/recording/during.spec.ts` | |
| GA-20 | Rút micro khi đang ghi | `e2e/recording/during.spec.ts` | Rút tai nghe USB thật: test bỏ thiết bị khỏi `enumerateDevices`, phát `ended` trên track đang thu và `devicechange` |
| GA-23 | Trình duyệt bị tắt đột ngột | `e2e/recording/during.spec.ts` | Force Quit Chrome thật với bản ghi 30 giây: test đóng trang giữa lúc ghi (~10 giây) rồi mở trang mới cùng hồ sơ |
| GA-26 | Tự xử lý, có whisper.cpp | `e2e/recording/after-stop.spec.ts` | Chạy với whisper.cpp và Ollama thật |
| GA-27 | Tự xử lý, không có whisper.cpp | `e2e/recording/after-stop.spec.ts` | Lời thoại từ nhận dạng của Chrome (test dùng lời thoại mẫu) |
| GA-32 | Tắt tự xử lý → Lưu | `e2e/recording/after-stop.spec.ts` | |
| PH-01 | Lịch → hiện thẻ | `e2e/recording/detect.spec.ts` | |
| PH-05 | Thẻ lịch → Ghi âm | `e2e/recording/detect.spec.ts` | |
| PH-07 | Thẻ lịch → Bỏ qua | `e2e/recording/detect.spec.ts` | |
| PH-21 | Cắm micro mới khi rảnh | `e2e/recording/detect.spec.ts` | Cắm tai nghe USB thật: test thêm thiết bị vào `enumerateDevices` rồi phát `devicechange` |
