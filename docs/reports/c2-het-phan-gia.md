# Báo cáo cuối C2: Cú Nốt 0.1 hết phần giả

Kết quả 5 điều kiện xong của C2, danh sách PR, số liệu kiểm thử và việc chuyển sang C3. Chạy ngày 13/10/2026 trên nhánh `claude/docs/p11-r1-c2-final-report-r2` (tách từ nhánh tích hợp `claude/feat/p11`, commit `e9bde88`), macOS.

## Điều kiện xong

| # | Điều kiện | Đạt | Bằng chứng |
| --- | --- | --- | --- |
| 1 | Không còn đường gọi tới kết quả mẫu cho dữ liệu thật | Đạt | `src/ai/sample.ts` không tồn tại; `git grep` chỉ ra danh sách `REMOVED` của test canh; `tests/unit/stt-hidden.test.ts` 7 pass |
| 2 | Nút Kết nối thử lại khi 503/429 | Đạt | `tests/unit/cloud-models.test.ts` 37 pass (503 rồi 200 → thành công; 429 ×3 → báo `quota`, gọi 3 lần) |
| 3 | Toàn bộ kiểm thử pass offline | Đạt một phần | typecheck 0 lỗi; `test:e2e:offline` 372 pass, 0 fail, 114/118 ca CSV; `npm test` 788/790, 2 ca hỏng do sandbox chặn mở cổng (xem dưới); `test:parity` chưa chạy được vì cổng 4173 bận |
| 4 | Test nguồn prototype và ghi chép refactor khớp | Đạt | `tests/unit/prototype-source.test.ts` 6 pass, `REPLACED = ['fetchJSON', 'shareModal']`; `docs/NOTES-refactor.md` có mục xoá `src/ai/sample.ts` kèm lý do |
| 5 | Spec có mục folders | Đạt, chờ duyệt nội dung | `docs/spec/ban-giao-dev.md` có mục folders; `tests/unit/spec-folders.test.ts` 3 pass |

## Danh sách PR

| PR | Nội dung |
| --- | --- |
| #36 | Ẩn OpenAI Whisper, Deepgram khỏi nguồn lời thoại; xoá `src/ai/sample.ts`; Kết nối thử lại khi 503/429; e2e `stt-hidden.spec.ts`; [báo cáo P7](p7-het-phan-gia.md) |
| chờ mở | Ghi lý do xoá `src/ai/sample.ts` vào `docs/NOTES-refactor.md` |
| chờ mở | Mục folders trong dữ liệu localStorage ở `docs/spec/ban-giao-dev.md` |
| chờ mở | Báo cáo này |

## Kết quả lệnh

| Lệnh | Pass | Fail | Skip | Thời gian |
| --- | --- | --- | --- | --- |
| `npm run typecheck` | sạch, 0 lỗi | – | – | – |
| `npm test` | 788 (57/59 file) | 2 | 0 | 17,8 s |
| `npx vitest run` 4 file trọng tâm | 53 (4 file) | 0 | 0 | 0,9 s |
| `npm run test:e2e:offline` | 372 | 0 | 48 | 4,5 phút |
| `npm run test:parity` | không chạy: cổng 4173 đang có tiến trình khác dùng | | | |

Repo không có script `test:unit`; dùng `npm test` (vitest).

Số test của 4 file trọng tâm:

| File | Test | Kết quả |
| --- | --- | --- |
| `tests/unit/stt-hidden.test.ts` | 7 | pass |
| `tests/unit/cloud-models.test.ts` | 37 | pass |
| `tests/unit/prototype-source.test.ts` | 6 | pass |
| `tests/unit/spec-folders.test.ts` | 3 | pass |

Hai ca hỏng của `npm test`, đều cần tiến trình hay cổng thật mà sandbox của phiên chặn:

