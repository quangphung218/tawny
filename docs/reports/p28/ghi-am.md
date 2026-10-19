# P28 · Phát hiện ở luồng ghi âm, lời thoại, tóm tắt

Review luồng ghi âm của Cú Nốt cho bản 0.1: ghi (`src/recording/`), tạo lời thoại bằng whisper.cpp (`src/transcript/whisper.ts`, `electron/whisper.ts`), xử lý nền (`src/processing/index.ts`) và tóm tắt (`src/ai/summary.ts`, `src/ai/llm.ts`). Bằng chứng là code và test `tests/unit/p28-probe-recording.test.ts`; test xanh nghĩa là hành vi (kể cả lỗi) còn đó.

Mức: P0 mất bản ghi, không ra lời thoại hoặc tóm tắt (chặn 0.1); P1 hỏng có đường vòng hoặc vượt ngưỡng hiệu năng; P2 trau chuốt. Công sức: S dưới nửa ngày, M 1–2 ngày, L trên 2 ngày.

## Ước lượng RAM

Đây là **ước lượng** tính từ code, chưa đo. Chất lượng Chuẩn 64 kbps, WAV gửi whisper là 16 kHz mono 16-bit. Chưa cộng phần nền của renderer.

| Thành phần | Nơi giữ | 60 phút | 180 phút |
|---|---|---|---|
| `media.chunks` trong lúc ghi | `capture.ts:142` | 28,8 MB | 86,4 MB |
| Blob ghép lúc dừng | `capture.ts:260` | 28,8 MB | 86,4 MB |
| Blob đọc lại từ IndexedDB + `arrayBuffer()` | `whisper.ts:36,154` | 57,6 MB | 172,8 MB |
| Float32 16 kHz sau `decodeAudioData`, mỗi kênh | `whisper.ts:36` | 230,4 MB | 691,2 MB |
| WAV mono (ArrayBuffer + bản chép vào Blob) | `whisper.ts:56-63` | 2 × 115,2 MB | 2 × 345,6 MB |
| WAV kênh máy cho Tách người nói (file 2 kênh) | `whisper.ts:38` | 115,2 MB | 345,6 MB |
| Gửi qua IPC: `req.arrayBuffer()` + bản tuần tự hoá | `http.ts:22,48` | 2 × 115,2 MB | 2 × 345,6 MB |

| Ca | Đỉnh 60 phút | Đỉnh 180 phút |
|---|---|---|
| Chỉ micro (1 kênh) | ~518 MB | ~1.555 MB |
| Micro + âm thanh máy (2 kênh) có Tách người nói | ~864 MB | ~2.592 MB |

- Trong lúc ghi RAM chỉ tăng ~28,8 MB/giờ. Đỉnh rơi vào lúc giải mã sau khi dừng.
- Không tạo được AudioContext 16 kHz thì giải mã ở 48 kHz rồi render lại bằng `OfflineAudioContext` (`whisper.ts:35,50-52`): phần Float32 gấp khoảng 4 lần.
- Tiến trình chính nhận thêm một bản WAV (115,2 / 345,6 MB) khi chuyển cho `net.fetch` (`electron/main.ts:115-124`).

## Bảng phát hiện

