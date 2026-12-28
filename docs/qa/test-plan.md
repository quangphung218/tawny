# Test plan QA: Tawny bản desktop

Bản đồ nghiệp vụ → kịch bản E2E, viết từ góc nhìn người dùng văn phòng không dùng Terminal. Kết quả mong đợi lấy từ `docs/spec/`, `docs/huong-dan-su-dung.md` (hành vi bản desktop) và quyết định của anh ngày 23/10 (bước "Kết nối model" lúc mở lần đầu), không lấy từ code hiện tại.

- Bản test: app Electron (`dist/` + `dist-electron/`) lái bằng Playwright `_electron`. Không có kịch bản nào chạy trên bản web.
- Lệnh chạy: `npm run test:e2e:qa` (config `playwright.qa.config.ts`, 2 worker). Không nằm trong `npm run test:e2e`.
- Lỗi tìm được: `docs/qa/bugs.md`. Test đỏ vì lỗi sản phẩm giữ đỏ, đánh dấu `knownBug('QA-NNN')` (lỗi mới) hoặc `knownBug('P28-xx')` / `knownBug('NAVI-n')` (lỗi đã ghi trước đợt QA này, giữ mã gốc làm định danh).

## Ưu tiên

- **P0**: luồng chính; hỏng là người dùng không làm được việc hoặc mất dữ liệu.
- **P1**: nhánh lỗi người dùng hay gặp (bỏ trống, huỷ giữa chừng, mất mạng, model lỗi, đóng app).
- **P2**: biên (Unicode, tên dài, emoji, phím tắt trong ô nhập).

## Môi trường giả lập

| Thứ | Cách giả | Ghi chú |
| --- | --- | --- |
| Micro | Cờ Chromium `--use-fake-device-for-media-stream` (tiếng bíp) | Từ chối quyền: `getUserMedia` ném `NotAllowedError` |
| whisper.cpp đóng gói | `TAWNY_WHISPER_BIN` trỏ tới whisper-server giả (`tests/e2e/electron/fake-whisper-server.mjs`, bản lỗi ở `tests/e2e/qa/fake-whisper.mjs`) | Không chạy whisper thật |
| Ollama | Server HTTP thật trên `127.0.0.1` cổng ngẫu nhiên (`tests/e2e/qa/fake-ollama.ts`): bình thường, chưa có model, model bị xoá (404), trả sai định dạng, tắt | Người dùng gõ địa chỉ vào ô **Địa chỉ máy chủ** |
| Mất mạng | `net.fetch` của tiến trình chính chỉ cho qua `127.0.0.1` | Như `tests/e2e/electron/local-ai.spec.ts` |
| Tắt ngang | `SIGKILL` tiến trình Electron rồi mở lại cùng `TAWNY_USER_DATA` | Như Force Quit, hết pin, kernel panic |
| Ổ đầy | `IDBObjectStore.put` của kho `clips` ném `QuotaExceededError` | Chỉ giả được ổ đầy phía IndexedDB |
| Tải file về | `will-download` của session ghi tên file và lưu vào thư mục tạm | Không có hộp Lưu của macOS |

## 1. Lần đầu mở và kết nối model (FR)

