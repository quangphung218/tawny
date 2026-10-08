# Thử trên máy thật P4: âm thanh của máy, whisper và Ollama

Kết quả chạy `tests/e2e/evidence/p4-machine.spec.ts` trên máy thật, không dùng micro giả, whisper giả hay Ollama giả. File này do spec tự viết lại sau mỗi lần chạy; số đo thô nằm trong `results.json` (có sau lần chạy đầu).

**Chưa chạy lần nào.** Lệnh chạy thật cần duyệt riêng: nó phát tiếng qua loa, dùng micro và ghi màn hình, âm thanh hệ thống của macOS. Bảng dưới là trạng thái trước lần chạy đầu.

## Môi trường

- macOS: Darwin 25.6.0 (chưa đọc `sw_vers`)
- Kiến trúc: arm64
- Electron: 44.6.0 (`node_modules/electron`)
- Bản chạy: chưa đóng gói. Repo chưa có `release/mac-arm64/Cú Nốt.app`, spec sẽ chạy Electron từ mã nguồn như `tests/e2e/electron/launch.ts`. Bản này thiếu `NSAudioCaptureUsageDescription` trong Info.plist nên kết quả âm thanh của máy chưa đại diện cho bản phát hành ([Electron: desktopCapturer](https://www.electronjs.org/docs/latest/api/desktop-capturer)).
- whisper: không có (`resources/whisper` chưa build, không đặt `CU_NOT_WHISPER_BIN`)

## Kết quả

| Bước | Kết quả | Số đo | Lý do | Ảnh |
| --- | --- | --- | --- | --- |
| (a) Âm thanh của máy: getDisplayMedia, đo RMS 5 giây khi phát `say` | Chưa thử | — | Lệnh chạy thật chưa được duyệt | — |
| (b) Ghi qua giao diện: Micro và âm thanh của máy, 15 giây, Dừng | Chưa thử | — | Lệnh chạy thật chưa được duyệt | — |
| (b) Lời thoại bằng whisper thật | Chưa thử | — | Lệnh chạy thật chưa được duyệt; máy cũng chưa có whisper thật | — |
| (c) Tóm tắt bằng Ollama thật | Chưa thử | — | Lệnh chạy thật chưa được duyệt | — |

Mỗi bước giới hạn 60 giây. Bước lỗi, hết giờ hoặc bị quyền macOS chặn thì ghi Không đạt kèm lý do rồi đi tiếp, không thử lại.

## Ảnh (khung đỏ là phần cần nhìn)

| Ảnh | Chữ cũ (trước f1) | Chữ mới |
| --- | --- | --- |
| `d1-badge-am-thanh-cua-may.png`: badge hàng "Âm thanh của máy" ở Cài đặt › Quyền của app | "Hỏi mỗi lần ghi" | "Thu khi chọn nguồn này" |
| `d2-toast-bat-dau-ghi.png`: thông báo khi bắt đầu ghi | "Đã bắt đầu ghi micro và âm thanh tab." | "Đã bắt đầu ghi micro và âm thanh của máy." |
| `d3-loi-thoai-whisper.png`: đoạn lời thoại đầu tiên từ whisper thật | — | — |
| `d4-tom-tat-ollama.png`: mục Tổng quan do Ollama thật tạo | — | — |

Ảnh chỉ có khi bước tương ứng chạy tới chỗ chụp.

## Chụp lại

```sh
P4_MACHINE=1 npx playwright test tests/e2e/evidence/p4-machine.spec.ts
```

Cần loa bật tiếng (bước a, b phát `say`), quyền Micro và Ghi màn hình và âm thanh hệ thống cho app chạy test trong Cài đặt hệ thống › Quyền riêng tư và bảo mật. Có `release/mac-arm64/Cú Nốt.app` (`npm run dist:mac`) thì spec mở bản đóng gói, không thì chạy Electron từ mã nguồn như `tests/e2e/electron/launch.ts`. whisper thật lấy từ `resources/whisper` (`bash scripts/fetch-whisper.sh`) hoặc `CU_NOT_WHISPER_BIN`/`CU_NOT_WHISPER_MODEL`. Ollama thật ở `http://127.0.0.1:11434`, dùng model đầu tiên trong `/api/tags`. Các bước kiểm tay xem [docs/desktop.md](../desktop.md#kiểm-tra-âm-thanh-của-máy).
