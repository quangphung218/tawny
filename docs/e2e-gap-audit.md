# Rà soát E2E Cú Nốt (T104)

Ngày rà: 09/10/2026. Đối chiếu 118 ca trong `docs/spec/ca-kiem-thu.csv` với test hiện có, viết test cho ca thiếu, ghi lại lỗi tìm được. Không sửa code app (`src/`).

## Tóm tắt

- 118 ca:
  - Trước T104: 46 ca có E2E (tính cả PH-13 và AI-09 kiểm gián tiếp; 3 trong số đó mang mã ca nhưng kiểm việc khác CSV) và 8 ca chỉ có test unit.
  - Sau T104: 114 ca có E2E kiểm hành vi. 4 ca (GA-11 đến GA-14) vẫn chỉ có test unit vì micro giả của Chromium không tắt tiếng được.
- 8 lỗi, chia hai nhóm:
  - 5 lỗi app: 3 mức trung bình (đã sửa ở T105), 2 mức thấp.
  - 3 chỗ CSV và prototype lệch nhau, cần anh quyết (gồm TT-03 đã có từ trước).
- Mỗi lỗi có test tái hiện, đánh dấu `test.fail` (test.fixme với TT-03). Khi sửa xong lỗi, bỏ đánh dấu để test chạy bình thường.
- Test mới nằm ở `tests/e2e/audit/` và `tests/e2e/electron/audit-frame.spec.ts`. Kiểm tra chung `tests/e2e/audit/guard.ts` chạy sau mỗi thao tác chính:
  - Màn rộng: khung app phủ đủ cửa sổ, trang không cuộn (cùng phép kiểm của T101).
  - Màn hẹp: không cuộn ngang, không có dải trắng.
  - Không có lỗi console hay lỗi JS chưa bắt.
- Kết quả cuối:

  | Lệnh | Kết quả |
  |---|---|
  | `npm run typecheck` | sạch |
  | `npm test` | 393 pass |
  | `npm run test:e2e` | 281 pass, 33 skip (vẫn là các ca ảnh minh chứng chỉ chạy khi đặt biến môi trường, như trước) |
  | `npm run test:parity` | 60/60 |

  Con số 281 tính cả các ca `test.fail` (lỗi đã biết, chạy "fail như mong đợi").

- T105 (09/10/2026) sửa 3 lỗi mức trung bình và bỏ `test.fail` ở test của chúng. Kết quả chạy lại: `typecheck` sạch, `npm test` 393 pass, `test:e2e` 281 pass và 33 skip, `test:parity` 60/60. Còn `test.fail` ở TT-01, TT-14-B, SS-01, PH-19.
- T106 (09/10/2026) sửa 2 lỗi mức thấp. Bốn chỗ CSV lệch prototype (SS-01, PH-19, TT-03, AI-13) anh chốt làm theo CSV; prototype chỉ là tham khảo giao diện. Không còn `test.fail` hay `test.fixme` nào cho các lỗi trong báo cáo này. Ba test cũ mang mã AI-02, AI-04, AI-07 đổi tên cho đúng việc chúng kiểm; ca AI-04 theo CSV có test riêng. Kết quả chạy lại: `typecheck` sạch, `npm test` 393 pass, `test:e2e` 285 pass và 32 skip (bớt một skip vì TT-03 không còn `test.fixme`), `test:parity` 60/60. Lần chạy `test:e2e` đầu có GA-08 (`recording/precheck.spec.ts`) hỏng một lần vì mức âm của micro giả đạt 0,293, dưới ngưỡng 0,3; chạy lại 3 lần và chạy lại toàn bộ đều pass.

## Danh sách lỗi theo mức nghiêm trọng

### Trung bình (đã sửa ở T105)

**NOTES-390. Màn Ghi chú cuộn ngang ở màn hẹp (dưới 768px)**
- Tái hiện: khổ 390×844, mở `#/notes`. Trang cuộn ngang khoảng 159px. Phần tử tràn là `div.filters` (dải chip Tất cả / Chưa tóm tắt / …).
- Test: `tests/e2e/audit/app-shell.spec.ts` › `Ghi chú ở 390px: không cuộn ngang, dải lọc tự cuộn bên trong`. Vòng 390px (sáng và tối) cũng kiểm lại màn này.
- Đã sửa (T105): dưới 1024px, `.notes-layout` dùng `grid-template-columns: 1fr`, mà `1fr` nhận bề rộng tối thiểu theo nội dung nên dải chip kéo cột rộng ra. `src/styles/states.css` đổi thành `minmax(0, 1fr)`, dải chip tự cuộn bên trong.
- Prototype có cùng lỗi, nên `test:parity` ẩn `.notes-layout` khi so màn Ghi chú dưới 768px (`skipNarrow` trong `tests/e2e/parity.spec.ts`). Đầu màn, ô tìm và thanh dưới vẫn được so.

