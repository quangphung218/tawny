# Bản desktop: whisper.cpp đóng gói sẵn

Bản desktop (Electron) tự chạy `whisper-server` của whisper.cpp khi mở app và dùng nó làm cách tạo lời thoại mặc định, không cần cấu hình gì (docs/spec/ban-giao-dev.md mục 5, quyen-va-chinh-sach.md mục 3).

## Build whisper.cpp và tải model

Cần `git`, `cmake`, `curl` và Xcode Command Line Tools (macOS: `brew install cmake`).

```bash
bash scripts/fetch-whisper.sh
```

- Build `whisper-server` từ whisper.cpp theo tag cố định (`WHISPER_TAG`, mặc định trong script), bật Metal trên macOS, link tĩnh → `resources/whisper/bin/whisper-server`.
- Tải model theo `WHISPER_MODEL` (mặc định `ggml-large-v3-turbo-q5_0.bin`, khoảng 550 MB) → `resources/whisper/models/`. Model khác: `WHISPER_MODEL=ggml-small-q5_1.bin bash scripts/fetch-whisper.sh`.
- Binary, mã nguồn và model không được commit (`.gitignore`).

## Đóng gói và chạy

```bash
npm run dist:mac        # release/Cu-Not-<version>-arm64.dmg
```

`electron-builder.yml` chép `resources/whisper` vào `Cú Nốt.app/Contents/Resources/whisper`. Chạy từ mã nguồn (`npm run electron:dev`) thì app dùng thẳng `resources/whisper` trong repo.

## Icon app

Nguồn là SVG 1024×1024 trong `assets/icon/` (3 mẫu, so ở `docs/icon-preview.html`). `npm run dist:mac` tự chạy `npm run icons:build` trước khi đóng gói. Chạy riêng khi đổi mẫu:

```bash
npm run icons:build                                   # mẫu mặc định (SOURCE trong scripts/build-icons.mjs)
npm run icons:build -- assets/icon/cunot-b-wave.svg   # thử mẫu khác
```

Script cần Chromium của Playwright và `iconutil` (macOS), sinh ra `build/icon.icns` (`mac.icon`), `build/icon.png` (cửa sổ và Dock khi `npm run electron:dev`), `build/icons/<cỡ>x<cỡ>.png` từ 16 đến 1024, `public/favicon-16.png`, `public/favicon-32.png`, `public/apple-touch-icon.png`.

## App làm gì khi khởi động

- Tiến trình chính (`electron/whisper.ts`) tìm cổng trống trên `127.0.0.1` (ưu tiên cổng lần trước, lưu ở `userData/whisper.json`) rồi chạy `whisper-server -m <model> --host 127.0.0.1 --port <cổng>`.
- Có nhiều model trong `models/` thì dùng `ggml-large-v3-turbo-q5_0.bin` nếu có, không thì file `ggml-*.bin` đầu tiên theo tên.
- Log của server: `~/Library/Application Support/Cú Nốt/logs/whisper-server.log`.
- Server chết khi app đang chạy thì tự khởi động lại một lần trên cùng cổng. Thoát app (⌘Q) thì server bị tắt (SIGTERM, sau 2 giây là SIGKILL).
- Địa chỉ server được báo cho giao diện qua preload (`window.cuNot.whisper.endpoint`).

Trong giao diện:

- Model chuyển giọng nói mặc định là whisper.cpp; không có lựa chọn Nhận dạng của trình duyệt (Web Speech không chạy trong Electron).
- Ô địa chỉ whisper.cpp ở Model AI hiện địa chỉ server đóng gói. Người dùng tự đổi sang địa chỉ khác thì app gọi địa chỉ đó; để trống, để `http://localhost:8080` hoặc để đúng địa chỉ đóng gói thì gọi server đóng gói.

## Kiểm tra với whisper thật

1. `bash scripts/fetch-whisper.sh` rồi `npm run dist:mac`, mở `release/mac-arm64/Cú Nốt.app` (hoặc cài từ file .dmg).
2. Kiểm tra server đã chạy: `pgrep -fl whisper-server`, và xem log ở trên có dòng `whisper server listening`.
3. Trong app: Ghi âm ngay, nói tiếng Việt khoảng 30 giây, Dừng ghi. Thanh dưới hiện "Đang tạo lời thoại", sau đó có lời thoại tiếng Việt thật (nguồn "whisper.cpp trên máy"). Bước "Đang tóm tắt" cần Ollama hoặc LM Studio đang chạy.
4. Thoát app bằng ⌘Q, rồi `pgrep -fl whisper-server` không còn kết quả.

Chạy không đóng gói: `npm run electron:dev` sau bước 1 cũng tự chạy server từ `resources/whisper`.

Biến môi trường dùng khi thử hoặc test:

- `CU_NOT_WHISPER_BIN`: đường dẫn whisper-server khác; `off` để không chạy server.
- `CU_NOT_WHISPER_MODEL`: đường dẫn file model.

## Test tự động

`tests/e2e/electron/whisper.spec.ts` chạy app với whisper-server giả (`fake-whisper-server.mjs`, nhận cùng tham số và trả JSON như `/inference`) và Ollama giả: ghi rồi dừng thấy "Đang tạo lời thoại" rồi "Đang tóm tắt" (GA-26), server tự khởi động lại khi chết, thoát app thì không còn tiến trình. Các test Electron khác chạy với `CU_NOT_WHISPER_BIN=off`.
