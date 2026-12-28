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
| GA-20 | Rút micro khi đang ghi | `e2e/recording/during.spec.ts` (chỉ ghi micro), `e2e/electron/mic-lost.spec.ts` (hai nguồn, cửa sổ nổi), `unit/mic-lost.test.ts` | Rút tai nghe USB thật: test bỏ thiết bị khỏi `enumerateDevices`, phát `ended` trên track đang thu và `devicechange` |
| GA-23 | Trình duyệt bị tắt đột ngột | `e2e/recording/during.spec.ts` | Force Quit Chrome thật với bản ghi 30 giây: test đóng trang giữa lúc ghi (~10 giây) rồi mở trang mới cùng hồ sơ |
| GA-26 | Tự xử lý, có whisper.cpp | `e2e/recording/after-stop.spec.ts` | Chạy với whisper.cpp và Ollama thật |
| GA-27 | Tự xử lý, không có whisper.cpp | `e2e/recording/after-stop.spec.ts` | Lời thoại từ nhận dạng của Chrome (test dùng lời thoại mẫu) |
| GA-32 | Tắt tự xử lý → Lưu | `e2e/recording/after-stop.spec.ts` | |
| PH-01 | Lịch → hiện thẻ | `e2e/recording/detect.spec.ts` | Lịch thật: test bật Google Calendar mô phỏng và nạp cuộc họp lúc 14:00 không phải ghi chú mẫu (`seedCalendarMeeting`) |
| PH-05 | Thẻ lịch → Ghi âm | `e2e/recording/detect.spec.ts` | |
| PH-07 | Thẻ lịch → Bỏ qua | `e2e/recording/detect.spec.ts` | |
| PH-21 | Cắm micro mới khi rảnh | `e2e/recording/detect.spec.ts` | Cắm tai nghe USB thật: test thêm thiết bị vào `enumerateDevices` rồi phát `devicechange` |

## AI · P1 Tóm tắt (TT), Chạy 2 model (SS), Hỏi đáp (HD), Model AI (AI), Onboarding (OB)

Chạy: `npm run test:e2e -- tests/e2e/ai/`. Môi trường chung ở `tests/e2e/ai/helpers.ts`: giờ đặt ở 2026-10-02 13:45 bằng `clock`, đặt lại dữ liệu rồi qua onboarding bằng giao diện (dùng `openApp` của `e2e/recording/helpers.ts`). Server trên máy giả lập bằng `page.route` theo đúng API: Ollama `GET /api/tags`, `POST /api/chat` (trả stream NDJSON nhiều mẩu); LM Studio `GET /v1/models`, `POST /v1/chat/completions` (trả SSE). Tắt server bằng `route.abort`, `ollama rm` giả lập bằng 404 "model not found". Lời thoại dài trên 9.000 ký tự (70 đoạn, chia 3 phần) nạp vào localStorage qua `addInitScript`.

