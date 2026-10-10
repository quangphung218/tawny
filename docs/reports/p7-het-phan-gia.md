# Kiểm tra P7: hết phần giả

Bằng chứng cho 4 điều kiện xong của Cú Nốt 0.1 phần "hết phần giả": xoá code trả kết quả mẫu, ẩn OpenAI Whisper và Deepgram khỏi nguồn lời thoại, nút Kết nối thử lại khi gặp 503/429, e2e không lùi. Chạy ngày 10/10/2026 trên nhánh tích hợp `claude/feat/p7` (commit `558b503`, đã gộp t1–t4), macOS.

## Kết quả

| Lệnh | Pass | Fail | Skip | Thời gian |
| --- | --- | --- | --- | --- |
| `npm run typecheck` | sạch, 0 lỗi | – | – | – |
| `npm test` | 546 test (43 file) | 0 | 0 | 9,7 s |
| `npm run test:e2e` | 313 | 0 | 42 | 3,8 phút |
| `npm run test:e2e -- tests/e2e/recording/precheck.spec.ts` | 4 (gồm GA-08) | 0 | 0 | 15,0 s |
| `grep -rn "ai/sample" src electron` | không có dòng nào | – | – | – |
| `git grep -n -E "ai/sample\|buildEnhanced\|chatAnswer" -- src electron tests` | 1 dòng, ở `tests/` (test canh, xem dưới) | – | – | – |
| `ls src/ai/sample.ts tests/unit/tmp-debug.test.ts` | cả hai báo `No such file or directory` | – | – | – |

- `test:e2e` thêm 4 ca so với lần chạy trước (309 → 313), đều ở `tests/e2e/ai/stt-hidden.spec.ts`.
- 42 ca skip là ca chỉ chạy khi có điều kiện riêng:

  | File | Số ca | Điều kiện để chạy |
  | --- | --- | --- |
  | `evidence/*.spec.ts` (p3, p4, p5, t96, t101, t111–t115) | 41 | Biến môi trường chụp ảnh minh chứng (`P3_EVIDENCE`, `P4_MACHINE`, `P5_SHOT`, `T96_SHOT`…) |
  | `electron/whisper-dev.spec.ts` | 1 | whisper.cpp thật từ `npm run whisper:dev` và giọng `say` tiếng Việt Linh |

## Đối chiếu 118 ca CSV

Bảng ánh xạ ca → test lấy từ [e2e-gap-audit.md](../e2e-gap-audit.md). Mỗi ca được tính pass khi mọi test e2e của nó trong bảng đó pass ở lần chạy `npm run test:e2e` trên. Không test nào trong bảng ánh xạ bị xoá hay đổi tên.

| Nhóm | Số ca CSV | Có E2E, pass | Chỉ có unit |
| --- | --- | --- | --- |
| Ghi âm (GA) | 35 | 31 | 4 (GA-11 đến GA-14) |
| Tự phát hiện (PH) | 25 | 25 | 0 |
| Tóm tắt một model (TT) | 14 | 14 | 0 |
| Chạy 2 model (SS) | 12 | 12 | 0 |
| Hỏi đáp (HD) | 10 | 10 | 0 |
| Model AI (AI) | 14 | 14 | 0 |
| Onboarding (OB) | 8 | 8 | 0 |
| **Tổng** | **118** | **114** | **4** |

- 114/118 ca có E2E và pass, đạt ngưỡng ≥114.
- GA-11 đến GA-14 chỉ có test trong `tests/unit/recording.test.ts`, pass ở `npm test`.
- `main-flow.spec.ts` › Luồng chính (ghi → lời thoại whisper → tóm tắt → tải lại): pass (11,9 s).
- GA-08 (`tests/e2e/recording/precheck.spec.ts`, thanh mức âm nhảy theo tiếng) có lần hỏng khi chạy cả bộ `npm run test:e2e`, chạy riêng thì qua: `npm run test:e2e -- tests/e2e/recording/precheck.spec.ts` → 4 passed, gồm GA-08 (4,8 s). Trường hợp xấu nhất (GA-08 hỏng khi chạy cả bộ): 113/118 ca CSV, dưới ngưỡng 114.

## Bằng chứng 4 điều kiện

### 1. Không còn code trả kết quả mẫu của AI

- `src/ai/sample.ts` và `tests/unit/tmp-debug.test.ts` không tồn tại (`ls` ở trên).
- `grep -rn "ai/sample" src electron`: không có dòng nào.
- `grep -rn "sample" src electron` ra các dòng tên biến, class CSS, `sampleRate`, chuỗi `'sample'` của chế độ ghi mẫu. Lọc các dòng import:

  ```text
  $ grep -rn -E "import .*sample" src electron
  src/main.ts:28:import { PEOPLE } from './data/sample';
  src/detect/index.ts:10:import { isSampleNote } from '../data/sample';
  src/shell/widgets.ts:4:import { PEOPLE } from '../data/sample';
  src/screens/first-run.ts:6:import { isSampleNote, makeNotes, SAMPLE_FOLDERS } from '../data/sample';
  src/screens/editor.ts:15:import { PEOPLE } from '../data/sample';
  src/screens/home.ts:6:import { avatars, mascot, noteRow, sampleBadge, statusBadge } from '../shell/widgets';
  src/screens/home.ts:7:import { firstRunCard, sampleBanner, sampleNotes } from './first-run';
  src/screens/tasks.ts:5:import { mascot, sampleBadge } from '../shell/widgets';
  src/data/migrate.ts:4:import { SAMPLE_FOLDERS } from './sample';
  src/data/query.ts:3:import { PEOPLE } from './sample';
  src/data/store.ts:2:import { makeNotes, SAMPLE_FOLDERS, TEMPLATES } from './sample';
  ```

  Mọi import trỏ tới `src/data/sample.ts` (dữ liệu mẫu lúc mở app lần đầu) hoặc hàm hiển thị dữ liệu mẫu; không có import nào tới `src/ai/sample.ts`. `electron/` không có dòng nào.