**ST-01. Cài đặt › Tên hiển thị: xoá tên rồi bấm "Lưu tên", lần bấm đầu không có tác dụng**
- Tái hiện:
  1. Mở Cài đặt, xoá hết ô Tên hiển thị.
  2. Bấm "Lưu tên". Khi ô mất focus, dòng lỗi "Bạn chưa nhập tên." hiện ra (`onFocusOut` ở `src/events/forms.ts`) và đẩy nút xuống.
  3. Chuột nhả ngoài nút nên form không gửi và focus không về ô tên. Bấm lần hai mới chạy.
- Test: `app-shell.spec.ts` › `Cài đặt › Tên hiển thị trống: bấm Lưu tên một lần thì báo lỗi và focus về ô tên`.
- Đã sửa (T105): `onFocusOut` trong `src/events/forms.ts` không bật lỗi khi focus rời sang nút gửi của chính form (`e.relatedTarget`). `onSubmit` báo lỗi và đưa focus về ô tên. Rời ô sang chỗ khác thì vẫn báo lỗi ngay như cũ.

**AI-14. Ở 1100px, nhãn "Trên máy hoặc Google" tràn ra ngoài thẻ "Trình duyệt"**
- Tái hiện: cửa sổ rộng 1100px, mở Model AI, xem khối Chuyển giọng nói. Nhãn luồng dữ liệu của thẻ Trình duyệt vượt mép phải thẻ. Đã xem bằng ảnh chụp; ở 700px và 390px không bị.
- Test: `ai-onboarding.spec.ts` › `AI-14 cửa sổ hẹp 1100px …`, `700px …`, `390px …`.
- Đã sửa (T105): nhãn đã có `white-space: normal` và `max-width: 100%`, nhưng `width: max-content` làm nhãn đòi cột lưới trong thẻ rộng bằng cả dòng chữ (176px trong thẻ còn 149px). `src/styles/states.css` đặt `width: auto` cho `.provider-grid .flow-badge`: nhãn vẫn ôm vừa chữ và xuống dòng khi thẻ hẹp.

### Thấp (đã sửa ở T106)

**TT-01. ⌘/Ctrl+Enter trên ghi chú trống không báo gì**
- Tái hiện: mở một ghi chú không có ghi chú tay và lời thoại, bấm ⌘/Ctrl+Enter. CSV muốn hiện "Chưa có gì để tóm tắt. Gõ vài dòng hoặc ghi âm trước.", nhưng app im lặng vì `src/events/keys.ts` bỏ qua khi nút đang mờ. Nút mờ và lý do đọc được cho trình đọc màn hình thì đã đúng.
- Test: `summary-chat.spec.ts` › `TT-01 …`; `recording.spec.ts` › `TT-01 đang ghi ghi chú này …`.
- Đã sửa (T106): khi nút mờ, phím tắt vẫn báo lý do. Đang ghi chính ghi chú này thì báo "Dừng ghi trước khi tóm tắt." (cùng lý do nút đọc cho trình đọc màn hình) và không tóm tắt. Còn lại thì gọi `enhance(id)`, hàm này tự báo câu của CSV khi chưa có nội dung.

**TT-14-B. Mốc thời gian sớm hơn dòng lời thoại đầu tiên thì bấm không có phản ứng**
- Tái hiện: model trả ý có mốc `[00:02]` trong khi dòng lời thoại đầu ở 00:06. Bấm nút mốc thì không cuộn, không nháy, không phát.
- Nguyên nhân: `seek-line` trong `src/events/click.ts` chỉ tìm dòng có `data-t ≤ t`.
- Test: `summary-chat.spec.ts` › `TT-14 mốc sớm hơn dòng lời thoại đầu tiên …`.
- Đã sửa (T106): không có dòng nào trước mốc thì lấy dòng đầu tiên: khung Lời thoại cuộn tới và nháy dòng đó như TT-14. Có file ghi âm thì vẫn phát từ đúng mốc.