| Mã ca | Nhánh | Test | Còn thủ công |
|---|---|---|---|
| TT-03 | Ollama, lời thoại ngắn | `e2e/ai/summary.spec.ts` | Ollama thật |
| TT-05 | Lời thoại dài, chia phần | `e2e/ai/summary.spec.ts` | Ollama thật với lời thoại dài thật |
| TT-06 | Lỗi giữa chừng → Chạy tiếp | `e2e/ai/summary.spec.ts` | Tắt rồi bật lại tiến trình Ollama thật (test huỷ request Phần 2 bằng `route.abort`) |
| TT-09 | Không gọi được server | `e2e/ai/summary.spec.ts` | Ollama chạy thiếu `OLLAMA_ORIGINS` (lỗi CORS thật); test chỉ giả lập server tắt |
| TT-13 | Mốc thời gian, có file ghi âm | `e2e/ai/summary-audio.spec.ts` | Nghe đúng đoạn bằng tai (test kiểm `currentTime` và audio đang phát; file ghi từ micro giả) |
| SS-06 | Cả hai xong | `e2e/ai/compare.spec.ts` | Hai model thật chạy song song trên cùng máy |
| SS-09 | Một bên lỗi | `e2e/ai/compare.spec.ts` | `ollama rm` thật (test trả 404 "model not found" cho model đó) |
| SS-12 | Chọn bản ở màn So sánh | `e2e/ai/compare.spec.ts` | Bấm Dùng bản này thì hộp So sánh đóng; nhãn Đang dùng kiểm khi mở lại So sánh |
| HD-01 | Mở Hỏi đáp | `e2e/ai/chat.spec.ts` | Nghe trình đọc màn hình đọc lời chào |
| HD-02 | Gợi ý, nhà cung cấp trên mạng | `e2e/ai/chat.spec.ts` | OpenAI thật (test giả tiến trình chính bằng `window.tawny.ai.chat`, không gọi mạng) |
| HD-05 | Ollama thật | `e2e/ai/chat.spec.ts` | Nhìn chữ hiện dần với Ollama thật (test ghi lại từng đoạn chữ dài dần trong bong bóng) |
| AI-01 | Chọn nhà cung cấp, chưa áp dụng | `e2e/ai/ai-settings.spec.ts` | |
| AI-03 | Kết nối thành công | `e2e/ai/ai-settings.spec.ts` | Ollama thật chạy với `OLLAMA_ORIGINS="*"` |
| AI-05 | Kết nối lỗi | `e2e/ai/ai-settings.spec.ts` | Ollama chạy thiếu `OLLAMA_ORIGINS` (lỗi CORS thật) |
| AI-06 | Lưu và dùng | `e2e/ai/ai-settings.spec.ts` | LM Studio thật bật Enable CORS |
| AI-08 | Model trên mạng khi Chỉ trên máy bật | `e2e/ai/ai-settings.spec.ts` | #275 bỏ công tắc: test kiểm thẻ OpenAI chọn được ngay, không hộp hỏi |
| OB-01 | Lần đầu mở app | `e2e/ai/onboarding.spec.ts` | Hai nhánh: mở lần đầu với dữ liệu trống, và sau Đặt lại dữ liệu demo |
| OB-04 | Chưa tích đồng ý | `e2e/ai/onboarding.spec.ts` | Nghe VoiceOver/NVDA đọc câu lỗi (test kiểm focus và mô tả truy cập của ô tích) |
| OB-05 | Tích đồng ý rồi bắt đầu | `e2e/ai/onboarding.spec.ts` | |
| OB-08 | Không hỏi lại | `e2e/ai/onboarding.spec.ts` | |

## P3 · Người dùng thật ngày đầu

Chạy: `npm run test:e2e -- tests/e2e/p3/`. Dùng lại `openApp`, `freshStart` và server giả lập của `e2e/recording/helpers.ts` và `e2e/ai/helpers.ts` (giờ đặt ở 2026-10-02 13:45). Cuộc họp trong lịch của người dùng (`n-cal-review-thiet-ke`, 14:00, id không thuộc `makeNotes`) nạp qua `addInitScript` bằng `seedCalendarMeeting`.

| Mã ca | Nhánh | Test | Còn thủ công |
|---|---|---|---|
| OB-02 | Nhập tên ở onboarding | `e2e/p3/real-user.spec.ts` | |
| OB-07 | Lịch sau onboarding | `e2e/p3/real-user.spec.ts` | |
| PH-02 | Lịch tắt → không có thẻ | `e2e/p3/real-user.spec.ts` | |
| PH-03 | Lịch bật, tắt "Cuộc họp trong lịch" → không có thẻ | `e2e/p3/real-user.spec.ts` | |
| (P3) | Trang chủ › Ghi âm → Dừng → Vừa họp xong và đường chấm của ngày có ghi chú vừa ghi | `e2e/p3/real-user.spec.ts` | Ghi bằng micro thật và whisper.cpp thật (test dùng micro giả, lời thoại mẫu và Ollama giả lập) |
| (P3) | Tìm theo lời thoại ở ô tìm ghi chú và ⌘K | `e2e/p3/real-user.spec.ts` | |

