# Thử trên máy thật P4: âm thanh của máy, whisper và Ollama

Kết quả chạy `tests/e2e/evidence/p4-machine.spec.ts` trên máy thật, không dùng micro giả, whisper giả hay Ollama giả. File này do spec tự viết lại sau mỗi lần chạy; số đo thô nằm trong [`results.json`](results.json).

## Môi trường

- macOS: ProductName: macOS · ProductVersion: 26.6.2 · BuildVersion: 25G83
- Kiến trúc: arm64
- Electron: 44.6.0
- Bản chạy: Chưa đóng gói (launchApp, chạy Electron từ mã nguồn): thiếu NSAudioCaptureUsageDescription trong Info.plist nên kết quả âm thanh của máy chưa đại diện cho bản phát hành
- whisper: không có (thiếu resources/whisper và CU_NOT_WHISPER_BIN)
- Giọng `say`: Linh
- Thời điểm chạy: 2026-10-08T15:16:33.294Z

## Kết quả

| Bước | Kết quả | Số đo | Lý do | Ảnh |
| --- | --- | --- | --- | --- |
| (a) Âm thanh của máy: getDisplayMedia, đo RMS 5 giây khi phát `say` | Không đạt | audio track: 0, video track: 0 | getDisplayMedia lỗi (NotAllowedError: Permission denied) | — |
| (b) Ghi qua giao diện: Micro và âm thanh của máy, 15 giây, Dừng | Không đạt | — | `expect(locator).toBeVisible()` failed: lỗi của spec, không phải của app (xem Nhận xét) | — |
| (b) Lời thoại bằng whisper thật | Chưa thử | — | Bước (b) chưa tạo được file ghi âm | — |
| (c) Tóm tắt bằng Ollama thật | Chưa thử | — | GET http://127.0.0.1:11434/api/tags không kết nối được | — |

Mỗi bước giới hạn 60 giây. Bước lỗi, hết giờ hoặc bị quyền macOS chặn thì ghi Không đạt kèm lý do rồi đi tiếp, không thử lại.

### Nhận xét lần chạy 1 (viết tay, lần chạy sau sẽ ghi đè)

- (a) Renderer gọi `getDisplayMedia` và bị từ chối (`NotAllowedError`). Lần chạy này chưa phân biệt được hai nguyên nhân: macOS chưa cấp quyền Ghi màn hình cho Electron chạy test, nên `desktopCapturer` không có nguồn và `electron/main.ts` trả `{}`; hoặc handler quyền trong `electron/main.ts` từ chối. Spec đã ghi thêm trạng thái quyền micro, quyền ghi màn hình và số nguồn `desktopCapturer` vào mục Môi trường để lần sau phân biệt.
- (b) Lỗi nằm ở spec: badge "Âm thanh của máy" nằm trong khối Cài đặt › Nâng cao đang đóng, nên ảnh d1 không chụp được và bước dừng trước khi ghi. Spec đã sửa để mở khối Nâng cao trước khi chụp. Bước ghi chưa chạy lần nào.
- (c) Lúc chạy, máy không có Ollama ở cổng 11434.

## Ảnh (khung đỏ là phần cần nhìn)

| Ảnh | Chữ cũ (trước f1) | Chữ mới |
| --- | --- | --- |
| `d1-badge-am-thanh-cua-may.png`: badge hàng "Âm thanh của máy" ở Cài đặt › Quyền của app | "Hỏi mỗi lần ghi" | "Thu khi chọn nguồn này" |
| `d2-toast-bat-dau-ghi.png`: thông báo khi bắt đầu ghi | "Đã bắt đầu ghi micro và âm thanh tab." | "Đã bắt đầu ghi micro và âm thanh của máy." |
| `d3-loi-thoai-whisper.png`: đoạn lời thoại đầu tiên từ whisper thật | — | — |
| `d4-tom-tat-ollama.png`: mục Tổng quan do Ollama thật tạo | — | — |

Ảnh chỉ có khi bước tương ứng chạy tới chỗ chụp. Lần chạy 1 chưa có ảnh nào.

## Chụp lại

```sh
P4_MACHINE=1 npx playwright test tests/e2e/evidence/p4-machine.spec.ts
```

Cần loa bật tiếng (bước a, b phát `say`), quyền Micro và Ghi màn hình và âm thanh hệ thống cho app chạy test trong Cài đặt hệ thống › Quyền riêng tư và bảo mật. Có `release/mac-arm64/Cú Nốt.app` (`npm run dist:mac`) thì spec mở bản đóng gói, không thì chạy Electron từ mã nguồn như `tests/e2e/electron/launch.ts`. whisper thật lấy từ `resources/whisper` (`bash scripts/fetch-whisper.sh`) hoặc `CU_NOT_WHISPER_BIN`/`CU_NOT_WHISPER_MODEL`. Ollama thật ở `http://127.0.0.1:11434`, dùng model đầu tiên trong `/api/tags`. Các bước kiểm tay xem [docs/desktop.md](../desktop.md#kiểm-tra-âm-thanh-của-máy).