### CSV lệch prototype (đã làm theo CSV ở T106)

Anh chốt làm theo CSV; prototype chỉ là tham khảo giao diện. Không màn nào trong `test:parity` chụp tới các vùng này, nên `tests/e2e/parity.spec.ts` chỉ ghi chú ngoại lệ, không thêm vùng bỏ qua.

| Mã | CSV mong đợi | Prototype | App sau T106 | Test |
|---|---|---|---|---|
| SS-01 | Chưa Thử kết nối thì không có nút "Thử model khác" | Nút luôn hiện | Ẩn nút khi chưa có kết quả Kết nối nào (`pstatus` rỗng); kết nối rồi thì hiện | `summary-chat.spec.ts` › `SS-01 chưa thử kết nối …`, `SS-01 đã thử kết nối …` |
| PH-19 | Đang ghi, chạy thử phát hiện từ bảng ⌘K thì báo "Đang ghi rồi…" | Bảng ⌘K ẩn lệnh này khi đang ghi | Bảng ⌘K luôn có lệnh khi bật App họp dùng micro; chạy khi đang ghi thì báo và không có thẻ | `detect.spec.ts` › `PH-19 Chạy thử từ bảng ⌘K …` |
| TT-03 | Bản tóm tắt ghi "Tạo bởi Ollama · tên model" | Chỉ ghi "Ollama · tên model" | Thanh phiên bản ghi "Tạo bởi Ollama · qwen2.5:7b · 13:45 2/10"; bản mẫu vẫn ghi "Bản mẫu" | `ai/summary.spec.ts` › `TT-03 bản tóm tắt ghi "Tạo bởi …"` |
| AI-13 | Nút "Điền lại câu lệnh gốc" | "Về câu lệnh gốc" | "Điền lại câu lệnh gốc" | `ai-onboarding.spec.ts` › `AI-13 …` |

### Ghi nhận, không phải lỗi trên trình duyệt thật

- PH-23: `onDeviceChange` chỉ xét tên của micro đầu tiên để biết đã cấp quyền chưa. Trên Chrome thật, khi chưa cấp quyền thì mọi thiết bị đều không có tên nên app chạy đúng. Micro giả của Chromium (`--use-fake-ui-for-media-stream`) lại có tên, nên test phải bỏ tên mọi thiết bị cho giống trình duyệt thật.

## Bảng đối chiếu 118 ca

Trạng thái:
- **có**: đã có E2E kiểm hành vi từ trước.
- **mới**: test T104 thêm.
- **lỗi**: có test `test.fail` (hoặc `test.fixme` với TT-03) lúc T104. Đã sửa hết ở T105, T106.
- **lệch**: test cũ mang mã ca nhưng kiểm việc khác CSV. T106 đã đổi tên các test này.
- **unit**: chỉ có test unit.

Đường dẫn `audit/…`, `ai/…`, `recording/…`, `p3/…`, `electron/…` tính từ `tests/e2e/`.

### Ghi âm (GA)

| Ca | Test | Trạng thái |
|---|---|---|
| GA-01 | `recording/permission.spec.ts` | có |
| GA-02 | `audit/recording-permission.spec.ts` | mới |
| GA-03 | `recording/permission.spec.ts` | có |
| GA-04, GA-05 | `audit/recording-permission.spec.ts` (quyền "Chặn" thật của context) | mới. Test GA-03 cũ chỉ kiểm nhãn Lời thoại mẫu, GA-05 kiểm thêm không có file |
| GA-06, GA-07 | `audit/recording.spec.ts` (getUserMedia ném NotFoundError, NotReadableError) | mới |
| GA-08, GA-09, GA-10, GA-15 | `recording/precheck.spec.ts` | có |
| GA-11, GA-12, GA-13, GA-14 | `unit/recording.test.ts` | unit. Micro giả không tắt tiếng phần cứng được |
| GA-16, GA-18, GA-19 | `audit/recording.spec.ts` | mới |
| GA-17, GA-20, GA-23 | `recording/during.spec.ts` | có |
| GA-21 | `audit/recording.spec.ts` (đồng hồ giả, ép mức âm im lặng) | mới |
| GA-22 | `audit/recording.spec.ts` (giới hạn 3 giây) | mới, mốc 1 giờ thật còn thủ công |
| GA-24, GA-25 | `audit/recording.spec.ts` | mới |
| GA-26 | `recording/after-stop.spec.ts`, `electron/whisper.spec.ts` | có |
| GA-27, GA-32 | `recording/after-stop.spec.ts` | có |
| GA-28, GA-29, GA-30, GA-31, GA-33, GA-34, GA-35 | `audit/recording.spec.ts` | mới |