| Ca | Lỗi |
| --- | --- |
| `whisper-port.test.ts` › cổng ưu tiên bị chiếm thật trên 127.0.0.1 | `listen EPERM: operation not permitted 127.0.0.1`, quá giờ 5 s |
| `diarize.test.ts` › tiến trình thật xong ngay: đỉnh RSS > 0 từ rusage | Nhận `{ ok: false, kind: 'error' }` thay vì `{ ok: true }` |

## Đối chiếu 118 ca CSV

Bảng ánh xạ ca → test lấy từ [e2e-gap-audit.md](../e2e-gap-audit.md). Một ca tính pass khi mọi test e2e của ca đó pass ở lần chạy `npm run test:e2e:offline` trên.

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

- 114/118 ca có E2E và pass, đạt ngưỡng ≥114. Không có ca chập chờn: GA-08 (`precheck.spec.ts`) pass ngay khi chạy cả bộ (3,5 s).
- `main-flow.spec.ts` › Luồng chính (ghi micro + âm thanh máy → lời thoại whisper → tóm tắt → tải lại): pass (11,4 s).

## Bằng chứng grep

```text
$ ls src/ai/sample.ts tests/unit/tmp-debug.test.ts
ls: src/ai/sample.ts: No such file or directory
ls: tests/unit/tmp-debug.test.ts: No such file or directory

$ git grep -n -E "ai/sample|buildEnhanced|chatAnswer" -- src electron tests
tests/unit/prototype-source.test.ts:31:const REMOVED = ['buildEnhanced', 'chatAnswer'];

$ rg -n -e "import .*sample" src electron
src/data/store.ts:2:import { makeNotes, SAMPLE_FOLDERS, TEMPLATES } from './sample';
src/data/query.ts:3:import { PEOPLE } from './sample';
src/data/migrate.ts:4:import { SAMPLE_FOLDERS } from './sample';
src/shell/widgets.ts:4:import { PEOPLE } from '../data/sample';
src/screens/tasks.ts:5:import { mascot, sampleBadge } from '../shell/widgets';
src/screens/home.ts:8:import { avatars, mascot, noteRow, sampleBadge, statusBadge } from '../shell/widgets';
src/screens/home.ts:9:import { firstRunCard, sampleBanner, sampleNotes } from './first-run';
src/main.ts:28:import { PEOPLE } from './data/sample';
src/screens/first-run.ts:6:import { isSampleNote, makeNotes, SAMPLE_FOLDERS } from '../data/sample';
src/screens/editor.ts:15:import { PEOPLE } from '../data/sample';
src/detect/index.ts:11:import { isSampleNote } from '../data/sample';
```

Mọi import trỏ tới `src/data/sample.ts` (dữ liệu mẫu lúc mở app lần đầu) hoặc hàm hiển thị dữ liệu mẫu; `electron/` không có dòng nào. Dòng duy nhất trong `tests/` là test canh kiểm hai hàm mẫu không còn trong `src/`.

## Việc chuyển C3

| Việc | Chỗ | Ghi chú |
| --- | --- | --- |
| Nút Dùng lời thoại mẫu | `src/recording/errors.ts:19` | Hộp lỗi micro; có báo người dùng, không tạo file ghi âm |
| `GENERIC_SCRIPT` khi nhập file | `src/transcript/import.ts:37` | Nhập file ghi âm mà không dùng whisper.cpp |
| `tsource` `model-sample` | `src/transcript/speech.ts:27`, `:30` | Nhận dạng giọng nói của trình duyệt lỗi; có toast báo |
| Spec ghi sai trạng thái | `docs/spec/ban-giao-dev.md` mục 5 (dòng 328–330) | Lịch, phát hiện Zoom/Meet/Teams, tách người nói còn ghi **Mô phỏng** dù đã chạy thật |
| GA-11 đến GA-14 chỉ có unit test | `tests/unit/recording.test.ts` | Chưa có e2e |
| Ca unit cần cổng hay tiến trình thật | `whisper-port.test.ts`, `diarize.test.ts` | Hỏng trong sandbox không cho mở cổng |
| Đóng gói, version, tag | `package.json` (`version` `0.0.0`), `dist:mac` | Thuộc C3 |
