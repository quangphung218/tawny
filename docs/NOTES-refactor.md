# Ghi chú khi tách module

Ghi lại những điểm nghi là lỗi hoặc cần xem lại, phát hiện trong lúc tách `src/legacy/app.js`. Theo quy tắc giai đoạn 1, code được chuyển nguyên văn: **chưa sửa gì ở đây**.

## w3: ghi âm, tự phát hiện, xử lý sau ghi, lời thoại, tóm tắt, hỏi đáp

### Cách chia module

| Thư mục | Nội dung |
| --- | --- |
| `src/recording/devices.ts` | Quyền micro, danh sách micro, `getMic`, `ensureLiveMic`, `needCheck` |
| `src/recording/errors.ts` | Hộp lỗi micro (`micProblemModal`), hộp giải thích quyền (`permExplainModal`) |
| `src/recording/precheck.ts` | Bước kiểm tra trước khi ghi |
| `src/recording/capture.ts` | `recStart`, `startCapture`, `beginRec`, đếm ngược, bảo vệ khi ghi, `micLost`, `recStop`, `QUALITY` |
| `src/recording/review.ts`, `recovery.ts` | Xem lại sau khi ghi, khôi phục bản ghi dang dở |
| `src/detect/index.ts` | Thẻ tự phát hiện cuộc họp, `onDeviceChange`, `detectSim` |
| `src/processing/index.ts` | `autoProcess`, `procStart`, `procSet`, `procEnd` |
| `src/transcript/` | `speech.ts` (Web Speech), `whisper.ts` (`toWav16k`, `whisperTranscribe`), `import.ts` (`importAudio`) |
| `src/ai/http.ts` | Mọi lời gọi HTTP, qua một hàm `httpFetch` |
| `src/ai/llm.ts`, `chat.ts`, `summary.ts`, `versions.ts` | `llmChat`, `chatReal`, `enhance`/`runSummary`/`enhancePair`, phiên bản tóm tắt |

Các hàm giao diện của màn ghi chú, Cài đặt, Model AI (`appendLine`, `scheduleLine`, `refreshPermUI`, `resolveSpeech`, `testProvider`, `llmErrorHtml`…) vẫn ở legacy. Module mới gọi chúng qua import vòng, chỉ trong thân hàm.

### Thay đổi không phải nguyên văn (chỉ để qua typecheck hoặc gom HTTP)

- Lời gọi `fetch` được thay bằng hàm trong `src/ai/http.ts`, cùng URL, method, header, body và signal:
  - `fetchJSON(base + '/api/tags')` thành `ollamaTags(base)`; `fetchJSON(base + '/models')` thành `openaiModels(base)`.
  - `llmChat`: bỏ biến `url`, gọi `chatRequest(base, isOllama, body, signal)`.
  - `whisperPing`: gọi `whisperRoot(url || whisperURL(), signal)`; `whisperTranscribe`: gọi `whisperInference(whisperURL(), fd, signal)`.
- Thêm chú thích kiểu: `(window as any).webkitAudioContext`, `opts: Record<string, any> = {}`, `MediaRecorderOptions`, `'microphone' as PermissionName`.
- `el.textContent = left` thành `String(left)` (silencePrompt), `setProperty('--p', String(...))` (enhance). Trình duyệt vốn tự đổi sang chuỗi nên kết quả không đổi.
- Listener `visibilitychange`, `beforeunload` (capture.ts) và `devicechange` (detect) giờ đăng ký lúc nạp module, sớm hơn một chút so với trước, nhưng vẫn trước listener `beforeunload` lưu vị trí cuộn của legacy như cũ.

### Nghi là lỗi (chưa sửa)

1. **Thời lượng ghi chú cộng dồn khi ghi đè** (`recStop`, capture.ts): `n.duration = (n.duration || 0) + phút vừa ghi`. Khi ghi âm mới thay file cũ, `askReplace` xoá file và lời thoại nhưng không đặt lại `duration`, nên thời lượng cứ tăng sau mỗi lần ghi lại.
2. **Micro bị ngắt thì bản ghi kẹt ở "chờ tạo lời thoại"** (`micLost` → `recStop({ silentReview: true })`): `finish()` return trước `autoProcess`/`reviewModal`. Với whisper.cpp, ghi chú giữ `tsource = 'whisper-pending'` và không tự tạo lời thoại; người dùng phải bấm Tạo lời thoại.
3. **Lưu bản ghi dở ghi lại toàn bộ file mỗi 5 giây** (`guardsOn`): mỗi lần `AudioDB.put('pending', new Blob(media.chunks))` ghi lại cả file. Ghi 3 giờ ở chất lượng Chuẩn (khoảng 86 MB) thì mỗi 5 giây ghi lại chừng đó dữ liệu vào IndexedDB.
4. **Phần cuối stream có thể bị mất** (`llmChat`): sau vòng đọc, `buf` còn dòng cuối nếu server không kết thúc bằng xuống dòng; dòng đó không được xử lý. Ollama và LM Studio thường có xuống dòng cuối nên hiếm gặp.
5. **Tự phát hiện theo lịch dùng giờ demo cố định** (`detectCheck`, `nowMin`): so với `DEMO_NOW` (2/10/2026 13:45, `src/data/demo-time.ts`), không theo đồng hồ thật, nên thẻ "Sắp họp" không tự hiện khi tới giờ và số phút còn lại không giảm. Đúng với prototype, nhưng khi chuyển dữ liệu mẫu sang "ngày tính theo hôm nay" cần đồng hồ chạy.
6. **Biến thừa** (`whisperTranscribe`): `const c = aiCfg().stt;` khai báo nhưng không dùng.
7. **`chunkCache` lưu trong ghi chú** (`runSummary`): các phần đã tóm tắt lưu vào `n.chunkCache` và vào localStorage; chỉ xoá khi tóm tắt thành công. Lỗi lặp lại với nhiều model khác nhau thì bộ nhớ đệm tích luỹ.

### Ghi chú cho test

- `SpeechRecognition.available({ processLocally })` làm renderer Chromium headless crash (đã ghi trong `parity.spec.ts`). `tests/e2e/recording.spec.ts` bỏ API này giống test so ảnh, rồi ghi âm bằng micro giả của Chromium.
