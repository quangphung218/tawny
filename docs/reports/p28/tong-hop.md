# P28 · Báo cáo review tổng hợp Cú Nốt 0.1

Gộp 4 báo cáo review ([du-lieu.md](du-lieu.md), [ghi-am.md](ghi-am.md), [giao-dien.md](giao-dien.md), [dong-goi.md](dong-goi.md)) thành một bảng mức nghiêm trọng, kế hoạch sửa theo đợt, các câu hỏi anh cần quyết và checklist chạy tay. Anh duyệt trang này rồi mới mở dự án sửa.

## Mục lục

- [Tóm tắt](#tóm-tắt)
- [Bảng mức nghiêm trọng](#bảng-mức-nghiêm-trọng)
- [Kế hoạch sửa](#kế-hoạch-sửa)
- [Anh cần quyết](#anh-cần-quyết)
- [Checklist tay trên máy anh](#checklist-tay-trên-máy-anh)

## Tóm tắt

1. **Chưa sẵn sàng 0.1.** Có 41 mã lỗi: 4 P0, 11 P1, 26 P2.
2. Ba P0 làm mất dữ liệu ghi chú: JSON hỏng hay thiếu `templates` thì app lặng lẽ ghi đè bằng dữ liệu mẫu (D1); thiếu `settings` thì app trắng màn mãi (D2); bộ nhớ đầy sau khoảng 107 cuộc họp 60 phút thì mọi thay đổi chỉ còn trong RAM (D3).
3. P0 thứ tư: ổ đầy lúc bấm Dừng ghi thì mất hẳn bản ghi (R5).
4. Buổi họp dài là rủi ro lớn nhất cần đo thật: WAV vượt 100 MiB từ phút ~55 (có thể bị whisper từ chối), buổi 180 phút ước lượng đỉnh RAM ~2,6 GB (R1, R2). Gõ phím khi có 200 ghi chú tốn 19,8 ms mỗi lần lưu, vượt ngưỡng 8 ms (D4).
5. Đợt 1 (P0 và hiệu năng) khoảng 16 hạng mục nhỏ, không cần migration. Đóng gói còn một lỗi 30 phút làm `dist:mac` đỏ (K1); ký và notarize chỉ chặn nếu anh phát rộng (K3).

## Bảng mức nghiêm trọng

Mức: **P0** mất dữ liệu, không ghi được, không ra lời thoại hoặc tóm tắt (chặn 0.1). **P1** hỏng có đường vòng, hoặc hiệu năng vượt ngưỡng. **P2** giao diện, chữ, trau chuốt. Công sức: **S** ≤ 30 phút, **M** ≤ 2 giờ, **L** lớn hơn. Ngưỡng tạm: RSS renderer phút 60 ≤ 1 GB, mở app ≤ 2 giây, `save()` ≤ 8 ms mỗi phím khi có 200 ghi chú.

Mã gốc: D ở `du-lieu.md`, R ở `ghi-am.md`, U ở `giao-dien.md`, K ở `dong-goi.md`. Cột "Đã xác minh" để hạng mục verify điền.

### P0

| Mã | Mô tả | Bằng chứng | Đã xác minh | Phương án | Công sức | Rủi ro |
|---|---|---|---|---|---|---|
| D1 | `load()` gặp JSON hỏng, hoặc thiếu `notes` hay `templates`: thay cả state bằng dữ liệu mẫu rồi ghi đè khoá ngay, không báo, không giữ bản sao. | `tests/unit/p28-probe-data.test.ts` › `load() với dữ liệu hỏng` | | Chép chuỗi gốc sang `hat-ghi-chu-proto-v1.broken` trước khi ghi đè và báo người dùng; thiếu `templates` thì bổ sung mẫu mặc định, giữ ghi chú. | M | Bản sao tốn quota; đầy thì không chép được, khi đó không ghi đè. |
| D2 | Thiếu `settings`: `migrate()` ném `TypeError` lúc import, app trắng màn ở mọi lần mở. | `p28-probe-data.test.ts` › `thiếu settings: load() ném lỗi` | | Bổ khuyết `settings` bằng `DEFAULT_SETTINGS` trước `migrate()`; bọc `migrate()` trong `try`, lỗi thì xử lý như D1. | S | Thấp |
| D3 | Bộ nhớ đầy: `save()` báo toast một lần rồi im, mọi thay đổi sau đó mất khi đóng app. Gộp: meta bản ghi dở `cu-not-pending-rec` cũng nằm ở localStorage và nuốt lỗi (phần localStorage của R7); `chunkCache` phình theo model (mục 7 của R12) làm đầy nhanh hơn. | `p28-probe-data.test.ts` › `bộ nhớ đầy`; chạm trần sau ~107 cuộc họp 60 phút | | Cho 0.1: dải cảnh báo cố định ở đầu màn tới khi lưu được, kèm nút Xuất Markdown; `load()` và meta bản ghi dở lỗi ghi cũng hiện dải này; hiện dung lượng đã dùng ở Cài đặt › Dữ liệu. Sau 0.1: chuyển lời thoại sang IndexedDB. | M (0.1), L (sau) | 0.1: thấp. Sau 0.1: cao, cần migration v7 và nâng phiên bản DB `cu-not-audio`. |
| R5 | Ổ đầy lúc Dừng ghi: mẩu lưu tạm bị xoá **trước** khi lưu file cuối; lưu lỗi thì tải file về cũng lỗi, bản ghi mất hẳn. Lưu mẩu tạm lỗi trong lúc ghi bị nuốt. Nâng từ P1 vì mất hẳn bản ghi. | `src/recording/capture.ts:173-177,263,270-271` | | Chỉ xoá mẩu tạm sau khi `AudioDB.put` thành công; lưu mẩu tạm lỗi 2 lần liền thì toast cảnh báo. | M | Thấp |

### P1

| Mã | Mô tả | Bằng chứng | Đã xác minh | Phương án | Công sức | Rủi ro |
|---|---|---|---|---|---|---|
| D4 | `save()` stringify cả state theo từng phím ở tiêu đề, ghi chú tay, tóm tắt. Vượt ngưỡng. | `p28-probe-data.test.ts`: 4,8 ms ở 50, **19,8 ms ở 200**, 45,6 ms ở 500 ghi chú (jsdom) | | Gộp lần lưu (debounce ~300 ms), lưu ngay khi `blur`, `visibilitychange`, `beforeunload`. | M | Sập app trong 300 ms cuối thì mất vài phím. |
| R1 + R2 | Gộp: sau khi dừng, cả buổi được giải mã một lần và gửi whisper **một request**. Ước lượng đỉnh RAM: 60 phút ~518 MB (1 kênh) đến ~864 MB (2 kênh, Tách người nói); 180 phút ~1,6 đến 2,6 GB. WAV vượt 100 MiB từ phút ~54,6; nếu `whisper-server` có trần payload 100 MB thì buổi dài hơn bị lỗi 413. Lên P0 nếu đo thật thấy sập hoặc 413. | `p28-probe-recording.test.ts` › `R1 … ước lượng đỉnh RAM`, `… WAV vượt 100 MiB`; `src/transcript/whisper.ts:28-63,158-166` | | Chia WAV thành đoạn 10 phút (~19 MB) từ bản đã giải mã, gửi tuần tự, cộng lệch mốc thời gian; bỏ bản chép Blob của WAV. Sau 0.1: thu PCM 16 kHz lúc ghi để khỏi giải mã. | L | Câu bị cắt ở ranh giới đoạn; Tách người nói cần ghép lại kênh máy. |
| R3 | Request whisper không có hạn chờ: server treo thì "Đang tạo lời thoại" chạy mãi. `whisper-server` chỉ tự khởi động lại một lần cho cả phiên app. | `p28-probe-recording.test.ts` › `R2 whisper`; `src/ai/http.ts:81`, `electron/whisper.ts:61,76` | | Hạn chờ theo thời lượng (2 × thời lượng + 5 phút); về 0 bộ đếm khởi động lại sau 10 phút chạy ổn. | M | Máy chậm cần hạn đủ rộng. |
| R4 | Tóm tắt không có hạn chờ token: Ollama treo thì "Đang tóm tắt" chạy mãi; Ollama tắt giữa stream thì lỗi không có `kind`. | `p28-probe-recording.test.ts` › `R3 tóm tắt`; `src/ai/llm.ts:43-62` | | Hạn chờ giữa hai token 120 giây (lần đầu dài hơn); gắn `kind: 'net'` cho lỗi đọc stream. | M | Model lớn trên máy yếu nạp chậm hơn hạn. |
| R6 | Micro bị ngắt: lưu file, hiện hộp "Micro vừa bị ngắt", không tự tạo lời thoại và tóm tắt (KNOWN_ISSUES mục 2). Đường vòng: bấm Tạo lời thoại. | `capture.ts:204-207,246` | | Bấm "Đã hiểu" thì chạy `autoProcess` (chờ anh chốt, xem [Anh cần quyết](#anh-cần-quyết)). | S | Phải sửa test GA-20. |
| U1 | Thiết lập lần đầu không nhắc model AI; người mới ghi xong mới gặp hộp "Chưa chọn model tóm tắt". | `src/screens/first-run.ts:129`, `src/ai/summary.ts:26` | | Bước 2 của thẻ Bắt đầu kiểm model rỗng, hiện nút **Mở Model AI** từ đầu; thay hộp bằng dải báo tại chỗ. | M | Thấp |
| U2 | Màn Model AI lộ thuật ngữ (`ollama serve`, tham số `-m`, "server"); hướng dẫn cài Ollama chỉ hiện sau khi Kết nối lỗi; gợi ý ghi "Thử lại" nhưng nút tên "Kết nối lại". | `src/ai/providers.ts:28,65` | | Chọn Ollama là hiện sẵn 3 bước cài kèm nút sao chép lệnh; đưa địa chỉ máy chủ và khối whisper.cpp vào **Nâng cao**; đổi chữ thành "Kết nối lại". | L | Thấp; đổi ảnh parity màn `ai`. |
| U3 | Nguồn thu mặc định "Chỉ micro"; bấm Ghi âm từ thẻ hay popup app họp vẫn chỉ thu micro, thanh ghi không cho biết nguồn. Họp đeo tai nghe thì mất toàn bộ phía bên kia. | `src/config/defaults.ts:8` | | Thẻ và popup app họp có công tắc tại chỗ "Thu cả tiếng người khác" (nhớ lựa chọn); thanh ghi hiện nhãn "Micro" / "Micro + máy". | L | Trung bình: phụ thuộc quyền âm thanh hệ thống của macOS. |
| K1 | Model VAD không vào `.app` (`filter` thiếu `vad/`): `dist:mac` dừng ở `whisper-bundle.mjs --check-app`; ai dùng DMG đó thì whisper chạy không `--vad`, dễ bịa lời ở đoạn im lặng. | `electron-builder.yml:17-22`, `scripts/whisper-bundle.mjs:99,182` | | Thêm `vad/*.bin` vào `filter`; unit test so `filter` với thư mục `whisper-bundle.mjs` tạo. | S | Thấp |
| K2 | Ký ad-hoc: quyền Micro, Âm thanh hệ thống, Lịch, Ghi màn hình không theo sang bản build mới. | `electron-builder.yml:44`; nguồn Apple ở `dong-goi.md` | | Cho 0.1: thêm lệnh `tccutil reset … app.cunot.desktop` vào mục Xử lý sự cố của hướng dẫn. Khi phát rộng: ký Developer ID (cùng K3). | S (0.1), L (Developer ID) | Mỗi lần cài bản mới phải cấp lại quyền. |

### P2

| Mã | Mô tả | Bằng chứng | Đã xác minh | Phương án | Công sức | Rủi ro |
|---|---|---|---|---|---|---|
| D5 | `DEFAULT_SETTINGS` còn dữ liệu prototype (tên `Tuấn Anh`, Google Calendar, Slack, Email bật), Slack và Email hiện như đã kết nối. Gộp phần tên của U10: bỏ trống tên thì app lưu chữ "bạn". | `p28-probe-data.test.ts` › `DEFAULT_SETTINGS`; `src/events/click.ts:165` | | Tên rỗng (chỉ câu chào dùng "bạn"), tắt mọi `calendars` và `integrations`; migration v6 → v7 tắt Slack, Email. | M | Thấp; kiểm parity màn chào. |
| D6 | localStorage và IndexedDB lệch nhau khi `save()` lỗi: ghi chú trỏ tới file đã xoá, hoặc file mồ côi; không dọn file mồ côi. | `src/recording/files.ts:16`, `src/events/click.ts:222` | | `save()` trước, xoá IndexedDB sau; lúc mở app dọn khoá không thuộc ghi chú nào (bỏ qua `pending*`). | M | Dọn nhầm là xoá file thật. |
| D7 | File ghi âm không tự xoá khi app chạy nhiều ngày; "Xoá mọi file ghi âm" xoá cả mẩu `pending-*` của buổi đang ghi. | `src/recording/files.ts:28`, `src/events/click.ts:132` | | Chạy `purgeOldAudio()` mỗi ngày; bỏ qua `pending-*` hoặc tắt nút khi đang ghi. | M | Thấp |
| R7 | ⌘Q khi đang ghi, chọn Vẫn đóng: mất tới ~5 giây cuối; sau khôi phục không tự tạo lời thoại. Phần meta ở localStorage gộp vào D3. | `capture.ts:170-178,187`, `electron/main.ts:279-291` | | Sau khôi phục chạy `autoProcess`. | S | Thấp |
| R8 | ⌘Q khi đang tạo lời thoại hay tóm tắt: không hỏi, việc bị bỏ, không tự chạy lại. | `capture.ts:187`, `src/processing/index.ts:20-24` | | Chặn thoát khi đang xử lý, hoặc mở app thì hỏi chạy tiếp ghi chú `whisper-pending`. | M | Thấp |
| R9 | Cắm tai nghe mới khi đang ghi: vẫn ghi micro cũ, không báo. | `src/recording/devices.ts`, `src/detect/index.ts:40` | | Toast "Đang ghi bằng <micro>" khi danh sách micro đổi. | S | Thấp |
| R10 | Máy ngủ khi đang ghi: lưu file có thể chỉ xong sau khi máy thức. | `capture.ts:199-203`, `electron/main.ts:340-342` | | Ở `suspend` lưu ngay mẩu tạm còn lại. | S | Thời gian trước khi ngủ rất ngắn. |
| R11 | Tự dừng khi im 15 phút và giới hạn 180 phút đều dừng thẳng, không báo; file giữ cả 15 phút im lặng. | `capture.ts:188-198`; `p28-probe-recording.test.ts` › `R4 … mặc định` | | Toast báo trước 5 phút khi gần 180 phút; cắt phần im lặng cuối khi tự dừng. | M | Cắt nhầm tiếng nhỏ. |
| R12 | `tests/KNOWN_ISSUES.md` lệch code: mục 3 đã sửa; mục 7 (`chunkCache`) còn, gộp tác động vào D3. | `src/ai/summary.ts:77-79,123`; `p28-probe-recording.test.ts` › `R4 … theo từng mẩu` | | Xoá mục 3; mục 7 giữ tối đa 2 khoá gần nhất. | S | Thấp |
| U4 | 32 chỗ mở modal, 19 chỗ nên chuyển (menu sổ, tại chỗ, toast Hoàn tác); cách xoá không nhất quán giữa các màn. | Bảng modal trong `giao-dien.md` | | Chuyển theo nhóm: toast Hoàn tác cho xoá; menu sổ cho chọn; dải tại chỗ cho lỗi và tiến trình. | L | Trung bình với xoá ghi chú (hoãn xoá file). |
| U5 | Bấm Ghi chú mới rồi rời đi vẫn để lại ghi chú rác, được đếm vào "còn dở" và bật nút Tóm tắt. | `src/screens/editor.ts:33` | | Coi ghi chú chỉ có khung mẫu là rỗng khi đếm; rời màn thì tự bỏ kèm toast Hoàn tác. | L | Đụng điều kiện đếm ở 4 nơi. |
| U6 | Nhiều nút dưới 44 px trên desktop (`.btn-sm` 36, `.tag-remove` 26, `.popup-mute` 32…); luật 44 px chỉ áp cho `pointer: coarse`. | `src/styles/components.css:110` | | Mở rộng vùng bấm bằng `::before` trong suốt. | S | Thấp |
| U7 | Viền ô nhập `.input` tương phản ~1,6:1 (sáng), ~1,9:1 (tối), dưới 3:1. | Token CSS `--line-strong` | | Đổi viền sang màu đạt 3:1 ở cả hai chế độ. | S | Đổi ảnh parity 4 màn. |
| U8 | Nút hiện/ẩn API key dùng icon kính lúp và dấu X. | `src/screens/ai.ts:73` | | Thêm icon mắt/mắt gạch. | S | Thấp |
| U9 | "Xoá lời thoại" dùng icon làm mới, không tô đỏ; "Tải file lên" ở trình soạn dùng icon tải về. | `src/screens/editor.ts:96,152` | | Icon thùng rác + `danger`; icon `upload`. | S | Thấp |
| U10 | Lệch giọng ("Mình đã báo…" và "Tôi đã đọc…") và một việc nhiều tên ("Ghi âm ngay/mới/thử", "Tải file lên/Tải lên"). Phần tên "bạn" gộp vào D5, phần "Thử lại" gộp vào U2. | `src/recording/precheck.ts:62` | | Ô tích người dùng dùng "Tôi"; chốt một tên cho mỗi việc. | M | Phải sửa e2e bám chữ; đổi ảnh parity home, recordings. |
| U11 | Mỗi `render()` morph lại cả khung app; gõ tìm ghi chú vẽ lại cả màn mỗi 220 ms. Lên P1 nếu đo thấy khung hình trên 50 ms. | `src/router/index.ts:33-34`, `src/events/forms.ts:68` | | Bỏ qua morph khi HTML thanh bên/thanh dưới không đổi; tìm kiếm chỉ morph danh sách. | M | Thấp |
| U12 | Dưới 1024 px, Model AI và Mẫu ghi chú không có ở thanh dưới. Đi kèm U1. | Thanh dưới 5 mục | | Thẻ Bắt đầu và dải báo của U1 dẫn thẳng tới Model AI. | S | Thấp |
| U13 | Thẻ phát hiện họp trong app và popup xếp nút khác nhau; popup không đặt focus, Enter ở đâu cũng bắt đầu ghi. | `src/detect/index.ts:189`, `src/popup/main.ts:38` | | Thống nhất thứ tự theo popup, "Ghi âm" ở cuối. | S | Thấp |
| U14 | Chữ sửa tại chỗ ở Bản tóm tắt không có dấu hiệu khi rê chuột. | `src/styles/screens.css:86-87` | | Nền `--hover-bg` và con trỏ chữ khi rê. | S | Thấp |
| U15 | Ô màu file ghi âm không thư mục dùng màu cứng `#EAE5F1`, chói ở chế độ tối. | `src/screens/recordings.ts:19` | | Dùng `var(--surface-3)`. | S | Đổi ảnh parity recordings (tối). |
| K3 | Chưa notarize, ký ad-hoc: tải từ mạng về thì Gatekeeper chặn, phải bấm **Vẫn mở**. P0 nếu phát rộng. | `electron-builder.yml:44-49` | | 0.1: gửi kèm hướng dẫn Vẫn mở. Phát rộng: Developer ID + `notarize: true`, khoá Apple qua biến môi trường. | S (0.1), L (notarize) | Apple từ chối nếu còn binary thiếu hardened runtime (K7). |
| K4 | `version` là `0.0.0`, DMG luôn cùng tên; app không hiện phiên bản. | `package.json:4` | | Đặt `0.1.0`; hiện phiên bản ở Cài đặt › Nâng cao. | M | Thấp |
| K5 | Không có cơ chế cập nhật. | `electron-builder.yml:36-39` | | 0.1: ghi cách cập nhật tay trong hướng dẫn. Sau: `zip` + `electron-updater` (cần Developer ID). | S (0.1) | Thấp |
| K6 | README và hướng dẫn chưa ghi macOS 13 trở lên. | `README.md:24`, `docs/huong-dan-su-dung.md:27,68` | | Ghi "macOS 13 trở lên, chip Apple". | S | Không |
| K7 | `--check-app` không kiểm chữ ký và hardened runtime của `whisper-server`. | `scripts/whisper-bundle.mjs:189-197` | | Thêm `codesign --verify --strict` và kiểm cờ `runtime` cho mọi Mach-O. | M | Thấp |

## Kế hoạch sửa

Mỗi hạng mục ≤ 30 phút, làm theo thứ tự. Test probe `tests/unit/p28-probe-data.test.ts` và `tests/unit/p28-probe-recording.test.ts` đang khẳng định hành vi lỗi: sửa lỗi nào thì đổi ca probe tương ứng thành ca kiểm hành vi đúng. Cuối mỗi đợt chạy `npm run typecheck` và `npm test`.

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

- Migration: không. Khoá `hat-ghi-chu-proto-v1`, `cu-not-pending-rec` và DB `cu-not-audio` giữ nguyên.
- Ảnh parity: đổi màn `settings` (mục 7).
- Kiểm tra:
  - `npm run typecheck`
  - `npx vitest run tests/unit/migrate.test.ts tests/unit/save-quota.test.ts tests/unit/p28-probe-data.test.ts`
  - `npx vitest run tests/unit/recording.test.ts tests/unit/whisper-wav.test.ts tests/unit/whisper-lines.test.ts tests/unit/p28-probe-recording.test.ts`
  - `npm run test:e2e -- tests/e2e/recording/after-stop.spec.ts tests/e2e/electron/whisper.spec.ts tests/e2e/electron/diarize.spec.ts`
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
| 6 | Tự tạo lời thoại sau khi micro bị ngắt, sửa test GA-20 | R6 |
| 7 | Thẻ Bắt đầu hiện nút Mở Model AI khi chưa có model | U1 |
| 8 | Dải báo "Chưa chọn model" tại chỗ thay hộp `needLLMModel` | U1 |
| 9 | Hiện sẵn 3 bước cài Ollama với nút sao chép lệnh | U2 |
| 10 | Đưa địa chỉ máy chủ và khối whisper.cpp vào Nâng cao; "Kết nối lại" | U2 |
| 11 | Nhãn nguồn thu trên thanh ghi | U3 |
| 12 | Công tắc "Thu cả tiếng người khác" trên thẻ phát hiện họp | U3 |
| 13 | Cùng công tắc trên popup, nhớ lựa chọn | U3 |

- Migration: không (lựa chọn nguồn thu lưu vào `source` sẵn có).
- Ảnh parity: đổi màn `ai` (mục 9, 10).
- Kiểm tra:
  - `npm run typecheck`
  - `npx vitest run tests/unit/whisper-bundle.test.ts tests/unit/ai-http.test.ts tests/unit/summary.test.ts tests/unit/first-run.test.ts tests/unit/meeting-popup.test.ts tests/unit/p28-probe-recording.test.ts`
  - `npm run test:e2e -- tests/e2e/first-run.spec.ts tests/e2e/ai/model-connect.spec.ts tests/e2e/recording/during.spec.ts tests/e2e/electron/menubar-popup.spec.ts`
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
| 10 | Bỏ morph thanh bên/thanh dưới khi HTML không đổi | U11 |
| 11 | Tìm kiếm chỉ morph vùng danh sách | U11 |
| 12 | Ghi chú chỉ có khung mẫu không tính là "còn dở" | U5 |
| 13 | Rời ghi chú rỗng thì tự bỏ kèm toast Hoàn tác | U5 |
| 14–19 | Chuyển modal theo nhóm (mỗi nhóm một hạng mục): xoá lời thoại, xoá file ghi âm, xoá ghi chú, chèn mẫu và thử model khác, xoá key, dải lỗi/tiến trình whisper và tóm tắt | U4 |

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
| 1 | KNOWN_ISSUES mục 2 (R6): micro bị ngắt thì tự tạo lời thoại ngay dưới hộp, hay chờ bấm "Đã hiểu"? | Chờ "Đã hiểu" |
| 2 | KNOWN_ISSUES mục 3: đã sửa (lưu tạm theo từng mẩu). Xoá mục này? | Xoá |
| 3 | KNOWN_ISSUES mục 7: `chunkCache` giữ tối đa bao nhiêu khoá? | 2 khoá gần nhất |
| 4 | 0.1 phát cho ai? Chỉ máy anh và người quen thì giữ ký ad-hoc (K2, K3 bản 0.1). Phát rộng thì cần Apple Developer Program (99 USD/năm), K3 thành P0. | Giữ ad-hoc cho 0.1 |
| 5 | Chốt ngưỡng hiệu năng: RSS phút 60 ≤ 1 GB, mở app ≤ 2 giây, `save()` ≤ 8 ms mỗi phím khi có 200 ghi chú? | Giữ ba số này |
| 6 | Giới hạn 180 phút: giữ (cần xong R1, R2 ở Đợt 1) hay tạm hạ cho 0.1? Hạ xuống 90 phút giảm đỉnh RAM nhưng vẫn qua mốc 100 MiB ở phút ~55. | Giữ 180, làm chia đoạn |
| 7 | Số phiên bản phát hành (K4)? | `0.1.0` |
| 8 | Duyệt danh sách 19 modal chuyển sang menu sổ, tại chỗ, toast Hoàn tác (bảng trong `giao-dien.md`)? | Duyệt |

## Checklist tay trên máy anh

Các ca agent không chạy được trong sandbox. Cách dựng buổi thử, đo RAM và bảng ghi kết quả: [docs/thu-nghiem/hop-60-phut.md](../../thu-nghiem/hop-60-phut.md).

1. **Micro thật** (R6, R9)
   1. Bấm **Ghi âm ngay** bằng micro USB, ghi 1 phút, rút micro: có hộp "Micro vừa bị ngắt" và file được lưu.
   2. Ghi lại bằng micro mặc định, giữa chừng cắm AirPods: ghi lại app có báo đổi micro không.
2. **Quyền TCC sau khi cài bản mới** (K1, K2)
   1. `npm run dist:mac`, cài DMG, cấp quyền Micro, ghi thử.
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