- `git grep` trên cả `tests` chỉ ra `tests/unit/prototype-source.test.ts:31`: `const REMOVED = ['buildEnhanced', 'chatAnswer'];`. Đây là test canh, kiểm hai hàm này không còn trong `src/`.

### 2. OpenAI Whisper, Deepgram không còn trong lựa chọn lời thoại

| Test | Kiểm gì | Kết quả |
| --- | --- | --- |
| `unit/stt-hidden.test.ts` › giữ OpenAI, Deepgram trong STT_PROVIDERS nhưng provList bỏ | Danh sách nguồn lời thoại không có `openai-stt`, `deepgram` | pass |
| `unit/stt-hidden.test.ts` › Model AI (web, desktop): không có thẻ OpenAI, Deepgram ở Bước 1 | Thẻ nhà cung cấp trên màn Model AI | pass |
| `unit/stt-hidden.test.ts` › `openai-stt`, `deepgram` → whisper.cpp, model rỗng, đã lưu, key cũ còn nguyên | Cấu hình cũ rơi về whisper.cpp | pass |
| `e2e/ai/stt-hidden.spec.ts` › Bước 1 không có thẻ OpenAI Whisper, Deepgram | Màn Model AI trên trình duyệt | pass |
| `e2e/ai/stt-hidden.spec.ts` › cấu hình cũ chọn `openai-stt` / `deepgram` chuyển về whisper.cpp, tải lại vẫn vậy | 2 ca | pass |
| `e2e/ai/stt-hidden.spec.ts` › Bước 2 vẫn có OpenAI: chỉ ẩn phần lời thoại | Tóm tắt vẫn chọn được OpenAI | pass |

### 3. Kết nối thử lại khi 503/429

Trong `tests/unit/cloud-models.test.ts` (35 test, pass):

| Ca | Kết quả mong đợi | Kết quả |
| --- | --- | --- |
| 503 rồi 200 | Thành công, gọi 2 lần | pass |
| 429 ba lần | Báo `quota` kèm 429, gọi đúng 3 lần | pass |
| 503 ba lần | Báo `server` kèm 503, gọi đúng 3 lần | pass |
| 401, 403, 400, 500 | Không thử lại, gọi 1 lần | pass |
| Lỗi mạng | Không thử lại | pass |
| `Retry-After` | Chờ đúng thời gian máy chủ yêu cầu; vượt giới hạn thì dừng | pass |

### 4. Không làm lùi e2e

`npm run test:e2e`: 313 pass, 0 fail, 42 skip; 114/118 ca CSV pass (bảng trên). Khi GA-08 hỏng lúc chạy cả bộ: 113/118 ca CSV; chạy riêng `precheck.spec.ts` thì GA-08 pass.

## Đoạn dán vào mô tả PR

Mỗi PR dán đoạn của mình vào mục `## Testing`.

**t1: ẩn OpenAI Whisper, Deepgram**

```text
npm run typecheck   → 0 lỗi
npm test            → 546 passed (43 files), gồm tests/unit/stt-hidden.test.ts 7 passed
npm run test:e2e    → 313 passed, 0 failed, 42 skipped; 114/118 ca CSV
```

**t2: xoá src/ai/sample.ts**

```text
ls src/ai/sample.ts tests/unit/tmp-debug.test.ts → No such file or directory (cả hai)
git grep -n -E "ai/sample|buildEnhanced|chatAnswer" -- src electron tests
  → chỉ tests/unit/prototype-source.test.ts:31 (danh sách REMOVED của test)
npm run typecheck   → 0 lỗi
npm test            → 546 passed (43 files)
```

**t3: Kết nối thử lại khi 503/429**

```text
npm test            → 546 passed (43 files), gồm tests/unit/cloud-models.test.ts 35 passed
                      (503 rồi 200 → ok; 429 ×3 → quota, 3 lần gọi; 401 → 1 lần gọi)
npm run typecheck   → 0 lỗi
```

**t4: e2e nguồn lời thoại bị ẩn**

```text
npm run test:e2e    → 313 passed, 0 failed, 42 skipped (3,8 phút)
                      tests/e2e/ai/stt-hidden.spec.ts 4 passed; 114/118 ca CSV
```

## Còn lại ngoài phạm vi

Ba chỗ vẫn tạo lời thoại mẫu, không thuộc 3 hạng mục của P7. Bỏ hay giữ ba luồng này là việc tiếp theo, chờ chủ dự án quyết:

| Chỗ | Khi nào xảy ra |
| --- | --- |
| Nút Dùng lời thoại mẫu (`src/recording/errors.ts:19`) | Hộp lỗi micro khi không ghi được |
| `GENERIC_SCRIPT` khi nhập file (`src/transcript/import.ts:37`) | Nhập file ghi âm mà không dùng whisper.cpp |
| `tsource` `model-sample` (`src/transcript/speech.ts:27`, `:30`) | Nhận dạng giọng nói của trình duyệt lỗi hay không khởi động được |