| Mã | Ưu tiên | Mục tiêu người dùng | Điều kiện đầu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- | --- |
| FR-01 | P0 | Bắt đầu dùng app | Dữ liệu trống | Gõ tên "Nguyễn Thị Hương", Tiếp tục, tích đồng ý, Đồng ý và tiếp tục, Để sau (micro), Để sau, bắt đầu dùng Tawny | Trang chủ chào "Nguyễn Thị Hương"; mở lại app không hỏi lại | `first-run.spec.ts` |
| FR-02 | P1 | Bấm tiếp khi chưa tích đồng ý | Bước 2 / 4 | Bấm Đồng ý và tiếp tục | Không qua; dòng "Tích vào ô này để bắt đầu dùng Tawny." hiện, focus vào ô tích | `first-run.spec.ts` |
| FR-03 | P2 | Tên có dấu, emoji, khoảng trắng thừa | Bước 1 / 4 | Gõ "  Nguyễn Thị Hương 🌸  " | Lưu "Nguyễn Thị Hương 🌸", không có ký tự vỡ | `first-run.spec.ts` |
| FR-04 | P1 | Bỏ trống tên | Bước 1 / 4 | Không gõ tên, đi tiếp | Trang chủ không gọi người dùng là "bạn" như tên riêng; Cài đặt › Tài khoản không có chữ "bạn" | `first-run.spec.ts` (P28-D5) |
| FR-05 | P0 | Biết phải kết nối model trước khi tóm tắt | Vừa qua onboarding, chưa có model | Xem Trang chủ, thẻ Bắt đầu | Có bước/nhắc "Kết nối model" dẫn tới Model AI (quyết định 23/10) | `first-run.spec.ts` (NAVI-2) |
| FR-06 | P0 | Kết nối Ollama đang chạy | Ollama giả có 2 model | Model AI › Ollama › sửa địa chỉ › Kết nối › chọn model › Lưu | Nhãn "Đã kết nối · 2 model"; mở lại app vẫn giữ model | `model-connect.spec.ts` |
| FR-07 | P1 | Kết nối khi Ollama chưa mở | Không có server | Bấm Kết nối | Báo lỗi bằng lời người thường hiểu, có việc cần làm tiếp; không treo | `model-connect.spec.ts` |
| FR-08 | P1 | Ollama mở nhưng chưa tải model nào | Ollama giả, danh sách rỗng | Bấm Kết nối | Báo chưa có model, không cho Lưu model rỗng | `model-connect.spec.ts` |
| FR-09 | P1 | Gõ sai địa chỉ (thiếu `http://`, khoảng trắng) | | Gõ " 127.0.0.1:PORT " rồi Kết nối | Hoặc tự sửa và kết nối được, hoặc báo địa chỉ sai rõ ràng | `model-connect.spec.ts` |
| FR-10 | P1 | Dùng model trên mạng khi mất mạng | Google, mất mạng | Dán key giả, Kết nối | Báo không tới được máy chủ; key không ghi ra file/log | `model-connect.spec.ts` |

## 2. Ghi âm cuộc họp (GA)

