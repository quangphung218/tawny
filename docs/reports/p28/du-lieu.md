# P28 · Phát hiện ở tầng lưu dữ liệu

Review độ bền dữ liệu của Cú Nốt cho bản 0.1: lưu (`src/data/save.ts`), nạp (`src/data/store.ts`), migrate (`src/data/migrate.ts`), file ghi âm (`src/data/audio-db.ts`, `src/recording/`). Bằng chứng là test `tests/unit/p28-probe-data.test.ts`; test xanh nghĩa là lỗi còn đó.

Mức: P0 mất dữ liệu hoặc không mở được app (chặn 0.1), P1 hỏng có đường vòng hoặc vượt ngưỡng hiệu năng, P2 trau chuốt.

## Số đo

Chạy `npx vitest run tests/unit/p28-probe-data.test.ts`, đọc các dòng `[P28]`. Mỗi ghi chú giả là cuộc họp 60 phút: 600 câu × 15 từ = 9.000 từ lời thoại, kèm ghi chú tay và tóm tắt.

| Số ghi chú | JSON (ký tự) | `save()` trung vị / 20 lần | Vượt 5,24 triệu ký tự |
|---|---|---|---|
| 1 | 48.606 | | không |
| 50 | 2.432.604 | 4,8 ms | không |
| 200 | 9.723.593 | 19,8 ms | có |
| 500 | 24.305.757 | 45,6 ms | có |

- Giới hạn localStorage của Chromium/Electron là 10 MiB mỗi origin, tính theo UTF-16, nên khoảng 5,24 triệu ký tự. Với 48.606 ký tự mỗi buổi, app chạm trần sau khoảng **107 cuộc họp 60 phút** (khoảng 5 tháng nếu họp 1 buổi mỗi ngày làm việc).
- Thời gian đo trong jsdom, với `localStorage` là `Map` trong bộ nhớ: con số chủ yếu là `JSON.stringify`. Trong Electron còn thêm phần ghi xuống đĩa. Thời gian dao động giữa các lần chạy: một lần chạy lại cho 4,3 / 20,6 / 54,7 ms. Ngưỡng tạm là 8 ms mỗi phím khi có 200 ghi chú; số đo 19,8 ms vượt ngưỡng hơn 2 lần. Thực tế, trần quota (D3) chặn trước khi tới 200 ghi chú cỡ này.

## Bảng phát hiện

| Mã | Mức | Mô tả | Tái hiện | Bằng chứng |
|---|---|---|---|---|
| D1 | P0 | `load()` gặp JSON hỏng, hoặc thiếu `notes` hay `templates`: thay toàn bộ bằng dữ liệu mẫu `fresh()` rồi ghi đè khoá ngay. Không báo, không giữ bản sao. Chỉ thiếu `templates` cũng mất cả ghi chú, tên, cài đặt. | Đặt chuỗi JSON bị cắt 20 ký tự cuối vào `hat-ghi-chu-proto-v1`, mở app. | `load() với dữ liệu hỏng › JSON hỏng…`, `› thiếu templates…` |
| D2 | P0 | Có `notes` và `templates` nhưng thiếu `settings`: `migrate()` nằm ngoài `try`, bước v0 → v1 đọc `s.settings.theme` nên ném `TypeError`. Lỗi lọt ra `src/core/state.ts` lúc import, app trắng màn và lần mở nào cũng vậy. | Lưu `{notes:[…],templates:[…]}` không có `settings`, mở app. | `› thiếu settings: load() ném lỗi…` |
| D3 | P0 | Bộ nhớ đầy: `save()` báo toast 8 giây một lần rồi im. Từ đó mọi thay đổi (lời thoại, tóm tắt của buổi họp mới) chỉ còn trong RAM, đóng app là mất. `load()` ghi lại khi đầy thì im lặng. Meta bản ghi dở (`cu-not-pending-rec`) cũng ghi vào localStorage và nuốt lỗi, nên app sập lúc đó thì không khôi phục được bản ghi. | Giả `setItem` ném `QuotaExceededError`, gọi `save()` 10 lần. | `bộ nhớ đầy › save(): báo một lần…`, `› load(): … im lặng`; chạm trần sau khoảng 107 cuộc họp 60 phút (mục Số đo) |
| D4 | P1 | `save()` chạy `JSON.stringify` toàn bộ state theo từng phím gõ ở tiêu đề, ghi chú tay và tóm tắt sửa tại chỗ (`src/events/forms.ts:66-77`). Chi phí tăng tuyến tính theo số ghi chú. | Gõ ở ô ghi chú tay khi có 200 ghi chú. | `kích thước JSON và thời gian save()`: 4,8 ms ở 50, 19,8 ms ở 200, 45,6 ms ở 500 ghi chú |
| D5 | P2 | `DEFAULT_SETTINGS` còn dữ liệu prototype: tên `Tuấn Anh`, `calendars.google`, `integrations.slack`, `integrations.email` bật sẵn. `ob-finish` chỉ tắt `calendars`, nên sau khi làm quen Slack và Email vẫn hiện như đã kết nối. Sau Xoá toàn bộ dữ liệu (`blank()`) các giá trị này quay lại. | Xoá toàn bộ dữ liệu, làm quen xong, mở Chia sẻ › Slack: không có lỗi "Chưa kết nối Slack". | `› DEFAULT_SETTINGS vẫn là dữ liệu prototype` |
| D6 | P2 | localStorage và IndexedDB lệch nhau. Xoá ghi chú hay file ghi âm: `dropAudio` xoá IndexedDB trước, `save()` sau; `save()` lỗi thì ghi chú còn trỏ tới file đã mất. Ghi xong: `AudioDB.put` thành công mà `save()` lỗi thì file mồ côi. Lỗi `AudioDB.del` bị nuốt. Không có bước dọn file mồ côi. | Bộ nhớ đầy rồi xoá ghi chú có file ghi âm, mở lại app. | Đọc code: `src/recording/files.ts:16`, `src/events/click.ts:222` |
| D7 | P2 | File ghi âm không tự xoá: `keepDays` mặc định 0 (giữ mãi). `purgeOldAudio()` chỉ chạy lúc mở app và khi đổi `keepDays`, app chạy nhiều ngày ở thanh menu thì không dọn. "Xoá mọi file ghi âm" gọi `AudioDB.clear()` không kiểm `rec.active`, nên xoá luôn các mẩu `pending-*` của buổi đang ghi. | Đang ghi, vào Cài đặt › Dữ liệu › Xoá mọi file ghi âm. | Đọc code: `src/recording/files.ts:28`, `src/events/click.ts:132` |

