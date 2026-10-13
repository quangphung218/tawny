# Ghi chú khi tách module

> Ghi chú lịch sử của giai đoạn tách module (w3, w4). Danh sách "nghi là lỗi" chưa được rà lại sau đó. Ngày 09/10/2026, mục 1, 9 và 10 vẫn còn trong code; các mục khác chưa kiểm.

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

## w4: các màn, bộ xử lý sự kiện, xoá legacy

`src/legacy/` đã xoá. `src/main.ts` nạp CSS rồi khởi động theo đúng thứ tự cuối script prototype: theme, thêm người nói `spk2`/`spk3`, đăng ký listener, rồi khối BOOT.

### Cách chia module

| Thư mục | Nội dung |
| --- | --- |
| `src/screens/` | Mỗi màn một file: `home`, `notes`, `editor` (kèm khung Lời thoại, Hỏi đáp, Phân tích, Xuất file, thanh phiên bản, `jumpPane`), `tasks`, `recordings`, `templates`, `settings` (kèm quyền, chính sách, thử mic, bảng phím tắt), `ai`, `onboarding` |
| `src/events/` | `click.ts`: một listener click duy nhất, một `switch` theo `data-action`. `forms.ts`: toggle, change, input, focusout, submit. `keys.ts`: 4 listener keydown (lời thoại, thẻ mẫu, tab, phím tắt mục 8). `index.ts`: `installEvents()` đăng ký theo thứ tự gốc |
| `src/shell/` | Thanh bên, thanh dưới, thanh đang ghi (`index.ts`); `mascot`, `avatar`, `statusBadge`, `noteRow` (`widgets.ts`) |
| `src/core/theme.ts`, `scroll.ts`, `files.ts` | Chế độ màu; vị trí cuộn; `download`, `downloadBlob`, `slug`, `copyText` |
| `src/data/query.ts` | `noteById`, `sortedNotes`, `openActions`, `meetingStatus`, `blankNote`, `whoName`… |
| `src/ai/providers.ts` | Nhà cung cấp, `testProvider`, `llmErrorHtml`, `useFor` |
| `src/recording/files.ts`, `live.ts` | File ghi âm trong IndexedDB, `purgeOldAudio`; `recNow`, lời thoại mẫu, `appendLine`, `addMark` |
| `src/transcript/times.ts`, `pack.ts` | Mốc thời gian của ý tóm tắt; gói nhận dạng của Chrome, `resolveSpeech` |

### Thay đổi không phải nguyên văn

- Listener viết dạng hàm vô danh trong prototype nay là hàm có tên (`onClick`, `onChange`…), đăng ký trong `installEvents()` cùng thứ tự, cùng cờ `capture` của `toggle`. Thân hàm giữ nguyên.
- `case 'choice'`: `modalChoice` là biến `let` riêng của `transcript/pack.ts`, module khác không gán lại được, nên phần thân chuyển thành hàm `pickChoice(value)` ở đó. Logic không đổi.
- Theme: listener `prefers-color-scheme` và `applyTheme()` lúc nạp nay nằm trong `initTheme()`, gọi đầu tiên trong `main.ts`.
- Chú thích kiểu để qua typecheck, chạy y như cũ: `as any` khi trừ hai `Date` (`dateGroup`, `weekNotes`), `(folderOf(...) || {} as any)`, `(keys as string[])` trong `shortcutsHtml`, `(a: any, b: any)` khi sắp xếp ở Phân tích, tham số tuỳ chọn `okMsg?`, `count?`, `disabled?`, `ob: Record<string, any>`, `(window as any).webkitAudioContext`. Hàm giờ có kiểu thật nên thêm `as any[]` cho mảng lệnh của bảng lệnh (`palette.ts`), `let n: any` ở `importAudio`, `(n: any)` ở `purgeOldAudio`.
- Các module có tác dụng phụ lúc nạp (MutationObserver của `fields`, keydown Tab của `focus`, listener của `capture`, `detect`, `router`) giờ nạp theo thứ tự khác nhau một chút. Chúng nghe các sự kiện khác nhau (hoặc ở pha capture) nên không ảnh hưởng nhau; listener `beforeunload` lưu vị trí cuộn vẫn đăng ký sau listener của `capture` như cũ.

