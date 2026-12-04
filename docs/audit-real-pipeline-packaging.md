# Kiểm tra luồng thật và bản đóng gói macOS

Báo cáo điều tra ngày 09/10/2026, trên code `main` ở commit `3a87f86`. Báo cáo chỉ đọc code và chạy kiểm tra, không đổi code app.

Cập nhật cùng ngày (T99): đã sửa lỗi 1 (`dist:mac` thiếu whisper) và lỗi 4 (`num_ctx` của Ollama). Xem mục [Lỗi tìm được và đề xuất sửa](#lỗi-tìm-được-và-đề-xuất-sửa).

Có hai phần:

- **Điểm 2, luồng thật:** ghi âm → whisper.cpp → tóm tắt → việc cần làm.
- **Điểm 3, bản đóng gói:** cấu hình electron-builder, quyền macOS, whisper trong `.app`, ký và notarize.

Cách đọc trạng thái:

| Nhãn | Nghĩa |
| --- | --- |
| **Đã xác minh** | Đã đọc code hoặc chạy lệnh và thấy kết quả thật. Ghi rõ là xác minh bằng đọc code hay bằng chạy. |
| **Chưa xác minh** | Suy ra từ code hoặc tài liệu, chưa chạy thật. Có lệnh để kiểm. |
| **Anh cần tự thử** | Cần micro thật, hộp xin quyền của macOS hoặc tai người nghe. Máy chạy tự động không làm được. |

## Tóm tắt

- **Chưa chạy được luồng thật nào trong phiên này.** Phiên điều tra chỉ được chạy `npm run typecheck`, `npm test`, `npm run build`. Các lệnh chạy whisper, gọi Ollama, build Electron, `electron-builder`, `say`, `curl`, `which` đều bị chặn quyền (bảng ở mục [Lệnh đã chạy](#lệnh-đã-chạy)). Vì vậy mọi kết quả về độ trễ và chất lượng lời thoại ở đây là **chưa xác minh**. Script `scripts/audit-pipeline.mjs` và checklist ở cuối để anh tự đo.
- Bằng chứng chạy thật gần nhất là lần chạy P4 ngày 08/10/2026 ([docs/p4-evidence/README.md](p4-evidence/README.md)): micro và âm thanh máy bị quyền macOS chặn, máy không có whisper (`resources/whisper` trống) và không có Ollama ở cổng `11434`. Bước whisper và Ollama thật chưa từng chạy tới.
- Đọc code thấy luồng nối đủ các bước. Cấu hình quyền micro của bản đóng gói đúng và đủ.
- Lỗi nặng nhất tìm được: `npm run dist:mac` vẫn đóng gói khi thiếu `resources/whisper`. Máy chỉ chạy `npm run whisper:dev` thì whisper nằm ở `resources/whisper-dev`, thư mục này không vào `.app`. Kết quả là app đóng gói không có whisper mà không báo gì lúc build. **Đã sửa ở T99** (lỗi 1).
- Bản `.app` ký ad-hoc, không notarize: chạy được trên máy build. Chép sang máy khác thì macOS chặn.

## Lệnh đã chạy

| Lệnh | Kết quả |
| --- | --- |
| `npm run typecheck` | Đạt, không lỗi |
| `npm test` | Đạt, 33 file, 364 test |
| `npm run build` | Đạt, `dist/` build trong 752 ms, JS 282 kB (gzip 89 kB) |
| `command -v ollama`, `which whisper-server …` | Bị chặn quyền, không biết máy có cài hay không |
| `curl http://127.0.0.1:11434/api/tags` | Bị chặn quyền |
| `npm run electron:build` | Bị chặn quyền |
| `npx playwright test tests/e2e/electron/whisper-dev.spec.ts` | Bị chặn quyền |
| `node --check scripts/audit-pipeline.mjs` | Bị chặn quyền: script chưa chạy lần nào |
| `ls resources` (trong worktree) | Không có thư mục `resources/`: worktree không có whisper-server hay model |

Unit test (`npm test`) chạy với whisper và Ollama giả, nên chỉ chứng minh logic nối bước, không chứng minh luồng thật.

Phiên sửa T99 (lỗi 1 và 4):

| Lệnh | Kết quả |
| --- | --- |
| `npm run typecheck` | Đạt, không lỗi |
| `npm test` | Đạt, 34 file, 385 test |
| `npm run test:e2e` | Đạt sau khi gộp `main` (T97, PR #19): 187 đạt, 32 bỏ qua. Trước khi gộp có 27 test lỗi, ở đúng các spec T97 đã sửa (fixture chưa chọn model) |
| `npm run dist:mac`, `node scripts/whisper-bundle.mjs` | Bị chặn quyền; worktree cũng không có `resources/whisper` hay `resources/whisper-dev` |

## Điểm 2: Luồng thật

### Đường dữ liệu trong app

Đọc code, luồng sau khi bấm Ghi âm ngay trên bản desktop:

1. **Xin quyền micro:** `getUserMedia` (`src/recording/devices.ts`) gọi `setPermissionRequestHandler` ở `electron/main.ts`. Hàm này gọi `systemPreferences.askForMediaAccess('microphone')`.
2. **Ghi:** `MediaRecorder` ghi WebM/Opus, cắt mẩu mỗi 1 giây, cứ 5 giây lưu tạm vào IndexedDB (`src/recording/capture.ts`). Bản desktop đặt `tsource = 'whisper-pending'` vì STT mặc định là whisper.cpp (`desktopStt` ở `src/config/platform.ts`).
3. **Dừng:** file lưu vào IndexedDB. Bật Tự xử lý (`settings.autoEnhance`) thì `autoProcess` chạy nền, không thì hiện hộp Lưu và tóm tắt (`src/recording/review.ts`).
4. **Đổi sang WAV:** `toWav16k` (`src/transcript/whisper.ts`) giải mã **cả file** trong renderer bằng `decodeAudioData`, rồi resample về 16 kHz mono 16-bit.
5. **Gọi whisper:** `POST {endpoint}/inference` với `response_format=verbose_json`, `temperature=0`, `language=vi`, thêm `prompt` nếu có Từ vựng trong Cài đặt. Request đi qua IPC tới tiến trình chính (`net.fetch`, `electron/main.ts`), không có giới hạn thời gian; người dùng bấm Huỷ được.
6. **Ghép lời thoại:** `whisperLines` ghép chữ có dấu bị tách giữa hai đoạn. Mọi đoạn gán cho người nói `me`; whisper.cpp không tách người nói.
7. **Tóm tắt:** `enhance` → chưa chọn model thì dừng và chỉ tới Model AI (`needLLMModel`) → `runSummary` (`src/ai/summary.ts`). Lời thoại dài hơn 9 000 ký tự thì chia phần 6 000 ký tự, tóm tắt từng phần rồi gộp. Ollama được gọi với `format: 'json'`, `temperature` 0,3. Bản lúc điều tra không đặt `num_ctx`; từ T99 mỗi request đặt `options.num_ctx` theo độ dài prompt (lỗi 4).
8. **Việc cần làm:** `toEnhanced` lấy `viec_can_lam` thành `enhanced.actions`, ghép người làm theo tên người dự, hạn ghi vào cuối câu.

### Trạng thái từng bước

| Bước | Trạng thái | Căn cứ |
| --- | --- | --- |
| Nối bước 1–8 (ghi → whisper → tóm tắt → việc cần làm) | Đã xác minh bằng đọc code và unit test (server giả) | `tests/unit/recording.test.ts` GA-26, `tests/unit/summary.test.ts`; `npm test` đạt |
| Tải file lên → whisper thật → lời thoại tiếng Việt | Chưa xác minh trong phiên này | Có sẵn spec `tests/e2e/electron/whisper-dev.spec.ts`; spec ghi model small có thể lệch dấu "họp" |
| Độ trễ whisper (small và large-v3-turbo, Metal) | Chưa xác minh | Không chạy được whisper-server |
| Chất lượng lời thoại tiếng Việt | Chưa xác minh | Như trên. Đã biết: small nghe "họp" thành "hợp" |
| Ollama thật tóm tắt ra JSON đúng cấu trúc, gom đúng việc cần làm | Chưa xác minh | Chưa từng chạy, kể cả lần P4 |
| Lời thoại dài (30–60 phút) | Chưa xác minh, có rủi ro (lỗi 3, 4) | Đọc code |
| Hộp xin quyền micro, ghi bằng micro thật | Anh cần tự thử | Cần người bấm OK trên hộp của macOS |
| Âm thanh của máy (Zoom, Meet) | Anh cần tự thử | Cần quyền Ghi màn hình và âm thanh hệ thống; lần P4 bị chặn |

### Phần chỉ micro thật mới kiểm được

- Hộp xin quyền micro của macOS, và đường đi khi anh chọn Không cho phép.
- Chất lượng thu thật: khử vọng, khử ồn, tự chỉnh mức (Cài đặt › Micro và ghi âm). File `say` sạch hơn giọng người trong phòng nhiều.
- `ensureLiveMic`: micro im lặng thì tự chuyển sang micro khác đang có tiếng.
- Rút micro giữa lúc ghi (`micLost`), tự dừng khi im lặng lâu.
- Âm thanh của máy: hộp xin quyền Ghi màn hình và âm thanh hệ thống, file có tiếng loa hay không.
- Cảm nhận độ trễ thật từ lúc Dừng tới lúc có tóm tắt.

Phần không cần micro (whisper, Ollama, file dài) anh đo được bằng script và spec ở [Checklist](#checklist-để-anh-tự-thử), bước 3–5.

### Script đo

`scripts/audit-pipeline.mjs` gửi request giống app: `POST /inference` như `src/transcript/whisper.ts`, `POST /api/chat` với `format: 'json'` như `src/ai/llm.ts`, cùng prompt và cấu trúc JSON mặc định. Script không đi qua giao diện, nên không đo bước 4 (giải mã trong renderer) và bước 5 qua IPC.

Script in ra:

- Thời lượng và dung lượng WAV.
- Thời gian whisper, tốc độ so với thời gian thực, lời thoại, và đối chiếu từ khoá với câu mẫu ("họp" hay "hợp", "kế hoạch", "thứ sáu"…).
- Thời gian Ollama, số token prompt (`prompt_eval_count`), tổng quan và danh sách việc cần làm. Câu mẫu có 2 việc: chị Lan gửi báo cáo doanh thu trước thứ sáu, anh Minh liên hệ nhà cung cấp mới.

Script chưa chạy lần nào (bị chặn quyền), anh chạy lần đầu thì để ý lỗi của chính script.

## Điểm 3: Bản đóng gói macOS

Công cụ: `electron-builder` 26.15.3, cấu hình ở `electron-builder.yml`, lệnh `npm run dist:mac` ra `release/Tawny-<version>-mac-arm64.dmg` và `release/mac-arm64/Tawny.app` (tên hiển thị Tawny). Electron 44.6.0.

| Hạng mục | Cấu hình hiện tại | Trạng thái |
| --- | --- | --- |
| `NSMicrophoneUsageDescription` | Có, trong `mac.extendInfo` | Đã xác minh bằng đọc cấu hình. Chưa kiểm trong `Info.plist` của bản build |
| `NSAudioCaptureUsageDescription` | Có, trong `mac.extendInfo` | Đã xác minh bằng đọc cấu hình. Electron 39 trở lên bắt buộc có khoá này để thu âm thanh hệ thống trên macOS 14.2 trở lên; thiếu thì luồng âm thanh câm, không báo lỗi ([breaking-changes](https://github.com/electron/electron/blob/main/docs/breaking-changes.md)) |
| Entitlement `com.apple.security.device.audio-input` | Có, `build/entitlements.mac.plist` | Đã xác minh bằng đọc file |
| Hardened runtime | `hardenedRuntime: true`, kèm `allow-jit`, `disable-library-validation` | Đã xác minh bằng đọc cấu hình. `disable-library-validation` cần cho bản ký ad-hoc; khi có chứng chỉ thật nên thử bỏ |
| Entitlement cho camera | Không có | Đúng: `setPermissionRequestHandler` từ chối mọi yêu cầu có video |
| Xin quyền micro | `systemPreferences.askForMediaAccess('microphone')` trong `askMic` (`electron/main.ts`), gọi khi renderer gọi `getUserMedia` | Đã xác minh bằng đọc code. Hộp của macOS: anh cần tự thử |
| Quyền âm thanh hệ thống | `setDisplayMediaRequestHandler` trả màn hình đầu tiên kèm `audio: 'loopback'`; renderer gọi `getDisplayMedia({ video: true, audio: true })` | Đã xác minh bằng đọc code. `desktopCapturer.getSources` cần quyền Ghi màn hình; lần P4 quyền này là `denied`. Anh cần tự thử |
| Đường dẫn whisper | Từ T99: `scripts/whisper-bundle.mjs` chép vào `resources/whisper-bundle/{bin,models}` → `Contents/Resources/whisper`. App: `process.resourcesPath/whisper/bin/whisper-server` và `models/ggml-*.bin`, ưu tiên `ggml-large-v3-turbo-q5_0.bin` | Đã xác minh bằng đọc code và unit test (`tests/unit/whisper-bundle.test.ts` so với `electron/whisper.ts`). Chưa kiểm trong `.app` thật |
| `resources/whisper-dev` (của `whisper:dev`) | Từ T99: binary và model `WHISPER_MODEL` được lấy khi `resources/whisper` không có | Đã sửa, xem lỗi 1 |
| Ký | `identity: '-'` (ad-hoc), `gatekeeperAssess: false` | Đã xác minh bằng đọc cấu hình. Chạy được trên máy build; máy khác bị Gatekeeper chặn (lỗi 2) |
| Notarize | `notarize: false` | Đã xác minh bằng đọc cấu hình |
| whisper-server trong `.app` có được ký kèm hardened runtime không | — | Chưa xác minh. Lệnh kiểm ở checklist bước 6 |
| whisper-server có phụ thuộc thư viện ngoài hệ thống không | Build tĩnh, Metal nhúng shader. Từ T99, thư viện ngoài hệ thống (ví dụ `libomp`) được chép cạnh binary và `--check-app` kiểm lại | Chưa xác minh trên binary thật. Lỗi 9 |
| Web trong `app.asar` phục vụ qua `app://tawny` (`net.fetch` tới `file://` trong asar) | `asar: true` | Chưa xác minh. Test e2e chạy Electron từ mã nguồn, không qua asar. Mở `.app` thấy màn trắng là lỗi ở đây |
| Build thử và mở `.app` | Từ T100: `productName` không dấu, `CFBundleDisplayName` là tên hiển thị; `dist:mac` chạy thử app 10 giây (`scripts/check-packaged-launch.mjs`) | Với `productName` có dấu, app thoát ngay lúc nạp main (SIGTRAP). `scripts/diagnose-packaged-launch.sh` (09/10/2026): mọi biến thể giữ tên có dấu đều chết, kể cả ký lại, tắt fuse, bỏ hardened runtime, bỏ whisper, chỉ đổi file thực thi; build lại với `productName` không dấu thì sống quá 10 giây và mở cửa sổ. `npm run dist:mac` với cấu hình mới: `Tawny.app` còn chạy sau 10 giây và đã mở cửa sổ (09/10/2026) |

## Checklist để anh tự thử

Làm theo thứ tự. Mỗi bước ghi lại kết quả (đạt, lỗi, số giây) rồi gửi em.

**Chuẩn bị**

1. Build whisper-server và tải model cho bản đóng gói (cần `cmake`: `brew install cmake`):

   ```bash
   WHISPER_MODEL=ggml-small-q5_1.bin bash scripts/fetch-whisper.sh   # small-q5_1, khoảng 190 MB (model dist:mac đóng gói)
   ls -la resources/whisper/bin resources/whisper/models
   ```

   Muốn đo thêm large-v3-turbo ở bước 3: `bash scripts/fetch-whisper.sh` (khoảng 550 MB). Lưu ý `dist:mac` chỉ đóng gói model `WHISPER_MODEL` (mặc định small-q5_1).

2. Cài và chạy Ollama, tải một model (ví dụ `qwen2.5:7b`; model nhỏ hơn hay trả sai JSON):

   ```bash
   brew install ollama        # hoặc tải từ https://ollama.com/download
   ollama serve               # để cửa sổ này chạy
   ollama pull qwen2.5:7b
   curl -s http://127.0.0.1:11434/api/tags
   ```

**Luồng thật, không cần micro**

3. Đo whisper và Ollama bằng câu họp mẫu. Mở whisper-server ở một cửa sổ:

   ```bash
   resources/whisper/bin/whisper-server -m resources/whisper/models/ggml-large-v3-turbo-q5_0.bin --host 127.0.0.1 --port 17821
   ```

   Cửa sổ khác:

   ```bash
   node scripts/audit-pipeline.mjs --model qwen2.5:7b
   ```

   Ghi lại: số giây whisper, có "họp" hay "hợp", Ollama có trả JSON và đủ 2 việc (Lan, Minh) không. Thử thêm model small để so: chạy server với `resources/whisper-dev/models/ggml-small-q5_1.bin` (sau `npm run whisper:dev`).

4. Thử file dài 60 phút (WAV khoảng 115 MB, kiểm whisper-server nhận file lớn và mất bao lâu):

   ```bash
   node scripts/audit-pipeline.mjs --minutes 60 --model qwen2.5:7b
   ```

   Nhìn dòng `prompt … token` của Ollama: số này mà sát mức context của model đang chạy (`ollama ps`) thì prompt đã bị cắt. Script gửi cả lời thoại trong một request, không đặt `num_ctx` và không chia phần như app, nên với file dài nó cho thấy mức cắt mặc định của Ollama, không phải hành vi của app sau T99 (lỗi 4).

5. Đường đi trong app (Tải file lên → whisper thật), spec có sẵn:

   ```bash
   npm run whisper:dev
   npx playwright test tests/e2e/electron/whisper-dev.spec.ts
   ```

**Bản đóng gói**

6. Build và kiểm gói (bước 1, hoặc `npm run whisper:dev`, phải xong trước; thiếu thì `dist:mac` dừng ngay và in lệnh cần chạy). Cuối lệnh, `node scripts/whisper-bundle.mjs --check-app` in các file trong `Contents/Resources/whisper`:

   ```bash
   npm run dist:mac
   APP="release/mac-arm64/Tawny.app"
   plutil -p "$APP/Contents/Info.plist" | grep UsageDescription
   codesign -d --entitlements - "$APP"
   codesign -dv --verbose=2 "$APP/Contents/Resources/whisper/bin/whisper-server"
   otool -L "$APP/Contents/Resources/whisper/bin/whisper-server"
   ls -la "$APP/Contents/Resources/whisper/models"
   ```

   Kỳ vọng: có 2 dòng `UsageDescription`; entitlements có `device.audio-input`; whisper-server có chữ ký và cờ `runtime`; `otool -L` chỉ có `/usr/lib/…` và `/System/Library/…`, không có `/opt/homebrew/…`; có file model.

7. Mở app, kiểm whisper-server chạy:

   ```bash
   open "release/mac-arm64/Tawny.app"
   pgrep -fl whisper-server
   tail -n 30 ~/Library/Application\ Support/Cú\ Nốt/logs/whisper-server.log
   ```

   App mở ra màn trắng thì chụp màn hình và gửi em log trong `Console.app` lọc theo "Tawny". Bản đóng gói không có DevTools.

**Micro thật, chỉ anh làm được**

8. Trong app: Model AI › Tóm tắt › Ollama › Kết nối → chọn `qwen2.5:7b` → Lưu.
9. Trang chủ › Ghi âm ngay. macOS hỏi quyền micro: chọn OK. Đọc to đoạn sau, khoảng 30 giây:

   > Xin chào mọi người, hôm nay chúng ta họp về kế hoạch quý bốn. Chị Lan sẽ gửi báo cáo doanh thu trước thứ sáu. Anh Minh phụ trách liên hệ nhà cung cấp mới. Cuộc họp tuần sau dời sang chiều thứ ba.

10. Bấm Dừng. Kỳ vọng: thanh dưới hiện "Đang tạo lời thoại" rồi "Đang tóm tắt", sau đó mở tab Bản tóm tắt có 2 việc cần làm. Ghi lại số giây trong hai toast "Đã tạo … đoạn lời thoại bằng whisper.cpp trong …" và "… đã tóm tắt xong".
11. Âm thanh của máy: làm theo [docs/desktop.md › Kiểm tra âm thanh của máy](desktop.md#kiểm-tra-âm-thanh-của-máy). Nghe lại file, phải có tiếng loa.
12. Thử từ chối quyền: `tccutil reset Microphone app.tawny.desktop`, mở lại app, Ghi âm ngay, chọn Không cho phép. Kỳ vọng: hộp hướng dẫn mở Cài đặt hệ thống, không treo.
13. Cuộc họp dài: ghi 30 phút, hoặc Tải file lên một file 60 phút. Mở Activity Monitor, xem bộ nhớ của "Tawny Helper (Renderer)" lúc "Đang tạo lời thoại" (lỗi 3).
14. ⌘Q, rồi `pgrep -fl whisper-server` không còn kết quả.

## Lỗi tìm được và đề xuất sửa

Xếp từ nặng tới nhẹ. Cột Căn cứ ghi lỗi đã thấy thật hay suy ra từ code.

### Nghiêm trọng

1. **`dist:mac` đóng gói được app không có whisper mà không báo.** Căn cứ: đọc code. `extraResources` chỉ chép `resources/whisper`; `npm run whisper:dev` ghi vào `resources/whisper-dev`. Thiếu `resources/whisper` thì `findServer` (`electron/whisper.ts`) trả `null`, app không chạy server, giao diện gọi `http://127.0.0.1:17821` và báo "Không kết nối được whisper.cpp". Chưa xác minh electron-builder có cảnh báo khi thiếu thư mục nguồn hay không.
   *Đề xuất:* thêm bước kiểm trước khi đóng gói trong `dist:mac`: thiếu `resources/whisper/bin/whisper-server` hoặc không có `resources/whisper/models/ggml-*.bin` thì dừng, in lệnh `bash scripts/fetch-whisper.sh`.
   **Đã sửa (T99).** `dist:mac` chạy `node scripts/whisper-bundle.mjs` trước khi build: lấy `whisper-server` từ `resources/whisper/bin`, không có thì `resources/whisper-dev/bin`; lấy model `WHISPER_MODEL` (mặc định `ggml-small-q5_1.bin`, kiểm SHA-256) từ `resources/whisper/models` hoặc `resources/whisper-dev/models`; chép thư viện ngoài hệ thống (ví dụ `libomp`) cạnh binary, đổi đường dẫn sang `@executable_path` rồi ký ad-hoc lại; đặt tất cả vào `resources/whisper-bundle` (không commit), `electron-builder.yml` chép thư mục này vào `Contents/Resources/whisper`. Thiếu binary, model, sai SHA-256 hay thư viện không tìm thấy thì build dừng (mã thoát 1), in thiếu gì và lệnh cần chạy. Sau `electron-builder`, `--check-app` kiểm `.app` có `bin/whisper-server` chạy được, app chọn đúng model, mọi thư viện nằm cạnh binary. Căn cứ: unit test `tests/unit/whisper-bundle.test.ts` (13 test, gồm chạy script với thư mục trống → mã 1 và thông báo). **Chưa xác minh:** `npm run dist:mac` thật và nội dung `.app` thật (lệnh bị chặn quyền trong phiên T99, worktree cũng không có whisper); bước chép `libomp` chưa chạy trên binary thật.
2. **Bản `.app` chỉ chạy được trên máy build.** Căn cứ: đọc cấu hình (`identity: '-'`, `notarize: false`). File tải qua mạng có cờ quarantine, Gatekeeper chặn app ký ad-hoc chưa notarize.
   *Đề xuất:* khi phát hành cho người khác: chứng chỉ Developer ID Application, đặt `mac.identity`, bật `notarize`. Cấp thông tin Apple qua biến môi trường lúc build (Apple ID + mật khẩu ứng dụng + Team ID, hoặc App Store Connect API key), không ghi vào repo. Trước đó chỉ dùng trên máy build.
3. **Cuộc họp dài có thể làm renderer hết bộ nhớ khi tạo lời thoại.** Căn cứ: đọc code, chưa đo. `toWav16k` giải mã cả file bằng `decodeAudioData` (60 phút ở 48 kHz là khoảng 0,7 GB cho mỗi kênh, dạng float32), rồi WAV 16 kHz khoảng 115 MB bị chép thêm vài lần (`Request.arrayBuffer`, `Uint8Array`, gửi qua IPC). whisper nhận một request duy nhất; giới hạn dung lượng upload của whisper-server chưa kiểm.
   *Đề xuất:* đo trước bằng checklist bước 4 và 13. Nếu lỗi: chia file thành đoạn 5–10 phút, đổi và gửi lần lượt từng đoạn, cộng mốc thời gian; thanh tiến độ báo theo đoạn.

### Trung bình

4. **Không đặt `num_ctx` cho Ollama.** Căn cứ: đọc code (`src/ai/llm.ts` chỉ gửi `temperature`). Một lần gọi có thể gửi tới khoảng 9 000 ký tự lời thoại cộng prompt, phần gộp còn dài hơn. Context mặc định của Ollama tuỳ phiên bản và có thể nhỏ hơn mức này; khi đó Ollama cắt bớt prompt và tóm tắt thiếu ý hoặc trả sai JSON. Chưa xác minh.
   *Đề xuất:* gửi `options.num_ctx` (ví dụ 8192) và tính ngưỡng chia phần theo context đó.
   **Đã sửa (T99).** Tài liệu Ollama ghi ngữ cảnh mặc định là 4096 token ([docs.ollama.com/faq](https://docs.ollama.com/faq)). Mỗi request `/api/chat` (tóm tắt từng phần, gộp, viết lại JSON, hỏi đáp) gửi `options.num_ctx` = 4096, 8192 hoặc 16384: ước lượng 2 ký tự một token cộng 2048 token cho câu trả lời, làm tròn lên luỹ thừa 2 để Ollama ít phải nạp lại model (`src/ai/llm.ts`). Trần 16384 token (KV cache model 7–8B cỡ 1–2 GB). Cuộc họp rất dài mà bản tóm tắt các phần ghép lại vượt trần thì gộp trước từng nhóm phần liền nhau, lặp tới khi vừa, không bỏ phần nào. Prompt vẫn vượt trần (ví dụ Ghi chú tay rất dài) thì app không gửi và hộp lỗi báo nội dung vượt ngữ cảnh tối đa. LM Studio và API tương thích OpenAI không có tham số ngữ cảnh theo request (độ dài đặt lúc nạp model, LM Studio tự xử lý khi tràn theo chính sách của nó), nên không đổi. Căn cứ: unit test trong `tests/unit/summary.test.ts`. **Chưa xác minh** với Ollama thật.
5. **Âm thanh của máy có thể câm mà app không báo.** Căn cứ: tài liệu Electron + đọc code. Thiếu `NSAudioCaptureUsageDescription` (mọi lần chạy `npm run electron:dev` và test e2e, vì `Electron.app` không có khoá này) thì Electron trả luồng âm thanh câm, không báo lỗi. App chỉ kiểm có track âm thanh (`getAudioTracks().length`), không kiểm có tiếng. Bản đóng gói có khoá nên chủ yếu ảnh hưởng lúc dev và test; trường hợp anh từ chối quyền trên bản đóng gói chưa xác minh.
   *Đề xuất:* đo mức âm của luồng loopback vài giây đầu; im lặng hoàn toàn thì báo "Chưa thu được âm thanh của máy" kèm hướng dẫn quyền.
6. **Model small nghe sai dấu tiếng Việt.** Căn cứ: đã thấy thật ở các lần trước ("họp" thành "hợp", ghi trong `tests/e2e/electron/whisper-dev.spec.ts`). Lúc dev dùng small, bản đóng gói mặc định large-v3-turbo-q5_0, nên chất lượng thấy lúc dev không đại diện cho bản phát hành.
   *Đề xuất:* đánh giá chất lượng bằng `WHISPER_MODEL=ggml-large-v3-turbo-q5_0.bin npm run whisper:dev`; thử thêm "họp" vào Từ vựng (gửi qua `prompt`) rồi đo lại bằng checklist bước 3.
7. **Giao diện báo micro "Đã cho phép" khi macOS chưa hỏi.** Căn cứ: đã thấy thật ở lần P4 (ảnh `docs/p4-evidence/d1-badge-am-thanh-cua-may.png`). `setPermissionCheckHandler` coi `not-determined` là được để `getUserMedia` mở hộp của macOS.
   *Đề xuất:* trả trạng thái riêng cho `not-determined` qua preload để hàng Micro hiện "Chưa cho phép".

### Nhẹ

8. **`fetch-whisper.sh` không kiểm SHA-256 của model**, khác `whisper:dev`. File tải dở mà không rỗng thì được coi là đã có. *Đề xuất:* dùng chung bảng `MODEL_SHA256` của `scripts/whisper-dev-env.mjs`.
9. **whisper-server có thể link `libomp` của Homebrew.** Căn cứ: chưa xác minh. cmake của whisper.cpp tìm OpenMP mặc định; máy build có `brew install libomp` thì binary phụ thuộc `/opt/homebrew/…`, máy khác không chạy được. *Đề xuất:* thêm `-DGGML_OPENMP=OFF` vào `fetch-whisper.sh` và `whisper-dev.mjs`, kiểm bằng `otool -L` (checklist bước 6). Từ T99, `dist:mac` chép `libomp` (và thư viện ngoài hệ thống khác) vào cạnh binary trong `.app`, nên app vẫn chạy được trên máy khác; tắt OpenMP lúc build vẫn gọn hơn.
10. **Mỗi lần build lại bản ad-hoc, macOS có thể không nhận quyền đã cấp.** Căn cứ: chưa xác minh. Quyền gắn với chữ ký, chữ ký ad-hoc đổi sau mỗi lần build. Micro bỗng bị chặn sau khi build lại thì chạy `tccutil reset Microphone app.tawny.desktop` rồi mở lại app.
11. **`window.tawny.askMicrophone` không được dùng ở renderer.** Căn cứ: đọc code. Quyền đã đi qua `getUserMedia`, nên không sai hành vi. *Đề xuất:* dùng nó để hỏi quyền trước khi ghi, hoặc bỏ khỏi preload.