### Tự phát hiện (PH)

| Ca | Test | Trạng thái |
|---|---|---|
| PH-01, PH-05, PH-07, PH-21 | `recording/detect.spec.ts` | có |
| PH-02, PH-03 | `p3/real-user.spec.ts` | có |
| PH-04, PH-06, PH-08, PH-09, PH-10, PH-11, PH-12 | `audit/detect.spec.ts` | mới |
| PH-13 | `recording/detect.spec.ts` (kiểm `#sr-live`) | có, VoiceOver thật còn thủ công |
| PH-14, PH-15, PH-16, PH-17, PH-18, PH-20, PH-22, PH-24, PH-25 | `audit/detect.spec.ts` | mới |
| PH-19 | `audit/detect.spec.ts` | mới (nút Cài đặt và bảng ⌘K), lỗi bảng ⌘K đã sửa (T106) |
| PH-23 | `audit/recording-permission.spec.ts` | mới |

### Tóm tắt một model (TT)

| Ca | Test | Trạng thái |
|---|---|---|
| TT-01 | `audit/summary-chat.spec.ts`, `audit/recording.spec.ts` (đang ghi) | mới, lỗi đã sửa (T106) |
| TT-02, TT-04 | `audit/summary-chat.spec.ts` | mới |
| TT-03 | `ai/summary.spec.ts` | có, dòng "Tạo bởi" đã thêm (T106) |
| TT-05, TT-06, TT-09 | `ai/summary.spec.ts` | có |
| TT-07, TT-08 | `audit/summary-chat.spec.ts` | mới (trước chỉ có unit) |
| TT-10, TT-11, TT-12 | `audit/summary-chat.spec.ts` | mới |
| TT-13 | `ai/summary-audio.spec.ts` | có |
| TT-14 | `audit/summary-chat.spec.ts` | mới, lỗi TT-14-B đã sửa (T106) |

### Chạy 2 model (SS)

| Ca | Test | Trạng thái |
|---|---|---|
| SS-01 | `audit/summary-chat.spec.ts` | mới, làm theo CSV (T106) |
| SS-02, SS-03, SS-05, SS-07, SS-08, SS-10, SS-11 | `audit/summary-chat.spec.ts` | mới |
| SS-04 | `ai/compare.spec.ts` (bước chọn 2 model) | có |
| SS-06, SS-09, SS-12 | `ai/compare.spec.ts` | có |

### Hỏi đáp (HD)

| Ca | Test | Trạng thái |
|---|---|---|
| HD-01, HD-02, HD-05 | `ai/chat.spec.ts` (HD-05 thêm ở `electron/local-ai.spec.ts`) | có |
| HD-03, HD-04, HD-06, HD-07, HD-08 | `audit/summary-chat.spec.ts` | mới |
| HD-09, HD-10 | `audit/summary-chat.spec.ts` | mới. Trước chỉ có Esc và ⌘J với khung Lời thoại trong `shortcuts.spec.ts` |

### Model AI (AI)

| Ca | Test | Trạng thái |
|---|---|---|
| AI-01, AI-03, AI-05, AI-06, AI-08 | `ai/ai-settings.spec.ts` | có |
| AI-02 | `audit/ai-onboarding.spec.ts` | mới. Test cũ mang mã AI-02 (kiểm "Chưa kết nối") đổi tên thành `Model AI chưa kết nối …` ở `ai/ai-settings.spec.ts` (T106) |
| AI-04 | `audit/ai-onboarding.spec.ts` (T106), `ai/model-connect.spec.ts` › MC-09 | mới. Test cũ mang mã AI-04 (kiểm "model không còn trên máy") đổi tên thành `Model AI, model đã chọn không còn trên máy …`. CSV ví dụ `ollama pull qwen2.5:7b`; app ghi `ollama pull <tên model>` vì đã bỏ model mặc định từ P5 |
| AI-07 | `audit/ai-onboarding.spec.ts` | mới. Test cũ mang mã AI-07 (kiểm nhà cung cấp đám mây trên bản web) đổi tên thành `Model AI bản web, nhà cung cấp đám mây …` (T106) |
| AI-09 | `ai/model-connect.spec.ts` › MC-02, MC-03 (cầu nối desktop giả) | có, gọi API OpenAI thật còn thủ công |
| AI-10, AI-11, AI-12 | `audit/ai-onboarding.spec.ts` | mới |
| AI-13 | `audit/ai-onboarding.spec.ts` | mới, tên nút theo CSV (T106) |
| AI-14 | `audit/ai-onboarding.spec.ts` (1100, 700, 390px) | mới, lỗi ở 1100px đã sửa (T105) |

