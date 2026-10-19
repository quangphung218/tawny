# P28 · Báo cáo review tổng hợp Cú Nốt 0.1

Gộp 4 báo cáo review ([du-lieu.md](du-lieu.md), [ghi-am.md](ghi-am.md), [giao-dien.md](giao-dien.md), [dong-goi.md](dong-goi.md)) thành một bảng mức nghiêm trọng, kết quả kiểm chứng trên app thật, kế hoạch sửa theo đợt, các câu hỏi anh cần quyết và checklist chạy tay. Anh duyệt trang này rồi mới mở dự án sửa.

## Mục lục

- [Tóm tắt](#tóm-tắt)
- [Bảng mức nghiêm trọng](#bảng-mức-nghiêm-trọng)
- [Số đo hiệu năng](#số-đo-hiệu-năng)
- [Kết quả kiểm chứng](#kết-quả-kiểm-chứng)
- [Kế hoạch sửa](#kế-hoạch-sửa)
- [Anh cần quyết](#anh-cần-quyết)
- [Checklist tay trên máy anh](#checklist-tay-trên-máy-anh)

## Tóm tắt

1. **Chưa sẵn sàng 0.1.** Có 47 mã lỗi: 5 P0, 14 P1, 28 P2. Đã xác minh 34 mã (ảnh hay số đo khi chạy Electron và bản web, test đơn vị, hoặc đọc file). 13 mã chưa xác minh: 9 cần micro, quyền macOS, buổi họp dài hay bản DMG nên chuyển sang [checklist tay](#checklist-tay-trên-máy-anh); 4 chưa dựng được trong e2e (R5, D6, D7, R8).
2. Ba P0 làm mất dữ liệu ghi chú: JSON hỏng hay thiếu `templates` thì app lặng lẽ ghi đè bằng dữ liệu mẫu (D1); thiếu `settings` thì app trắng màn mãi (D2); bộ nhớ đầy sau khoảng 107 cuộc họp 60 phút thì mọi thay đổi chỉ còn trong RAM (D3). D1 và D2 đã thấy tận mắt trong Electron.
3. Hai P0 làm mất bản ghi: app tắt ngang khi đang ghi thì không hiện hộp khôi phục, ở mọi lần chạy (R13, phát hiện khi kiểm chứng); ổ đầy lúc bấm Dừng ghi (R5). Thoát app khi đang ghi (⌘Q, Vẫn đóng) mất cả bản ghi 5/9 lần khi máy tải nặng, 0/12 lần khi chạy riêng (R14, P1).
4. Buổi họp dài là rủi ro lớn nhất cần đo thật: WAV vượt 100 MiB từ phút ~55 (có thể bị whisper từ chối), buổi 180 phút ước lượng đỉnh RAM ~2,6 GB (R1, R2). Lưu mỗi phím tốn 7,9 ms khi dữ liệu khoảng 4,5 MB (93 ghi chú dài, 4,52 triệu ký tự, jsdom), sát ngưỡng 8 ms, và 8,4 ms ở 100 ghi chú (4,86 triệu ký tự, vẫn lưu được) (D4); 200 ghi chú dài vượt trần localStorage nên app không tới cỡ đó. Gõ tìm khi có 200 ghi chú có khung hình lớn nhất 133 ms (trung vị 3 lần đo, 1 worker; lần chạy trước 67 ms), vượt ngưỡng 50 ms ở mọi lần đo, U11 là P1.
5. Khởi động đạt: 565 ms từ lúc mở tới màn chính (ngưỡng 2 giây). `dist:mac` chưa chạy được trong sandbox vì thiếu whisper.cpp, nên K1 và K7 chưa xác minh.
6. Đợt 1 (P0 và hiệu năng) khoảng 19 hạng mục nhỏ, không cần migration. Ký và notarize chỉ chặn nếu anh phát rộng (K3).

## Bảng mức nghiêm trọng

Mức: **P0** mất dữ liệu, không ghi được, không ra lời thoại hoặc tóm tắt (chặn 0.1). **P1** hỏng có đường vòng, hoặc hiệu năng vượt ngưỡng. **P2** giao diện, chữ, trau chuốt. Công sức: **S** ≤ 30 phút, **M** ≤ 2 giờ, **L** lớn hơn. Ngưỡng tạm: RSS renderer phút 60 ≤ 1 GB, mở app ≤ 2 giây, `save()` ≤ 8 ms mỗi phím khi dữ liệu khoảng 4,5 MB.

Mã gốc: D ở `du-lieu.md`, R ở `ghi-am.md`, U ở `giao-dien.md`, K ở `dong-goi.md`; R13, R14, U16, U19 thêm khi kiểm chứng. Cột "Đã xác minh": **Có** kèm ảnh trong [evidence/](evidence/) hoặc số đo trong [evidence/metrics.json](evidence/metrics.json); **Không** kèm lý do. Ảnh `E*` chụp trong Electron, ảnh `U*` chụp bản build web bằng Chromium. Ảnh `S*` là các trạng thái đạt (khung xanh), kết luận ở [giao-dien.md](giao-dien.md#kết-luận-theo-trạng-thái).

### P0

| Mã | Mô tả | Bằng chứng | Đã xác minh | Phương án | Công sức | Rủi ro |
|---|---|---|---|---|---|---|
| D1 | `load()` gặp JSON hỏng, hoặc thiếu `notes` hay `templates`: thay cả state bằng dữ liệu mẫu rồi ghi đè khoá ngay, không báo, không giữ bản sao. | `tests/unit/p28-probe-data.test.ts` › `load() với dữ liệu hỏng` | **Có.** Electron, JSON bị cắt 20 ký tự cuối: mở ra màn chào người mới, khoá chỉ còn 9 ghi chú mẫu, ghi chú của người dùng mất. [Ec-json-hong](evidence/Ec-json-hong-1280-sang.png) | Chép chuỗi gốc sang `hat-ghi-chu-proto-v1.broken` trước khi ghi đè và báo người dùng; thiếu `templates` thì bổ sung mẫu mặc định, giữ ghi chú. | M | Bản sao tốn quota; đầy thì không chép được, khi đó không ghi đè. |
| D2 | Thiếu `settings`: `migrate()` ném `TypeError` lúc import, app trắng màn ở mọi lần mở. | `p28-probe-data.test.ts` › `thiếu settings: load() ném lỗi` | **Có.** Electron: trắng màn, lỗi `Cannot read properties of undefined (reading 'theme')`; dữ liệu vẫn còn trong khoá. [Ec-thieu-settings](evidence/Ec-thieu-settings-1280-sang.png) | Bổ khuyết `settings` bằng `DEFAULT_SETTINGS` trước `migrate()`; bọc `migrate()` trong `try`, lỗi thì xử lý như D1. | S | Thấp |
| D3 | Bộ nhớ đầy: `save()` báo toast một lần rồi im, mọi thay đổi sau đó mất khi đóng app. Gộp: meta bản ghi dở `cu-not-pending-rec` cũng nằm ở localStorage và nuốt lỗi (phần localStorage của R7); `chunkCache` phình theo model (mục 7 của R12) làm đầy nhanh hơn. | `p28-probe-data.test.ts` › `bộ nhớ đầy`; chạm trần sau ~107 cuộc họp 60 phút | **Có** (test đơn vị): 200 ghi chú có lời thoại 60 phút là 9,7 triệu ký tự, quá trần 5,24 triệu. Không dựng trong Electron: e2e chỉ nhân ghi chú mẫu ngắn (500 ghi chú = 0,52 triệu ký tự). | Cho 0.1: dải cảnh báo cố định ở đầu màn tới khi lưu được, kèm nút Xuất Markdown; `load()` và meta bản ghi dở lỗi ghi cũng hiện dải này; hiện dung lượng đã dùng ở Cài đặt › Dữ liệu. Sau 0.1: chuyển lời thoại sang IndexedDB. | M (0.1), L (sau) | 0.1: thấp. Sau 0.1: cao, cần migration v7 và nâng phiên bản DB `cu-not-audio`. |
| R5 | Ổ đầy lúc Dừng ghi: mẩu lưu tạm bị xoá **trước** khi lưu file cuối; lưu lỗi thì tải file về cũng lỗi, bản ghi mất hẳn. Lưu mẩu tạm lỗi trong lúc ghi bị nuốt. Nâng từ P1 vì mất hẳn bản ghi. | `src/recording/capture.ts:173-177,263,270-271` | **Không.** E2e không giả được ổ đầy lúc `AudioDB.put`. Ca ⌘Q của R13 (mẩu tạm đã bị xoá mà ghi chú không có file) khớp với thứ tự xoá trước, lưu sau này. | Chỉ xoá mẩu tạm sau khi `AudioDB.put` thành công; lưu mẩu tạm lỗi 2 lần liền thì toast cảnh báo. | M | Thấp |
| R13 | Đang ghi mà app bị tắt ngang (SIGKILL): các mẩu còn trong IndexedDB nhưng meta `cu-not-pending-rec` ở localStorage không còn, nên mở lại app không hỏi khôi phục, mất bản ghi. Mới, P0 vì mất bản ghi. | `tests/e2e/review/p28-electron.spec.ts` › `(d3)`; `p28-gate.spec.ts` › `R13` | **Có**, mọi lần chạy. [Ed-tat-ngang](evidence/Ed-tat-ngang-1280-sang.png); `electron.d3.killApp` | Lưu meta cùng mẩu trong IndexedDB; lúc mở app, có `pending-*` mà không có meta thì vẫn hỏi khôi phục. | M | Thấp |

### P1

| Mã | Mô tả | Bằng chứng | Đã xác minh | Phương án | Công sức | Rủi ro |
|---|---|---|---|---|---|---|
| D4 | `save()` stringify cả state theo từng phím ở tiêu đề, ghi chú tay, tóm tắt. Sát ngưỡng ở 4,5 MB, vượt khi dữ liệu gần trần. | `p28-probe-data.test.ts` (jsdom, trung vị 20 lần), cỡ app lưu được (≤ 5 MB): 1,8 ms ở 1,02 triệu ký tự (21 ghi chú), 4,2 ms ở 2,48 triệu (51), **7,9 ms ở 4,52 triệu (93)**, **8,4 ms ở 4,86 triệu (100)**; 50 ghi chú 4,1 ms. 200 và 500 ghi chú (9,72 và 24,31 triệu ký tự, 17,4 và 42,9 ms) vượt trần localStorage 5,24 triệu ký tự (~10 MB), app không lưu được tới cỡ đó. | **Có** (jsdom). Electron với 500 ghi chú ngắn (0,52 triệu ký tự) đạt: gõ phím 2,1 ms trung vị. Giữ P1: ba lần chạy cho 8,6 / 7,8 / 7,9 ms ở 4,52 triệu ký tự và 8,5 / 9,0 / 8,4 ms ở 4,86 triệu, nên cỡ lớn nhất app còn lưu được vượt 8 ms ở mọi lần; ở 2,5 MB thì đạt; Electron còn thêm phần ghi xuống đĩa. Chưa đo Electron với lời thoại dài. | Gộp lần lưu (debounce ~300 ms), lưu ngay khi `blur`, `visibilitychange`, `beforeunload`. | M | Sập app trong 300 ms cuối thì mất vài phím. |
| R1 + R2 | Gộp: sau khi dừng, cả buổi được giải mã một lần và gửi whisper **một request**. Ước lượng đỉnh RAM: 60 phút ~518 MB (1 kênh) đến ~864 MB (2 kênh, Tách người nói); 180 phút ~1,6 đến 2,6 GB. WAV vượt 100 MiB từ phút ~54,6; nếu `whisper-server` có trần payload 100 MB thì buổi dài hơn bị lỗi 413. Lên P0 nếu đo thật thấy sập hoặc 413. | `p28-probe-recording.test.ts` › `R1 + R2 … ước lượng (công thức) đỉnh RAM`, `… WAV vượt 100 MiB`; `src/transcript/whisper.ts:28-63,158-166` | **Không.** Cần buổi ghi 60 phút thật và đo RSS: checklist ca 4. Ước lượng ở test đơn vị vẫn đúng. | Chia WAV thành đoạn 10 phút (~19 MB) từ bản đã giải mã, gửi tuần tự, cộng lệch mốc thời gian; bỏ bản chép Blob của WAV. Sau 0.1: thu PCM 16 kHz lúc ghi để khỏi giải mã. | L | Câu bị cắt ở ranh giới đoạn; Tách người nói cần ghép lại kênh máy. |
| R3 | Request whisper không có hạn chờ: server treo thì "Đang tạo lời thoại" chạy mãi. `whisper-server` chỉ tự khởi động lại một lần cho cả phiên app. | `p28-probe-recording.test.ts` › `R3 whisper`; `src/ai/http.ts:81`, `electron/whisper.ts:61,76` | **Có.** Electron với whisper-server giả không trả lời: sau 20 giây vẫn "Đang tạo lời thoại", không hạn chờ; thanh xử lý có nút Huỷ (đường vòng). [Ee-whisper-slow](evidence/Ee-whisper-slow-1280-sang.png). Server trả lỗi 500 thì hộp "whisper.cpp báo lỗi" hiện sau 0,2 giây: [Ee-whisper-error](evidence/Ee-whisper-error-1280-sang.png). | Hạn chờ theo thời lượng (2 × thời lượng + 5 phút); về 0 bộ đếm khởi động lại sau 10 phút chạy ổn. | M | Máy chậm cần hạn đủ rộng. |
| R4 | Tóm tắt không có hạn chờ token: Ollama treo thì "Đang tóm tắt" chạy mãi; Ollama tắt giữa stream thì lỗi không có `kind`. | `p28-probe-recording.test.ts` › `R4 tóm tắt`; `src/ai/llm.ts:43-62` | **Có** (test đơn vị `R4 tóm tắt`). Không chạy với Ollama thật: sandbox chặn. | Hạn chờ giữa hai token 120 giây (lần đầu dài hơn); gắn `kind: 'net'` cho lỗi đọc stream. | M | Model lớn trên máy yếu nạp chậm hơn hạn. |
| R14 | Đang ghi mà thoát app (⌘Q, chọn Vẫn đóng): có lần mở lại không có hộp khôi phục, các mẩu `pending-*` đã bị xoá, ghi chú không có file. Chỉ tái hiện khi máy tải nặng: 5/9 lần với 4 worker song song, 0/12 lần khi chạy cổng 1 worker. Tách khỏi R13 và hạ xuống P1 vì không tái hiện khi chạy riêng; lên P0 nếu gặp trên máy thật. | `p28-electron.spec.ts` › `(d2)`; `p28-gate.spec.ts` › `R14`; `capture.ts:173-177`, `electron/main.ts:279-291` | **Có** (khi tải nặng). [Ed-thoat-app](evidence/Ed-thoat-app-1280-sang.png); `electron.d2.quitApp`. Máy thật đang họp: checklist ca 7. | Khi thoát lúc đang ghi, chờ lưu xong file cuối rồi mới cho đóng (gộp với R5). | M | Trung bình: đụng luồng thoát của `electron/main.ts`, phải giữ hộp "Cú Nốt đang ghi âm". |
| R6 | Micro bị ngắt: lưu file, hiện hộp "Micro vừa bị ngắt", không tự tạo lời thoại và tóm tắt (KNOWN_ISSUES mục 2). Đường vòng: bấm Tạo lời thoại. | `capture.ts:204-207,246` | **Không.** Cần rút micro thật: checklist ca 1. | Theo U4 (chỗ #2 trong bảng modal của `giao-dien.md`): thay hộp "Micro vừa bị ngắt" bằng dải báo tại chỗ trong ghi chú, và chạy `autoProcess` ngay, không chờ bấm. | M | Phải sửa test GA-20. |
| U1 | Thiết lập lần đầu không nhắc model AI; người mới ghi xong mới gặp hộp "Chưa chọn model tóm tắt". | `src/screens/first-run.ts:129`, `src/ai/summary.ts:26` | **Có.** [U1a](evidence/U1a-1280-sang.png) bước 2 không nhắc model; [U1b](evidence/U1b-1280-sang.png) ghi 6 giây xong mới gặp hộp. | Bước 2 của thẻ Bắt đầu kiểm model rỗng, hiện nút **Mở Model AI** từ đầu; thay hộp bằng dải báo tại chỗ. | M | Thấp |
| U2 | Màn Model AI lộ thuật ngữ (`ollama serve`, tham số `-m`, "server"); hướng dẫn cài Ollama chỉ hiện sau khi Kết nối lỗi; gợi ý ghi "bấm Thử lại" nhưng không có nút Thử lại: nút tên "Kết nối", sau lần kết nối đầu thành "Kết nối lại". | `src/ai/providers.ts:28,65`, `src/screens/ai.ts:65` | **Có.** [U2a](evidence/U2a-1280-sang.png); [U2b](evidence/U2b-1280-sang.png): lỗi hiện lệnh `OLLAMA_ORIGINS="*" ollama serve`; [U2c](evidence/U2c-1280-sang.png) tham số `-m`. | Chọn Ollama là hiện sẵn 3 bước cài kèm nút sao chép lệnh; đưa địa chỉ máy chủ và khối whisper.cpp vào **Nâng cao**; gợi ý đổi thành "bấm Kết nối lại". | M | Thấp; đổi ảnh parity màn `ai`. |
| U3 | Nguồn thu mặc định "Chỉ micro"; bấm Ghi âm từ thẻ hay popup app họp vẫn chỉ thu micro, thanh ghi không cho biết nguồn. Họp đeo tai nghe thì mất toàn bộ phía bên kia. | `src/config/defaults.ts:8` | **Có** (giao diện): [U3a](evidence/U3a-1280-sang.png), [U3b](evidence/U3b-1280-sang.png). Mất tiếng phía bên kia khi đeo tai nghe: checklist ca 3. | Thẻ và popup app họp có công tắc tại chỗ "Thu cả tiếng người khác" (nhớ lựa chọn); thanh ghi hiện nhãn "Micro" / "Micro + máy". | M | Trung bình: phụ thuộc quyền âm thanh hệ thống của macOS. |
| K1 | Model VAD không vào `.app` (`filter` thiếu `vad/`): `dist:mac` dừng ở `whisper-bundle.mjs --check-app`; ai dùng DMG đó thì whisper chạy không `--vad`, dễ bịa lời ở đoạn im lặng. | `electron-builder.yml:17-22`, `scripts/whisper-bundle.mjs:99,182` | **Không.** `dist:mac` dừng từ bước đầu vì worktree thiếu whisper.cpp (xem [Kết quả kiểm chứng](#kết-quả-kiểm-chứng)): checklist ca 2. | Thêm `vad/*.bin` vào `filter`; unit test so `filter` với thư mục `whisper-bundle.mjs` tạo. | S | Thấp |
| U11 | Mỗi `render()` morph lại cả khung app; gõ tìm ghi chú vẽ lại cả màn mỗi 220 ms. Khung hình lớn nhất 133 ms, vượt 50 ms. | `src/router/index.ts:33-34`, `src/events/forms.ts:68` | **Có.** Gõ "họp" khi có 200 ghi chú (Chromium, bản web). Ca U11 của `p28-gate.spec.ts`, 1 worker, không chạy song song: khung lớn nhất 133, 133, 133 ms qua 3 lần đo (lần chạy cổng trước: 67, 67, 67 ms). Dưới tải 4 worker (`p28-shots.spec.ts`): 16/19 khung trên 50 ms, lớn nhất 133,4 ms. [U11](evidence/U11-1280-sang.png); `web.U11.notesSearch200` | Bỏ qua morph khi HTML thanh bên/thanh dưới không đổi; tìm kiếm chỉ morph danh sách. | M | Thấp |
| U17 | Micro im lặng (tắt tiếng phần cứng, hỏng, chọn nhầm): `ensureLiveMic` chỉ đổi micro khi tìm được micro khác có tiếng, không thì ghi tiếp không báo; trong lúc ghi chỉ có vạch mức âm nằm im, 15 phút sau mới tự dừng. Họp xong mới biết file không có tiếng. | `src/recording/devices.ts:63`, `src/recording/capture.ts:194` | **Có** (bản web, micro giả im lặng): ghi 6 giây, vạch mức âm nằm im, không có cảnh báo nào. [U17](evidence/U17-1280-sang.png). Micro thật bị tắt tiếng: checklist ca 1. | Sau 20 giây không có tiếng (`media.lastVoice`), thanh ghi hiện dải tại chỗ "Chưa nghe thấy tiếng nào" kèm menu sổ chọn micro; có tiếng lại thì ẩn. | M | Thấp; dùng ngưỡng tiếng của `hearTick`. |
| K2 | Ký ad-hoc: quyền Micro, Âm thanh hệ thống, Lịch, Ghi màn hình không theo sang bản build mới. | `electron-builder.yml:44`; nguồn Apple ở `dong-goi.md` | **Không.** Cần cài DMG thật và cấp quyền: checklist ca 2. | Cho 0.1: thêm lệnh `tccutil reset … app.cunot.desktop` vào mục Xử lý sự cố của hướng dẫn. Khi phát rộng: ký Developer ID (cùng K3). | S (0.1), L (Developer ID) | Mỗi lần cài bản mới phải cấp lại quyền. |

### P2

| Mã | Mô tả | Bằng chứng | Đã xác minh | Phương án | Công sức | Rủi ro |
|---|---|---|---|---|---|---|
| D5 | `DEFAULT_SETTINGS` còn dữ liệu prototype (tên `Tuấn Anh`, Google Calendar, Slack, Email bật), Slack và Email hiện như đã kết nối. Gộp phần tên của U10: bỏ trống tên thì app lưu chữ "bạn". | `p28-probe-data.test.ts` › `DEFAULT_SETTINGS`; `src/events/click.ts:165` | **Có.** Test đơn vị `DEFAULT_SETTINGS`; [U10b](evidence/U10b-1280-sang.png) tên bỏ trống lưu thành "bạn". | Tên rỗng (chỉ câu chào dùng "bạn"), tắt mọi `calendars` và `integrations`; migration v6 → v7 tắt Slack, Email. | M | Thấp; kiểm parity màn chào. |
| D6 | localStorage và IndexedDB lệch nhau khi `save()` lỗi: ghi chú trỏ tới file đã xoá, hoặc file mồ côi; không dọn file mồ côi. | `src/recording/files.ts:16`, `src/events/click.ts:222` | **Không.** Cần `save()` lỗi đúng lúc xoá file; chưa có ca e2e. | `save()` trước, xoá IndexedDB sau; lúc mở app dọn khoá không thuộc ghi chú nào (bỏ qua `pending*`). | M | Dọn nhầm là xoá file thật. |
| D7 | File ghi âm không tự xoá khi app chạy nhiều ngày; "Xoá mọi file ghi âm" xoá cả mẩu `pending-*` của buổi đang ghi. | `src/recording/files.ts:28`, `src/events/click.ts:132` | **Không.** Cần app chạy nhiều ngày; chưa có ca e2e. | Chạy `purgeOldAudio()` mỗi ngày; bỏ qua `pending-*` hoặc tắt nút khi đang ghi. | M | Thấp |
| R7 | ⌘Q khi đang ghi, chọn Vẫn đóng: mất tới ~5 giây cuối; sau khôi phục không tự tạo lời thoại. Phần meta ở localStorage gộp vào D3. | `capture.ts:170-178,187`, `electron/main.ts:279-291` | **Có**, nặng hơn dự đoán: có lần mất cả bản ghi, tách thành R14 (P1). R7 còn lại phần không tự tạo lời thoại sau khôi phục. | Sau khôi phục chạy `autoProcess`. | S | Thấp |
| R8 | ⌘Q khi đang tạo lời thoại hay tóm tắt: không hỏi, việc bị bỏ, không tự chạy lại. | `capture.ts:187`, `src/processing/index.ts:20-24` | **Không.** Chưa có ca e2e thoát app khi đang xử lý. | Chặn thoát khi đang xử lý, hoặc mở app thì hỏi chạy tiếp ghi chú `whisper-pending`. | M | Thấp |
| R9 | Cắm tai nghe mới khi đang ghi: vẫn ghi micro cũ, không báo. | `src/recording/devices.ts`, `src/detect/index.ts:40` | **Không.** Cần cắm micro thật: checklist ca 1. | Toast "Đang ghi bằng <micro>" khi danh sách micro đổi. | S | Thấp |
| R10 | Máy ngủ khi đang ghi: lưu file có thể chỉ xong sau khi máy thức. | `capture.ts:199-203`, `electron/main.ts:340-342` | **Không.** Cần cho máy ngủ thật: checklist ca 5. | Ở `suspend` lưu ngay mẩu tạm còn lại. | S | Thời gian trước khi ngủ rất ngắn. |
| R11 | Tự dừng khi im 15 phút và giới hạn 180 phút đều dừng thẳng, không báo; file giữ cả 15 phút im lặng. | `capture.ts:188-198`; `p28-probe-recording.test.ts` › `R11 tự dừng` | **Có** (test đơn vị). Không ghi 15 phút im lặng thật. | Toast báo trước 5 phút khi gần 180 phút; cắt phần im lặng cuối khi tự dừng. | M | Cắt nhầm tiếng nhỏ. |
| R12 | `tests/KNOWN_ISSUES.md` lệch code: mục 3 đã sửa; mục 7 (`chunkCache`) còn, gộp tác động vào D3. | `src/ai/summary.ts:77-79,123`; `p28-probe-recording.test.ts` › `R12 KNOWN_ISSUES lệch code` | **Có** (test đơn vị). | Xoá mục 3; mục 7 giữ tối đa 2 khoá gần nhất. | S | Thấp |
| U4 | 32 chỗ mở modal, 19 chỗ nên chuyển (menu sổ, tại chỗ, toast Hoàn tác); cách xoá không nhất quán giữa các màn. | Bảng modal trong `giao-dien.md` | **Có.** [U4a](evidence/U4a-1280-sang.png) Chèn mẫu, [U4b](evidence/U4b-1280-sang.png) Xoá lời thoại, [U4c](evidence/U4c-1280-sang.png) Xoá dữ liệu mẫu, [U4d](evidence/U4d-1280-sang.png) Đang tóm tắt, [U4e](evidence/U4e-1280-sang.png) Chưa tóm tắt được. | Chuyển theo nhóm: toast Hoàn tác cho xoá; menu sổ cho chọn; dải tại chỗ cho lỗi và tiến trình. | L | Trung bình với xoá ghi chú (hoãn xoá file). |
| U5 | Bấm Ghi chú mới rồi rời đi vẫn để lại ghi chú rác, được đếm vào "còn dở" và bật nút Tóm tắt. | `src/screens/editor.ts:33` | **Có.** [U5a](evidence/U5a-1280-sang.png) "Tóm tắt 4 cuộc họp còn dở" tăng từ 3; [U5b](evidence/U5b-1280-sang.png) "Ghi chú mới" ở lại danh sách. | Coi ghi chú chỉ có khung mẫu là rỗng khi đếm; rời màn thì tự bỏ kèm toast Hoàn tác. | M | Đụng điều kiện đếm ở 4 nơi. |
| U6 | Nhiều nút dưới 44 px trên desktop (`.btn-sm` 36, `.tag-remove` 26, `.popup-mute` 32…); luật 44 px chỉ áp cho `pointer: coarse`. | `src/styles/components.css:110` | **Có.** [U6a](evidence/U6a-1280-sang.png), [U6b](evidence/U6b-1280-sang.png), [U6c](evidence/U6c-360-sang.png). | Mở rộng vùng bấm bằng `::before` trong suốt. | S | Thấp |
| U7 | Viền ô nhập `.input` tương phản ~1,6:1 (sáng), ~1,9:1 (tối), dưới 3:1. | Token CSS `--line-strong` | **Có** (ảnh): [U7a](evidence/U7a-1280-sang.png), [U7b](evidence/U7b-1280-toi.png). Tỉ lệ tương phản lấy theo token, không đo lại trên ảnh. | Đổi viền sang màu đạt 3:1 ở cả hai chế độ. | S | Đổi ảnh parity 4 màn. |
| U8 | Nút hiện/ẩn API key dùng icon kính lúp và dấu X. | `src/screens/ai.ts:73` | **Có.** [U8](evidence/U8-1280-sang.png) | Thêm icon mắt/mắt gạch. | S | Thấp |
| U9 | "Xoá lời thoại" dùng icon làm mới, không tô đỏ; "Tải file lên" ở trình soạn dùng icon tải về. | `src/screens/editor.ts:96,152` | **Có.** [U9a](evidence/U9a-1280-sang.png), [U9b](evidence/U9b-1280-sang.png) | Icon thùng rác + `danger`; icon `upload`. | S | Thấp |
| U10 | Lệch giọng ("Mình đã báo…" và "Tôi đã đọc…") và một việc nhiều tên ("Ghi âm ngay/mới/thử", "Tải file lên/Tải lên"). Phần tên "bạn" gộp vào D5, phần "Thử lại" gộp vào U2. | `src/recording/precheck.ts:62` | **Có.** [U10a](evidence/U10a-1280-sang.png) "Mình đã báo và mọi người đồng ý". | Ô tích người dùng dùng "Tôi"; chốt một tên cho mỗi việc. | M | Phải sửa e2e bám chữ; đổi ảnh parity home, recordings. |
| U12 | Dưới 1024 px, Model AI và Mẫu ghi chú không có ở thanh dưới. Đi kèm U1. | Thanh dưới 5 mục | **Có.** [U12a](evidence/U12a-390-sang.png), [U12b](evidence/U12b-768-sang.png) | Thẻ Bắt đầu và dải báo của U1 dẫn thẳng tới Model AI. | S | Thấp |
| U13 | Thẻ phát hiện họp trong app và popup xếp nút khác nhau; popup không đặt focus, Enter ở đâu cũng bắt đầu ghi. | `src/detect/index.ts:189`, `src/popup/main.ts:38` | **Có.** [U13a](evidence/U13a-1280-sang.png) thẻ trong app, [U13b](evidence/U13b-360-sang.png) popup; focus của popup ở `BODY`. | Thống nhất thứ tự theo popup, "Ghi âm" ở cuối. | S | Thấp |
| U14 | Chữ sửa tại chỗ ở Bản tóm tắt không có dấu hiệu khi rê chuột. | `src/styles/screens.css:86-87` | **Có.** [U14](evidence/U14-1280-sang.png) | Nền `--hover-bg` và con trỏ chữ khi rê. | S | Thấp |
| U15 | Ô màu file ghi âm không thư mục dùng màu cứng `#EAE5F1`, chói ở chế độ tối. | `src/screens/recordings.ts:19` | **Có.** [U15](evidence/U15-1280-toi.png) | Dùng `var(--surface-3)`. | S | Đổi ảnh parity recordings (tối). |
| U16 | Cuộc họp trong lịch đã bắt đầu mà chưa kết thúc vẫn mang nhãn "Sắp bắt đầu", kèm "còn -20 phút". Mới. | `src/data/query.ts:27`, `src/screens/home.ts:76` | **Có.** Trang chủ lúc 14:20, họp 14:00: [U16](evidence/U16-1280-sang.png) | Thêm trạng thái "Đang diễn ra" khi bắt đầu ≤ giờ hiện tại < kết thúc; chỉ hiện "còn N phút" khi N > 0. | S | Thấp; kiểm e2e thẻ lịch. |
| U18 | Tick một việc ở màn Việc cần làm (lọc "Đang mở"): sau 450 ms việc rời danh sách, thông báo "Đã đánh dấu xong." hiện 1,5 giây, không có Hoàn tác. | `src/events/forms.ts:41` | **Có.** Việc vừa tick rời bộ lọc Đang mở, thông báo không có nút Hoàn tác: [U18](evidence/U18-1280-sang.png) | Truyền hàm hoàn tác vào `toast()` như `remove-action` (`src/events/click.ts:229`). | S | Thấp |
| U19 | Electron chặn script đặt theme trước khi vẽ (`index.html:10-13`) vì CSP `default-src 'self'`; chế độ tối có thể nháy nền sáng lúc mở app. Mới. | Log `Executing inline script violates the following Content Security Policy directive` ở mọi lần mở | **Có** (log trong `electron.c.corruptStore`). Chưa chụp được khoảnh khắc nháy. | Chuyển script ra file tĩnh nạp bằng `<script src>`, hoặc thêm hash `sha256` vào CSP. | S | Thấp |
| K3 | Chưa notarize, ký ad-hoc: tải từ mạng về thì Gatekeeper chặn, phải bấm **Vẫn mở**. P0 nếu phát rộng. | `electron-builder.yml:44-49` | **Không.** Cần mở DMG trên Mac khác: checklist ca 6. | 0.1: gửi kèm hướng dẫn Vẫn mở. Phát rộng: Developer ID + `notarize: true`, khoá Apple qua biến môi trường. | S (0.1), L (notarize) | Apple từ chối nếu còn binary thiếu hardened runtime (K7). |
| K4 | `version` là `0.0.0`, DMG luôn cùng tên; app không hiện phiên bản. | `package.json:4` | **Có** (đọc file): `"version": "0.0.0"`. | Đặt `0.1.0`; hiện phiên bản ở Cài đặt › Nâng cao. | M | Thấp |
| K5 | Không có cơ chế cập nhật. | `electron-builder.yml:36-39` | **Có** (đọc file): không có `publish` hay `electron-updater`. | 0.1: ghi cách cập nhật tay trong hướng dẫn. Sau: `zip` + `electron-updater` (cần Developer ID). | S (0.1) | Thấp |
| K6 | README và hướng dẫn chưa ghi macOS 13 trở lên. | `README.md:24`, `docs/huong-dan-su-dung.md:27,68` | **Có** (đọc file). | Ghi "macOS 13 trở lên, chip Apple". | S | Không |
| K7 | `--check-app` không kiểm chữ ký và hardened runtime của `whisper-server`. | `scripts/whisper-bundle.mjs:189-197` | **Không.** `dist:mac` không tới bước `--check-app`: chạy cùng `dist:mac` ở checklist ca 2. | Thêm `codesign --verify --strict` và kiểm cờ `runtime` cho mọi Mach-O. | M | Thấp |

## Số đo hiệu năng

Đo ngày 19/10/2026 trên máy Mac chạy bridge. Điều kiện đo theo từng dòng:

- `save()` (D4): test đơn vị trên jsdom, `localStorage` là `Map` trong bộ nhớ, trung vị 20 lần.
- Gõ tìm khi có 200 ghi chú (U11): Playwright 1 worker, trung vị 3 lần.
- Các dòng còn lại: Playwright 4 worker chạy song song.

Số liệu gốc ở [evidence/metrics.json](evidence/metrics.json). Ngưỡng 100 ms khi đổi màn và 50 ms mỗi khung hình là ngưỡng thêm cho phản hồi tức thì, chưa có trong ba ngưỡng anh chốt.

| Chỉ số | Cách đo | Ngưỡng | Đo được | Kết quả |
|---|---|---|---|---|
| Khởi động | Electron, từ launch tới khi có màn chính, trung vị 5 lần | ≤ 2000 ms | 565 ms (cửa sổ đầu 434 ms, FCP 180 ms) | ĐẠT |
| Render 500 ghi chú: tải lại tới Trang chủ | Electron, 500 ghi chú ngắn (0,52 triệu ký tự) | ≤ 2000 ms | 203 ms | ĐẠT |
| Render 500 ghi chú: mở Trang chủ | Đổi route tới khi vẽ xong, trung vị 3 lần | ≤ 100 ms | 34 ms (24–172) | ĐẠT |
| Render 500 ghi chú: mở danh sách Ghi chú (500 dòng) | Như trên | ≤ 100 ms | 69 ms (56–89); lần đo trước 104 ms | ĐẠT (sát ngưỡng, dao động giữa các lần chạy) |
| Gõ phím ô ghi chú tay | Electron, 500 ghi chú ngắn, 50 ký tự, trung vị mỗi phím | ≤ 8 ms | 2,1 ms (lớn nhất 17 ms); gõ bằng bàn phím Playwright 1,7 ms | ĐẠT |
| `save()` ghi chú có lời thoại 60 phút, cỡ lưu được | jsdom, trung vị 20 lần, JSON khoảng 4,5 MB: 93 ghi chú (4,52 triệu ký tự); 200 ghi chú (9,72 triệu ký tự) vượt trần localStorage nên không đo ở cỡ đó | ≤ 8 ms | 7,9 ms (1,02 triệu ký tự: 1,8 ms; 2,48 triệu: 4,2 ms; 100 ghi chú, 4,86 triệu: 8,4 ms) | SÁT NGƯỠNG (ba lần chạy ở 4,52 triệu: 8,6 / 7,8 / 7,9 ms); KHÔNG ĐẠT ở 4,86 triệu, chỉ khi bộ nhớ gần đầy |
| Gõ tìm khi có 200 ghi chú | Chromium, bản web, khung hình lớn nhất lúc gõ "họp", trung vị 3 lần, 1 worker (`p28-gate.spec.ts`) | ≤ 50 ms | 133 ms (trung vị cả 3 lần chạy cổng: 133, 133, 133; 133, 133, 117; 133, 133, 133); một lần chạy cổng trước đó 67 ms | KHÔNG ĐẠT |
| RSS renderer ở phút 60 | Buổi ghi 60 phút thật | ≤ 1 GB | Chưa đo | Checklist ca 4 |

## Kết quả kiểm chứng

| Lệnh | Kết quả |
|---|---|
| `npm run typecheck` | Xanh |
| `npm test` | 886/888 xanh; đỏ 2 ca môi trường đã biết của sandbox: `whisper-port.test.ts` (listen EPERM trên 127.0.0.1) và `diarize.test.ts` (chạy binary thật) |
| `npx vitest run tests/unit/p28-probe-data.test.ts tests/unit/p28-probe-recording.test.ts` | 18/18 xanh |
| `npm run test:e2e:review -- tests/e2e/review/p28-shots.spec.ts tests/e2e/review/p28-electron.spec.ts` | 54/54 xanh |
| `npm run test:e2e:review -- tests/e2e/review/p28-gate.spec.ts` | 6/6 xanh. 5 ca đỏ đúng chỗ (`test.fail()`): D1 mất ghi chú, D1 thiếu `templates` và D2 không tới màn chính, R13 tắt ngang không có hộp khôi phục, U11 133 ms. Ca R14 (⌘Q) đạt: 3/3 lần còn bản ghi. Ca này xanh thật ở cả 3 lần chạy cổng (3/3, 6/6, 3/3), nên tách khỏi R13, hạ P1 và bỏ `test.fail()`; giờ là ca chặn hồi quy |
| `npm run test:e2e -- tests/e2e/electron/smoke.spec.ts` | 2/2 xanh, app mở được qua `app://cu-not` |
| `npm run dist:mac` | Đỏ ở bước đầu, lỗi bên dưới |
| `node scripts/check-packaged-launch.mjs` | Đỏ: chưa có `release/mac-arm64/CuNot.app` vì `dist:mac` chưa chạy xong |

Lỗi nguyên văn của `npm run dist:mac` (worktree không có whisper.cpp; lấy về cần mạng, sandbox chặn):

```
✗ Chưa đóng gói được: thiếu whisper.cpp cho bản desktop.
  - whisper-server (không có ở resources/whisper/bin/whisper-server hay resources/whisper-dev/bin/whisper-server)
  - model ggml-small-q5_1.bin (không có ở resources/whisper/models/ggml-small-q5_1.bin hay resources/whisper-dev/models/ggml-small-q5_1.bin)
  - model VAD ggml-silero-v5.1.2.bin (không có ở resources/whisper/vad/ggml-silero-v5.1.2.bin hay resources/whisper-dev/vad/ggml-silero-v5.1.2.bin)
```

Thoát app khi đang ghi (R14) cho kết quả khác nhau theo tải của máy. Ca d2 của `p28-electron.spec.ts`, chạy cùng 3 worker khác: 5/9 lần mất bản ghi. Cổng chạy 1 worker: 0/12 lần mất (3 lần chạy, 3, 6 và 3 lần thoát app). Ảnh và `metrics.json` giữ lần chạy d2 cuối (mất bản ghi). Tắt ngang (R13) mất bản ghi ở mọi lần chạy.

## Kế hoạch sửa

Mỗi hạng mục ≤ 30 phút, làm theo thứ tự. Test probe `tests/unit/p28-probe-data.test.ts` và `tests/unit/p28-probe-recording.test.ts` đang khẳng định hành vi lỗi: sửa lỗi nào thì đổi ca probe tương ứng thành ca kiểm hành vi đúng. Cuối mỗi đợt chạy `npm run typecheck` và `npm test`.

Cổng nghiệm thu: `tests/e2e/review/p28-gate.spec.ts` có một ca cho mỗi lỗi D1, D2, R13, U11, viết theo hành vi đúng và đánh dấu `test.fail()`, cùng một ca R14 không có `test.fail()` (chạy riêng thì không tái hiện, đỏ là R14 vừa tái hiện). Sửa xong mã nào thì bỏ `test.fail()` của ca đó (dòng `// P28: bỏ test.fail khi sửa <mã>`), rồi chạy cổng: ca đó phải xanh.

### Đợt 1: P0 và hiệu năng vượt ngưỡng

| # | Hạng mục | Mã |
|---|---|---|
| 1 | Bổ khuyết `settings` và bọc `migrate()` trong `try` | D2 |
| 2 | Chép chuỗi gốc sang `hat-ghi-chu-proto-v1.broken` trước khi ghi đè | D1 |
| 3 | Thiếu `templates` thì bổ sung mẫu mặc định, giữ ghi chú | D1 |
| 4 | Báo người dùng khi phải mở app với dữ liệu trắng | D1 |
| 5 | Dải cảnh báo cố định khi `save()` lỗi, kèm nút Xuất Markdown | D3 |
| 6 | `load()` và meta bản ghi dở lỗi ghi cũng hiện dải cảnh báo | D3, R7 |
| 7 | Hiện dung lượng đã dùng ở Cài đặt › Dữ liệu | D3 |
| 8 | Chỉ xoá mẩu lưu tạm sau khi `AudioDB.put` thành công | R5 |
| 9 | Toast khi lưu mẩu tạm lỗi 2 lần liền | R5 |
| 10 | Debounce 300 ms cho tiêu đề, ghi chú tay, tóm tắt | D4 |
| 11 | Lưu ngay khi `blur`, `visibilitychange`, `beforeunload` | D4 |
| 12 | Hàm cắt WAV đã giải mã thành đoạn 10 phút, kèm test | R1, R2 |
| 13 | Gửi whisper tuần tự từng đoạn, cộng lệch mốc thời gian | R1, R2 |
| 14 | Ghép `whisperLines` ở ranh giới đoạn | R1, R2 |
| 15 | Cắt kênh máy theo đoạn cho Tách người nói | R1, R2 |
| 16 | Bỏ bản chép Blob của WAV | R1 |
| 17 | Thoát app khi đang ghi: chờ lưu xong file cuối rồi mới đóng (cùng luồng lưu với R5 nên làm chung đợt) | R14 |
| 18 | Lưu meta bản ghi dở thành khoá `pending-meta` trong store sẵn có của `cu-not-audio`, cùng các mẩu | R13 |
| 19 | Mở app thấy `pending-*` mà không có meta thì vẫn hỏi khôi phục | R13 |

- Migration: không. Khoá `hat-ghi-chu-proto-v1`, `cu-not-pending-rec` và DB `cu-not-audio` giữ nguyên (mục 18 thêm khoá, không nâng phiên bản DB).
- Ảnh parity: đổi màn `settings` (mục 7).
- Kiểm tra:
  - `npm run typecheck`
  - `npx vitest run tests/unit/migrate.test.ts tests/unit/save-quota.test.ts tests/unit/p28-probe-data.test.ts`
  - `npx vitest run tests/unit/recording.test.ts tests/unit/whisper-wav.test.ts tests/unit/whisper-lines.test.ts tests/unit/p28-probe-recording.test.ts`
  - `npm run test:e2e -- tests/e2e/recording/after-stop.spec.ts tests/e2e/electron/whisper.spec.ts tests/e2e/electron/diarize.spec.ts`
  - `npm run test:e2e:review -- tests/e2e/review/p28-gate.spec.ts`: đã bỏ `test.fail()` ở các ca D1, D2, R13, các ca này phải xanh
  - `npm run test:parity`
- Sau đợt: anh chạy ca 4 của [checklist](#checklist-tay-trên-máy-anh) để đo RSS và xem còn lỗi 413 không.

### Đợt 2: P1

| # | Hạng mục | Mã |
|---|---|---|
| 1 | Thêm `vad/*.bin` vào `filter` và test so với `whisper-bundle.mjs` | K1 |
| 2 | Lệnh `tccutil reset` trong mục Xử lý sự cố của hướng dẫn | K2 |
| 3 | Hạn chờ request whisper theo thời lượng | R3 |
| 4 | Về 0 bộ đếm khởi động lại `whisper-server` sau 10 phút | R3 |
| 5 | Hạn chờ giữa hai token tóm tắt, gắn `kind: 'net'` | R4 |
| 6 | Dải báo tại chỗ "Micro vừa bị ngắt" trong ghi chú thay hộp | R6 |
| 7 | Chạy `autoProcess` ngay sau khi micro bị ngắt, sửa test GA-20 | R6 |
| 8 | Thẻ Bắt đầu hiện nút Mở Model AI khi chưa có model | U1 |
| 9 | Dải báo "Chưa chọn model" tại chỗ thay hộp `needLLMModel` | U1 |
| 10 | Hiện sẵn 3 bước cài Ollama với nút sao chép lệnh | U2 |
| 11 | Đưa địa chỉ máy chủ và khối whisper.cpp vào Nâng cao; "Kết nối lại" | U2 |
| 12 | Nhãn nguồn thu trên thanh ghi | U3 |
| 13 | Công tắc "Thu cả tiếng người khác" trên thẻ phát hiện họp | U3 |
| 14 | Cùng công tắc trên popup, nhớ lựa chọn | U3 |
| 15 | Bỏ morph thanh bên/thanh dưới khi HTML không đổi | U11 |
| 16 | Tìm kiếm chỉ morph vùng danh sách | U11 |
| 17 | Dải "Chưa nghe thấy tiếng nào" sau 20 giây im lặng, kèm menu sổ chọn micro | U17 |

- Migration: không (lựa chọn nguồn thu lưu vào `source` sẵn có).
- Ảnh parity: đổi màn `ai` (mục 10, 11).
- Kiểm tra:
  - `npm run typecheck`
  - `npx vitest run tests/unit/whisper-bundle.test.ts tests/unit/ai-http.test.ts tests/unit/summary.test.ts tests/unit/first-run.test.ts tests/unit/meeting-popup.test.ts tests/unit/p28-probe-recording.test.ts`
  - `npm run test:e2e -- tests/e2e/first-run.spec.ts tests/e2e/ai/model-connect.spec.ts tests/e2e/recording/during.spec.ts tests/e2e/electron/menubar-popup.spec.ts tests/e2e/render.spec.ts`
  - `npm run test:e2e:review -- tests/e2e/review/p28-gate.spec.ts`: đã bỏ `test.fail()` ở ca U11, ca này phải xanh
  - `npm run test:parity`
- Sau đợt: anh chạy `npm run dist:mac` (cổng phải xanh) và ca 2, 3 của checklist.

### Đợt 3: P2 giao diện

| # | Hạng mục | Mã |
|---|---|---|
| 1 | Bỏ dữ liệu prototype khỏi `DEFAULT_SETTINGS`, tên rỗng | D5 |
| 2 | Migration v6 → v7 tắt Slack, Email | D5 |
| 3 | Vùng bấm 44 px bằng `::before` | U6 |
| 4 | Viền `.input` đạt 3:1 | U7 |
| 5 | Icon mắt cho nút API key; icon Xoá lời thoại và Tải file lên | U8, U9 |
| 6 | Chữ: "Tôi" ở ô tích, một tên cho mỗi việc, sửa e2e bám chữ | U10 |
| 7 | Thứ tự nút thẻ phát hiện họp và popup; focus mặc định | U13 |
| 8 | Hover cho chữ sửa tại chỗ; màu token cho ô file ghi âm | U14, U15 |
| 9 | Thẻ Bắt đầu dẫn tới Model AI ở khổ hẹp | U12 |
| 10 | Ghi chú chỉ có khung mẫu không tính là "còn dở" | U5 |
| 11 | Rời ghi chú rỗng thì tự bỏ kèm toast Hoàn tác | U5 |
| 12 | Trạng thái "Đang diễn ra" cho họp đã bắt đầu, bỏ "còn -N phút" | U16 |
| 13 | Script đặt theme ra file tĩnh để CSP của Electron cho chạy | U19 |
| 14 | Toast Hoàn tác khi tick xong một việc | U18 |
| 15–20 | Chuyển modal theo nhóm (mỗi nhóm một hạng mục): xoá lời thoại, xoá file ghi âm, xoá ghi chú, chèn mẫu và thử model khác, xoá key, dải lỗi/tiến trình whisper và tóm tắt | U4 |

- Migration: v6 → v7 ở mục 2, qua `src/data/migrate.ts` (tăng `DATA_VERSION`, thêm mục cuối `MIGRATIONS`).
- Ảnh parity: đổi `home`, `recordings` (U10), `settings`, `ai`, `notes`, `templates` (U7), `recordings` tối (U15), màn chào (D5). Cập nhật ảnh gốc một lần cuối đợt, ảnh trước/sau khoanh chỗ đổi.
- Kiểm tra:
  - `npm run typecheck`
  - `npx vitest run tests/unit/migrate.test.ts tests/unit/router.test.ts tests/unit/detect-popup.test.ts tests/unit/popup-page.test.ts`
  - `npm run test:e2e -- tests/e2e/render.spec.ts tests/e2e/overlays.spec.ts tests/e2e/main-flow.spec.ts tests/e2e/recording/detect.spec.ts`
  - `npm run test:parity`

### P2 còn lại (sau 0.1 hoặc khi rảnh)

D6, D7, R7 (chạy `autoProcess` sau khôi phục), R8, R9, R10, R11, R12, K3 (bản 0.1: hướng dẫn Vẫn mở), K4, K5, K6, K7. K4 và K6 nên làm ngay trước khi build bản phát hành 0.1.

## Anh cần quyết

| # | Câu hỏi | Em khuyên |
|---|---|---|
| 1 | KNOWN_ISSUES mục 2 (R6): micro bị ngắt thì báo tại chỗ trong ghi chú (bỏ hộp, theo U4) và tự tạo lời thoại ngay? | Tự tạo ngay, báo tại chỗ |
| 2 | KNOWN_ISSUES mục 3: đã sửa (lưu tạm theo từng mẩu). Xoá mục này? | Xoá |
| 3 | KNOWN_ISSUES mục 7: `chunkCache` giữ tối đa bao nhiêu khoá? | 2 khoá gần nhất |
| 4 | 0.1 phát cho ai? Chỉ máy anh và người quen thì giữ ký ad-hoc (K2, K3 bản 0.1). Phát rộng thì cần Apple Developer Program (99 USD/năm), K3 thành P0. | Giữ ad-hoc cho 0.1 |
| 5 | Chốt ngưỡng hiệu năng: RSS phút 60 ≤ 1 GB, mở app ≤ 2 giây, `save()` ≤ 8 ms mỗi phím khi dữ liệu khoảng 4,5 MB? | Giữ ba số này |
| 6 | Giới hạn 180 phút: giữ (cần xong R1, R2 ở Đợt 1) hay tạm hạ cho 0.1? Hạ xuống 90 phút giảm đỉnh RAM nhưng vẫn qua mốc 100 MiB ở phút ~55. | Giữ 180, làm chia đoạn |
| 7 | Số phiên bản phát hành (K4)? | `0.1.0` |
| 8 | Duyệt danh sách 19 modal chuyển sang menu sổ, tại chỗ, toast Hoàn tác (bảng trong `giao-dien.md`)? | Duyệt |
| 9 | R14 (⌘Q khi đang ghi mất bản ghi) chỉ tái hiện khi máy tải nặng nên đang để P1. Nâng lại P0 nếu ca 7 của checklist gặp lỗi? | Nâng P0 nếu gặp; vẫn sửa ở Đợt 1 |

## Checklist tay trên máy anh

Các ca agent không chạy được trong sandbox. Cách dựng buổi thử, đo RAM và bảng ghi kết quả: [docs/thu-nghiem/hop-60-phut.md](../../thu-nghiem/hop-60-phut.md).

1. **Micro thật** (R6, R9)
   1. Bấm **Ghi âm ngay** bằng micro USB, ghi 1 phút, rút micro: có hộp "Micro vừa bị ngắt" và file được lưu.
   2. Ghi lại bằng micro mặc định, giữa chừng cắm AirPods: ghi lại app có báo đổi micro không.
2. **Đóng gói và quyền TCC sau khi cài bản mới** (K1, K2, K7)
   1. `npm run dist:mac`: ghi lại bước nào đỏ (`whisper-bundle.mjs --check-app` đỏ là K1). Xanh thì cài DMG, cấp quyền Micro, ghi thử.
   2. Build lại, cài đè, ghi thử: ghi lại macOS hỏi lại, im lặng chặn hay vẫn ghi được.
   3. Bị chặn thì chạy `tccutil reset Microphone app.cunot.desktop`, mở lại app.
3. **Âm thanh hệ thống với Zoom hoặc Meet** (U3)
   1. Vào họp đeo tai nghe, bấm **Ghi âm** trên popup: kiểm lời thoại chỉ có giọng anh.
   2. Ghi lại, chọn **Micro và âm thanh của máy**: lời thoại có cả hai phía.
4. **Họp 60 phút kèm đo RAM** (R1, R2)
   1. Mở `CuNot.app`, chạy `node scripts/mem-sample.mjs --every 60 --out mem-60.csv`.
   2. Ghi 60 phút bằng micro và âm thanh của máy, theo các bước của `hop-60-phut.md`.
   3. Ghi thêm RSS lớn nhất lúc "Đang tạo lời thoại", và có lỗi 413 hay "Không kết nối được whisper.cpp" không.
5. **Máy ngủ khi đang ghi** (R10)
   1. Ghi 1 phút, đóng nắp máy, mở lại sau 1 phút: kiểm file ghi được lưu và thời lượng.
6. **Mở DMG trên Mac khác**, chỉ khi gửi người quen (K3)
   1. Gửi DMG qua AirDrop, mở: ghi lại thông báo của macOS.
   2. Vào Cài đặt hệ thống › Quyền riêng tư và bảo mật, bấm **Vẫn mở**: app mở được không.
7. **Thoát app khi đang ghi lúc máy bận** (R14)
   1. Mở Zoom hoặc Meet đang chia sẻ màn hình, bấm **Ghi âm ngay**, ghi 15 giây.
   2. Bấm ⌘Q, chọn **Vẫn đóng**, mở lại app: ghi lại có hộp "Khôi phục bản ghi dang dở?" không.
   3. Lặp 5 lần.