## P13 · Menubar, popup nổi và tự dừng ghi

Chạy: `npm run test:e2e -- tests/e2e/electron/menubar-popup.spec.ts tests/e2e/audit/recording.spec.ts` và `npm test`. Spec Electron dùng helper giả `fake-helper.mjs` (`FAKE_HELPER_MODE=mic-users`, app giữ micro đọc từ `FAKE_MIC_FILE`), micro giả, giờ đóng băng 09:15, không có ghi chú mẫu và lịch. Trạng thái menubar đọc từ tin `tawny:rec-state` trong tiến trình chính.

| Mã ca | Nhánh | Test | Còn thủ công |
|---|---|---|---|
| GA-21 | Im lặng lâu: không hỏi, tự dừng và lưu kèm thông báo (không còn hộp hỏi 30 giây) | `e2e/audit/recording.spec.ts`, `unit/auto-stop.test.ts` | Im lặng thật 15 phút trên máy thật |
| (P13) | Mặc định im lặng 15 phút; máy đã lưu mức khác thì giữ; đo tiếng khi cửa sổ ẩn (không có `requestAnimationFrame`) | `unit/auto-stop.test.ts` | |
| (P13) | Ghi chú gắn lịch quá giờ kết thúc 5 phút và im 2 phút thì dừng | `unit/auto-stop.test.ts` | Lịch thật trên máy Mac |
| (P13) | Máy ngủ thì dừng và lưu | `unit/auto-stop.test.ts` | Gập máy thật khi đang ghi (test phát sự kiện `suspend` giả) |
| (P13) | Đóng cửa sổ chính: app vẫn chạy, renderer không bị huỷ; `activate` hiện lại đúng cửa sổ đó | `e2e/electron/menubar-popup.spec.ts`, `unit/window-life.test.ts` | Bấm nút đỏ, ⌘W, ⌘Q và icon Dock thật |
| (#288) | Thẻ nổi: tên app và cuộc họp trong lịch, một nút chính, một dòng chữ, tự ẩn sau 10 giây, không lấy focus, một thẻ mỗi cuộc họp | `e2e/electron/meeting-detect.spec.ts`, `unit/detect-popup.test.ts`, `unit/popup-page.test.ts`, `unit/meeting-popup.test.ts` | Bấm thật trên thẻ khi Zoom toàn màn hình; con trỏ vẫn ở Zoom; chia sẻ màn hình không thấy thẻ |
| (#288) | Ghi lại: ghi trong 2 giây, lời thoại ở đúng chỗ thẻ, dừng thì không mở cửa sổ chính | `e2e/electron/meeting-detect.spec.ts`, `unit/detect-popup.test.ts`, `unit/recording.test.ts` | Âm thanh thật của cuộc họp |
| (#288) | Thẻ nổi tắt: thông báo macOS có Ghi lại và Bỏ qua; macOS không hiện được thì về thẻ nổi | `e2e/electron/meeting-detect.spec.ts`, `unit/meeting-notice.test.ts`, `unit/detect-popup.test.ts` | Thông báo macOS thật và nút trên thông báo |
| (#288) | Hỏi, Luôn ghi, Không ghi cho từng app; chuyển lựa chọn cũ một lần | `e2e/electron/meeting-detect.spec.ts`, `unit/detect-popup.test.ts`, `unit/migrate.test.ts` | |
| (#288) | Đang ghi, app họp nhả micro: hỏi sau 3 giây, bản ghi chạy tiếp | `e2e/electron/meeting-detect.spec.ts`, `e2e/electron/menubar-popup.spec.ts`, `unit/meeting-end.test.ts` | Rời phòng Zoom, Google Meet thật |
| (#328, check 1, 2) | Đang ghi, rời cửa sổ chính thì lời thoại hiện trong 1 giây, không lấy focus; quay lại thì ẩn | `unit/companion.test.ts`, `unit/meeting-popup.test.ts`, `e2e/electron/companion.spec.ts` | Gõ trong app khác khi cửa sổ hiện và khi bấm ngôi sao |
| (#328, check 3–5) | Tên người nói theo mức âm, không nhấp nháy, cả hai cùng nói; một nguồn thì không có tên | `unit/voices.test.ts`, `unit/companion.test.ts`, `unit/popup-page.test.ts` | Giọng thật |
| (#328, check 6) | Im lặng: sóng không vẽ, 12 giây thì thành viên, câu mới thì mở thẻ | `unit/popup-page.test.ts`, `e2e/electron/companion.spec.ts` | |
| (#328, check 7) | Kéo thì vào góc gần nhất, nhớ góc và màn hình | `unit/popup-place.test.ts`, `unit/meeting-popup.test.ts`, `e2e/electron/companion.spec.ts` | Hai màn hình thật |
| (#328, check 8) | Hiện trên app họp toàn màn hình | | App họp toàn màn hình thật |
| (#328, check 9, 10) | Dừng ghi thì báo đang viết rồi kết quả, không có thông báo thứ hai; lỗi thì nói phần đã lưu và có Thử lại | `unit/companion.test.ts`, `unit/popup-page.test.ts` | |
| (#328, check 11) | Câu dài hiện đủ, nút và chữ nằm trong khung ở mọi trạng thái, sáng và tối | `e2e/electron/companion.spec.ts` | |
| (#328, check 12, 13) | Giảm chuyển động: sóng không vẽ; lời thoại không nằm trong live region | `unit/popup-page.test.ts` | VoiceOver khi ghi 2 phút |
| (#328) | Mọi nút của cửa sổ có trong menu icon menubar | `unit/tray-model.test.ts`, `e2e/electron/menubar-popup.spec.ts` | |
| (#287, mục 3) | Sau cuộc họp: dịch cả lời thoại, ba cách xem, dấu khác phụ đề, sao chép và xuất theo cách xem | `unit/translate-note.test.ts`, `e2e/electron/translate.spec.ts`, `e2e/translate-view.spec.ts` | Cuộc họp thật, giọng người thật |
| (#287, mục 3) | Sửa, gộp, chép lại, tách người nói, thoát app, ghi bản mới, xoá ghi chú, xoá dữ liệu, khôi phục bản sao lưu trong lúc dịch | `unit/translate-note.test.ts`, `unit/translate-server.test.ts`, `e2e/electron/translate.spec.ts` | |
| (#287, mục 4) | Tên và thuật ngữ: lấy từ lịch, tiêu đề, ghi chú; "ランさん" thành "Lan"; mọi tên còn nguyên trong bản dịch | `unit/translate-terms.test.ts`, `unit/translate-ui.test.ts`, `wer/translate-note.test.ts` | |
| (#287, tiếng Nhật) | Tự nhận tiếng Nhật của "Người khác", mỗi track một ngôn ngữ; dòng tiếng Nhật không bị dồn làm một | `unit/others-lang.test.ts`, `unit/track-file.test.ts`, `unit/whisper-lang.test.ts`, `unit/whisper-lines-ja.test.ts` | Người Nhật nói thật |
| (P13) | Zoom nhả rồi bật lại micro trong 1 giây: vẫn ghi | `e2e/electron/menubar-popup.spec.ts`, `unit/meeting-end.test.ts` | |
| (P13) | Slack, Webex, FaceTime, Firefox, Brave được coi là app họp | `unit/meeting-detect.test.ts` | Slack huddle, Webex, FaceTime thật |
| (P13) | Icon menubar: icon, đồng hồ, menu theo trạng thái; Bắt đầu ghi, Dừng ghi | `unit/tray-model.test.ts`, `unit/menubar.test.ts` | Toàn bộ trên menubar macOS thật: Playwright không chụp hay bấm được Tray |
