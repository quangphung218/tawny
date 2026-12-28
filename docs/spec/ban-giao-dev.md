# Tawny: tài liệu bàn giao cho dev

Cập nhật: 11/10/2026 · Bản prototype: `index.html` (khoảng 387 KB, một file)

## Mục lục

- [1. Tóm tắt nhanh](#1-tóm-tắt-nhanh)
- [2. Cấu trúc file index.html](#2-cấu-trúc-file-indexhtml)
- [3. Màn hình và route](#3-màn-hình-và-route)
- [4. Các luồng chính](#4-các-luồng-chính)
  - [4.1 Ghi âm](#41-ghi-âm)
  - [4.2 Tự phát hiện](#42-tự-phát-hiện)
  - [4.3 Tóm tắt](#43-tóm-tắt)
  - [4.4 Trạng thái của một ghi chú](#44-trạng-thái-của-một-ghi-chú)
- [5. Phần chạy thật và phần mô phỏng](#5-phần-chạy-thật-và-phần-mô-phỏng)
- [6. Dữ liệu](#6-dữ-liệu)
- [7. Hệ thiết kế](#7-hệ-thiết-kế)
- [8. Bàn phím và hỗ trợ tiếp cận](#8-bàn-phím-và-hỗ-trợ-tiếp-cận)
- [9. Việc cần làm khi chuyển thành sản phẩm](#9-việc-cần-làm-khi-chuyển-thành-sản-phẩm)
- [10. Ca kiểm thử thủ công](#10-ca-kiểm-thử-thủ-công)
  - [10.1 Quyền micro](#101-quyền-micro)
  - [10.2 Kiểm tra trước khi ghi và micro có tiếng](#102-kiểm-tra-trước-khi-ghi-và-micro-có-tiếng)
  - [10.3 Đếm ngược và lúc đang ghi](#103-đếm-ngược-và-lúc-đang-ghi)
  - [10.4 Sau khi dừng ghi](#104-sau-khi-dừng-ghi)
  - [10.5 Tự phát hiện](#105-tự-phát-hiện)
  - [10.6 Tóm tắt một model](#106-tóm-tắt-một-model)
  - [10.7 Chạy 2 model song song](#107-chạy-2-model-song-song)
  - [10.8 Hỏi đáp](#108-hỏi-đáp)
  - [10.9 Màn Model AI](#109-màn-model-ai)
  - [10.10 Onboarding](#1010-onboarding)

## 1. Tóm tắt nhanh

| Mục | Nội dung |
|---|---|
| Sản phẩm | App ghi chú cuộc họp cá nhân, chạy trên máy. Ghi âm, tạo lời thoại, tóm tắt bằng AI, theo dõi việc cần làm |
| Nền tảng đích | App desktop đóng gói bằng Tauri hoặc Electron. Prototype hiện chạy trong trình duyệt |
| Ngôn ngữ giao diện | Tiếng Việt |
| Cách mở | Mở `index.html` bằng Chrome. Nên chạy qua `localhost` để trình duyệt nhớ quyền micro (ví dụ `python3 -m http.server`) |
| Trạng thái kiểm thử | Product owner đã duyệt luồng. **Chưa có test tự động.** Phần ghi âm thật, whisper.cpp, Ollama và LM Studio chưa được thử trên máy có server thật |
| Đặt lại dữ liệu | Cài đặt › Dữ liệu › Đặt lại dữ liệu demo |

Tài liệu đi kèm trong thư mục dự án:

| File | Dùng để |
|---|---|
| `ra-soat-desktop.md` | Lịch sử 24 lượt rà soát: trạng thái tương tác, focus, phím tắt, trình đọc màn hình, tự phát hiện |
| `quyen-va-chinh-sach.md` | Quyền trình duyệt và hệ điều hành, cấu hình Tauri/Electron, Luật Bảo vệ dữ liệu cá nhân 91/2025, bản nháp chính sách |
| `ca-kiem-thu.csv` | 118 ca kiểm thử thủ công ở mục 10, kèm mức ưu tiên, dạng CSV (UTF-8) để nhập vào công cụ quản lý test |
| `nghien-cuu-ghi-am.md` | So sánh sản phẩm cùng loại, lý do chọn từng mặc định của phần ghi âm |
| `de-xuat-thiet-ke.md`, `mascot-directions.html` | Tài liệu cũ từ giai đoạn chọn hướng thiết kế, **không còn đúng với bản hiện tại**, chỉ để tham khảo |

## 2. Cấu trúc file `index.html`

Thứ tự từ trên xuống:

1. `@layer od-layout`: bộ class bố cục dùng chung (`.od-row`, `.od-stack`, `.od-field`, `.od-truncate`…). Chỉ lo bố cục, không có màu.
2. Token thiết kế trên `:root` và `:root[data-theme="dark"]`.
3. CSS theo vai trò: nút, thẻ, lớp phủ, từng màn, responsive.
4. Khối CSS cuối, ưu tiên cao nhất: "Style tiers", "Trạng thái tương tác", thanh xử lý, thẻ phát hiện.
5. Markup: sprite icon SVG (`<symbol id="i-…">`), mẫu linh vật `<template id="tpl-mascot">`, các vùng gốc `#app`, `#bottom-nav`, `#drawer-root`, `#recbar-root`, `#palette-root`, `#modal-root`, `#detect-root`, `#toast-root`, `#sr-live`.
6. Một khối `<script>` duy nhất chứa toàn bộ logic.

### Các nhóm hàm trong script

| Nhóm | Hàm chính |
|---|---|
| Dữ liệu và lưu trữ | `makeNotes`, `load`, `save`, `fresh`, `AudioDB` (IndexedDB) |
| Router và vẽ màn | `route`, `go`, `render`, `afterRender`, `restoreFocus` |
| Các màn | `renderHome`, `renderNotes`, `renderEditor`, `renderTasks`, `renderRecordings`, `renderTemplates`, `renderSettings`, `renderAI`, `renderOnboarding` |
| Lớp phủ | `openModal`, `closeModal`, `confirmModal`, `openPalette`, `openDrawer`, `overlayState`, `syncInert`, `toast` |
| Ghi âm | `recStart`, `needCheck`, `ensureLiveMic`, `precheckModal`, `startCapture`, `beginRec`, `recStop`, `reviewModal`, `checkRecovery`, `micLost` |
| Tự phát hiện | `detectCfg`, `detectDismissed`, `dismissDetect`, `detectCheck`, `showDetect`, `renderDetect`, `onDeviceChange`, `detectSim` |
| Xử lý sau khi ghi | `autoProcess`, `procStart`, `procSet`, `procEnd` |
| Lời thoại | `speechStart` (Web Speech), `whisperTranscribe`, `toWav16k`, `importAudio` |
| Tóm tắt và hỏi đáp | `enhance`, `enhanceReal`, `runSummary`, `enhancePair`, `llmChat`, `chatReal`, `pushVersion`, `openCompare` |
| Cấu hình | `recCfg`, `privCfg`, `aiCfg`, `detectCfg` |
| Sự kiện | Một bộ lắng nghe `click` duy nhất, phân nhánh theo `data-action`. Các bộ lắng nghe `change`, `input` và `keydown` ở cuối file |

**Gợi ý tách khi làm thật:** mỗi dòng trong bảng trên tương ứng một module. Phần CSS nên tách theo token, thành phần và màn hình.

## 3. Màn hình và route

Route dạng hash: `#/<tên>/<tham số>`.

| Route | Màn | Nút chính |
|---|---|---|
| `#/home` | Trang chủ: lời chào, số liệu, lịch hôm nay, ghi chú gần đây, việc cần làm | Ghi âm ngay |
| `#/notes` | Danh sách ghi chú: tìm kiếm, lọc theo thư mục và trạng thái, nhóm theo ngày | Ghi chú mới |
| `#/note/<id>` | Trình soạn: ghi chú tay, tab Bản tóm tắt, tab Phân tích, khung Lời thoại hoặc Hỏi đáp | Ghi âm / Dừng ghi |
| `#/note/<id>?rec=1` | Mở ghi chú và bắt đầu ghi ngay | |
| `#/new` | Tạo ghi chú mới rồi chuyển sang trình soạn | |
| `#/tasks` | Việc cần làm gom từ mọi bản tóm tắt | Tóm tắt N cuộc họp còn dở |
| `#/recordings` | Danh sách file ghi âm | Ghi âm mới |
| `#/templates` | Mẫu ghi chú | Tạo mẫu |
| `#/ai` | Model AI: chuyển giọng nói thành chữ, tóm tắt và hỏi đáp | Lưu và dùng |
| `#/settings` | Cài đặt, có khung Nâng cao ở cuối | |
| Onboarding | Hiện khi `settings.onboarded = false`, gồm 2 bước: tên (không bắt buộc) và đồng ý chính sách (bắt buộc) | Đồng ý và bắt đầu |

**Lớp phủ dùng chung:**

- Hộp thoại, bảng lệnh Ctrl/⌘ + K, menu kéo trên mobile, màn đếm ngược.
- Thanh "Đang họp" ở dưới, cũng dùng làm thanh tiến độ xử lý.
- Thẻ phát hiện cuộc họp ở góc phải.
- Thông báo, có loại kèm nút Hoàn tác.

## 4. Các luồng chính

Sơ đồ trong mục này viết bằng Mermaid, hiển thị được trên GitHub, GitLab, VS Code (có extension Mermaid) và Notion. Nếu trình xem không hỗ trợ, có thể dán khối mã vào mermaid.live. Tên trong ngoặc đơn là tên hàm trong `index.html`.

### 4.1 Ghi âm

1. **Xin quyền micro.** Lần đầu app hiện hộp giải thích, sau đó trình duyệt mới hỏi quyền.
2. **Kiểm tra trước khi ghi.** Hộp này gồm chọn micro, mức âm, nguồn thu, bộ nhớ còn trống và ô "đã báo mọi người". Nó chỉ hiện khi `needCheck()` đúng, tức là lần đầu ghi hoặc khi micro hay nguồn thu đã đổi so với `recording.lastOk`.
3. **Kiểm tra micro có tiếng.** Nếu bỏ qua hộp kiểm tra, `ensureLiveMic` đo micro khoảng 0,9 giây. Micro im lặng hoàn toàn thì app thử tối đa 3 micro khác.
4. **Đếm ngược 3 giây.** Tắt được trong Cài đặt.
5. **Đang ghi.** `MediaRecorder` ghi từng đoạn 1 giây. Cứ 5 giây app lưu tạm một lần để khôi phục nếu trình duyệt bị tắt. App giữ màn hình sáng, cảnh báo khi đóng tab, tự dừng khi im lặng lâu hoặc đủ giới hạn thời lượng.
6. **Dừng ghi.**
   - Nếu `settings.autoEnhance = true` (mặc định), app gọi `autoProcess` và chạy nền: whisper.cpp tạo lời thoại nếu đang dùng, rồi tóm tắt. Tiến độ hiện trên thanh dưới.
   - Nếu tắt, app mở hộp Xem lại: đặt tên người nói, giữ file hoặc xoá, Lưu hoặc Lưu và tóm tắt.

**Sơ đồ luồng ghi âm**

```mermaid
flowchart TD
  A(["Bấm Ghi âm<br/>nút, phím R, thẻ phát hiện, bảng lệnh"]) --> B{"Quyền micro<br/>(micPermState)"}
  B -- "Bị chặn hoặc không có micro" --> E1["Hộp lỗi (micProblemModal)<br/>Thử lại · Dùng lời thoại mẫu"]
  B -- "Chưa hỏi" --> B1["Hộp giải thích (permExplainModal)"]
  B1 --> B2["Trình duyệt hỏi quyền"]
  B2 -- "Từ chối" --> E1
  B2 -- "Cho phép" --> C
  B -- "Đã cho phép" --> C["Mở micro (getMic)"]
  C --> D{"Cần kiểm tra? (needCheck)<br/>lần đầu, hoặc đổi micro hay nguồn thu"}
  D -- "Có" --> P["Hộp Kiểm tra trước khi ghi (precheckModal)<br/>bắt tích: đã báo mọi người"]
  D -- "Không" --> L["Thử micro có tiếng (ensureLiveMic)<br/>im lặng thì đổi sang micro khác"]
  P --> S
  L --> S["Bắt đầu thu (startCapture)"]
  S --> CD{"Đếm ngược đang bật?"}
  CD -- "Có" --> CD1["Đếm ngược 3 giây<br/>Esc hoặc Huỷ để dừng"]
  CD1 -- "Huỷ" --> X0(["Không ghi"])
  CD1 -- "Hết giờ" --> R
  CD -- "Không" --> R["Đang ghi (beginRec)<br/>MediaRecorder · lời thoại trực tiếp<br/>lưu tạm mỗi 5 giây"]
  R -- "Rút micro" --> ML["Dừng và lưu phần đã ghi (micLost)"]
  R -- "Im lặng lâu, đủ giới hạn, hoặc bấm Dừng" --> ST["Dừng ghi (recStop)<br/>lưu file vào IndexedDB"]
  R -. "Trình duyệt bị tắt đột ngột" .-> RC["Lần mở sau hỏi khôi phục (checkRecovery)"]
  ST --> AE{"Tự xử lý sau khi ghi?<br/>(settings.autoEnhance)"}
  AE -- "Bật (mặc định)" --> AP["Chạy nền (autoProcess)<br/>tiến độ trên thanh dưới (procStart)"]
  AE -- "Tắt" --> RV["Hộp Xem lại (reviewModal)<br/>tên người nói · giữ hay xoá file"]
  RV -- "Lưu" --> END(["Xong"])
  RV -- "Lưu và tóm tắt" --> W
  AP --> W{"Đang dùng whisper.cpp?"}
  W -- "Có" --> WT["Tạo lời thoại (whisperTranscribe)"]
  W -- "Không" --> SM
  WT --> SM["Tóm tắt (enhance hoặc enhanceReal)"]
  SM -- "Thành công" --> V["Lưu phiên bản mới (pushVersion)<br/>Việc cần làm cập nhật"]
  WT -- "Lỗi" --> ER["Hộp lỗi kèm Thử lại"]
  SM -- "Lỗi" --> ER
```

### 4.2 Tự phát hiện

| Nguồn | Cơ chế | Kết quả |
|---|---|---|
| Lịch | `detectCheck()` chạy mỗi lần vẽ màn, tìm cuộc họp hôm nay bắt đầu trong khoảng `detect.lead` phút (mặc định 15) | Thẻ "Sắp họp" có các nút Bỏ qua, Mở ghi chú, Ghi âm |
| App họp (mô phỏng) | Cài đặt › Tự phát hiện › Chạy thử, hoặc lệnh trong bảng Ctrl/⌘ + K | Thẻ "Zoom đang dùng micro" kèm nhãn Mô phỏng |
| Cắm hoặc rút micro | Sự kiện `devicechange` của trình duyệt | Tự chuyển sang micro mới, có Hoàn tác. Rút micro đang chọn thì quay về micro mặc định |

Không có chế độ tự ghi. Người dùng luôn phải bấm Ghi âm một lần, vì phải báo người dự họp trước.

**Sơ đồ phát hiện cuộc họp**

```mermaid
flowchart TD
  subgraph CAL["Lịch"]
    C1["Mỗi lần vẽ màn (detectCheck)"] --> C2{"Có cuộc họp hôm nay bắt đầu trong detect.lead phút,<br/>chưa ghi, chưa nhắc trong phiên (det.seen)<br/>và chưa bị Bỏ qua hôm nay (detect.dismissed)?"}
    C2 -- "Không" --> C0(["Không làm gì"])
  end
  subgraph APP["App họp (mô phỏng)"]
    A1["Cài đặt › Chạy thử<br/>hoặc lệnh trong bảng Ctrl/⌘ + K"] --> A2{"detect.apps đang bật,<br/>app không nằm trong detect.muted,<br/>và đang không ghi? (detectSim)"}
    A2 -- "Không" --> A0(["Thông báo lý do"])
  end
  C2 -- "Có" --> S["Hiện thẻ ở góc phải (showDetect)<br/>kèm dòng nhắc báo người dự họp"]
  A2 -- "Có" --> S
  S -. "Đang ghi hoặc đang xử lý sau khi ghi" .-> H["Thẻ tạm ẩn, hiện lại khi xong"]
  S --> T{"Người dùng chọn"}
  T -- "Ghi âm" --> R["Thẻ lịch: mở ghi chú của cuộc họp<br/>Thẻ app: tạo ghi chú mới<br/>rồi vào luồng ghi âm (mục 4.1)"]
  T -- "Mở ghi chú (chỉ thẻ lịch)" --> O["Mở ghi chú để chuẩn bị trước"]
  T -- "Bỏ qua hoặc Esc" --> X["Đóng thẻ, lưu vào detect.dismissed theo ngày (dismissDetect)<br/>tải lại trang không nhắc lại, Cài đặt có nút Nhắc lại"]
  T -- "Không hỏi với app này (chỉ thẻ app)" --> M["Thêm vào detect.muted<br/>thông báo có Hoàn tác"]
```

**Sơ đồ phát hiện cắm hoặc rút micro**

```mermaid
flowchart TD
  D1["Sự kiện devicechange (onDeviceChange)"] --> D2["Đọc lại danh sách micro (listMics)<br/>cập nhật các ô chọn micro"]
  D2 --> D3{"Trình duyệt trả tên thiết bị?<br/>chỉ có sau khi đã cấp quyền micro"}
  D3 -- "Không" --> D0(["Dừng"])
  D3 -- "Có" --> D4{"Micro đang chọn còn cắm?"}
  D4 -- "Đã rút, đang ghi" --> D5["Dừng và lưu phần đã ghi (micLost)"]
  D4 -- "Đã rút, đang mở hộp kiểm tra" --> D0
  D4 -- "Đã rút, đang rảnh" --> D6["Về micro mặc định, báo người dùng"]
  D4 -- "Còn" --> D7{"Có micro mới cắm vào<br/>và detect.micSwitch đang bật?"}
  D7 -- "Không, hoặc đang mở hộp kiểm tra" --> D0
  D7 -- "Có, đang ghi" --> D8["Đặt làm micro cho lần ghi sau<br/>lần này vẫn ghi bằng micro cũ"]
  D7 -- "Có, đang rảnh" --> D9["Chuyển sang micro mới<br/>thông báo có Hoàn tác"]
```

### 4.3 Tóm tắt

- **Model chạy trên máy:**
  - Gửi ghi chú tay và lời thoại, yêu cầu model trả về JSON theo mẫu trong `SUM_SCHEMA`.
  - Lời thoại dài hơn khoảng 9.000 ký tự thì chia thành các phần 6.000 ký tự (`CHUNK_CHARS`), tóm tắt từng phần rồi gộp lại. Bản tóm tắt các phần ghép lại vẫn quá dài cho lần gộp (cuộc họp rất dài) thì gộp trước từng nhóm phần liền nhau, lặp tới khi vừa.
  - Ollama: mỗi request gửi `options.num_ctx` theo độ dài prompt (4096, 8192 hoặc 16384 token, `src/ai/llm.ts`), vì mặc định Ollama chỉ 4096 token và tự cắt phần đầu prompt mà không báo. Prompt vẫn vượt 16384 token (ví dụ Ghi chú tay rất dài) thì app không gửi, hộp lỗi báo nội dung vượt ngữ cảnh tối đa.
  - LM Studio và API tương thích OpenAI không nhận độ dài ngữ cảnh theo request; độ dài ngữ cảnh đặt lúc nạp model trong LM Studio.
  - Nếu JSON sai định dạng, app nhờ model viết lại một lần.
- **Gợi ý thư mục** (`src/ai/folder-suggest.ts`, `src/data/folders.ts`): đi kèm đúng lần gọi tóm tắt, không thêm request.
  - `SUM_SCHEMA` có thêm trường `thu_muc` (tên thư mục hoặc chuỗi rỗng). System prompt kèm danh sách tên thư mục hiện có (tối đa 30 tên, `folderPromptRule`): model ghi đúng tên một thư mục có sẵn, hoặc tên thư mục mới tối đa 30 ký tự.
  - `thu_muc` là trường tuỳ chọn: thiếu, không phải chuỗi, rỗng, quá dài hoặc tên không hợp lệ thì coi như không có gợi ý, bản tóm tắt vẫn lưu bình thường (`resolveFolderSuggest`). Tên trùng thư mục có sẵn (không phân biệt hoa thường) thì gợi ý trỏ tới thư mục đó.
  - Chỉ gợi ý khi ghi chú chưa thuộc thư mục nào. Gợi ý ghi vào `note.folderSuggest` kèm model đã tóm tắt (`by`): model tóm tắt đang chọn với Tóm tắt thường và tự xử lý sau khi ghi, model được chọn với Thử model khác.
  - Chạy 2 model song song: lấy gợi ý của bên thành công đầu tiên có gợi ý, xét Bản 1 trước. Bản 1 lỗi hoặc không gợi ý thì dùng gợi ý của Bản 2; cả hai không có gợi ý thì giữ gợi ý cũ. Có gợi ý thì trình đọc màn hình đọc "AI gợi ý thư mục …" như Tóm tắt thường.
  - Trình soạn hiện dải "AI gợi ý" cạnh ô Thư mục với nút Nhận và Bỏ (`src/screens/folder-suggest.ts`). Nhận: tạo thư mục khi cần, chuyển ghi chú vào, thông báo có Hoàn tác (thư mục vừa tạo bị bỏ nếu chưa ghi chú nào khác dùng). Bỏ hoặc tự đổi thư mục: xoá gợi ý.
- **Phiên bản:**
  - Mỗi lần tóm tắt tạo một phiên bản, tối đa 10 bản (`MAX_VERSIONS`).
  - Có màn So sánh 2 bản và chạy 2 model song song (`enhancePair`).
- **Mốc thời gian:** mỗi ý trong bản tóm tắt có mốc `[mm:ss]`, bấm vào là nghe lại đúng đoạn đó.

**Sơ đồ tóm tắt một model, có chia phần**

```mermaid
flowchart TD
  A(["Bấm Tóm tắt cuộc họp, Mod + Enter,<br/>hoặc tự chạy sau khi ghi"]) --> B{"Có ghi chú tay hoặc lời thoại?"}
  B -- "Không" --> B0(["Thông báo: gõ vài dòng hoặc ghi âm trước"])
  B -- "Có" --> C{"Model tóm tắt chạy trên máy?<br/>Ollama hoặc LM Studio (isLocalLLM)"}
  C -- "Không" --> M["Kết quả mẫu (enhance)<br/>3 bước giả lập, khoảng 3 giây"]
  M --> V
  C -- "Có" --> D["Chia lời thoại (transcriptChunks)<br/>mỗi phần tối đa 6.000 ký tự (CHUNK_CHARS)"]
  D --> E{"Tổng dài hơn 9.000 ký tự<br/>và có từ 2 phần trở lên?"}
  E -- "Không" --> S["Gửi một lần: ghi chú tay, lời thoại, câu lệnh<br/>(meetingContext, quá dài thì lược phần giữa)"]
  E -- "Có" --> P["Tóm tắt từng phần còn thiếu<br/>phần đã xong lưu trong chunkCache"]
  P -- "Lỗi hoặc Huỷ giữa chừng" --> K["Giữ các phần đã xong<br/>nút đổi thành Chạy tiếp"]
  P -- "Đủ các phần" --> GQ{"Các phần ghép lại vừa ngữ cảnh tối đa?"}
  GQ -- "Không" --> GG["Gộp trước từng nhóm phần liền nhau"]
  GG --> GQ
  GQ -- "Có" --> G["Gộp các phần thành một bản"]
  G --> J
  S --> J{"Kết quả là JSON hợp lệ?<br/>(parseJSONLoose)"}
  J -- "Không" --> R["Nhờ model viết lại một lần"]
  R --> J2{"Lần này hợp lệ?"}
  J2 -- "Không" --> X["Hộp lỗi, bản tóm tắt cũ giữ nguyên"]
  J2 -- "Có" --> T
  J -- "Có" --> T["Chuyển sang dạng bản tóm tắt (toEnhanced)<br/>bóc mốc [mm:ss], ghép người làm theo tên"]
  T --> V["Lưu phiên bản mới (pushVersion)<br/>giữ tối đa 10 bản, việc đã tick giữ nguyên"]
  V --> W(["Mở tab Bản tóm tắt, Việc cần làm cập nhật"])
```

**Sơ đồ chạy 2 model song song**

```mermaid
flowchart TD
  A(["Thanh phiên bản › Thử model khác"]) --> B["Danh sách model trên máy<br/>(chỉ hiện khi đã Kết nối)"]
  B --> C{"Tích bao nhiêu model?"}
  C -- "1" --> S1["Chạy như tóm tắt một model (enhanceReal)"]
  C -- "2" --> P["Chạy song song (enhancePair)<br/>mỗi bên gọi runSummary, có chia phần riêng"]
  C -- "Chọn cái thứ 3" --> L(["Nhắc: tối đa 2 model"])
  P -- "Bấm Huỷ" --> H(["Dừng cả hai, bản đang dùng giữ nguyên"])
  P --> R{"Kết quả hai bên"}
  R -- "Cả hai xong" --> OK["Lưu 2 phiên bản mới (addVersion)<br/>bản đang dùng không đổi"]
  OK --> CMP(["Mở màn So sánh với đúng 2 bản đó<br/>mỗi cột có Dùng bản này"])
  R -- "Một bên lỗi" --> ONE["Bên xong lưu thành phiên bản<br/>bên lỗi ghi lý do, có Chạy lại hoặc Chạy tiếp"]
  R -- "Cả hai lỗi" --> NONE(["Ghi lý do từng bên, có nút Mở Model AI"])
```

### 4.4 Trạng thái của một ghi chú

Trạng thái này suy ra từ dữ liệu của ghi chú, không lưu thành một trường riêng. Chip trạng thái trên giao diện lấy từ `meetingStatus()`; trạng thái lời thoại lấy từ `note.tsource`.

```mermaid
stateDiagram-v2
  state "Sắp diễn ra<br/>(cuộc họp lịch, chip Lúc hh:mm hoặc Sắp bắt đầu)" as Lich
  state "Trống<br/>(chưa có ghi chú tay, chưa có lời thoại)" as Trong
  state "Đang ghi<br/>(rec.active, chip Đang ghi)" as DangGhi
  state "Chờ tạo lời thoại<br/>(tsource = whisper-pending)" as ChoLoiThoai
  state "Đang tạo lời thoại<br/>(whisperTranscribe)" as TaoLoiThoai
  state "Chưa tóm tắt<br/>(có ghi chú tay hoặc lời thoại, chip Chưa tóm tắt)" as ChuaTomTat
  state "Đang tóm tắt<br/>(enhance, enhanceReal, enhancePair)" as DangTomTat
  state "Đã tóm tắt<br/>(có enhanced và versions, chip Đã tóm tắt)" as DaTomTat

  [*] --> Lich: đồng bộ từ lịch
  [*] --> Trong: Ghi chú mới hoặc Ghi âm ngay
  Lich --> DangGhi: Ghi âm (thẻ Sắp họp, card họp)
  Lich --> ChuaTomTat: gõ ghi chú chuẩn bị
  Trong --> ChuaTomTat: gõ ghi chú tay
  Trong --> DangGhi: bấm Ghi âm
  ChuaTomTat --> DangGhi: ghi thêm (hỏi trước khi ghi đè)
  DangGhi --> ChoLoiThoai: dừng, đang dùng whisper.cpp
  DangGhi --> ChuaTomTat: dừng, đã có lời thoại trực tiếp hoặc mẫu
  ChoLoiThoai --> TaoLoiThoai: tự xử lý, hoặc bấm Tạo lời thoại
  TaoLoiThoai --> ChuaTomTat: xong
  TaoLoiThoai --> ChoLoiThoai: lỗi hoặc huỷ
  ChuaTomTat --> DangTomTat: Tóm tắt (tay hoặc tự xử lý)
  DangTomTat --> DaTomTat: lưu phiên bản
  DangTomTat --> ChuaTomTat: lỗi hoặc huỷ (chưa có bản nào)
  DaTomTat --> DangTomTat: Tóm tắt lại, Thử model khác
  DaTomTat --> DaTomTat: Dùng bản khác, sửa chữ, tick việc
  DaTomTat --> DangGhi: ghi thêm
  DaTomTat --> [*]: Xoá ghi chú
  ChuaTomTat --> [*]: Xoá ghi chú
```

Ghi chú khi đọc sơ đồ:

- Một ghi chú đã tóm tắt mà tóm tắt lại bị lỗi thì vẫn ở trạng thái Đã tóm tắt, vì bản cũ không bị ghi đè.
- Xoá file ghi âm (tay hoặc tự xoá sau N ngày) không đổi trạng thái, vì lời thoại và bản tóm tắt vẫn còn.
- Xoá lời thoại ở trạng thái Chưa tóm tắt mà không có ghi chú tay thì ghi chú trở về Trống.

## 5. Phần chạy thật và phần mô phỏng

| Phần | Trạng thái | Việc cần làm ở bản thật |
|---|---|---|
| Ghi âm micro, thu âm thanh tab, nghe lại, tải file | Thật (MediaRecorder, getDisplayMedia) | Bản desktop: thu âm thanh hệ thống bằng API của hệ điều hành |
| Lời thoại trực tiếp | Thật (Web Speech API, ưu tiên nhận dạng trên máy bằng `processLocally`) | Không chạy trong Electron. Nên chuyển sang whisper.cpp |
| whisper.cpp | Thật, gọi `POST {endpoint}/inference` | Đóng gói server kèm app, hoặc dùng bindings |
| Ollama | Thật: `/api/tags`, `/api/chat` | |
| LM Studio, llama.cpp, Jan | Thật: `/v1/models`, `/v1/chat/completions` | |
| OpenAI, Anthropic, Google (tóm tắt, hỏi đáp) | Thật ở bản desktop: tiến trình chính gọi Chat Completions, Messages API, generateContent bằng key trong Keychain | |
| OpenAI, Deepgram (lời thoại) | Ẩn khỏi lựa chọn lời thoại ở Model AI; cấu hình cũ đang chọn chúng tự chuyển sang whisper.cpp, key đã lưu giữ nguyên | Gọi API chuyển giọng nói thật rồi mở lại hai lựa chọn này. Key đã lưu trong keychain của hệ điều hành |
| Lịch Google, Outlook | **Mô phỏng** bằng dữ liệu mẫu | OAuth, đồng bộ sự kiện |
| Phát hiện Zoom, Meet, Teams | **Mô phỏng** | Theo dõi tiến trình đang dùng micro (macOS: Core Audio; Windows: Audio Session API) |
| Tự tách người nói | **Mô phỏng**, người dùng chọn người đang nói bằng tay | Diarization (pyannote hoặc nhà cung cấp có sẵn) |
| Giờ hiện tại | **Cố định** ở 13:45 ngày 2/10/2026 (`DEMO_NOW`), để dữ liệu mẫu luôn nhất quán | Thay bằng `new Date()` |

**CORS:** trình duyệt chỉ gọi được Ollama khi chạy `OLLAMA_ORIGINS="*" ollama serve`. LM Studio cần bật Enable CORS. Bản desktop gọi qua tầng native sẽ không gặp vấn đề này.

## 6. Dữ liệu

| Nơi lưu | Khoá | Nội dung |
|---|---|---|
| localStorage | `tawny-v1` | `{ notes, folders, templates, settings, schemaVersion }` |
| localStorage | `tawny-pending-rec` | Thông tin bản ghi đang dở, dùng để khôi phục: `noteId`, `title`, `mime`, `seconds`, `parts` (số mẩu đã lưu), `at` |
| IndexedDB | `tawny-audio` | File ghi âm (Blob) theo `audio.id`. Bản ghi dở lưu từng mẩu 5 giây với khoá `pending-0`, `pending-1`…; khôi phục ghép lại từ mẩu 0. Bản ghi dở không có `parts` đọc khoá `pending` |

**Một ghi chú (`note`):**

| Trường | Ý nghĩa |
|---|---|
| `id`, `title`, `date` (YYYY-MM-DD), `start`, `end`, `calendar` | Thông tin chung, `calendar = true` nếu đến từ lịch |
| `attendees`, `folder`, `template` | Người dự, thư mục (id trong `folders`, rỗng là không thư mục), mẫu |
| `tags` | Nhãn: mảng chuỗi chữ thường, không trùng, không rỗng, tối đa 20 ký tự (`normalizeTag`, `src/data/tags.ts`). Danh sách nhãn chung tính từ mọi ghi chú, không lưu riêng |
| `folderSuggest` | Gợi ý thư mục đang chờ: `{ folderId?, name, by: { provider, model }, at }`. Có `folderId` là thư mục đã có, thiếu là tên thư mục mới. Chỉ có khi ghi chú chưa thuộc thư mục nào; bị xoá (hoặc đặt `null`) khi Nhận, Bỏ hoặc đổi thư mục. Thiếu hoặc `null` là không có gợi ý |
| `raw` | Ghi chú tay |
| `transcript` | Mảng `[người_nói, câu, giây_bắt_đầu]` |
| `tsource` | Nguồn lời thoại: `browser-local`, `browser`, `whisper-local`, `whisper-pending`, `model-sample`, `sample` |
| `audio` | `{ id, mime, size, duration, createdAt }` |
| `enhanced` | Bản tóm tắt đang dùng: `{ summary, points[], decisions[], actions[{ text, owner, done }], questions[] }` kèm mốc thời gian |
| `versions`, `vActive` | Lịch sử tóm tắt và bản đang dùng |
| `marks`, `speakers`, `chat`, `whisper`, `duration` | Mốc đánh dấu, tên người nói đã đổi, hỏi đáp, thông tin lần chạy whisper, số phút đã ghi |

**Một thư mục (`folders`):**

| Trường | Ý nghĩa |
|---|---|
| `id` | `uid('f')`, dạng `f-xxxxxx`. Ổn định, không đổi khi đổi tên; `note.folder` trỏ tới trường này |
| `name` | Tên đã cắt khoảng trắng hai đầu. Không rỗng, không trùng tên thư mục khác (không phân biệt hoa thường, `folderNameError`). Ô nhập tên giới hạn 30 ký tự (`FOLDER_NAME_MAX`, `maxlength`) |
| `color` | Màu chấm trong `FOLDER_COLORS` (8 màu). Thư mục mới lấy màu đang ít thư mục dùng nhất, bằng nhau thì theo thứ tự bảng màu |

- Thứ tự trong mảng là thứ tự tạo và là thứ tự hiển thị.
- Xoá thư mục không xoá ghi chú: ghi chú bên trong về không thư mục (`folder: ''`). Thông báo sau khi xoá có nút Hoàn tác (5 giây): đưa thư mục về đúng vị trí cũ và gắn lại những ghi chú vẫn chưa thuộc thư mục nào (`deleteFolder`, `undeleteFolder` trong `src/data/folders.ts`).
- Dữ liệu mẫu (`fresh()`) có 4 thư mục riêng `SAMPLE_FOLDERS` với id cố định: `san-pham`, `tuyen-dung`, `khach-hang`, `ca-nhan`.
- Migrate bản 4 tạo `folders` và chỉ tạo lại thư mục mẫu còn ghi chú đang gắn; bản 5 bỏ `folderSuggest` trỏ tới thư mục đã xoá (bảng dưới).

**Phiên bản dữ liệu (`schemaVersion`):** hiện là 5 (`DATA_VERSION`). Khi mở app, `migrate()` chạy lần lượt các bước còn thiếu:

| Lên bản | Việc làm |
|---|---|
| 1 | Gom các bước nâng cấp của prototype: tạo hoặc bổ sung `recording`, `privacy`, `detect`, `autoV2` |
| 2 | Bản desktop chuyển API key từ localStorage vào Keychain |
| 3 | Bỏ `google-stt` và model các bản trước tự điền |
| 4 | Thư mục do người dùng tự quản (`folders`); ghi chú trỏ tới thư mục lạ về không thư mục |
| 5 | Chuẩn hoá `tags` của mọi ghi chú (chữ thường, gộp khoảng trắng, cắt 20 ký tự, bỏ rỗng và trùng); bỏ `folderSuggest` trỏ tới thư mục đã xoá |

**Cài đặt (`settings`):**

| Nhóm | Trường chính |
|---|---|
| Chung | `name`, `language` (vi/en/auto), `theme`, `defaultTemplate`, `autoEnhance`, `onboarded`, `calendars` |
| `recording` | `micId`, `source`, `quality`, `noise`, `echo`, `agc`, `precheck`, `countdown`, `silenceMin`, `maxMin`, `consentAsk`, `consentText`, `keepDays`, `diarize`, `vocab`, `lastOk` |
| `privacy` | `localOnly` (mặc định bật), `cloudSpeech` (ask/always/never), `persistAsked` |
| `ai` | `stt`, `llm` (nhà cung cấp, model, endpoint, độ sáng tạo, câu lệnh, model riêng cho hỏi đáp), `profiles` theo từng nhà cung cấp, `status` |
| `detect` | `calendar`, `lead`, `apps`, `micSwitch`, `muted[]`, `dismissed` (`{ date, ids[] }`: cuộc họp đã Bỏ qua trong ngày, tự làm mới khi sang ngày khác) |

**Lưu ý khi làm bản thật:**

- API key đang lưu dạng chữ thường trong localStorage. Bản thật phải chuyển vào keychain.
- Dữ liệu cũ được nâng cấp ngay khi mở app theo `schemaVersion` (`src/data/migrate.ts`, thiếu là v0). Thêm phiên bản: tăng `DATA_VERSION` và thêm một mục vào cuối `MIGRATIONS`.

## 7. Hệ thiết kế

| Mục | Giá trị |
|---|---|
| Phong cách | Sticker trên nền clay. Viền mực 2px, bóng lệch cứng **chỉ** cho thứ bấm được, bóng mềm cho khối nội dung, nền phẳng cho khung app |
| Font | Baloo 2 (tiêu đề), Quicksand (nội dung). Đang tải từ Google Fonts, bản thật nên tự đóng gói font |
| Màu | Token trên `:root`: `--brand` (mauve), `--accent` (cam đất), `--sun` (mục đang chọn), các nền pastel `--*-soft`. Chế độ tối dùng bảng màu riêng trên `[data-theme="dark"]` |
| Khoảng cách | `--s1`…`--s16`, theo bội số của 4 |
| Bo góc | `--r-sm`, `--r-ctl`, `--r-card`, `--r-hero`, `--r-pill` |
| Bóng | `--hard-1/2/3`, `--hard-overlay`, `--hard-press`, `--soft` |
| Trạng thái | `--hover-bg`, `--press-bg`, `--brand-press`. Vòng focus dùng `--ring` và `--ring-gap` |
| Chuyển động | `--t-fast`, `--t-base`, `--t-slow`, `--t-screen`. Có xử lý `prefers-reduced-motion` |
| Linh vật | Tawny, SVG trong `#tpl-mascot`, 5 trạng thái: `idle`, `listening`, `processing`, `done`, `sleep` |
| Breakpoint | Từ 1024px là bố cục desktop (thanh bên cố định, vùng nội dung cuộn riêng). Dưới 1024px có thanh điều hướng dưới. Dưới 768px là bố cục mobile |

## 8. Bàn phím và hỗ trợ tiếp cận

**Phím tắt.** Trên macOS dùng ⌘, trên Windows và Linux dùng Ctrl.

| Phím | Việc |
|---|---|
| N | Tạo ghi chú mới |
| R | Bắt đầu hoặc dừng ghi âm |
| M | Đánh dấu khoảnh khắc khi đang ghi |
| C | Mở hỏi đáp |
| ? | Xem phím tắt |
| Mod + K | Bảng lệnh |
| Mod + Enter | Tóm tắt cuộc họp |
| Mod + J | Nhảy giữa ô ghi chú và khung Lời thoại |
| Mod + Z | Hoàn tác lần xoá gần nhất |
| G rồi H, N, T, R, A | Chuyển tới Trang chủ, Ghi chú, Việc cần làm, Ghi âm, Model AI |
| Esc | Đóng lớp trên cùng |

**Quy tắc đã cài sẵn:**

- Khi có lớp phủ mở, phần nền nhận thuộc tính `inert`, Tab chạy vòng trong lớp phủ, và mọi phím tắt của app tạm ngưng (chỉ còn Esc và Tab).
- Danh sách lời thoại, lưới mẫu ghi chú và thanh tab dùng roving tabindex, di chuyển bằng phím mũi tên.
- Lỗi trong form có `aria-invalid`, `aria-describedby` và được đọc lên qua `#sr-live`.
- Sau mỗi lần vẽ lại màn, focus được trả về đúng control vừa thao tác (`restoreFocus`).

Chi tiết từng quyết định nằm trong `ra-soat-desktop.md`, các mục 5 đến 21.

## 9. Việc cần làm khi chuyển thành sản phẩm

| Ưu tiên | Việc |
|---|---|
| P1 | Chạy thử toàn bộ luồng trên Chrome, sửa lỗi runtime nếu có (chưa có test tự động) |
| P1 | Tách `index.html` thành module, thêm test cho router, ghi âm, `runSummary`, nâng cấp dữ liệu |
| P1 | Chọn Tauri hoặc Electron. Cấu hình quyền micro, quyền thu âm thanh hệ thống, ký số (xem `quyen-va-chinh-sach.md`) |
| P1 | Electron: thay menu mặc định để ⌘ + R không tải lại app giữa lúc đang ghi |
| P2 | Chuyển lời thoại sang whisper.cpp đóng gói kèm app. Thêm tách người nói |
| P2 | Lưu API key vào keychain. Gọi thật các model trên mạng khi người dùng tắt Chỉ trên máy |
| P2 | Đồng bộ lịch thật, phát hiện app họp thật |
| P3 | Tự đóng gói font, bỏ phụ thuộc Google Fonts. Thay `DEMO_NOW` bằng giờ thật |
| P3 | Cập nhật hoặc lưu trữ `de-xuat-thiet-ke.md` và `mascot-directions.html` |

## 10. Ca kiểm thử thủ công

Ca GA, PH, TT, SS ứng với từng nhánh trong sơ đồ ở mục 4. Ca HD, AI, OB đi theo từng màn. Chạy trên Chrome bản mới, mở app qua `localhost`. Cột "Đạt" để người kiểm thử điền. Toàn bộ danh sách có bản CSV ở `ca-kiem-thu.csv` để nhập vào công cụ quản lý test.

| Nhóm | Mã | Sơ đồ | P1 | P2 | P3 | Tổng |
|---|---|---|---|---|---|---|
| Ghi âm (10.1 đến 10.4) | GA | 4.1 | 12 | 15 | 8 | 35 |
| Tự phát hiện (10.5) | PH | 4.2 | 4 | 10 | 11 | 25 |
| Tóm tắt một model (10.6) | TT | 4.3, sơ đồ một model | 5 | 7 | 2 | 14 |
| Chạy 2 model song song (10.7) | SS | 4.3, sơ đồ 2 model | 3 | 5 | 4 | 12 |
| Hỏi đáp (10.8) | HD | Không có sơ đồ | 3 | 4 | 3 | 10 |
| Màn Model AI (10.9) | AI | Không có sơ đồ | 5 | 6 | 3 | 14 |
| Onboarding (10.10) | OB | Không có sơ đồ | 4 | 3 | 1 | 8 |
| **Tổng** | | | 36 | 50 | 32 | 118 |

Cột "Ưu tiên" để chọn ca chạy trước:

- **P1**: luồng chính, quyền riêng tư hoặc mất dữ liệu. Chạy trước mỗi bản phát hành.
- **P2**: nhánh lỗi hay gặp và tuỳ chọn hay dùng. Chạy khi sửa phần liên quan.
- **P3**: trường hợp hiếm, phụ thuộc hệ điều hành hoặc chỉ là hiển thị. Chạy khi có thời gian.

**Chuẩn bị chung**

- Trước mỗi nhóm ca, vào Cài đặt › Dữ liệu › Đặt lại dữ liệu demo, rồi qua Onboarding.
- Có ít nhất 2 micro: micro máy tính và một tai nghe USB hoặc Bluetooth.
- Với các ca có whisper.cpp: chạy `whisper-server --host 127.0.0.1 --port 17821` và chọn whisper.cpp trong Model AI.
- Với các ca tóm tắt thật: chạy Ollama kèm `OLLAMA_ORIGINS="*"`, đã có ít nhất một model.
- Muốn đặt lại quyền micro: bấm biểu tượng ổ khoá trên thanh địa chỉ › Quyền › Đặt lại.
- Với các ca tự phát hiện theo lịch: bật Google Calendar trong Cài đặt › Lịch (Onboarding mới không kết nối lịch). Giờ demo cố định 13:45, cuộc họp gần nhất là "Phỏng vấn Frontend – Lan Anh" lúc 14:00.
- Với các ca chạy 2 model: Ollama có ít nhất 2 model (ví dụ `qwen2.5:7b` và `llama3.1:8b`), đã bấm Kết nối trong Model AI.
- Với các ca lời thoại dài: dùng ghi chú có lời thoại trên 9.000 ký tự, ví dụ tải lên một file ghi âm khoảng 20 phút rồi tạo lời thoại bằng whisper.cpp.

### 10.1 Quyền micro

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| GA-01 | P1 | Chưa hỏi → Cho phép | Quyền micro ở trạng thái "Hỏi" | Mở một ghi chú, bấm Ghi âm. Ở hộp giải thích bấm Tiếp tục. Trình duyệt hỏi thì chọn Cho phép | Hộp giải thích hiện trước hộp của trình duyệt. Sau khi cho phép, app mở hộp Kiểm tra trước khi ghi | |
| GA-02 | P2 | Chưa hỏi → Để sau | Như GA-01 | Bấm Ghi âm, ở hộp giải thích bấm Để sau | Hộp đóng, không ghi, trình duyệt không hỏi quyền | |
| GA-03 | P1 | Chưa hỏi → Từ chối | Như GA-01 | Bấm Ghi âm › Tiếp tục › chọn Chặn ở hộp của trình duyệt | Hộp lỗi "micro bị chặn" kèm hướng dẫn mở lại đúng theo trình duyệt, có Thử lại và Dùng lời thoại mẫu | |
| GA-04 | P2 | Bị chặn từ trước | Quyền micro đang Chặn | Bấm Ghi âm | Không hiện hộp giải thích, đi thẳng tới hộp lỗi như GA-03 | |
| GA-05 | P3 | Dùng lời thoại mẫu khi bị chặn | Như GA-04 | Ở hộp lỗi bấm Dùng lời thoại mẫu | Bắt đầu ghi mẫu, khung Lời thoại có nhãn Lời thoại mẫu, không tạo file ghi âm | |
| GA-06 | P2 | Không có micro | Tắt hoặc rút hết micro (hoặc tắt micro trong cài đặt hệ điều hành) | Bấm Ghi âm | Hộp lỗi "không tìm thấy micro" | |
| GA-07 | P3 | Micro bị app khác giữ | Mở một app đang dùng micro độc quyền (nếu hệ điều hành cho phép) | Bấm Ghi âm | Hộp lỗi "micro đang bị app khác dùng" | |

### 10.2 Kiểm tra trước khi ghi và micro có tiếng

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| GA-08 | P1 | Lần ghi đầu | Đã cho phép micro, chưa ghi lần nào | Bấm Ghi âm | Hộp Kiểm tra trước khi ghi hiện ra, thanh mức âm nhảy theo giọng nói | |
| GA-09 | P1 | Chưa tích "đã báo mọi người" | Đang ở hộp kiểm tra, Nhắc báo người dự họp đang bật | Bấm Bắt đầu ghi mà không tích | Không bắt đầu ghi. Ô tích báo lỗi đỏ, focus nhảy về ô tích, trình đọc màn hình đọc câu lỗi | |
| GA-10 | P1 | Lần ghi sau, không đổi gì | Đã ghi xong một lần qua hộp kiểm tra | Bấm Ghi âm lần nữa | Không hiện hộp kiểm tra. Thông báo bắt đầu ghi có câu nhắc báo mọi người | |
| GA-11 | P2 | Đổi micro rồi ghi | Như GA-10 | Vào Cài đặt đổi sang micro khác, quay lại bấm Ghi âm | Hộp kiểm tra hiện lại | |
| GA-12 | P2 | Đổi nguồn thu rồi ghi | Như GA-10 | Đổi nguồn thu sang Micro và âm thanh tab, rồi bấm Ghi âm | Hộp kiểm tra hiện lại | |
| GA-13 | P2 | Micro chọn sẵn bị tắt tiếng | Như GA-10, micro đang chọn bị tắt tiếng phần cứng, micro thứ hai vẫn hoạt động | Bấm Ghi âm | Sau khoảng 1 giây, thông báo "… không thu được tiếng, đã chuyển sang …". File ghi có tiếng từ micro thứ hai | |
| GA-14 | P3 | Tất cả micro đều im | Như GA-13 nhưng micro thứ hai cũng bị tắt tiếng | Bấm Ghi âm | Vẫn ghi bằng micro đang chọn, không đổi bừa sang micro khác | |
| GA-15 | P1 | Ghi từ thẻ phát hiện | Thẻ Sắp họp đang hiện | Bấm Ghi âm trên thẻ | Mở đúng ghi chú cuộc họp và bắt đầu ghi. Thông báo không lặp lại câu nhắc báo mọi người, vì thẻ đã có | |

### 10.3 Đếm ngược và lúc đang ghi

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| GA-16 | P2 | Đếm ngược → Huỷ | Đếm ngược đang bật | Bấm Ghi âm, trong lúc đếm bấm Huỷ (hoặc Esc) | Không ghi, micro được tắt, thông báo "Đã huỷ ghi âm" | |
| GA-17 | P1 | Đếm ngược → hết giờ | Đếm ngược đang bật | Bấm Ghi âm, chờ hết 3 giây | Bắt đầu ghi, đồng hồ chạy, thanh mức âm nhảy | |
| GA-18 | P3 | Không đếm ngược | Tắt Đếm ngược trong Cài đặt › Nâng cao | Bấm Ghi âm | Bắt đầu ghi ngay | |
| GA-19 | P3 | Phím tắt khi đang đếm ngược | Đếm ngược đang chạy | Bấm R, N, ? | Không có gì xảy ra ngoài việc đếm ngược | |
| GA-20 | P1 | Rút micro khi đang ghi | Đang ghi bằng tai nghe USB | Rút tai nghe | Đang thu cả âm thanh của người khác: ghi tiếp họ, thông báo "Micro vừa bị ngắt" ở lại tới khi đóng hoặc đúng micro đó cắm lại. Chỉ ghi micro: ghi dừng, hộp "Micro vừa bị ngắt" hiện ra kèm thời lượng đã ghi, file được lưu | |
| GA-21 | P2 | Im lặng lâu | Tự dừng khi im lặng đặt 5 phút | Ghi rồi im lặng hơn 5 phút | App không hỏi, tự dừng và lưu kèm thông báo đã im lặng 5 phút | |
| GA-22 | P3 | Đủ giới hạn thời lượng | Giới hạn mỗi lần ghi đặt 1 giờ | Ghi liên tục quá 1 giờ | Tự dừng và lưu ở mốc 1 giờ | |
| GA-23 | P1 | Trình duyệt bị tắt đột ngột | Đang ghi khoảng 30 giây | Tắt hẳn Chrome (Force Quit), mở lại app | App hỏi có khôi phục bản ghi dở không. Khôi phục xong có file khoảng 25 đến 30 giây | |
| GA-24 | P2 | Đóng tab khi đang ghi | Đang ghi | Bấm đóng tab | Trình duyệt hỏi xác nhận trước khi rời trang | |
| GA-25 | P3 | Cắm micro mới khi đang ghi | Đang ghi | Cắm tai nghe mới | Ghi tiếp bằng micro cũ, thông báo micro mới sẽ dùng từ lần ghi sau | |

### 10.4 Sau khi dừng ghi

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| GA-26 | P1 | Tự xử lý, có whisper.cpp | Tự xử lý sau khi ghi bật, whisper.cpp và Ollama đang chạy | Ghi khoảng 30 giây rồi Dừng | Không hiện hộp nào. Thanh dưới hiện "Đang tạo lời thoại", sau đó "Đang tóm tắt", rồi mở tab Bản tóm tắt | |
| GA-27 | P1 | Tự xử lý, không có whisper.cpp | Tự xử lý bật, lời thoại từ Chrome hoặc mẫu | Ghi rồi Dừng | Đi thẳng tới bước tóm tắt trên thanh dưới | |
| GA-28 | P2 | Huỷ trên thanh xử lý | Như GA-26, đang chạy | Bấm Huỷ trên thanh dưới | Thanh biến mất, thông báo đã huỷ, ghi chú giữ trạng thái trước đó | |
| GA-29 | P2 | Rời màn khi đang xử lý | Như GA-26, đang chạy | Chuyển sang Trang chủ | Thanh xử lý vẫn hiện, có nút Mở ghi chú. Xong thì chỉ hiện thông báo, không tự chuyển màn | |
| GA-30 | P2 | whisper.cpp lỗi | Tắt whisper-server, tự xử lý bật | Ghi rồi Dừng | Thanh xử lý biến mất, hộp lỗi hiện 3 bước kiểm tra kèm Thử lại | |
| GA-31 | P2 | Model tóm tắt lỗi | Tắt Ollama, lời thoại đã có | Ghi rồi Dừng | Hộp lỗi kèm Thử lại. Nếu đã có bản tóm tắt cũ thì bản cũ giữ nguyên | |
| GA-32 | P1 | Tắt tự xử lý → Lưu | Tắt Tự xử lý sau khi ghi | Ghi rồi Dừng, ở hộp Xem lại đổi tên một người nói, chọn Giữ file, bấm Lưu | Tên người nói mới hiện trong lời thoại, file ghi âm còn, chưa tóm tắt | |
| GA-33 | P2 | Tắt tự xử lý → Lưu và tóm tắt | Như GA-32 | Bấm Lưu và tóm tắt | Mở hộp tóm tắt (tóm tắt bấm tay vẫn dùng hộp), xong mở tab Bản tóm tắt | |
| GA-34 | P2 | Chỉ giữ lời thoại | Như GA-32, đang dùng whisper.cpp | Chọn Chỉ giữ lời thoại rồi Lưu | File ghi âm chỉ bị xoá sau khi tạo lời thoại xong | |
| GA-35 | P3 | Đặt tên người nói sau | Tự xử lý bật, đã ghi xong | Menu ⋯ › Đặt tên người nói | Mở hộp Xem lại của bản ghi đó, lưu được tên mới | |

### 10.5 Tự phát hiện

Cắm hoặc rút micro trong lúc đang ghi đã có ở GA-20 và GA-25.

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| PH-01 | P1 | Lịch → hiện thẻ | Đã kết nối lịch, Cuộc họp trong lịch bật, Nhắc trước 15 phút | Mở Trang chủ | Thẻ góc phải "Sắp họp: Phỏng vấn Frontend – Lan Anh", dòng "Bắt đầu lúc 14:00 · còn 15 phút", câu nhắc báo mọi người, 3 nút Bỏ qua, Mở ghi chú, Ghi âm | |
| PH-02 | P2 | Chưa kết nối lịch | Lịch chưa kết nối | Mở Trang chủ, đi qua vài màn | Không có thẻ Sắp họp | |
| PH-03 | P2 | Tắt phát hiện theo lịch | Như PH-01, tắt Cuộc họp trong lịch | Đi qua vài màn | Không có thẻ Sắp họp | |
| PH-04 | P3 | Ngoài khoảng nhắc | Như PH-01, đổi Nhắc trước sang 5 phút | Đi qua vài màn | Không có thẻ, vì cuộc họp gần nhất còn 15 phút | |
| PH-05 | P1 | Thẻ lịch → Ghi âm | Thẻ Sắp họp đang hiện | Bấm Ghi âm | Thẻ đóng, mở đúng ghi chú "Phỏng vấn Frontend – Lan Anh" và vào luồng ghi âm (mục 4.1) | |
| PH-06 | P2 | Thẻ lịch → Mở ghi chú | Thẻ Sắp họp đang hiện | Bấm Mở ghi chú | Thẻ đóng, mở ghi chú cuộc họp, chưa ghi. Đi sang màn khác thẻ không hiện lại | |
| PH-07 | P1 | Thẻ lịch → Bỏ qua | Thẻ Sắp họp đang hiện | Bấm Bỏ qua, rồi đi qua vài màn | Thẻ đóng và không hiện lại cho cuộc họp này trong phiên | |
| PH-08 | P2 | Tải lại trang sau khi Bỏ qua | Đã làm PH-07 | Tải lại trang | Thẻ không hiện lại cho cuộc họp này. Cài đặt › Tự phát hiện có hàng "Đã bỏ qua hôm nay: 1 cuộc họp trong lịch" | |
| PH-09 | P3 | Esc trên thẻ | Thẻ Sắp họp đang hiện | Tab tới một nút trong thẻ, bấm Esc. Lặp lại khi focus ở ngoài thẻ | Focus trong thẻ: thẻ đóng, focus về vùng nội dung. Focus ngoài thẻ: Esc không đóng thẻ | |
| PH-10 | P2 | Cuộc họp đã có lời thoại | Ghi chú cuộc họp 14:00 đã có lời thoại hoặc file ghi âm | Mở Trang chủ | Không nhắc cuộc họp này | |
| PH-11 | P2 | Đang ghi | Đang ghi một ghi chú khác | Đi qua vài màn | Không có thẻ. Nếu thẻ đang hiện lúc bắt đầu ghi thì thẻ biến mất | |
| PH-12 | P3 | Đang xử lý sau khi ghi | Thẻ Sắp họp đang hiện, tự xử lý bật | Ghi một ghi chú khác rồi Dừng | Thẻ tạm ẩn khi thanh xử lý hiện, không đè lên thanh. Xử lý xong thì thẻ hiện lại | |
| PH-13 | P3 | Trình đọc màn hình | VoiceOver bật, như PH-01 | Mở Trang chủ | Đọc "Sắp họp: Phỏng vấn Frontend – Lan Anh, lúc 14:00. Có nút Ghi âm ở góc màn hình." | |
| PH-14 | P2 | App họp → hiện thẻ | App họp dùng micro bật | Cài đặt › Tự phát hiện › Chạy thử với Zoom | Thẻ "Zoom đang dùng micro", nhãn Mô phỏng, nút Bỏ qua, Không hỏi với Zoom, Ghi âm. Không có nút Mở ghi chú | |
| PH-15 | P2 | Thẻ app → Ghi âm | Như PH-14 | Bấm Ghi âm | Tạo ghi chú mới "Họp Zoom 13:45" và vào luồng ghi âm | |
| PH-16 | P2 | Thẻ app → Không hỏi | Như PH-14 | Bấm Không hỏi với Zoom, rồi Chạy thử Zoom lần nữa | Thông báo "Sẽ không hỏi khi Zoom dùng micro." có Hoàn tác. Lần chạy thử sau báo "Zoom đang nằm trong danh sách không hỏi.". Cài đặt có hàng "Không hỏi với: Zoom" | |
| PH-17 | P3 | Hoàn tác Không hỏi | Vừa làm PH-16, thông báo còn hiện | Bấm Hoàn tác hoặc Ctrl/⌘ + Z | Zoom ra khỏi danh sách không hỏi, Chạy thử Zoom lại hiện thẻ | |
| PH-18 | P3 | Tắt app họp | Tắt App họp dùng micro | Bấm Chạy thử | Không có thẻ, thông báo lỗi "Bật “App họp dùng micro” trong Cài đặt › Tự phát hiện trước đã." | |
| PH-19 | P3 | Chạy thử khi đang ghi | Đang ghi | Chạy thử từ bảng Ctrl/⌘ + K | Không có thẻ, thông báo "Đang ghi rồi, mình không nhắc thêm." | |
| PH-20 | P3 | Lệnh trong bảng lệnh | Bật rồi tắt App họp dùng micro | Mở Ctrl/⌘ + K ở mỗi trạng thái | Lệnh "Chạy thử phát hiện cuộc họp" chỉ có khi đang bật | |
| PH-21 | P1 | Cắm micro mới khi rảnh | Đã cấp quyền micro, Tự đổi sang micro mới cắm bật, không ghi | Cắm tai nghe USB, rồi bấm Hoàn tác trên thông báo | Thông báo "Đã chuyển sang micro mới: “…”", ô chọn micro đổi theo. Hoàn tác thì về micro cũ, báo "Đã dùng lại …" | |
| PH-22 | P3 | Tắt tự đổi micro | Như PH-21, tắt Tự đổi sang micro mới cắm | Cắm tai nghe USB | Micro đang chọn giữ nguyên. Ô chọn micro có thêm thiết bị mới | |
| PH-23 | P3 | Chưa cấp quyền micro | Quyền micro ở trạng thái "Hỏi" | Cắm tai nghe USB | Không có thông báo, không đổi micro, vì trình duyệt chưa trả tên thiết bị | |
| PH-24 | P2 | Rút micro đang chọn khi rảnh | Đang chọn tai nghe USB, không ghi, không mở hộp kiểm tra | Rút tai nghe | Thông báo "Micro đang dùng vừa được rút ra. Mình về micro mặc định của máy.", ô chọn về Mặc định. Nếu đang mở hộp kiểm tra thì không tự đổi | |
| PH-25 | P3 | Nhắc lại cuộc họp đã Bỏ qua | Đã làm PH-08 | Cài đặt › Tự phát hiện, bấm Nhắc lại ở hàng Đã bỏ qua hôm nay, rồi về Trang chủ | Thông báo "Sẽ nhắc lại các cuộc họp đã bỏ qua hôm nay.", hàng Đã bỏ qua biến mất, thẻ Sắp họp hiện lại | |

### 10.6 Tóm tắt một model

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| TT-01 | P2 | Chưa có gì để tóm tắt | Ghi chú mới, không có ghi chú tay và lời thoại | Xem nút Tóm tắt cuộc họp, rồi bấm Ctrl/⌘ + Enter | Nút mờ, trình đọc màn hình đọc lý do. Phím tắt báo "Chưa có gì để tóm tắt. Gõ vài dòng hoặc ghi âm trước." | |
| TT-02 | P2 | Nhà cung cấp trên mạng | Bản desktop, tắt Chỉ trên máy, Model AI › Tóm tắt kết nối OpenAI, Anthropic hoặc Google và chọn model | Mở ghi chú có lời thoại, bấm Tóm tắt cuộc họp | Hộp "Đang tóm tắt cuộc họp" ghi "Đang gửi ghi chú và lời thoại tới <nhà cung cấp>" và số ký tự đã nhận, không có dãy 3 bước. Xong thì bản tóm tắt ghi "Tạo bởi <nhà cung cấp> · tên model", không có chữ kết quả mẫu. Key sai, hết hạn mức hay mất mạng thì hộp "Chưa tóm tắt được" ghi lỗi tiếng Việt, bản cũ giữ nguyên | |
| TT-03 | P1 | Ollama, lời thoại ngắn | Ollama đang chạy, lời thoại dưới 9.000 ký tự | Bấm Tóm tắt cuộc họp | Gọi một lần, hộp hiện số ký tự đã nhận và nút Huỷ. Xong thì bản tóm tắt ghi "Tạo bởi Ollama · tên model", không có dãy Phần | |
| TT-04 | P2 | LM Studio, lời thoại ngắn | LM Studio bật Enable CORS, đã tải model, chọn LM Studio trong Model AI | Như TT-03 | Như TT-03, nhãn ghi LM Studio | |
| TT-05 | P1 | Lời thoại dài, chia phần | Ollama đang chạy, lời thoại trên 9.000 ký tự | Bấm Tóm tắt cuộc họp | Hộp có dãy "Phần 1/N … Gộp các phần". Nhãn đang chạy tô vàng, nhãn xong có ✓. Kết quả là một bản gộp | |
| TT-06 | P1 | Lỗi giữa chừng → Chạy tiếp | Như TT-05 | Khi đang ở Phần 2, tắt Ollama. Bật lại Ollama rồi bấm Chạy tiếp | Hộp lỗi "Chưa tóm tắt được" có "Đã xong 1/N phần", nút đổi thành Chạy tiếp. Chạy tiếp thì Phần 1 có ✓ ngay, chỉ gọi model cho các phần còn thiếu | |
| TT-07 | P3 | JSON sai, viết lại được | Model nhỏ hoặc Độ sáng tạo cao (khó tái hiện chủ động) | Bấm Tóm tắt cuộc họp | Trạng thái hiện "Kết quả chưa đúng định dạng, đang nhờ model viết lại…", sau đó lưu phiên bản bình thường | |
| TT-08 | P2 | JSON sai cả hai lần | Như TT-07, ghi chú đã có bản tóm tắt | Bấm Tóm tắt lại | Hộp lỗi nói model trả sai định dạng, kèm khoảng 300 ký tự đầu của kết quả. Bản tóm tắt cũ giữ nguyên, không thêm phiên bản | |
| TT-09 | P1 | Không gọi được server | Tắt Ollama, hoặc chạy Ollama không có `OLLAMA_ORIGINS` | Bấm Tóm tắt cuộc họp | Hộp lỗi có hướng dẫn kiểm tra server và CORS, nút Mở Model AI và Thử lại | |
| TT-10 | P2 | Phiên bản thứ hai | Ghi chú đã có 1 bản, đã tick xong 1 việc | Bấm Tóm tắt lại | Thanh phiên bản hiện "Phiên bản 2/2". Việc đã tick vẫn tick nếu bản mới có việc trùng nội dung | |
| TT-11 | P3 | Quá 10 bản | Ghi chú đã có 10 bản, bản đang dùng là bản 1 | Bấm Tóm tắt lại | Vẫn 10 bản. Bản cũ nhất không phải bản đang dùng bị xoá, bản 1 vẫn còn | |
| TT-12 | P2 | Dùng bản cũ | Ghi chú có từ 2 bản | Bấm ‹ để xem bản trước, rồi Dùng bản này | Bản cũ chỉ xem, không sửa được. Sau khi bấm, bản đó thành bản đang dùng, màn Việc cần làm cập nhật theo | |
| TT-13 | P1 | Mốc thời gian, có file ghi âm | Ghi chú có file ghi âm, bản tóm tắt có mốc | Bấm nút `▶ mm:ss` cạnh một ý | Phát đúng đoạn, dòng lời thoại tương ứng tô vàng và cuộn tới. Ý không có mốc thì không có nút | |
| TT-14 | P2 | Mốc thời gian, không có file | Ghi chú mẫu có lời thoại nhưng không có file | Bấm nút mốc cạnh một ý | Khung Lời thoại cuộn tới dòng đó và nháy sáng. Nếu đang mở Hỏi đáp thì tự chuyển sang Lời thoại | |

### 10.7 Chạy 2 model song song

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| SS-01 | P3 | Chưa kết nối | Model AI chưa bấm Kết nối lần nào | Mở ghi chú đã tóm tắt, xem thanh phiên bản | Không có nút Thử model khác | |
| SS-02 | P3 | Chưa chọn model | Đã Kết nối Ollama | Bấm Thử model khác, chưa tích gì | Nút dưới hộp ghi "Chọn model" và bị vô hiệu | |
| SS-03 | P2 | Chọn 1 model | Như SS-02 | Tích 1 model, bấm nút | Nút ghi "Chạy với model này". Chạy như tóm tắt một model, xong có thêm 1 phiên bản | |
| SS-04 | P2 | Chọn 2 model | Như SS-02 | Tích 2 model | Nút đổi thành "Chạy 2 model và so sánh" | |
| SS-05 | P3 | Chọn model thứ 3 | Đã tích 2 model | Tích thêm model thứ 3 | Không tích được, thông báo "Tối đa 2 model một lần. Bỏ chọn một model trước." | |
| SS-06 | P1 | Cả hai xong | Như SS-04, lời thoại ngắn | Bấm Chạy 2 model và so sánh | Hộp "Đang chạy 2 model" chia 2 cột. Xong thì thêm 2 phiên bản, bản đang dùng không đổi, mở màn So sánh với đúng 2 bản đó, thông báo "Cả 2 model đã xong…" | |
| SS-07 | P2 | Lời thoại dài | Như SS-04, lời thoại trên 9.000 ký tự | Bấm Chạy 2 model và so sánh | Mỗi cột có dãy Phần riêng, chạy độc lập. Kết quả như SS-06 | |
| SS-08 | P2 | Huỷ | Như SS-06, đang chạy | Bấm Huỷ | Cả hai dừng, thông báo "Đã huỷ. Bản tóm tắt đang dùng vẫn giữ nguyên.", không thêm phiên bản nào | |
| SS-09 | P1 | Một bên lỗi | Như SS-04. Sau khi tích, chạy `ollama rm` một trong 2 model | Bấm Chạy 2 model và so sánh | Tiêu đề "Xong 1 trong 2 model". Bên xong ghi "Xong · N việc · đã lưu thành phiên bản", bên lỗi ghi lý do kèm Chạy lại. Không mở màn So sánh. Tab Bản tóm tắt hiện bản vừa xong, bản đang dùng không đổi | |
| SS-10 | P2 | Cả hai lỗi | Như SS-04, tắt Ollama trước khi bấm chạy | Bấm Chạy 2 model và so sánh | Tiêu đề "Cả 2 model chưa chạy được", mỗi cột ghi "Không gọi được server.", chân hộp có Mở Model AI và Đóng | |
| SS-11 | P3 | Chạy lại bên lỗi | Đang ở kết quả SS-09, đã cài lại model | Bấm Chạy lại ở cột lỗi | Chạy một model như TT-03, xong có thêm 1 phiên bản | |
| SS-12 | P1 | Chọn bản ở màn So sánh | Đang ở màn So sánh sau SS-06 | Bấm Dùng bản này trên một cột | Cột đó có nhãn Đang dùng, tab Bản tóm tắt và màn Việc cần làm theo bản đó. Mục chỉ có ở một bên có nền vàng và chữ "Chỉ có ở bản này" | |

### 10.8 Hỏi đáp

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| HD-01 | P1 | Mở Hỏi đáp | Ghi chú chưa tóm tắt, có lời thoại | Bấm Hỏi về cuộc họp (hoặc phím C) | Khung bên phải đổi thành "Hỏi về cuộc họp", focus vào ô hỏi. Lời chào nhắc tên cuộc họp và ghi "(chưa tóm tắt nên trả lời sẽ ngắn hơn)" | |
| HD-02 | P1 | Gợi ý, nhà cung cấp trên mạng | Bản desktop, ghi chú đã tóm tắt, model tóm tắt là OpenAI, Anthropic hoặc Google đã kết nối | Bấm gợi ý "Có việc gì cần làm?" | Hiện câu hỏi của bạn và dấu đang trả lời. Câu trả lời của model hiện dần từng chữ, cuối câu ghi "<nhà cung cấp> · tên model", không có chữ kết quả mẫu | |
| HD-03 | P3 | Lỗi từ nhà cung cấp trên mạng | Như HD-02, key sai hoặc hết hạn mức | Gõ một câu hỏi rồi Gửi | Bong bóng "Chưa hỏi được model." kèm lỗi tiếng Việt ("Key không hợp lệ hoặc đã bị thu hồi.", "Hết hạn mức hoặc gọi quá nhanh. Thử lại sau.") và link Kiểm tra Model AI; không có câu trả lời mẫu | |
| HD-04 | P3 | Câu hỏi trống | Đang mở Hỏi đáp | Bấm Gửi khi ô hỏi trống | Không gửi gì, không thêm bong bóng | |
| HD-05 | P1 | Ollama thật | Ollama đang chạy, đang dùng Ollama | Hỏi "Cuộc họp chốt gì?" | Câu trả lời hiện dần từng chữ, cuối ghi "Ollama · tên model" | |
| HD-06 | P2 | Model riêng cho Hỏi đáp | Model AI › Tóm tắt › Nâng cao: bật Dùng model khác cho Hỏi đáp, chọn model nhỏ, Lưu | Hỏi một câu, rồi bấm Tóm tắt lại | Câu trả lời ghi tên model nhỏ. Phiên bản tóm tắt mới vẫn ghi model tóm tắt | |
| HD-07 | P2 | Không gọi được model | Đang dùng Ollama, tắt Ollama | Hỏi một câu | Bong bóng trả lời "Chưa hỏi được model. Không gọi được …" kèm link Kiểm tra Model AI | |
| HD-08 | P2 | Giữ lịch sử hỏi đáp | Đã hỏi 2 câu | Sang Trang chủ, mở lại ghi chú và Hỏi đáp. Tải lại trang rồi mở lại | Cả 2 lần đều còn đủ câu hỏi và câu trả lời | |
| HD-09 | P2 | Đóng Hỏi đáp | Đang mở Hỏi đáp, không có hộp thoại hay thông báo Hoàn tác | Bấm nút Đóng hỏi đáp. Mở lại, rồi bấm Esc | Cả 2 cách đều về khung Lời thoại | |
| HD-10 | P3 | Nhảy giữa ô ghi chú và ô hỏi | Đang mở Hỏi đáp, con trỏ ở ô ghi chú | Bấm Ctrl/⌘ + J hai lần | Lần 1 focus tới ô hỏi, lần 2 về ô ghi chú | |

### 10.9 Màn Model AI

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| AI-01 | P1 | Chọn nhà cung cấp, chưa áp dụng | Đang dùng Ollama | Ở khối Tóm tắt, bấm thẻ LM Studio | Thẻ LM Studio ghi "Chưa áp dụng", có nút Huỷ. Tóm tắt vẫn chạy bằng Ollama cho tới khi bấm Lưu | |
| AI-02 | P2 | Huỷ lựa chọn | Như AI-01 | Bấm Huỷ | Về lại Ollama, các ô của Ollama giữ nguyên | |
| AI-03 | P1 | Kết nối thành công | Ollama chạy kèm `OLLAMA_ORIGINS="*"`, đã có model | Bấm Kết nối | Thông báo "Đã kết nối Ollama, tìm thấy N model.", nhãn "Đã kết nối · N model", ô Model thành danh sách model thật | |
| AI-04 | P2 | Máy chưa có model | Ollama chạy nhưng chưa pull model nào | Bấm Kết nối | Có hướng dẫn `ollama pull qwen2.5:7b` | |
| AI-05 | P1 | Kết nối lỗi | Tắt Ollama, hoặc chạy Ollama không có `OLLAMA_ORIGINS` | Bấm Kết nối | Thông báo "Chưa kết nối được. Xem hướng dẫn ngay dưới ô địa chỉ.", nhãn Lỗi, lý do và cách sửa hiện trong khối | |
| AI-06 | P1 | Lưu và dùng | Như AI-01, LM Studio đã kết nối | Bấm Lưu | Thông báo "Đang dùng LM Studio.", tóm tắt lần sau ghi LM Studio | |
| AI-07 | P2 | Nhớ cấu hình theo nhà cung cấp | Đổi địa chỉ LM Studio sang cổng khác, Lưu | Chuyển sang Ollama, Lưu, rồi chọn lại LM Studio | Địa chỉ LM Studio vẫn là cổng đã đổi, không lẫn với Ollama | |
| AI-08 | P1 | Model trên mạng khi Chỉ trên máy bật | Chỉ trên máy bật | Bấm thẻ OpenAI, chọn Huỷ. Bấm lại, chọn "Tắt và chọn" | Lần 1: không đổi gì, vẫn khoá. Lần 2: công tắc Chỉ trên máy tắt, thẻ OpenAI được chọn | |
| AI-09 | P2 | Kết nối model trên mạng | Bản desktop, Chỉ trên máy tắt, đã chọn OpenAI, nhập key | Bấm Kết nối | Tiến trình chính gọi API thật của OpenAI. Thành công: báo "Đã kết nối OpenAI, tìm thấy N model.", ô model hiện danh sách model thật, chưa chọn sẵn model nào. Key sai: báo "Key không hợp lệ hoặc đã bị thu hồi.", ô model vẫn khoá | |
| AI-10 | P2 | Thiếu API key | Như AI-09, ô key trống | Bấm Kết nối | Ô key báo lỗi và nhận focus, không gọi kết nối. Nút Hiện key đổi tên đọc thành Ẩn key khi bấm | |
| AI-11 | P2 | whisper.cpp | whisper-server chạy ở 127.0.0.1, cổng 17821 | Khối Chuyển giọng nói chọn whisper.cpp, bấm Kết nối | Không có ô sửa model, thay bằng dòng giải thích model do tham số `-m` quyết định. Kết nối gọi server thật | |
| AI-12 | P3 | Ngôn ngữ chỉ ở một chỗ | Đang ở Model AI | Bấm Đổi cạnh dòng ngôn ngữ | Mở Cài đặt › Lời thoại. Model AI không có ô chọn ngôn ngữ riêng | |
| AI-13 | P3 | Nâng cao tự mở khi đã chỉnh | Khối Tóm tắt | Sửa câu lệnh tóm tắt, Lưu, tải lại trang. Sau đó bấm Điền lại câu lệnh gốc rồi Lưu | Sau khi tải lại, khung Nâng cao tự mở và ghi "đã chỉnh". Điền lại hiện thông báo "Đã điền lại câu lệnh gốc. Bấm Lưu để áp dụng." | |
| AI-14 | P3 | Cửa sổ hẹp | Thu cửa sổ dưới 1180px, rồi dưới 768px | Xem cả màn Model AI | Hai khối xếp dọc, nhãn thẻ và tên model dài xuống dòng, không chữ nào đè lên nhau, không cuộn ngang | |

### 10.10 Onboarding

| ID | Ưu tiên | Nhánh | Chuẩn bị | Bước | Kết quả mong đợi | Đạt |
|---|---|---|---|---|---|---|
| OB-01 | P1 | Lần đầu mở app | Cài đặt › Dữ liệu › Đặt lại dữ liệu demo | Tải lại trang | Hiện "Bước 1 / 2", 2 chấm tiến độ, focus ở ô tên | |
| OB-02 | P2 | Có nhập tên | Như OB-01 | Gõ "Tuấn Anh", bấm Tiếp tục (hoặc Enter) | Sang "Bước 2 / 2". Vào app xong, lời chào trên Trang chủ dùng tên Tuấn Anh | |
| OB-03 | P2 | Bỏ trống tên | Như OB-01 | Để trống ô tên, bấm Tiếp tục | Không báo lỗi, sang bước 2. Vào app xong, app gọi "bạn" | |
| OB-04 | P1 | Chưa tích đồng ý | Đang ở bước 2 | Bấm Đồng ý và bắt đầu khi chưa tích | Không vào app. Lỗi đỏ "Tích vào ô này để bắt đầu dùng Tawny.", focus về ô tích, trình đọc màn hình đọc câu lỗi | |
| OB-05 | P1 | Tích đồng ý rồi bắt đầu | Đang ở bước 2 | Tích ô, bấm Đồng ý và bắt đầu | Nút hết mờ khi tích. Vào Trang chủ, thông báo "Chào mừng …! Lịch, mẫu ghi chú và ngôn ngữ đổi được trong Cài đặt." Cài đặt › Quyền riêng tư ghi "Bạn đã đồng ý ngày …" | |
| OB-06 | P3 | Quay lại bước 1 | Đã nhập tên, đang ở bước 2 | Bấm Quay lại | Về bước 1, tên đã nhập vẫn còn | |
| OB-07 | P2 | Giá trị mặc định | Vừa xong OB-05 | Xem Cài đặt và Trang chủ | Ngôn ngữ tiếng Việt, mẫu mặc định Chung, lịch chưa kết nối, không có thẻ Sắp họp | |
| OB-08 | P1 | Không hỏi lại | Đã qua onboarding | Tải lại trang | Vào thẳng Trang chủ, không hiện onboarding | |
