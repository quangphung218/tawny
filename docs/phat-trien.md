# Phát triển Tawny

Tawny là app ghi chú cuộc họp cá nhân, giao diện tiếng Việt. App ghi âm và chuyển giọng nói thành chữ bằng whisper.cpp chạy trên máy. Sau đó một model AI tóm tắt và rút ra việc cần làm. Dữ liệu lưu trên máy, không có máy chủ riêng.

Mã nguồn là một app web (Vite + TypeScript) bọc trong Electron để thành app macOS. Bản đóng gói hiện chỉ cho Mac chip Apple (arm64), ký ad-hoc, chưa notarize. Trên máy tải bản này về, macOS chặn lần mở đầu. Cách mở: [Cài Tawny trên Mac](install.md).

Trang này dành cho người phát triển: cài đặt, chạy, đóng gói và kiểm thử app. Bản tiếng Anh ngắn hơn: [README](../README.md), [CONTRIBUTING](../CONTRIBUTING.md). Người dùng app đọc [Hướng dẫn sử dụng](huong-dan-su-dung.md).

## Mục lục

- [Yêu cầu](#yêu-cầu)
- [Cài đặt](#cài-đặt)
- [Chạy khi phát triển](#chạy-khi-phát-triển)
- [whisper.cpp (lời thoại)](#whispercpp-lời-thoại)
- [Model tóm tắt (LLM)](#model-tóm-tắt-llm)
- [Đóng gói bản macOS](#đóng-gói-bản-macos)
- [Kiểm thử](#kiểm-thử)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Lỗi hay gặp](#lỗi-hay-gặp)
- [Tài liệu khác](#tài-liệu-khác)

## Yêu cầu

- macOS trên chip Apple (M1 trở lên). whisper.cpp lúc dev và bản đóng gói đều dùng GPU qua Metal. Thu âm thanh của máy qua `tawny-helper` cần macOS 14.2 trở lên.
- Node.js 22.12 trở lên của dòng 22, hoặc 24 (`engines` trong `package.json`).
- Xcode Command Line Tools: `xcode-select --install`. Có sẵn `git`, trình biên dịch, `swiftc` (build `tawny-helper`) và Metal.
- cmake để build whisper.cpp: `brew install cmake`.
- `curl` (có sẵn trên macOS), cần cho `scripts/fetch-whisper.sh`.
- Tuỳ chọn: [Ollama](https://ollama.com/download) hoặc LM Studio để tóm tắt thật.

Nếu chỉ chạy bản web (`npm run dev`) và test đơn vị, chỉ cần Node.

## Cài đặt

```bash
npm install
npx playwright install chromium
```

Chromium của Playwright dùng cho test e2e và cho `npm run icons:build`.

## Chạy khi phát triển

| Lệnh | Làm gì |
| --- | --- |
| `npm run dev` | Chạy bản web bằng Vite (mặc định `http://localhost:5173`). Không có whisper đóng gói, không kết nối được nhà cung cấp trên mạng. |
| `npm run whisper:dev` | Chuẩn bị whisper.cpp và model cho bản desktop lúc dev. Xem [whisper.cpp](#whispercpp-lời-thoại). |
| `npm run electron:dev` | Biên dịch `electron/`, chạy Vite dev server rồi mở Electron trỏ vào đó (có DevTools, tự tải lại). |
| `npm run build` | Build bản web ra `dist/`. |
| `npm run electron:build` | Sinh lại `THIRD_PARTY_NOTICES.md`, chạy `vite build` rồi biên dịch `electron/` ra `dist-electron/`. |

Lần đầu chạy bản desktop từ mã nguồn:

1. Chuẩn bị whisper.cpp:

   ```bash
   npm run whisper:dev
   ```

   Lệnh in `✓ Backend: Metal (…)` rồi `Sẵn sàng.` là xong.

2. Mở app:

   ```bash
   npm run electron:dev
   ```

   Dòng đầu cho biết whisper đang dùng, ví dụ `whisper.cpp: …/whisper-server · model ggml-small-q5_1.bin · Metal (Apple M2) (npm run whisper:dev)`.

3. Trong app, vào Model AI, chọn Ollama (hoặc nhà cung cấp khác), bấm Kết nối, chọn model rồi bấm Lưu. App không có model tóm tắt mặc định.

## whisper.cpp (lời thoại)

Bản desktop tự chạy `whisper-server` của whisper.cpp khi cần tạo lời thoại. Server tắt sau 10 phút rảnh (biến dev `TAWNY_WHISPER_IDLE_MS` rút ngắn thời gian này cho e2e).

Lúc dev, whisper.cpp chạy thẳng trên Mac, không qua Docker. Docker trên Mac chạy trong máy ảo Linux, nên không dùng được micro và GPU Metal.

Có hai cách lấy whisper.cpp:

| Cách | Lệnh | Kết quả | Model mặc định |
| --- | --- | --- | --- |
| Cho dev | `npm run whisper:dev` | `resources/whisper-dev/` | `ggml-small-q5_1.bin` (khoảng 190 MB) |
| Build tĩnh để đóng gói | `bash scripts/fetch-whisper.sh` | `resources/whisper/` | `ggml-large-v3-turbo-q5_0.bin` (khoảng 550 MB), chỉ dùng khi chạy từ mã nguồn. `WHISPER_MODEL=none` để không tải |

- Đổi model bằng `WHISPER_MODEL`, ví dụ `WHISPER_MODEL=ggml-large-v3-turbo-q5_0.bin npm run whisper:dev`. Biến này chỉ có tác dụng với `whisper:dev` và `fetch-whisper.sh`, không có tác dụng với `dist:*`.
- Bản đóng gói không chứa model whisper và model tách người nói (#56). Người dùng tải trong app vào `<userData>/models/whisper` và `<userData>/models/diarize`, hoặc nhập file model từ đĩa.
- `whisper:dev` kiểm SHA-256 của model theo bảng trong `scripts/whisper-dev-env.mjs`. Model ngoài bảng cần thêm `WHISPER_MODEL_SHA256`.
- Cả hai cách tải thêm model VAD `ggml-silero-v5.1.2.bin` (khoảng 900 KB) vào `vad/`. App chạy server với `--vad` để bỏ đoạn im lặng, cùng `-nc` và `--suppress-nst`.
- whisper.cpp build theo tag cố định trong `scripts/fetch-whisper.sh` (hiện là `v1.7.6`). Đổi bằng `WHISPER_TAG`.
- Phần dịch trực tiếp (#287) cần `llama-server`. Chạy `bash scripts/fetch-llama.sh` để build vào `resources/llama/`. Không có thì app chạy bình thường, chỉ không có nút **Dịch**.
- `whisper:dev` không tự cài gói hệ thống. Thiếu công cụ thì lệnh dừng và in lệnh cài.
- Không thư mục nào trong `resources/` được commit.

App chạy server ở `http://127.0.0.1:17821/<đường dẫn bí mật>`. Server bảo vệ `/load` và `/inference` như sau (#77):

1. Mỗi lần mở, app tạo một đường dẫn ngẫu nhiên (`--request-path`).
2. Nếu request thiếu đường dẫn này, server trả 404.
3. Kết quả: trang web khác trên máy không gọi được `/load`, `/inference`.

Nếu cổng bận, app lấy cổng lần trước, rồi một cổng trống bất kỳ (`electron/whisper-port.ts`).

Biến môi trường cho tiến trình Electron khi chạy từ mã nguồn (`electron:dev`, test e2e). Bản đóng gói bỏ qua mọi biến này và mọi switch dòng lệnh trừ `--user-data-dir` (`electron/launch-guard.ts`, #78):

| Biến | Ý nghĩa |
| --- | --- |
| `TAWNY_WHISPER_BIN` | Đường dẫn `whisper-server` khác. `off` để không chạy server. |
| `TAWNY_WHISPER_MODEL` | Đường dẫn file model. Đặt biến này thì app bỏ qua model chọn ở Model AI (#56); `whisper:dev` đặt sẵn biến này cho `electron:dev`. |
| `TAWNY_WHISPER_CATALOG` | File JSON danh mục model thay cho danh mục có sẵn (`electron/whisper-models.ts`), e2e dùng để tải từ máy chủ file giả. |
| `TAWNY_WHISPER_VAD` | Đường dẫn model VAD. Không có file thì server chạy không có `--vad`. |
| `TAWNY_LLAMA_BIN` | Đường dẫn `llama-server` khác cho phần dịch trực tiếp (#287). `off` thì app không có nút Dịch. |
| `TAWNY_LLAMA_MODEL` | Đường dẫn file model dịch (.gguf), thay cho model tải trong app. |
| `TAWNY_ICLOUD_DIR` | Thư mục thay cho iCloud Drive khi gợi ý thư mục nhập tự động (#157). Để rỗng thì app coi như máy không có iCloud Drive. |
| `TAWNY_SEND_SERVER` | Máy chủ giả thay cho Slack và Notion (#155), ví dụ `http://127.0.0.1:4000`. E2e dùng `tests/fake-send.ts`. |
| `TAWNY_USER_DATA` | Thư mục dữ liệu riêng thay cho thư mục mặc định (test dùng để không đụng dữ liệu thật). |
| `TAWNY_HELPER` | Đường dẫn `tawny-helper` khác (test trỏ tới `tests/e2e/electron/fake-helper.mjs`). `off` để không dùng helper: không thu âm thanh của máy qua Core Audio, không đọc lịch, không phát hiện app họp, file nhập giải mã trong renderer như bản web (giới hạn 500 MB). |
| `TAWNY_DIARIZE_DIR` | Thư mục model tách người nói khác thay cho `resources/diarize`. |

`npm run electron:dev` chọn whisper theo thứ tự: biến môi trường bạn tự đặt, kết quả của `whisper:dev`, rồi `resources/whisper`. Chi tiết cách app chọn model, cổng và tự khởi động lại server: [docs/desktop.md](desktop.md#app-làm-gì-khi-khởi-động).

## Model tóm tắt (LLM)

Danh sách nhà cung cấp nằm trong `src/config/defaults.ts`.

| Nhà cung cấp | Loại | Địa chỉ mặc định | Trạng thái |
| --- | --- | --- | --- |
| Ollama | Trên máy | `http://localhost:11434` | Tóm tắt và hỏi đáp chạy thật |
| LM Studio (hoặc llama.cpp, Jan) | Trên máy, API kiểu OpenAI | `http://localhost:1234/v1` | Tóm tắt và hỏi đáp chạy thật |
| Anthropic, OpenAI, Google (Gemini) | Trên mạng, cần API key, chỉ bản desktop | | Tóm tắt và hỏi đáp chạy thật. Ghi chú tay và lời thoại được gửi lên nhà cung cấp, tính phí theo tài khoản của bạn |

Chuyển giọng nói thành chữ: whisper.cpp (trên máy) chạy thật. Bản web có thêm nhận dạng của Chrome. Chưa có OpenAI (Whisper), Deepgram cho lời thoại; cấu hình cũ đang chọn chúng tự chuyển sang whisper.cpp.

Không có model mặc định. Phải bấm Kết nối, chọn model trong danh sách thật rồi Lưu. Chưa chọn model thì Tóm tắt và Hỏi đáp mở hộp "Chưa chọn model tóm tắt".

Dùng Ollama:

```bash
ollama pull qwen2.5:7b    # hoặc model khác
```

Mở app Ollama, rồi trong Tawny vào Model AI › Ollama › Kết nối. Mỗi lần gọi, app đặt `num_ctx` (4096, 8192 hoặc 16384) theo độ dài nội dung (`src/ai/llm.ts`). Lời thoại dài được chia phần, tóm tắt từng phần rồi gộp.

Nhà cung cấp trên mạng chỉ dùng được ở bản desktop. Tiến trình chính gọi API bằng key mã hoá trong Keychain (Electron `safeStorage`). Renderer không thấy key. Lời thoại dài đi qua cùng cơ chế chia phần và gộp như Ollama. Luồng kết nối, API tóm tắt, cách lưu key và bảng lỗi: [docs/desktop.md](desktop.md#model-ai-trên-mạng-openai-anthropic-google-deepgram).

## Đóng gói bản macOS

```bash
WHISPER_MODEL=none bash scripts/fetch-whisper.sh   # hoặc npm run whisper:dev
bash scripts/fetch-llama.sh                        # llama-server cho dịch trực tiếp
npm run dist:mac
```

Kết quả: `release/Tawny-0.0.0-mac-arm64.dmg` (tên theo `version` trong `package.json`) và `release/mac-arm64/Tawny.app`.

`npm run dist:mac` chạy lần lượt, dừng ngay ở bước lỗi:

1. `node scripts/whisper-bundle.mjs`: lấy `whisper-server` từ `resources/whisper/bin`, không có thì từ `resources/whisper-dev/bin`. Lấy model VAD và kiểm SHA-256. Chép binary, thư viện đi kèm và model VAD vào `resources/whisper-bundle/`. Script không chép model whisper (#56). Chép `llama-server` từ `resources/llama/bin` vào `resources/llama-bundle/`. Thiếu gì thì in lệnh để có.
2. `node scripts/build-native.mjs`: build `tawny-helper` (Swift, `native/tawny-helper/`) bằng `swiftc` của Xcode Command Line Tools, ký ad-hoc vào `resources/native/`, chạy thử `audio-tap --probe`.
3. `node scripts/fetch-diarize.mjs`: tải model và binary `sherpa-onnx-offline-speaker-diarization` (bản macOS arm64 chính thức của sherpa-onnx) vào `resources/diarize/`, kiểm SHA-256 (chạy riêng: `npm run diarize:fetch`). Biên dịch `voice-embed` (`native/voice-embed/`) đặt cạnh binary đó. Bản đóng gói chỉ nhận binary. Model chỉ dùng lúc dev và lúc kiểm (#56).
4. `npm run icons:build`: sinh icon từ `assets/icon/*.svg`.
5. `npm run electron:build`.
6. `electron-builder --mac --arm64` theo `electron-builder.yml`.
7. `node scripts/whisper-bundle.mjs --check-app`: kiểm `Tawny.app/Contents/Resources/whisper` có server chạy được và model VAD. Nếu có file `ggml-*.bin` trong `models/`, script báo lỗi (#56). Script cũng kiểm `llama/bin/llama-server`, và báo lỗi nếu có file `.gguf`.
8. `node scripts/build-native.mjs --check-app`: kiểm `Tawny.app/Contents/Resources/native/tawny-helper` chạy được `audio-tap --probe`, `decode --probe`, `ocr --probe` và `ocr --serve`.
9. `node scripts/fetch-diarize.mjs --check-app`: kiểm binary sherpa-onnx và `voice-embed` arm64 đã ký và thư viện của nó trong `.app`. Kiểm `.app` không có model onnx (#56). Sau đó chạy thử binary trên 1 giây im lặng, với model ở `resources/diarize` của máy build.
10. `node scripts/check-packaged-launch.mjs`: mở app 10 giây với thư mục dữ liệu tạm. App phải còn chạy và đã mở cửa sổ. Nếu app thoát sớm, script in mã thoát, log và crash report mới nhất.

Tên gói và chữ ký:

- `productName: Tawny`, `appId: app.tawny.desktop`. Tên hiển thị "Tawny" đặt qua `CFBundleDisplayName`.
- Ký ad-hoc (`identity: '-'`), bật hardened runtime với `build/entitlements.mac.plist`, `notarize: false`. Trên máy tải `.dmg` về, Gatekeeper chặn lần mở đầu; người dùng mở theo [Cài Tawny trên Mac](install.md).

Chạy thử riêng một bản đã có: `node scripts/check-packaged-launch.mjs /Applications/Tawny.app --seconds 10`. App không mở được thì chạy `bash scripts/diagnose-packaged-launch.sh [đường/dẫn/Tawny.app]`.

Chi tiết từng bước và cách kiểm thủ công trên bản đóng gói: [docs/desktop.md](desktop.md#đóng-gói-và-chạy).

## Kiểm thử

| Lệnh | Làm gì |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` bằng TypeScript 7 (`node node_modules/typescript/bin/tsc`). Không chạy `tsc` hay `npx tsc` trần: `@typescript/typescript6` (JS API của TypeScript 6 cho test đọc AST) có thể chiếm `node_modules/.bin/tsc`. `tests/unit/tsc-version.test.ts` kiểm điều này |
| `npm run typecheck:electron` | `tsc -p electron --noEmit` bằng TypeScript 7 |
| `npm run typecheck:strict` | Đếm lỗi `tsc --strict` của renderer theo thư mục, so với mốc `scripts/ts-strict-baseline.json` (#100): tăng thì thoát 1 (CI chạy trong job `static`), thư mục không có trong mốc phải sạch. Sửa bớt lỗi thì `-- --update` để ghi mốc mới |
| `npm run lint:sync-io` | Đếm lời gọi `fs`/`child_process` đồng bộ trong từng file `electron/`, so với mốc `scripts/main-sync-io-baseline.json` (#245). `npm test` cũng kiểm. Số tăng hay giảm đều thoát 1. Bớt lời gọi thì chạy `-- --update` để ghi mốc mới |
| `npm run lint:e2e` | Đếm số lần chờ cố định (`waitForTimeout`, `setTimeout` trong `Promise`) trong từng file `tests/e2e/`, so với mốc `scripts/e2e-waits-baseline.json`: tăng thì thoát 1, giảm thì vẫn xanh. `npm test` cũng kiểm. Bớt lời gọi thì chạy `-- --update`. Lệnh này chỉ hạ mốc. Khi đổi tên hay tách một file, tự chuyển số của file cũ sang tên mới trong file mốc |
| `npm test` | Test đơn vị (Vitest) trong `tests/unit/`. Mặc định chạy với jsdom; file không cần DOM khai báo `// @vitest-environment node` ở dòng đầu |
| `npm run test:e2e` | Toàn bộ Playwright trong `tests/e2e/`, kể cả spec Electron |
| `npm run test:e2e:offline` | Chạy toàn bộ Playwright như khi mất mạng: request ra ngoài localhost đi qua một proxy không kết nối được (`playwright.offline.config.ts`) |
| `npm run test:e2e:web`, `npm run test:e2e:electron` | Chỉ spec web, hay chỉ spec Electron. Hai biến `E2E_SHARD`, `E2E_GROUP` chọn một phần: xem [Test e2e trên CI](#test-e2e-trên-ci) |
| `npm run test:parity` | So ảnh prototype với bản build (`tests/e2e/parity.spec.ts`) |
| `npm run docs:shots` | Chụp lại ảnh trong `docs/media/` cho README và hai hướng dẫn: màn web (`tests/docs/shots.spec.ts`) và phần chỉ có ở desktop qua Electron (`tests/docs/desktop.spec.ts`), rồi ghép `demo.gif` và video `release/docs/Tawny-demo.mp4` (cần ffmpeg; MP4 không commit, `release.yml` tạo lại và đính vào bản phát hành). Mỗi PNG ≤ 300 KB. `npm run docs:video` chỉ ghép lại MP4 |
| `npm run test:e2e:qa` | Bộ QA theo nghiệp vụ trên app Electron (`tests/e2e/qa/`, kịch bản ở `docs/qa/test-plan.md`, lỗi ở `docs/qa/bugs.md`). Không nằm trong `test:e2e`; test đỏ vì lỗi đã biết được đánh dấu `knownBug` |

- Playwright tự `npm run build` rồi chạy `vite preview` ở cổng `4173` trước khi test.
- Test e2e không gọi model hay mạng thật. Ollama và API của nhà cung cấp được giả bằng `page.route`. Các ca cần tóm tắt nạp sẵn trạng thái "đã kết nối Ollama và chọn model" (`LLM_READY` trong `tests/e2e/recording/helpers.ts`).
- Spec Electron (`tests/e2e/electron/`) mở app với thư mục dữ liệu tạm (`TAWNY_USER_DATA`), Keychain giả và `TAWNY_WHISPER_BIN=off`. `whisper.spec.ts` dùng whisper-server giả (`fake-whisper-server.mjs`).

### Cấu hình Vitest

`vitest.config.ts` giữ `jsdom`, `forks` và `isolate`. Repo dùng Vitest 5 từ tháng 01/2027. Ngày 01/01/2027, mỗi lựa chọn khác được so với Vitest 3.2.7 trên runner CI. Hai cấu hình được so chạy xen kẽ trên cùng một runner.

| Lựa chọn | Kết quả | Dùng |
| --- | --- | --- |
| Môi trường `node` cho 58 file không cần DOM | 32–35 giây còn 23 giây cho 58 file này | Có |
| `happy-dom` thay `jsdom` | Nhanh hơn 12–18 % trên nửa số file. Chưa tính 9 file đỏ | Không: dưới mức 20 % |
| Vitest 5.1.2 | Nhanh hơn 4–9 %. Các test đỏ đã sửa | Có, để nhận bản vá |
| `--pool=threads` | Chậm hơn 5–7 % | Không |
| 4 worker thay mức mặc định | Nhanh hơn 5–6 % | Không |
| `--no-isolate`, `vmThreads` | 876 và 21 test đỏ | Không |

Khi thêm file test không dùng `document` hay `window`, đặt `// @vitest-environment node` ở dòng đầu.

### Test e2e trên CI

Cách chia spec nằm ở `tests/e2e/groups.ts`. `tests/unit/e2e-groups.test.ts` kiểm mỗi spec được chạy đúng một lần.

| Job (`.github/workflows/ci.yml`) | Chạy gì | Khi nào |
| --- | --- | --- |
| `static` | Kiểm kiểu, và các unit test đọc cấu hình CI và spec e2e | PR và push main |
| `unit (1/3)` đến `(3/3)` | `npm test`, chia ba shard | PR và push main |
| `check` | Xanh khi `static` và cả ba `unit` xanh. Ruleset của `main` đòi job này | PR và push main |
| `e2e-web (1/3)` đến `(3/3)` | Spec web, trên Ubuntu | PR và push main |
| `e2e-electron (1/3)` đến `(3/3)` | Spec Electron chạy được trên Linux, trên Ubuntu | PR và push main |
| `e2e-electron-macos` | PR: chỉ phần trong danh sách `MACOS`, chia hai bước (`macos-rest`, `macos-front`). Push main: đủ bộ spec Electron, chia hai job | PR và push main |
| `perf` (`perf.yml`) | Test có tag `@perf`, trên macOS | Hằng đêm và khi push tag `v*` |

- **Spec chỉ chạy được trên macOS:** thêm một mục vào `MACOS` trong `tests/e2e/groups.ts`, kèm lý do. Không dùng `test.skip` một mình: test đó sẽ không chạy ở PR. Nếu test cần cửa sổ chính ở trước các app khác, đặt thêm `front: true`: bước `macos-front` chạy với 1 worker.
- **Test đo mili giây:** gắn `{ tag: '@perf' }`. `ci.yml` không chạy test này, kể cả trên `main`: release cần lượt `main` xanh. Khi lượt chạy hằng đêm đỏ, `perf.yml` mở issue "Performance tests (@perf) are red". Lượt xanh kế tiếp đóng issue đó.
- **Bản kiểm ở PR của test đo mili giây:** đếm việc app làm, không đo thời gian. `countWork` trong `tests/e2e/work.ts` đếm số lời gọi hàm của app. Con số này không đổi theo tốc độ máy. Đặt cả ngưỡng trên và ngưỡng dưới. Gài một lỗi chậm vào `src/` và xem test đỏ trước khi chốt ngưỡng trên.
- **Ngưỡng mili giây ngoài `@perf`:** `tests/unit/e2e-timing.test.ts` đỏ. Nếu ngưỡng chỉ chặn trường hợp app đứng, thêm một mục vào `LIMITS` trong file đó, kèm lý do. `{ timeout }` ngắn hơn 5 giây cũng là một ngưỡng: bỏ nó, hoặc thêm vào `DEADLINES`.
- **Tìm cửa sổ Electron:** tìm theo URL, ví dụ `BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))`. Không dùng `getAllWindows()[0]`: cửa sổ nổi có thể đứng trước cửa sổ chính.
- **Chờ:** chờ theo trạng thái (`expect.poll`, `toBeVisible`). Không thêm `waitForTimeout` hay `setTimeout` để chờ.
- **Cân lại shard:** shard chia theo số giây của từng spec trong `tests/e2e/durations.json`. Spec mới tính bằng trung bình. Khi các shard lệch nhau nhiều, lấy số mới từ một lượt CI xanh:

  ```bash
  gh run view <run id> --log | node scripts/e2e-durations.mjs
  ```

- **Chạy như CI trên Linux:** cài `xvfb openbox dbus gnome-keyring libsecret-1-0 libglib2.0-bin dunst`, rồi chạy:

  ```bash
  E2E_GROUP=linux E2E_SHARD=1/3 bash scripts/e2e-linux.sh npm run test:e2e:electron
  ```

Spec tự bỏ qua, chỉ chạy khi có điều kiện:

| Spec | Điều kiện |
| --- | --- |
| `tests/e2e/electron/screen-text.spec.ts` (ca helper thật) | macOS, đã chạy `node scripts/build-native.mjs` |
| `tests/e2e/electron/whisper-dev.spec.ts` | macOS, đã chạy `npm run whisper:dev`, có giọng tiếng Việt "Linh" cho lệnh `say` |
| `tests/wer/wer.test.ts` (`npm run test:wer`) | Đã chạy `npm run whisper:dev` và có `ggml-large-v3-turbo-q5_0.bin` (thêm `ggml-large-v3-q5_0.bin` nếu muốn so) trong `resources/whisper-dev/models` hoặc `WER_MODELS_DIR` |
| `tests/wer/live-latency.test.ts` (`npm run test:live-latency`) | macOS, đã chạy `npm run whisper:dev`, có giọng "Linh" và "Samantha" cho lệnh `say` |
| `tests/wer/after-stop.test.ts` | Như `live-latency.test.ts` |
| `tests/wer/translate-latency.test.ts` (`npm run test:translate-latency`) | macOS, đã chạy `npm run whisper:dev` và `bash scripts/fetch-llama.sh`, `TRANSLATE_MODEL` trỏ tới file model dịch |
| `tests/wer/translate-note.test.ts` (`npm run test:translate-note`) | Như trên, thêm giọng "Linh" và "Kyoko" cho lệnh `say` |

Ví dụ kiểm lời thoại thật với whisper của `whisper:dev`:

```bash
npx playwright test tests/e2e/electron/whisper-dev.spec.ts
```

Đo WER whisper tiếng Việt (#62) bằng `npm run test:wer`:

1. Lệnh chạy 5 câu `say -v Linh` trong `tests/wer/fixtures/` (sạch và có nhiễu giả lập).
2. Mỗi câu chạy qua từng cấu hình model, ngôn ngữ, VAD, từ vựng.
3. Lệnh in bảng WER và RTF.
4. Test đỏ khi WER của cấu hình mặc định tăng quá 5 điểm so với `tests/wer/baseline.json`.

 Kết quả và nhận xét: [reports/wer-2026-12-04.md](reports/wer-2026-12-04.md).

Đo độ trễ lời thoại trực tiếp (#330) bằng `npm run test:live-latency`. Lệnh in độ trễ trung vị, 95 %, WER cho nói liền và nói có nghỉ. Các biến môi trường nằm ở đầu file test:

- `LIVE_RUNS=5`: chạy mỗi trường hợp 5 lượt.
- `LIVE_ONLY="vi · nghỉ 0 "`: chạy một trường hợp.
- `LIVE_MODEL=ggml-large-v3-turbo-q5_0.bin LIVE_FAST_MODEL=ggml-small-q5_1.bin`: dùng model lớn thật và model nhỏ ở server thứ hai như app.
- `LIVE_MINUTES=30 LIVE_ONLY=vi`: đo một bản ghi dài 30 phút.
- `LIVE_SLOW_MS=5000`: giả model đang chọn chậm.
- `LIVE_GATE=1`: test đỏ khi vượt mục tiêu.

Kết quả: [reports/live-latency-2026-12-29.md](reports/live-latency-2026-12-29.md). Số đo lần đầu của #330: [reports/live-latency-2026-12-23.md](reports/live-latency-2026-12-23.md).

So lời thoại trực tiếp với lời thoại sau khi dừng (#389, #393):

```bash
STOP_ONLY="Anh rồi Việt" npx vitest run --config tests/wer/vitest.config.ts tests/wer/after-stop.test.ts
```

Lệnh in phần trăm chữ đúng của hai bên và số dòng kéo qua một lượt của người kia.

Tạo lại fixture: `say -v Linh -o tests/wer/fixtures/<tên>.wav --file-format=WAVE --data-format=LEI16@16000 "$(cat tests/wer/fixtures/<tên>.txt)"`.

Ca kiểm thử gốc là `docs/spec/ca-kiem-thu.csv` (118 ca). Bảng đối chiếu ca với test: `tests/TRACEABILITY.md`.

## Cấu trúc thư mục

```text
src/            App web
  main.ts       Nạp CSS và khởi động app
  screens/      Mỗi màn một file: home, notes, editor, tasks, recordings, templates, settings, ai, onboarding, first-run
  recording/    Quyền micro, kiểm tra trước khi ghi, ghi âm, xem lại, khôi phục
  transcript/   whisper.cpp, tải file lên, nhận dạng của Chrome
  ai/           Gọi LLM, tóm tắt, hỏi đáp, phiên bản tóm tắt, kết nối nhà cung cấp
  config/       Mặc định và cấu hình (nhà cung cấp, ghi âm, quyền riêng tư)
  data/         Dữ liệu, lưu localStorage và IndexedDB, chuyển đổi dữ liệu cũ
  events/       Bộ xử lý click, form, phím tắt
  overlays/     Hộp thoại, bảng lệnh ⌘K, ngăn kéo
  shell/        Thanh bên, thanh dưới, thanh đang ghi
  popup/        Trang của cửa sổ nổi (popup.html): hỏi ghi, lời thoại trực tiếp, kết quả
  desktop/      Nối menubar với renderer: gửi trạng thái ghi, nhận lệnh Bắt đầu/Dừng ghi
  styles/       CSS. 5 file tách nguyên văn từ prototype, chỉnh sửa đặt ở states.css
electron/       Tiến trình chính: cửa sổ, quyền, whisper-server, lưu key, gọi API nhà cung cấp, tawny-helper, tách người nói
  tray.ts       Icon menubar macOS
  meeting-popup.ts  Cửa sổ nổi đi cùng cuộc họp
  popup-place.ts    Góc và màn hình của cửa sổ nổi
popup.html      Trang của cửa sổ nổi
native/         tawny-helper (Swift): âm thanh của máy, lịch macOS, app đang dùng micro
scripts/        whisper:dev, fetch-whisper.sh, đóng gói whisper, build helper, tải model tách người nói, kiểm bản đóng gói, icon
tests/unit/     Test Vitest
tests/e2e/      Test Playwright (electron/, audit/, evidence/, ai/, recording/, p3/)
assets/icon/    Icon gốc dạng SVG
build/          Entitlements và icon cho electron-builder
design/         Thiết kế trải nghiệm lần đầu (tokens, mockup)
docs/           Tài liệu, spec gốc, báo cáo
resources/      whisper.cpp, tawny-helper, model whisper và model tách người nói (tạo bởi script, không commit)
release/        Kết quả dist:mac (không commit)
```

Tài liệu về menubar và popup:

- [Icon menubar](desktop.md#icon-menubar) (`electron/tray.ts`, `src/desktop/`).
- [Cửa sổ nổi đi cùng cuộc họp](desktop.md#cửa-sổ-nổi-đi-cùng-cuộc-họp) (`electron/meeting-popup.ts`, `popup.html`, `src/popup/`, `src/detect/companion.ts`).
- [Chạy nền khi đóng cửa sổ](desktop.md#menubar-popup-và-chạy-nền).

Quy ước khi sửa code nằm trong `CLAUDE.md`. Năm file CSS gốc (`layout.css` đến `overrides.css`) giữ nguyên văn prototype vì `tests/unit/prototype-source.test.ts` so chúng với `docs/spec/index.html`. Sửa giao diện thì thêm vào `src/styles/states.css`.

## Lỗi hay gặp

**App đóng gói thoát ngay khi mở.** Không đặt `productName` có dấu trong `electron-builder.yml`. Với tên có dấu, Electron 44 thoát lúc nạp main (SIGTRAP). Chẩn đoán: `bash scripts/diagnose-packaged-launch.sh`.

**Micro, âm thanh của máy hay Lịch bị chặn sau khi build lại.** Mỗi lần build, chữ ký ad-hoc đổi, nên macOS có thể không nhận quyền đã cấp. Làm theo các bước sau:

1. Thoát app (⌘Q).
2. Xoá quyền cũ bằng các lệnh dưới đây.
3. Mở lại app. macOS hỏi lại quyền.

```bash
tccutil reset Microphone app.tawny.desktop      # micro
tccutil reset AudioCapture app.tawny.desktop    # thu âm thanh hệ thống (tawny-helper)
tccutil reset Calendar app.tawny.desktop        # lịch
tccutil reset Reminders app.tawny.desktop       # lời nhắc
tccutil reset ScreenCapture app.tawny.desktop   # ghi màn hình (đường getDisplayMedia dự phòng)
tccutil reset All app.tawny.desktop             # mọi quyền của app
```

Các lệnh dùng `appId` trong `electron-builder.yml`. Tên dịch vụ theo [tài liệu Apple](https://developer.apple.com/documentation/xcode/resetting-access-to-protected-resources-in-macos).

**Không thu được âm thanh của máy.** Kiểm trên bản đóng gói: chỉ bản đó có `NSAudioCaptureUsageDescription` trong `Info.plist` và `tawny-helper` trong `Contents/Resources/native`. Khi chạy `npm run electron:dev`, quyền được gán cho Electron trong `node_modules`, không phải cho `Tawny.app`. Thứ tự app thử và các bước kiểm: [docs/desktop.md](desktop.md#âm-thanh-của-máy).

**Tìm dữ liệu và log.** Electron đặt thư mục dữ liệu theo `productName` trong `package.json` (`Tawny`). Theo code, cả `npm run electron:dev` lẫn `Tawny.app` dùng chung:

| Nội dung | Đường dẫn |
| --- | --- |
| Thư mục dữ liệu | `~/Library/Application Support/Tawny/` |
| Log whisper-server | `~/Library/Application Support/Tawny/logs/whisper-server.log` |
| Log tách người nói (thời gian, RSS) | `~/Library/Application Support/Tawny/logs/diarize.log` |
| Cổng whisper lần trước | `~/Library/Application Support/Tawny/whisper.json` |
| API key đã mã hoá | `~/Library/Application Support/Tawny/secrets.json` |

Ghi chú, lời thoại (localStorage) và file ghi âm (IndexedDB) nằm trong thư mục này, nhưng tách theo origin. Bản đóng gói dùng `app://tawny`, bản dev dùng địa chỉ Vite. Vì vậy hai bản không thấy dữ liệu của nhau. Hộp lỗi whisper trong app ghi đúng đường dẫn log của máy đang chạy.

**Lời thoại không chạy khi `npm run electron:dev`.** Nếu dòng đầu in `whisper.cpp: không có…`, chạy `npm run whisper:dev`. Nếu máy có `whisper-server` của Homebrew, `whisper:dev` dùng bản đó. `dist:mac` không đóng gói bản Homebrew. Khi đó, chạy `bash scripts/fetch-whisper.sh`.

**Tóm tắt báo "Không gọi được http://localhost:11434".** Mở app Ollama hoặc chạy `ollama serve`. Nếu chưa có model, chạy `ollama pull <tên model>`.

## Tài liệu khác

- [docs/README.md](README.md): mục lục tài liệu, phân biệt tài liệu đang dùng và báo cáo lịch sử.
- [docs/huong-dan-su-dung.md](huong-dan-su-dung.md): hướng dẫn cho người dùng.
- [docs/desktop.md](desktop.md): tham chiếu kỹ thuật bản desktop (whisper, đóng gói, key, `tawny-helper`, quyền macOS, tách người nói, kiểm thủ công).
- `docs/spec/`: spec và prototype gốc. Nguồn sự thật cho giao diện và hành vi.
