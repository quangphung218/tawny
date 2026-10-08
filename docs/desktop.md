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

- Tiến trình chính (`electron/whisper.ts`) chọn cổng trống trên `127.0.0.1` theo thứ tự: cổng lần trước (lưu ở `userData/whisper.json`), cổng `17821`, cổng trống bất kỳ. Phải bỏ cổng ưu tiên thì log ghi lý do và cổng đã chọn. Sau đó chạy `whisper-server -m <model> --host 127.0.0.1 --port <cổng>`.
- Có nhiều model trong `models/` thì dùng `ggml-large-v3-turbo-q5_0.bin` nếu có, không thì file `ggml-*.bin` đầu tiên theo tên.
- Log của server: `~/Library/Application Support/Cú Nốt/logs/whisper-server.log`.
- Server chết khi app đang chạy thì tự khởi động lại một lần trên cùng cổng. Thoát app (⌘Q) thì server bị tắt (SIGTERM, sau 2 giây là SIGKILL).
- Địa chỉ server được báo cho giao diện qua preload (`window.cuNot.whisper.endpoint`).

Trong giao diện:

- Model chuyển giọng nói mặc định là whisper.cpp; không có lựa chọn Nhận dạng của trình duyệt (Web Speech không chạy trong Electron).
- Ô địa chỉ whisper.cpp ở Model AI hiện địa chỉ server đóng gói. Người dùng tự đổi sang địa chỉ khác thì app gọi địa chỉ đó; để trống, để địa chỉ mặc định `http://127.0.0.1:17821`, địa chỉ mặc định cũ `http://localhost:8080` (dữ liệu lưu từ bản trước) hoặc đúng địa chỉ đóng gói thì gọi server đóng gói.

## Kiểm tra với whisper thật

1. `bash scripts/fetch-whisper.sh` rồi `npm run dist:mac`, mở `release/mac-arm64/Cú Nốt.app` (hoặc cài từ file .dmg).
2. Kiểm tra server đã chạy: `pgrep -fl whisper-server`, và xem log ở trên có dòng `whisper server listening`.
3. Trong app: Ghi âm ngay, nói tiếng Việt khoảng 30 giây, Dừng ghi. Thanh dưới hiện "Đang tạo lời thoại", sau đó có lời thoại tiếng Việt thật (nguồn "whisper.cpp trên máy"). Bước "Đang tóm tắt" cần Ollama hoặc LM Studio đang chạy.
4. Thoát app bằng ⌘Q, rồi `pgrep -fl whisper-server` không còn kết quả.

Chạy không đóng gói: `npm run electron:dev` sau bước 1 cũng tự chạy server từ `resources/whisper`.

Biến môi trường dùng khi thử hoặc test:

- `CU_NOT_WHISPER_BIN`: đường dẫn whisper-server khác; `off` để không chạy server.
- `CU_NOT_WHISPER_MODEL`: đường dẫn file model.

## Kiểm tra âm thanh của máy

Nguồn thu "Micro và âm thanh của máy" không có hộp chọn mỗi lần ghi: tiến trình chính (`electron/main.ts`, `setDisplayMediaRequestHandler`) tự trả màn hình đầu tiên kèm âm thanh hệ thống (`audio: 'loopback'`). Kiểm trên bản đóng gói, vì chỉ bản này có `NSAudioCaptureUsageDescription` trong Info.plist (`electron-builder.yml`, mục `extendInfo`). Thiếu khoá này thì macOS không hỏi quyền thu âm thanh hệ thống, nên kết quả từ `npm run electron:dev` chưa đại diện cho bản phát hành.

1. `npm run dist:mac`, mở `release/mac-arm64/Cú Nốt.app`.
2. Cài đặt › Micro và ghi âm › Nguồn thu: chọn "Micro và âm thanh của máy". Ở Quyền của app, hàng "Âm thanh của máy" hiện "Thu khi chọn nguồn này".
3. Mở một video hoặc cuộc họp có tiếng, hoặc chạy `say "Xin chào, đây là thử thu âm thanh của máy"` trong Terminal.
4. Trang chủ › Ghi âm ngay. Lần đầu macOS hỏi quyền Micro, sau đó hỏi quyền thu âm thanh hệ thống hoặc Ghi màn hình; chọn Cho phép. Thông báo phải là "Đã bắt đầu ghi micro và âm thanh của máy."
5. Ghi khoảng 15 giây rồi Dừng. Mở Ghi âm, nghe lại file: phải có cả tiếng từ loa, không chỉ tiếng micro.
6. Nếu thông báo là "Không thu được âm thanh của máy. Mình chỉ ghi từ micro." hoặc file không có tiếng loa: mở Cài đặt hệ thống › Quyền riêng tư và bảo mật, kiểm tra Cú Nốt có trong Micro và trong Ghi màn hình và âm thanh hệ thống. Bật xong thì thoát hẳn app (⌘Q) rồi mở lại.

Kiểm tự động trên máy thật (phát `say`, đo mức âm, ghi qua giao diện, thử whisper và Ollama thật nếu có): `P4_MACHINE=1 npx playwright test tests/e2e/evidence/p4-machine.spec.ts`. Kết quả và ảnh ở [docs/p4-evidence/README.md](p4-evidence/README.md).

## Test tự động

`tests/e2e/electron/whisper.spec.ts` chạy app với whisper-server giả (`fake-whisper-server.mjs`, nhận cùng tham số và trả JSON như `/inference`) và Ollama giả: ghi rồi dừng thấy "Đang tạo lời thoại" rồi "Đang tóm tắt" (GA-26), server tự khởi động lại khi chết, thoát app thì không còn tiến trình. Các test Electron khác chạy với `CU_NOT_WHISPER_BIN=off`.