Đạt: `migrate()` idempotent (chạy lại trên dữ liệu đã nâng không đổi gì), dữ liệu có `schemaVersion` lớn hơn `DATA_VERSION` giữ nguyên (test `› migrate() chạy lại không đổi gì…`).

## Phương án sửa

| Mã | Phương án | Công sức | Rủi ro | Migration / test |
|---|---|---|---|---|
| D1 | A: trước khi ghi đè, chép chuỗi gốc sang khoá phụ `hat-ghi-chu-proto-v1.broken` và báo người dùng; thiếu `templates` thì bổ sung `TEMPLATES` thay vì bỏ cả state. B: bản desktop ghi thêm bản sao JSON ra file trong `userData` qua IPC mỗi lần mở app. | A: S, B: M | A: bản sao tốn thêm quota; đầy thì không chép được, lúc đó không ghi đè. B: thêm IPC ở `electron/` | Không đổi schema. Thêm test `load()` trong `tests/unit/migrate.test.ts`: JSON hỏng giữ được bản gốc, thiếu `templates` giữ ghi chú |
| D2 | Bổ khuyết `settings` bằng `DEFAULT_SETTINGS` trước `migrate()`; bọc `migrate()` trong `try`, lỗi thì xử lý như D1 (giữ bản gốc, mở app với dữ liệu trắng). | S | Thấp | Không đổi schema. Test trong `migrate.test.ts`: thiếu `settings` không ném lỗi, giữ ghi chú |
| D3 | A (cho 0.1): toast lỗi thành dải cảnh báo cố định ở đầu màn tới khi lưu được, kèm nút Xuất Markdown; `load()` lỗi ghi cũng hiện dải này; hiện dung lượng đã dùng ở Cài đặt › Dữ liệu. B (sau 0.1): chuyển lời thoại ra IndexedDB, localStorage chỉ giữ danh mục ghi chú. | A: S, B: L | A: thấp. B: cao, đổi chỗ lưu dữ liệu lớn nhất | A: không. B: cần migration v7 và nâng phiên bản DB `cu-not-audio` (thêm store), test trong `migrate.test.ts` và test đọc lại lời thoại |
| D4 | A: gộp lần lưu (debounce khoảng 300 ms) cho ô tiêu đề, ghi chú tay, tóm tắt; lưu ngay khi `blur`, `visibilitychange`, `beforeunload`. B: sau khi làm D3-B, mỗi phím chỉ ghi phần ghi chú đang sửa. | A: S, B: theo D3-B | A: sập app trong 300 ms cuối thì mất vài phím | Không. Test đơn vị cho debounce và lưu khi rời trang |
| D5 | Đổi `DEFAULT_SETTINGS`: tên rỗng (màn chào dùng "bạn"), mọi `calendars` và `integrations` tắt. | S | Thấp; kiểm lại test parity của màn chào | Migration v6 → v7 tắt `integrations.slack`, `integrations.email` (tích hợp vẫn là mô phỏng nên không phân biệt được người dùng tự bật). Test trong `migrate.test.ts` |
| D6 | A: `save()` trước, xoá IndexedDB sau khi lưu thành công. B: lúc mở app, xoá khoá IndexedDB không thuộc `note.audio.id` nào và không bắt đầu bằng `pending`. | A: S, B: M | B: nhầm khoá là xoá file thật; bỏ qua khi đang ghi | Không đổi schema. Test với `AudioDB` giả |
| D7 | Chạy `purgeOldAudio()` thêm mỗi ngày một lần khi app mở; "Xoá mọi file ghi âm" bỏ qua `pending-*` khi đang ghi (hoặc tắt nút khi đang ghi). | S | Thấp | Không. Test đơn vị |

## Ràng buộc tương thích ngược

Mọi bản sửa phải giữ nguyên:

- Khoá localStorage `hat-ghi-chu-proto-v1` (`STORE_KEY`) và `cu-not-pending-rec` (`PENDING_KEY`).
- IndexedDB `cu-not-audio`, store `clips`, khoá là `audio.id`, mẩu ghi dở `pending-<i>` và khoá cũ `pending`.
- Origin `app://cu-not` của bản desktop (`electron/main.ts`); đổi origin là mất cả localStorage lẫn IndexedDB.
- Đổi định dạng dữ liệu chỉ qua `src/data/migrate.ts`: tăng `DATA_VERSION`, thêm mục cuối `MIGRATIONS`, test trong `tests/unit/migrate.test.ts`.