| Mã | Ưu tiên | Mục tiêu | Điều kiện đầu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- | --- |
| GA-Q01 | P0 | Ghi một cuộc họp | whisper giả, Ollama giả đã chọn model | Trang chủ › Ghi âm ngay › hộp kiểm tra › Bắt đầu ghi › 4 giây › Dừng ghi | Có file ghi âm, lời thoại, bản tóm tắt, việc cần làm; mở lại app vẫn đủ | `recording.spec.ts` |
| GA-Q02 | P0 | Tạm dừng rồi tiếp tục | Đang ghi | Tạm dừng 3 giây, Tiếp tục, Dừng | Đồng hồ đứng yên khi tạm dừng; thời lượng file không gồm lúc tạm dừng | `recording.spec.ts` |
| GA-Q03 | P1 | Huỷ ở hộp kiểm tra trước khi ghi | Trang chủ | Ghi âm ngay › Huỷ | Không ghi; không để lại ghi chú rác "Ghi âm hh:mm" | `recording.spec.ts` (P28-U5, đã sửa ở #232) |
| GA-Q04 | P1 | Bấm Ghi âm hai lần thật nhanh | Trang chủ | Bấm đúp Ghi âm ngay | Chỉ một ghi chú, một bản ghi | `recording.spec.ts` |
| GA-Q05 | P1 | macOS chặn micro | `getUserMedia` ném `NotAllowedError` | Ghi âm ngay › Bắt đầu ghi | Báo micro bị chặn và cách mở lại trong Cài đặt hệ thống; không kẹt ở trạng thái đang ghi | `recording.spec.ts` |
| GA-Q06 | P0 | Đóng cửa sổ khi đang ghi | Đang ghi | Bấm nút đóng cửa sổ | Cửa sổ ẩn, vẫn ghi; mở lại thấy đồng hồ chạy tiếp | `recording.spec.ts` |
| GA-Q07 | P0 | App bị tắt ngang khi đang ghi | Đang ghi 5 giây | SIGKILL, mở lại | Hỏi khôi phục bản ghi dở | `data-loss.spec.ts`, `renderer-crash.spec.ts` (#303) |
| GA-Q08 | P0 | Ổ đầy lúc Dừng ghi | Kho `clips` ném `QuotaExceededError` | Ghi 3 giây, Dừng | Báo không lưu được và tải file ghi âm về máy, không mất bản ghi | `data-loss.spec.ts` |
| GA-Q09 | P1 | Xoá ghi chú đang ghi | Đang ghi | ... › Xoá ghi chú | Dừng ghi trước hoặc chặn xoá; thanh "Đang ghi" không còn trỏ vào ghi chú đã xoá | `recording.spec.ts` |
| GA-Q10 | P1 | Rời sang màn khác khi đang ghi | Đang ghi | Sang Ghi chú, Cài đặt, rồi bấm Dừng trên thanh dưới | Thanh "Đang ghi" có Quay lại và Dừng; dừng xong file thuộc đúng ghi chú | `recording.spec.ts` |

## 3. Lời thoại và tóm tắt (TT)

| Mã | Ưu tiên | Mục tiêu | Điều kiện đầu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- | --- |
| TT-Q01 | P0 | Tóm tắt khi chưa có model | Ghi chú có ghi chú tay, chưa chọn model | Bấm Tóm tắt cuộc họp | Hộp "Chưa chọn model tóm tắt" có nút Mở Model AI dẫn đúng chỗ | `summary.spec.ts` |
| TT-Q02 | P1 | Ollama tắt khi tóm tắt | Đã chọn model, server tắt | Bấm Tóm tắt | Báo không gọi được, có Thử lại; ghi chú tay giữ nguyên | `summary.spec.ts` |
| TT-Q03 | P1 | Model đã bị xoá (404) | Đã chọn model, server trả 404 | Bấm Tóm tắt | Báo model không còn, chỉ cách chọn model khác | `summary.spec.ts` |
| TT-Q04 | P1 | Model trả sai định dạng | Server trả chữ thường, không phải JSON | Bấm Tóm tắt | Báo sai định dạng; bản tóm tắt cũ giữ nguyên | `summary.spec.ts` |
| TT-Q05 | P1 | Mất mạng, dùng model trên máy | Mất mạng, Ollama giả trên máy | Tóm tắt | Chạy được, không gọi ra ngoài máy | `summary.spec.ts` |
| TT-Q06 | P1 | whisper đóng gói chết khi tạo lời thoại | whisper giả trả 500 | Ghi 3 giây, Dừng | Báo lỗi lời thoại bằng lời người thường; file ghi âm vẫn còn, có nút Tạo lời thoại | `summary.spec.ts` |
| TT-Q07 | P1 | Huỷ khi đang tạo lời thoại | whisper giả chậm | Dừng ghi › Huỷ trên thanh dưới | Thanh xử lý tắt; file còn; tạo lại được | `summary.spec.ts` |
| TT-Q08 | P1 | Sửa bản tóm tắt rồi tóm tắt lại | Đã có bản tóm tắt | Sửa Tổng quan, Tóm tắt lại | Bản sửa giữ ở phiên bản cũ, phiên bản mới thêm vào | thủ công |
| TT-Q09 | P0 | Ghi xong khi chưa có model | whisper giả, chưa chọn model | Ghi 3 giây, Dừng | Lời thoại tiếng Việt vẫn được tạo đúng chữ | `summary.spec.ts` |

## 3b. Tải file ghi âm có sẵn (IM)

| Mã | Ưu tiên | Mục tiêu | Điều kiện đầu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- | --- |
| IM-01 | P0 | Tạo ghi chú từ file .wav có tên tiếng Việt | whisper giả | Ghi âm › Tải file lên › "Họp giao ban tuần 43.wav" | Ghi chú "Họp giao ban tuần 43", có lời thoại | `import.spec.ts` |
| IM-02 | P1 | Chọn nhầm file PDF | | Tải file lên › .pdf | Báo không phải file âm thanh, không tạo ghi chú | `import.spec.ts` |
| IM-03 | P1 | File .mp3 hỏng | whisper giả | Tải file lên › .mp3 không giải mã được | Báo không đọc được file bằng lời của app desktop, không có nút thừa | `import.spec.ts` |

## 4. Ghi chú: soạn, sửa, nhãn, thư mục, tìm kiếm, xoá (NT)

| Mã | Ưu tiên | Mục tiêu | Điều kiện đầu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- | --- |
| NT-01 | P0 | Soạn ghi chú mới | Trang chủ | Ghi chú mới, gõ tiêu đề và nội dung tiếng Việt, rời đi | Danh sách có ghi chú, mở lại thấy đủ chữ | `notes.spec.ts` |
| NT-02 | P0 | Gõ dở rồi chuyển ghi chú khác | Đang gõ ghi chú A | Gõ, bấm ngay sang ghi chú B, quay lại A | A còn đủ chữ, B không bị chép chữ của A | `notes.spec.ts` |
| NT-03 | P0 | App bị tắt ngang ngay sau khi gõ | Đang gõ | SIGKILL 1 giây sau phím cuối, mở lại | Ghi chú và chữ vừa gõ còn | `data-loss.spec.ts` |
| NT-04 | P0 | Thoát bằng ⌘Q ngay sau khi gõ | Đang gõ | Thoát, mở lại | Còn đủ | `data-loss.spec.ts` |
| NT-05 | P1 | Xoá hết tiêu đề | Ghi chú | Xoá tiêu đề, rời ô | Tiêu đề "Ghi chú không tên", danh sách không có dòng trống | `notes.spec.ts` |
| NT-06 | P1 | Thêm nhãn tiếng Việt, hoa thường | Ghi chú | Thêm "Dự Án" | Nhãn "dự án" | `notes.spec.ts` |
| NT-07 | P1 | Nhãn trùng do gõ khác kiểu Unicode | Có nhãn "dự án" (NFC) | Dán "dự án" dạng tổ hợp (NFD, từ PDF/Unikey "Unicode tổ hợp") | Báo trùng, không thêm nhãn thứ hai trông giống hệt | `vietnamese.spec.ts` |
| NT-08 | P1 | Nhãn quá dài, trống, chỉ khoảng trắng | | Gõ 25 ký tự; Enter khi trống | Cắt 20 ký tự; trống thì báo lỗi dưới ô | `notes.spec.ts` |
| NT-09b | P1 | Tạo thư mục trùng tên khác hoa thường | Có "Sản phẩm" | Tạo "SẢN PHẨM" | Báo trùng ngay dưới ô | `notes.spec.ts` |
| NT-09 | P1 | Tạo thư mục, đổi tên, xoá rồi Hoàn tác | Thanh bên | Thư mục mới "Phòng Kế toán", đổi tên, xoá, Hoàn tác | Ghi chú trong thư mục không mất; Hoàn tác trả lại | `notes.spec.ts` |
| NT-10 | P1 | Thư mục trùng tên do Unicode | Có "Sản phẩm" | Tạo "Sản phẩm" dạng NFD | Báo trùng | `vietnamese.spec.ts` |
| NT-11 | P1 | Tìm ghi chú bằng chữ có dấu | Ghi chú "Phỏng vấn…" | Gõ "phỏng vấn" (NFC và NFD) ở màn Ghi chú; ⌘K với tiêu đề NFD | Thấy ghi chú ở cả hai kiểu | `vietnamese.spec.ts` |
| NT-12 | P2 | Tìm không dấu | | Gõ "phong van" | Spec không nói. Ghi nhận: hiện không thấy kết quả. Đề xuất, không tính lỗi | thủ công |
| NT-13 | P0 | Xoá ghi chú | Ghi chú có ghi chú tay | ... › Xoá ghi chú › xác nhận | Hỏi xác nhận; xoá khỏi danh sách, Việc cần làm, Tìm nhanh | `notes.spec.ts` |
| NT-14 | P1 | Xoá việc cần làm rồi ⌘Z | Việc cần làm có việc | Xoá, ⌘Z | Việc trở lại | `notes.spec.ts` |
| NT-15 | P1 | Xoá nhãn rồi Hoàn tác | Ghi chú có nhãn | Bấm X trên nhãn, Hoàn tác | Nhãn trở lại | `notes.spec.ts` |
| NT-16 | P1 | Xoá dữ liệu mẫu khi đã có ghi chú riêng trong thư mục mẫu | Ghi chú riêng ở "Sản phẩm" | Xoá dữ liệu mẫu | Ghi chú riêng và thư mục "Sản phẩm" còn | `notes.spec.ts` |

## 5. Xuất và chia sẻ (EX)

| Mã | Ưu tiên | Mục tiêu | Điều kiện đầu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- | --- |
| EX-01 | P0 | Tải ghi chú đầy đủ (.md) | Ghi chú có tóm tắt, lời thoại | Gửi biên bản › File khác › Ghi chú đầy đủ | File `.md` UTF-8 có tiêu đề có dấu, tóm tắt, ghi chú tay, lời thoại | `export.spec.ts` |
| EX-02 | P1 | Mục chưa dùng được | Ghi chú mới | Mở Xuất file | Mục mờ kèm lý do "Chưa tóm tắt", "Chưa có lời thoại", "Chưa có file ghi âm" | `export.spec.ts` |
| EX-03 | P0 | Sao chép để dán | Ghi chú có tóm tắt | Gửi biên bản › Sao chép để dán | Clipboard có tóm tắt dạng HTML và Markdown, tiếng Việt đúng | `export.spec.ts` |
| EX-04 | P2 | Tên file khi tiêu đề chỉ có emoji hay chữ không Latin | Tiêu đề "📌 Họp" / "会議" | Tải .md | Tên file có nghĩa, không phải `md.md` | `export.spec.ts` |
| EX-05 | P1 | Xuất tất cả | Cài đặt › Dữ liệu | Xuất Markdown | Tải về một file gồm mọi ghi chú | `export.spec.ts` |
| EX-06 | P1 | Tải lời thoại .txt và phụ đề .srt | Ghi chú có lời thoại | Xuất | Mốc thời gian đúng định dạng SRT | `export.spec.ts` |

## 6. Phím tắt (KB)

| Mã | Ưu tiên | Mục tiêu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- |
| KB-01 | P1 | N tạo ghi chú, ⌘K tìm nhanh, G rồi T | Nhấn ở Trang chủ | Mở đúng màn | `shortcuts.spec.ts` |
| KB-02 | P0 | Gõ chữ "r", "n", "m", "c", "?" trong ô ghi chú, tiêu đề, nhãn, ô tìm | Gõ câu tiếng Việt có các chữ đó | Không bắt đầu ghi, không tạo ghi chú, không mở bảng nào | `shortcuts.spec.ts` |
| KB-03 | P1 | ⌘R, F5 không tải lại | | Đã có ở `tests/e2e/electron/smoke.spec.ts` | đã có |
| KB-04 | P1 | Esc đóng menu, focus trở lại nút đã mở | Mở menu Gửi biên bản bằng bàn phím | Esc | Hộp đóng, focus về nút | `shortcuts.spec.ts` |
| KB-05 | P2 | ⌘Enter tóm tắt khi chưa có model | Ghi chú | ⌘Enter | Như TT-Q01 | `shortcuts.spec.ts` |

## 7. Cài đặt (ST)

| Mã | Ưu tiên | Mục tiêu | Bước | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- | --- |
| ST-01 | P1 | Đổi tên hiển thị có dấu | Cài đặt › Tài khoản › "Trần Văn Đức" | Trang chủ chào tên mới; mở lại app vẫn giữ | `settings.spec.ts` |
| ST-01b | P1 | Xoá trống tên rồi Lưu | Cài đặt › Tài khoản | Báo "Bạn chưa nhập tên.", tên cũ giữ nguyên | `settings.spec.ts` |
| ST-02 | P1 | Đổi giao diện tối, mở lại app | Cài đặt › Giao diện › Tối | Giữ tối sau khi mở lại | `settings.spec.ts` |
| ST-03 | P0 | Xoá toàn bộ dữ liệu | Cài đặt › Dữ liệu › Xoá toàn bộ | Hỏi xác nhận; xoá xong ghi chú riêng không còn | `settings.spec.ts` |
| ST-04 | P1 | Xoá hết file ghi âm | Có ghi chú có file | Xoá hết | File mất, lời thoại và ghi chú còn | thủ công |

## 8. Tiếng Việt có dấu trong mọi ô nhập (VI)

| Mã | Ưu tiên | Ô | Kết quả mong đợi | Tự động |
| --- | --- | --- | --- | --- |
| VI-01 | P1 | Tên (onboarding, Cài đặt), tiêu đề, ghi chú tay, nhãn, thư mục, ô tìm, Tìm nhanh, câu hỏi Hỏi đáp, câu thông báo ghi âm, tên mẫu ghi chú | Gõ "Đặng Thị Ưng – họp quý IV ✅" → lưu và hiện lại nguyên văn | `vietnamese.spec.ts` |
| VI-02 | P1 | Sửa câu thông báo ở Cài đặt rồi rời màn mà chưa bấm Lưu | Không mất chữ (tự lưu như ghi chú tay, hoặc hỏi trước khi rời) | `vietnamese.spec.ts` |
| VI-03 | P1 | Dán văn bản dạng NFD vào ô tìm, nhãn, thư mục, Tìm nhanh | So khớp như dạng NFC (NT-07, NT-10, NT-11) | `vietnamese.spec.ts` |

## Chưa tự động được

| Việc | Lý do | Cách kiểm |
| --- | --- | --- |
| Hộp xin quyền micro, âm thanh hệ thống, lịch của macOS | Hộp của hệ điều hành, Playwright không bấm được | Thử tay trên máy thật |
| Gõ bằng bộ gõ tiếng Việt (Telex/VNI qua IME) | Playwright gõ thẳng ký tự đã dựng, không qua IME; `compositionstart/end` không chạy | Gõ tay trên máy thật, đặc biệt ô nhãn, ô thư mục, ô tìm khi nhấn Enter giữa lúc đang dựng chữ |
| Ổ đĩa thật đầy | Chỉ giả được lỗi `QuotaExceededError` của IndexedDB | Tạo ổ RAM nhỏ, trỏ `TAWNY_USER_DATA` vào đó |
| Máy ngủ, rút tai nghe USB thật, họp 60 phút | Cần phần cứng và thời gian thật | Kiểm tay trên máy thật |
| Hộp Lưu file của macOS khi xuất | Test thay bằng `will-download` | Bấm tay một lần |
| Whisper và Ollama thật | Test dùng server giả cùng API | `tests/e2e/electron/whisper-dev.spec.ts` khi máy có whisper:dev |
