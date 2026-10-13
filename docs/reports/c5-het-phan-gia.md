# Báo cáo C5: Cú Nốt 0.1 hết phần giả

Kết quả 4 điều kiện xong của C5, test thêm, số liệu kiểm thử và build tĩnh. Chạy ngày 13/10/2026 trên nhánh `claude/docs/p12-r1-c5-report-r2` (tách từ nhánh tích hợp `claude/feat/p12`, commit `dae5273`), macOS.

## Điều kiện xong

| # | Điều kiện | Đạt | Bằng chứng |
| --- | --- | --- | --- |
| 1 | Không còn đường code trả kết quả mẫu | Đạt | `ls` báo không có `src/ai/sample.ts`, `tests/unit/tmp-debug.test.ts`; `grep -rn "ai/sample" src electron` không có dòng nào; `tests/unit/no-sample-ai.test.ts` 3 pass |
| 2 | Whisper/Deepgram không hiện trong lựa chọn lời thoại | Đạt | `tests/unit/stt-hidden.test.ts` 7 pass: desktop Bước 1 đúng bằng `['local-stt']` (whisper.cpp), web đúng bằng `['browser', 'local-stt']` |
| 3 | Nút Kết nối thử lại 503/429 | Đạt | `tests/unit/cloud-models.test.ts` 40 pass: 503/429 thành công ở lần gọi thứ 3; 503 liên tục dừng sau 3 lần; 401 trả `auth`, không thử lại |
| 4 | Không làm hỏng test hiện có | Đạt | typecheck 0 lỗi; `test:e2e:offline` 372 pass, 0 fail, 114/118 ca CSV; `npm test` 794/796, 2 ca hỏng do sandbox chặn mở cổng và tiến trình thật |

## Code và test

Code đã có trên `main` từ PR #36:

| Commit | Nội dung |
| --- | --- |
| `e670ff7` | Ẩn OpenAI Whisper, Deepgram khỏi nguồn lời thoại |
| `878ab40` | Danh sách model thử lại khi 429, 503 |
| `2277c0e` | Huỷ body của phản hồi 429/503 trước khi gọi lại |
| `6745a41` | Xoá `src/ai/sample.ts` |

C5 chỉ thêm test:

| Hạng mục | Commit | File | Test |
| --- | --- | --- | --- |
| t1 | `0ee27ed` | `tests/unit/stt-hidden.test.ts` | `Model AI (desktop): Bước 1 chỉ có local-stt, không có thẻ OpenAI, Deepgram` (kiểm `toEqual`, cùng ca web) |
| t2 | `faed5b0` | `tests/unit/cloud-models.test.ts` | `503, 503 rồi 200: thành công ở lần gọi thứ 3`; `429 (gọi quá nhanh), 429 rồi 200: thành công ở lần gọi thứ 3`; `mặc định (không truyền retry): 503 liên tục thì dừng sau 3 lần gọi, không gọi lần thứ 4` |
| t3 | `cb97e9b` | `tests/unit/no-sample-ai.test.ts` | `src/ai/sample.ts và tests/unit/tmp-debug.test.ts không có trong repo`; `không file nào trong src/ và electron/ import ai/sample`; `bộ dò nhận ra import ai/sample nhưng bỏ qua data/sample` |

## Kết quả lệnh

| Lệnh | Pass | Fail | Thời gian |
| --- | --- | --- | --- |
| `npm run typecheck` | sạch, 0 lỗi | – | – |
| `npm test` | 794 (58/60 file) | 2 | 18,8 s |
| `npx vitest run` 3 file của C5 | 50 (3 file) | 0 | 1,5 s |
| `npm run test:e2e:offline` | 372 (48 skip) | 0 | 4,5 phút |
| `npm run build` | thoát 0, có `dist/index.html` (11,68 kB) | – | 0,5 s |

Hai ca hỏng của `npm test` cần môi trường cho mở cổng 127.0.0.1 và chạy tiến trình thật:

| File | Ca | Lỗi |
| --- | --- | --- |
| `tests/unit/whisper-port.test.ts` | cổng ưu tiên bị chiếm thật trên 127.0.0.1 | `listen EPERM: operation not permitted 127.0.0.1`, quá 5000 ms |
| `tests/unit/diarize.test.ts` | tiến trình thật xong ngay: đỉnh RSS > 0 từ rusage | nhận `{ ok: false, kind: 'error' }` |

```text
$ ls src/ai/sample.ts tests/unit/tmp-debug.test.ts
ls: src/ai/sample.ts: No such file or directory
ls: tests/unit/tmp-debug.test.ts: No such file or directory

$ grep -rn "ai/sample" src electron
(không có dòng nào)

$ npm run typecheck
> hootnote@0.0.0 typecheck
> tsc --noEmit

$ npm test
 Test Files  2 failed | 58 passed (60)
      Tests  2 failed | 794 passed (796)
     Errors  1 error
   Duration  18.81s

$ npx vitest run tests/unit/stt-hidden.test.ts tests/unit/cloud-models.test.ts tests/unit/no-sample-ai.test.ts
 ✓ tests/unit/no-sample-ai.test.ts (3 tests) 18ms
 ✓ tests/unit/cloud-models.test.ts (40 tests) 117ms
 ✓ tests/unit/stt-hidden.test.ts (7 tests) 107ms
 Test Files  3 passed (3)
      Tests  50 passed (50)

$ npm run build
> hootnote@0.0.0 build
> vite build
✓ 105 modules transformed.
dist/index.html                  11.68 kB │ gzip:   3.44 kB
dist/assets/index-DOoibCiT.css  126.93 kB │ gzip:  26.07 kB
dist/assets/index-BLUyeJlG.js   322.56 kB │ gzip: 103.59 kB
✓ built in 510ms
```

## Đối chiếu 118 ca CSV

Bảng ánh xạ ca → test lấy từ [e2e-gap-audit.md](../e2e-gap-audit.md), cách tính như [báo cáo C2](c2-het-phan-gia.md): một ca tính pass khi mọi test e2e của ca đó pass ở lần chạy `npm run test:e2e:offline`.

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

- 114/118 ca có E2E và pass, đạt ngưỡng ≥114. Lần chạy không có test fail.
- `main-flow.spec.ts` › Luồng chính (ghi micro + âm thanh máy → lời thoại whisper → tóm tắt → tải lại): pass (11,5 s).

```text
$ npm run test:e2e:offline
  ✓  389 [chromium] › tests/e2e/main-flow.spec.ts:48:1 › Luồng chính: ghi micro + âm thanh máy → lời thoại whisper → tóm tắt, việc cần làm → tải lại, mở lại vẫn đủ (11.5s)
  48 skipped
  372 passed (4.5m)
```

## Ngoài phạm vi

Hai đường lời thoại mẫu sau vẫn còn, có chủ đích; cả hai đều báo người dùng:

| Đường | Chỗ |
| --- | --- |
| `tsource` `model-sample` khi nhận dạng giọng nói của trình duyệt lỗi | `src/transcript/speech.ts:27`, `:30` |
| Nút Dùng lời thoại mẫu trong hộp lỗi micro | `src/recording/errors.ts:19` |