| Mã | Mức | Mô tả | Tái hiện | Bằng chứng | Phương án sửa · công sức · rủi ro |
|---|---|---|---|---|---|
| R1 | P1 (P0 nếu đo thật thấy renderer sập) | Sau khi dừng, cả buổi được giải mã một lần và chép nhiều lần trong renderer. 180 phút 2 kênh ước lượng ~2,6 GB, vượt ngưỡng 1 GB. Renderer sập thì không ra lời thoại, bấm Thử lại sập tiếp. | Ghi 180 phút micro + âm thanh máy, dừng, chờ "Đang tạo lời thoại". | Bảng trên; test `R1 … ước lượng đỉnh RAM` | Chia WAV thành đoạn 10 phút từ bản đã giải mã, gửi tuần tự rồi cộng lệch mốc thời gian; bỏ bản chép Blob của WAV. Bước sau: thu song song PCM 16 kHz mono vào IndexedDB lúc ghi để khỏi giải mã. · M (chia đoạn), L (thu PCM) · Rủi ro: câu bị cắt ở ranh giới đoạn, `whisperLines` cần ghép lại; Tách người nói cần cả file kênh máy. |
| R2 | P1 (P0 nếu xác nhận) | Whisper nhận **một request cho cả file**. WAV vượt 100 MiB từ phút ~54,6. Các bản cpp-httplib đóng gói trong dự án ggml có trần payload 100 MB; whisper.cpp v1.7.6 (`scripts/fetch-whisper.sh:10`) chưa kiểm trần là bao nhiêu. Nếu có trần thì mọi buổi dài hơn ~55 phút nhận lỗi 413. | Gửi WAV 60 phút tới `whisper-server` đóng gói. | `whisper.ts:158-166`; test `R1 … WAV vượt 100 MiB` | Cùng cách chia đoạn của R1 (mỗi đoạn 10 phút ~19 MB). · M · Rủi ro như R1. |
| R3 | P1 | Không có hạn thời gian cho request whisper: server treo thì thanh "Đang tạo lời thoại" chạy mãi, chỉ bấm Huỷ mới thoát. Server chết giữa chừng thì hộp "Không kết nối được whisper.cpp" với Thử lại, chạy lại từ đầu (giải mã lại). `whisper-server` đóng gói chỉ tự khởi động lại **một lần cho cả phiên app** (`restarts` không về 0), chết lần hai thì phải thoát hẳn và mở lại. | Dừng `whisper-server` giữa lúc tạo lời thoại hai lần trong một phiên app. | `src/ai/http.ts:81`, `electron/whisper.ts:61,76`; test `R2 whisper …` | Hạn chờ theo thời lượng file (ví dụ 2 × thời lượng + 5 phút); về 0 bộ đếm khởi động lại sau khi server chạy ổn 10 phút. · S · Rủi ro thấp; máy chậm cần hạn đủ rộng. |
| R4 | P1 | Tóm tắt không có hạn chờ token: Ollama treo (nạp model, hết RAM) thì "Đang tóm tắt" chạy mãi. Ollama tắt giữa stream: lỗi `TypeError` không có `kind`, hộp "Chưa tóm tắt được" báo không gọi được server, các phần đã xong được giữ để Chạy tiếp. | Tắt Ollama khi đang tóm tắt; hoặc để Ollama không trả token. | `src/ai/llm.ts:43-62`; test `R3 tóm tắt …` | Hạn chờ giữa hai token (ví dụ 120 giây, lần đầu dài hơn để nạp model); gắn `kind: 'net'` cho lỗi đọc stream. · S · Rủi ro: model lớn trên máy yếu nạp chậm hơn hạn. |
| R5 | P1 | Đầy ổ: lúc dừng `guardsOff()` xoá các mẩu lưu tạm **trước** khi lưu file cuối. Lưu lỗi thì app tải file về bằng thẻ `<a download>`; Electron không xử lý `will-download`, ổ đầy thì tải cũng lỗi, bản ghi mất hẳn. Trong lúc ghi, lưu mẩu tạm lỗi bị nuốt, không báo người dùng. | Làm đầy ổ khi đang ghi, bấm Dừng ghi. | `capture.ts:173-177,263,270-271`, `src/core/files.ts:14` | Chỉ xoá mẩu tạm sau khi `AudioDB.put` thành công; lưu mẩu tạm lỗi 2 lần liền thì toast cảnh báo. · S · Rủi ro thấp. |
| R6 | P1 | Micro bị ngắt: app dừng, lưu file và hiện hộp "Micro vừa bị ngắt", nhưng không tự tạo lời thoại và tóm tắt (KNOWN_ISSUES mục 2). Đường vòng: bấm Tạo lời thoại trong ghi chú. | Rút micro USB khi đang ghi (whisper.cpp). | `capture.ts:204-207,246` | Theo U4 (`giao-dien.md`, chỗ #2 của bảng modal): thay hộp "Micro vừa bị ngắt" bằng dải báo tại chỗ trong ghi chú, chạy `autoProcess` ngay, không chờ bấm. · M · Rủi ro: test GA-20 cần sửa theo. |
| R7 | P2 | ⌘Q hay Thoát khi đang ghi: hộp hỏi lại của macOS. Chọn "Vẫn đóng" thì `onstop` không chạy; lần mở sau hỏi khôi phục, mất tới ~5 giây cuối (lưu tạm mỗi 5 giây). Sau khi khôi phục, app không tự tạo lời thoại. Chỉ hỏi khôi phục khi đã làm quen xong. Meta khôi phục nằm ở localStorage nên dính D3 (bộ nhớ đầy) ở `du-lieu.md`. | Ghi 1 phút, ⌘Q, Vẫn đóng, mở lại. | `capture.ts:170-178,187`, `electron/main.ts:279-291`, `src/main.ts:53` | Sau khôi phục chạy `autoProcess` như lúc dừng thường. · S · Rủi ro thấp. |
| R8 | P2 | ⌘Q khi đang tạo lời thoại hay tóm tắt: không hỏi (`beforeunload` chỉ chặn khi đang ghi), việc bị bỏ. Mở lại, ghi chú còn nhãn "chờ tạo lời thoại", không tự chạy lại. | Dừng ghi, ⌘Q khi thanh "Đang tạo lời thoại" còn chạy. | `capture.ts:187`, `src/processing/index.ts:20-24` | Chặn thoát khi `proc.noteId` có giá trị; hoặc mở app thì hỏi chạy tiếp ghi chú `whisper-pending`. · S · Rủi ro thấp. |
| R9 | P2 | Đổi thiết bị khi đang ghi: không nghe `devicechange` trong lúc ghi. Rút micro đang dùng thì đi đường R6; cắm tai nghe mới thì vẫn ghi micro cũ, không báo. | Cắm AirPods giữa buổi ghi bằng micro mặc định. | `src/recording/devices.ts`; `devicechange` chỉ có ở `src/detect/index.ts:40` | Toast "Đang ghi bằng <micro>" khi danh sách micro đổi. · S · Rủi ro thấp. |
| R10 | P2 | Máy ngủ: `powerStop` dừng ở `suspend`, nhưng `onstop` và lưu file chạy bất đồng bộ, có thể chỉ xong sau khi máy thức. Mẩu lưu tạm tới 5 giây trước vẫn còn. | Đóng nắp máy khi đang ghi, mở lại sau 1 phút. | `capture.ts:199-203`, `electron/main.ts:340-342` | Ở `suspend` lưu ngay mẩu tạm còn lại trước khi dừng. · S · Rủi ro: thời gian trước khi ngủ rất ngắn. |
| R11 | P2 | Tự dừng khi im lặng 15 phút dừng thẳng, không hỏi; file giữ cả 15 phút im lặng cuối nên whisper xử lý thêm phần vô ích. Không có analyser thì không bao giờ tự dừng. Giới hạn 180 phút cũng dừng thẳng, không báo trước, và đưa file cỡ lớn nhất vào R1, R2. | Ghi rồi để im 15 phút; hoặc ghi đủ 180 phút. | `capture.ts:188-198`, `src/config/defaults.ts:8`; test `R4 … mặc định` | Cắt phần im lặng cuối khi tự dừng; toast báo trước 5 phút khi gần 180 phút. · S · Rủi ro: cắt nhầm tiếng nhỏ. |
| R12 | P2 | `KNOWN_ISSUES.md` lệch code: mục 3 (lưu cả file mỗi 5 giây) đã được sửa, lưu tạm giờ ghi từng mẩu. Mục 7 (`chunkCache` tích luỹ theo model) còn: khoá chỉ xoá khi tóm tắt thành công, làm phình localStorage (nối D3). | Đọc `tests/KNOWN_ISSUES.md` và `capture.ts:161-178`. | `src/ai/summary.ts:77-79,123`; test `R4 … theo từng mẩu` | Xoá mục 3; mục 7 giữ tối đa 2 khoá gần nhất. · S · Rủi ro thấp. |

## Cần verify đo thật

Spec Electron dùng `tests/e2e/electron/launch.ts`, `fake-helper.mjs`, `fake-whisper-server.mjs`:

| Ca | Cách dựng |
|---|---|
| R1 đỉnh RAM | Đưa file webm tổng hợp 60 và 180 phút (1 và 2 kênh) vào ghi chú, chạy Tạo lời thoại với whisper giả, đọc `app.getAppMetrics()` mỗi giây. |
| R3 whisper treo, chết | Whisper giả không trả lời; whisper giả đóng kết nối giữa chừng hai lần trong một phiên. |
| R5 đầy ổ | Cho `AudioDB.put` lỗi ở lần lưu cuối, kiểm còn mẩu tạm và có hộp lưu file. |
| R6 mất micro | Dừng track micro giả khi đang ghi, kiểm có chạy tạo lời thoại. |
| R7, R8 thoát app | `app.quit()` khi đang ghi và khi đang tạo lời thoại, mở lại, kiểm hộp khôi phục và nhãn ghi chú. |
| R4 Ollama treo | Server Ollama giả trả một token rồi im. |

Chỉ anh chạy tay được:

| Ca | Ghi chú |
|---|---|
| R2 trần payload | Gửi WAV 60 phút tới `whisper-server` v1.7.6 thật (`npm run whisper:dev`), xem có 413 không. |
| Họp 60 phút | Theo `docs/thu-nghiem/hop-60-phut.md`, ghi thêm RSS lúc "Đang tạo lời thoại". |
| R9 đổi thiết bị | Micro và tai nghe thật, quyền macOS thật. |
| R10 máy ngủ | Đóng nắp máy khi đang ghi. |
| R4 Ollama tắt | Tắt Ollama thật giữa lúc tóm tắt. |
