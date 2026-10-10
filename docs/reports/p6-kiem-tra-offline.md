# Kiểm tra offline P6: e2e, unit, typecheck

Bằng chứng cho điều kiện 1 và 2 của Cú Nốt 0.1 (luồng chính ghi → lời thoại → tóm tắt không vỡ). Chạy ngày 10/10/2026 trên nhánh tích hợp `claude/feat/p6` (commit `558a7fb`), macOS.

## Kết quả

| Lệnh | Pass | Fail | Skip | Thời gian |
| --- | --- | --- | --- | --- |
| `npm run typecheck` | sạch, 0 lỗi | – | – | – |
| `npm test` | 521 test (42 file) | 0 | 0 | 9,6 s |
| `npm run test:e2e:offline` | 309 | 0 | 42 | 3,7 phút |
| `npm run test:e2e` | 309 | 0 | 42 | 3,7 phút |

- Không ca nào hỏng, nên không phải chạy lại riêng.
- `test:e2e:offline` dùng `playwright.offline.config.ts`: mọi request ra ngoài localhost đi qua proxy chết `127.0.0.1:9`, như máy mất mạng.
- 42 ca skip ở cả hai lần chạy đều là ca chỉ chạy khi có điều kiện riêng:

  | File | Số ca | Điều kiện để chạy |
  | --- | --- | --- |
  | `evidence/*.spec.ts` (p3, p4, p5, t96, t101, t111–t115) | 41 | Biến môi trường chụp ảnh minh chứng (`P3_EVIDENCE`, `P4_MACHINE`, `P5_SHOT`, `T96_SHOT`…) |
  | `electron/whisper-dev.spec.ts` | 1 | whisper.cpp thật từ `npm run whisper:dev` và giọng `say` tiếng Việt Linh |

## Luồng chính và phím tắt

| Test | Kết quả offline | Cách chạy không cần mạng |
| --- | --- | --- |
| `main-flow.spec.ts` › Luồng chính: ghi micro + âm thanh máy → lời thoại whisper → tóm tắt, việc cần làm → tải lại, mở lại vẫn đủ | pass (12,2 s) | `mockWhisper`, `mockOllama` bằng `page.route`; `watchExternal` kiểm không có request ra ngoài |
| `shortcuts.spec.ts` › trình soạn: C mở hỏi đáp, Esc đóng, Mod+J nhảy khung, Mod+Z hoàn tác, Mod+Enter tóm tắt | pass | `mockOllama` trước khi bấm `ControlOrMeta+Enter` |
| `shortcuts.spec.ts`, 3 ca còn lại | pass | – |

## Đối chiếu 118 ca CSV

Bảng ánh xạ ca → test lấy từ [e2e-gap-audit.md](../e2e-gap-audit.md). Mỗi ca được tính "pass offline" khi mọi test e2e của nó trong bảng đó pass ở lần chạy `test:e2e:offline` trên.

| Nhóm | Số ca CSV | Có E2E, pass offline | Chỉ có unit |
| --- | --- | --- | --- |
| Ghi âm (GA) | 35 | 31 | 4 (GA-11 đến GA-14) |
| Tự phát hiện (PH) | 25 | 25 | 0 |
| Tóm tắt một model (TT) | 14 | 14 | 0 |
| Chạy 2 model (SS) | 12 | 12 | 0 |
| Hỏi đáp (HD) | 10 | 10 | 0 |
| Model AI (AI) | 14 | 14 | 0 |
| Onboarding (OB) | 8 | 8 | 0 |
| **Tổng** | **118** | **114** | **4** |

- 114/118 ca có E2E và pass offline, đạt ngưỡng ≥114.
- 111 ca có mã ca trong tên test. 3 ca kiểm gián tiếp, đều pass:
  - PH-13: `recording/detect.spec.ts` › PH-01 kiểm câu đọc ở `#sr-live`.
  - SS-04: `ai/compare.spec.ts` dựng bước chọn 2 model trước SS-06, SS-09, SS-12.
  - AI-09: `ai/model-connect.spec.ts` › MC-02, MC-03 qua cầu nối desktop giả.
- GA-11 đến GA-14 (đổi micro, đổi nguồn thu, micro bị tắt tiếng phần cứng) chỉ có test trong `tests/unit/recording.test.ts`, pass ở `npm test`. Micro giả của Chromium không tắt tiếng được nên không có E2E.

## File debug

`tests/unit/tmp-debug.test.ts` không có trong repo và không có trong lịch sử git (`git log --all -- tests/unit/tmp-debug.test.ts` rỗng).

## Anh chạy tắt Wi‑Fi thật

1. Tắt Wi‑Fi và rút cáp mạng.
2. Ở thư mục repo, chạy:

   ```sh
   npm run test:e2e
   ```

3. Dán hai dòng cuối (số skipped, passed, failed) và các dòng `✘` nếu có vào ô dưới. Cần: không có `failed`, `main-flow.spec.ts` có dấu `✓`.

```text
(dán kết quả vào đây)
```
