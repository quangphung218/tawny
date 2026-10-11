# Lần chạy e2e của P9: nhãn ghi chú và AI gợi ý thư mục

Kết quả chạy toàn bộ kiểm tra sau khi gộp các hạng mục P9, để đối chiếu mà không phải chạy lại.

- Thời điểm: 2026-10-11 23:09 (+07:00), macOS, Chromium của Playwright
- Commit: `c073b43` (`git rev-parse --short HEAD`)

## Kết quả từng lệnh

| Lệnh | Qua | Lỗi | Skip |
| --- | --- | --- | --- |
| `npm run typecheck` | xanh | 0 | 0 |
| `npm test` | 583 (46 file) | 0 | 0 |
| `npm run test:parity` | 60 | 0 | 0 |
| `npm run test:e2e` | 347 | 0 | 45 |

Dòng tóm tắt cuối của Playwright:

```text
test:parity   60 passed (35.8s)
test:e2e      45 skipped
              347 passed (4.2m)
```

## Spec bị skip

Các spec này chỉ chạy khi đặt biến môi trường hoặc có công cụ trên máy, nên `npm run test:e2e` bỏ qua.

| Spec | Số ca | Điều kiện để chạy |
| --- | --- | --- |
| `electron/whisper-dev.spec.ts` | 1 | Có whisper.cpp từ `npm run whisper:dev` và giọng tiếng Việt Linh cho `say` |
| `evidence/p3-before.spec.ts` | 5 | `P3_EVIDENCE=1` |
| `evidence/p4-machine.spec.ts` | 3 | `P4_MACHINE=1` (máy thật có micro, Ollama) |
| `evidence/p5-model-ai.spec.ts` | 8 | `P5_SHOT=before` hoặc `after` |
| `evidence/p9-tags-suggest.spec.ts` | 3 | `P9_SHOT=before` hoặc `after` (xem [README.md](README.md)) |
| `evidence/t96-interactive-states.spec.ts` | 14 | `T96_SHOT=before` hoặc `after` |
| `evidence/t101-save-layout.spec.ts` | 1 | `T101_SHOT=before` hoặc `after` |
| `evidence/t111-compare-modal.spec.ts` | 2 | `T111_SHOT=before` hoặc `after` |
| `evidence/t112-folders.spec.ts` | 2 | `T112_SHOT=before` hoặc `after` |
| `evidence/t113-folder-menus.spec.ts` | 2 | `T113_SHOT=before` hoặc `after` |
| `evidence/t114-folder-switch.spec.ts` | 2 | `T114_SHOT=before` hoặc `after` |
| `evidence/t115-sidebar-folder.spec.ts` | 2 | `T115_SHOT=before` hoặc `after` |

## Spec mới của P9 đã chạy

| Spec | Ca qua | Nội dung |
| --- | --- | --- |
| `tests/e2e/tags.spec.ts` | 11 | Thêm nhãn tại chỗ có menu gợi ý, bỏ nhãn có Hoàn tác, lọc theo mục Nhãn ở màn Ghi chú, khổ 390px và 900px, dữ liệu cũ v4 |
| `tests/e2e/audit/tags-inline.spec.ts` | 5 | Ô nhập nhãn tại chỗ: không hộp thoại, lỗi dưới ô, rời ô, gợi ý bằng chuột, 390px |
| `tests/e2e/folder-suggest.spec.ts` | 14 | Dải gợi ý thư mục sau khi tóm tắt: Nhận, Bỏ, Hoàn tác, chạy 2 model, tóm tắt nền, `thu_muc` thiếu, sai kiểu hoặc quá dài |
| `tests/e2e/ai/folder-suggest.spec.ts` | 4 | Gợi ý thư mục có sẵn và thư mục mới, tự chọn thư mục thì bỏ gợi ý, khổ 390px |

Hai ca biên trong `tests/e2e/folder-suggest.spec.ts` chạy qua đúng như mô tả:

- Thư mục được gợi ý bị xoá bằng menu … ở thanh bên: mở lại ghi chú, dải hiện “Thư mục mới “Cá nhân””; bấm **Nhận** thì thư mục được tạo lại (id mới) và ghi chú nằm trong đó.
- Server trả `thu_muc` dài hơn 30 ký tự: không có dải, `folderSuggest` rỗng, bản tóm tắt vẫn lưu và còn sau khi tải lại.

## Chạy lại

```sh
npm run typecheck
npm test
npm run test:parity
npm run test:e2e
```