### Onboarding (OB)

| Ca | Test | Trạng thái |
|---|---|---|
| OB-01, OB-04, OB-05, OB-08 | `ai/onboarding.spec.ts` | có |
| OB-02, OB-07 | `p3/real-user.spec.ts` | có |
| OB-03, OB-06 | `audit/ai-onboarding.spec.ts` | mới |

### Luồng chính ngoài CSV

| Luồng | Test |
|---|---|
| Lưu, Tóm tắt, Hỏi đáp cho từng nhà cung cấp: Google, OpenAI, Anthropic, Ollama, LM Studio | `audit/ai-onboarding.spec.ts` |
| Việc cần làm: tick, lọc, xoá, Hoàn tác | `audit/app-shell.spec.ts` |
| Thư mục: lọc, đổi thư mục | `audit/app-shell.spec.ts` |
| Tìm kiếm: trạng thái rỗng, ⌘K không có kết quả | `audit/app-shell.spec.ts` |
| Cài đặt: tên, chế độ màu | `audit/app-shell.spec.ts` |
| Giao diện tối ở 1280px và 390px | `audit/app-shell.spec.ts` |
| Khổ 390px trên mọi màn | `audit/app-shell.spec.ts` |
| Điều hướng bàn phím | `audit/app-shell.spec.ts` |
| Trạng thái rỗng | `audit/app-shell.spec.ts` |
| Mất kết nối mạng | `audit/app-shell.spec.ts` |
| Vỏ Electron: mọi màn, sáng và tối | `electron/audit-frame.spec.ts` |

## Chưa kiểm được và vì sao

- **GA-11 đến GA-14** (đổi micro, đổi nguồn thu, micro bị tắt tiếng phần cứng) chỉ có test unit. Chromium chỉ có một micro giả và không tắt tiếng được, nên E2E không tái hiện được "micro im, micro thứ hai có tiếng".
- **GA-22, mốc 1 giờ thật.** Chạy 3.600 nhịp đồng hồ giả mất hơn 3 phút, vì vòng vẽ mức âm chạy theo `requestAnimationFrame` giả. Test đặt giới hạn 3 giây qua dữ liệu đã lưu để kiểm cơ chế dừng và lưu.
- **GA-21** ép mức âm im lặng bằng cách đè `AnalyserNode.getByteTimeDomainData`; micro giả phát tiếng bíp đều nên không im được.
- **Hộp hỏi quyền và hộp rời trang thật** (GA-01, GA-03, GA-24): chỉ kiểm qua cờ fake-ui và sự kiện `beforeunload` của Playwright.
- **Trình đọc màn hình thật** (VoiceOver, NVDA) ở PH-13, GA-09, OB-04: test chỉ kiểm nội dung `#sr-live`, `aria-*` và focus.
- **Model và server thật:** không dùng mạng hay model thật theo yêu cầu, gồm whisper.cpp, Ollama, LM Studio, API của OpenAI, Anthropic, Google (AI-09) và lỗi CORS thật.
- **Electron** mới có bài đi qua mọi màn kèm kiểm khung app. Các luồng ghi âm, tóm tắt trên Electron vẫn chỉ có ở `electron/whisper.spec.ts` và `electron/local-ai.spec.ts`. Chưa chạy trên bản đóng gói `.app`.
- **File debug của T100, T101** (`tests/unit/tmp-debug.test.ts`, `tests/e2e/tmp-repro.spec.ts`, `tests/e2e/electron/tmp-repro.spec.ts`): không có trên branch này, cũng không có trong lịch sử git của mọi branch (`git log --all`), nên không có gì để xoá. File tạm do T104 tạo khi gỡ lỗi đã xoá trước mỗi commit.
- **Bản dev của worktree** (`npm run dev`) báo 403 khi tải font, vì `node_modules` nằm ngoài thư mục worktree. Đây là lỗi môi trường, bản build dùng cho test không bị.