### Nghi là lỗi (chưa sửa)

8. **Phím C không mở khung bên trên màn hẹp** (`onShortcutKey`): nút "Hỏi về cuộc họp" đặt `ui.editorPane = 'side'` khi mở hỏi đáp, còn phím C thì không. Ở độ rộng điện thoại, đang xem khung Ghi chú mà bấm C thì hỏi đáp mở trong khung đang ẩn và `#chat-input` không nhận được focus.
9. **Bộ xử lý không còn markup nào gọi tới**: `share-send`, `integration`, `copy-link` (click), `share-vis`, `set-owner` (change) là phần còn lại của màn chia sẻ nhóm, tích hợp và chọn người phụ trách cũ. Không còn nút hay ô nào mang các `data-action` này, nên đây là code chết; `share-vis` còn đọc `n.share`, trường không có trong ghi chú.
10. **`#todo-count` không tồn tại** (`toggle-action`): khi ở Trang chủ, code cập nhật `#todo-count`, nhưng `renderHome` không có phần tử này nên dòng đó không làm gì.
11. **Biến thừa**: `qs` trong `renderEditor`, `owners` trong `enhancedHtml`, `all`/`scoped` trùng nhau trong `renderTasks`.
12. **Hẹn giờ của phím G không được huỷ** (`onShortcutKey`): mỗi lần bấm G đặt một `setTimeout` 800 ms về `gChord = false`. Bấm G, bỏ, rồi bấm G lại trong vòng 800 ms thì hẹn giờ cũ có thể tắt chord mới sớm hơn 800 ms.
13. **`tsource = 'import'` và `audio.name` ngoài mô hình dữ liệu** (`importAudio`): `ban-giao-dev.md` mục 6 không liệt kê nguồn `import` và trường `name` của file ghi âm, nhưng prototype vẫn ghi hai giá trị này (`src/data/types.ts` cũng chưa có).

### Ghi chú cho test

- `tests/unit/prototype-source.test.ts`: kiểm tra `src/legacy` đã xoá, mỗi hàm cấp cao nhất của script prototype được khai báo đúng một lần trong `src/` (trừ `fetchJSON` đã thay bằng `src/ai/http.ts` và `shareModal` đã thay bằng menu sổ `exportMenu` trong `src/screens/editor.ts`, danh sách `REPLACED`), `src/` không còn tên nào trong danh sách `REMOVED` (`buildEnhanced`, `chatAnswer`, xem mục dưới), và đủ 9 file màn.
- `tests/e2e/shortcuts.spec.ts`: G rồi H/N/T/R/A, N, ?, C, Esc, Mod+J, Mod+Z, Mod+Enter, R/M/R (micro giả). Mod+K và Esc của bảng lệnh có sẵn ở `overlays.spec.ts`.

## Xoá kết quả mẫu của AI (`src/ai/sample.ts`)

`src/ai/sample.ts` đã xoá ở commit `6745a41` (PR #36). File chứa kết quả mẫu của prototype: `buildEnhanced` (bản tóm tắt dựng sẵn) và `chatAnswer` (câu trả lời hỏi đáp dựng sẵn).

- Lý do: app thật không được âm thầm trả kết quả mẫu cho dữ liệu thật. Tóm tắt và hỏi đáp đều gọi model thật (`src/ai/summary.ts`, `src/ai/chat.ts`, `src/ai/cloud.ts`), không còn chỗ nào import `sample.ts`.
- Test canh: `tests/unit/prototype-source.test.ts` có danh sách `REMOVED = ['buildEnhanced', 'chatAnswer']`. Test bỏ hai hàm này khỏi danh sách hàm prototype phải có trong `src/`, và báo lỗi nếu tên của chúng xuất hiện lại ở bất kỳ đâu trong `src/`.
- Vẫn giữ: ghi chú mẫu cũ có `enhanced` nhưng không có `by` vẫn hiện nhãn "Kết quả mẫu, chưa dùng model thật." trong editor (`src/screens/editor.ts:107`) và "Bản mẫu" trên thanh phiên bản (`sample: !by`, `src/ai/versions.ts:13`, `:43`). Nhãn này chỉ đánh dấu dữ liệu mẫu có sẵn, không sinh kết quả mới.
