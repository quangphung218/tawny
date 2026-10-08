# Thử trên máy thật P4: âm thanh của máy, whisper và Ollama

Kết quả chạy `tests/e2e/evidence/p4-machine.spec.ts` trên máy thật, không dùng micro giả, whisper giả hay Ollama giả. File này do spec tự viết lại sau mỗi lần chạy, giữ nguyên khối nhận xét viết tay; số đo thô nằm trong [`results.json`](results.json).

## Môi trường

- macOS: ProductName: macOS · ProductVersion: 26.6.2 · BuildVersion: 25G83
- Kiến trúc: arm64
- Electron: 44.6.0
- Bản chạy: Chưa đóng gói (launchApp, chạy Electron từ mã nguồn): thiếu NSAudioCaptureUsageDescription trong Info.plist nên kết quả âm thanh của máy chưa đại diện cho bản phát hành
- Quyền macOS lúc mở app: micro: not-determined, ghi màn hình: denied, desktopCapturer screen: lỗi undefined
- whisper: không có (thiếu resources/whisper và CU_NOT_WHISPER_BIN)
- Giọng `say`: Linh
- Thời điểm chạy: 2026-10-08T15:19:05.337Z

## Kết quả

| Bước | Kết quả | Số đo | Lý do | Ảnh |
| --- | --- | --- | --- | --- |
| (a) Âm thanh của máy: getDisplayMedia, đo RMS 5 giây khi phát `say` | Không đạt | audio track: 0, video track: 0 | getDisplayMedia lỗi (NotAllowedError: Permission denied) | — |
| (b) Ghi qua giao diện: Micro và âm thanh của máy, 15 giây, Dừng | Không đạt | badge: "Thu khi chọn nguồn này" | Hộp "Mic đang bị chặn" thay vì bắt đầu ghi | [`d1-badge-am-thanh-cua-may.png`](d1-badge-am-thanh-cua-may.png) |
| (b) Lời thoại bằng whisper thật | Chưa thử | — | Bước (b) chưa tạo được file ghi âm | — |
| (c) Tóm tắt bằng Ollama thật | Chưa thử | — | GET http://127.0.0.1:11434/api/tags không kết nối được | — |

Mỗi bước giới hạn 60 giây. Bước lỗi, hết giờ hoặc bị quyền macOS chặn thì ghi Không đạt kèm lý do rồi đi tiếp, không thử lại.

### Nhận xét (viết tay, spec giữ lại khi chạy lại)

- Kết quả trên là của lần chạy 2. Tiêu chí chấm (b) đã siết lại sau review: chỉ Đạt khi có toast "Đã bắt đầu ghi micro và âm thanh của máy" và không có toast thất bại. Lần chạy 2 vẫn là Không đạt vì bị chặn trước bước chấm, nên kết quả không đổi.
- Cả (a) và (b) đều bị quyền macOS của tiến trình chạy test chặn, chưa đo được gì về âm thanh. Kết quả này không cho biết app có thu được âm thanh của máy hay không.
- (a) macOS báo quyền Ghi màn hình là `denied`, và `desktopCapturer.getSources` bị lỗi. Vì vậy `electron/main.ts` trả `{}`, renderer nhận `NotAllowedError`.
- (b) Quyền micro đang ở `not-determined`. Lần chạy không có người bấm OK trên hộp hỏi quyền của macOS, nên app hiện hộp "Mic đang bị chặn" và không bắt đầu ghi. Ảnh d1 chụp được: badge mới "Thu khi chọn nguồn này".
- Điều thấy được ở ảnh d1: hàng Micro hiện "Đã cho phép" dù macOS vẫn đang ở `not-determined`. Lý do là handler kiểm tra quyền trong `electron/main.ts` coi "chưa hỏi" là được.
- (c) Lúc chạy, máy không có Ollama ở cổng 11434.
- Để đo được thật: cấp quyền Micro và Ghi màn hình và âm thanh hệ thống cho app chạy test (Terminal hoặc Electron) trong Cài đặt hệ thống › Quyền riêng tư và bảo mật, rồi chạy lại. Hoặc làm theo các bước tay trên bản đóng gói ở [docs/desktop.md](../desktop.md#kiểm-tra-âm-thanh-của-máy).

## Ảnh (khung đỏ là phần cần nhìn)

| Ảnh | Nội dung | Chữ cũ (trước f1) | Chữ mới |
| --- | --- | --- | --- |
| [`d1-badge-am-thanh-cua-may.png`](d1-badge-am-thanh-cua-may.png) | badge hàng "Âm thanh của máy" ở Cài đặt › Quyền của app | "Hỏi mỗi lần ghi" | "Thu khi chọn nguồn này" |
| chưa có (bước chưa chạy tới) | thông báo khi bắt đầu ghi | "Đã bắt đầu ghi micro và âm thanh tab." | "Đã bắt đầu ghi micro và âm thanh của máy." |
| chưa có (bước chưa chạy tới) | đoạn lời thoại đầu tiên từ whisper thật | — | — |
| chưa có (bước chưa chạy tới) | mục Tổng quan do Ollama thật tạo | — | — |

Ảnh chỉ có khi bước tương ứng chạy tới chỗ chụp.

## Chụp lại

```sh
P4_MACHINE=1 npx playwright test tests/e2e/evidence/p4-machine.spec.ts
```

Cần loa bật tiếng (bước a, b phát `say`), quyền Micro và Ghi màn hình và âm thanh hệ thống cho app chạy test trong Cài đặt hệ thống › Quyền riêng tư và bảo mật. Có `release/mac-arm64/Cú Nốt.app` (`npm run dist:mac`) thì spec mở bản đóng gói, không thì chạy Electron từ mã nguồn như `tests/e2e/electron/launch.ts`. whisper thật lấy từ `resources/whisper` (`bash scripts/fetch-whisper.sh`) hoặc `CU_NOT_WHISPER_BIN`/`CU_NOT_WHISPER_MODEL`. Ollama thật ở `http://127.0.0.1:11434`, dùng model đầu tiên trong `/api/tags`. Các bước kiểm tay xem [docs/desktop.md](../desktop.md#kiểm-tra-âm-thanh-của-máy).
