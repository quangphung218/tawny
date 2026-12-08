# Bản desktop: tham chiếu kỹ thuật

Trang này mô tả chi tiết bản desktop (Electron) cho người phát triển: whisper.cpp đóng gói sẵn, cách đóng gói và kiểm bản `.app`, menubar và popup nổi, kết nối model AI trên mạng, `tawny-helper` (âm thanh của máy, lịch, phát hiện app họp), người nói trong lời thoại, agent CLI trên máy, cách kiểm thủ công. Cài đặt và các lệnh thường dùng nằm ở [phat-trien.md](phat-trien.md); hướng dẫn cho người dùng ở [huong-dan-su-dung.md](huong-dan-su-dung.md).

Bản desktop đóng gói `whisper-server` của whisper.cpp và dùng nó làm cách tạo lời thoại mặc định, không cần cấu hình gì (docs/spec/ban-giao-dev.md mục 5, quyen-va-chinh-sach.md mục 3). Lúc mở app chỉ chọn cổng; server chạy khi có request đầu tiên (bắt đầu ghi, hay Tạo lại lời thoại: thanh xử lý báo "Đang nạp model…", khoảng 0,5 giây) và tắt sau 10 phút không có request, để model 289–627 MB không nằm trong bộ nhớ cả ngày (#88, `electron/whisper-demand.ts`).

## Build whisper.cpp và tải model

Cần `git`, `cmake`, `curl` và Xcode Command Line Tools (macOS: `brew install cmake`).

```bash
bash scripts/fetch-whisper.sh
```

- Build `whisper-server` từ whisper.cpp theo tag cố định (`WHISPER_TAG`, mặc định trong script), bật Metal trên macOS, link tĩnh → `resources/whisper/bin/whisper-server`.
- Tải model theo `WHISPER_MODEL` (mặc định `ggml-large-v3-turbo-q5_0.bin`, khoảng 550 MB) → `resources/whisper/models/`. Model khác: `WHISPER_MODEL=ggml-small-q5_1.bin bash scripts/fetch-whisper.sh`.
- Tải model VAD `ggml-silero-v5.1.2.bin` (huggingface.co/ggml-org/whisper-vad) → `resources/whisper/vad/`.
- Binary, mã nguồn và model không được commit (`.gitignore`).

## Đóng gói và chạy

```bash
npm run dist:mac        # release/Tawny-<version>-mac-arm64.dmg
npm run dist:linux      # release/Tawny-<version>-linux-x64.AppImage, .deb (chạy trên Linux)
npm run dist:win        # release/Tawny-<version>-win-x64.exe (chạy trên Windows)
```

`npm run dist:mac` chạy `scripts/whisper-bundle.mjs`, `scripts/build-native.mjs` và `scripts/fetch-diarize.mjs` mỗi script hai lần (trước và sau `electron-builder`), rồi chạy thử app:

1. Trước khi build: lấy `whisper-server` từ `resources/whisper/bin` (`fetch-whisper.sh`), không có thì từ `resources/whisper-dev/bin` (`whisper:dev`). Lấy model VAD từ `vad/` theo cùng thứ tự, kiểm SHA-256. Chép binary, các thư viện ngoài hệ thống mà binary cần (ví dụ `libomp` của Homebrew, đổi đường dẫn sang `@executable_path` rồi ký ad-hoc lại) và model VAD vào `resources/whisper-bundle/` (không commit). Không chép model whisper (#56): người dùng tải trong app, xem [Model whisper tải thêm](#model-whisper-tải-thêm).
2. Trước khi build: `scripts/build-native.mjs` build `tawny-helper` từ `native/tawny-helper/*.swift` (`xcrun swiftc`, `arm64-apple-macos13.0`), ký ad-hoc với hardened runtime và `build/entitlements.mac.plist` vào `resources/native/` (không commit), rồi chạy `tawny-helper audio-tap --probe`. Thiếu Xcode Command Line Tools hay `swiftc` thì dừng và in `xcode-select --install`.
3. Trước khi build: `scripts/fetch-diarize.mjs` tải model segmentation pyannote-3.0 và embedding 3D-Speaker CAM++ của sherpa-onnx vào `resources/diarize/`, và gói `sherpa-onnx-v1.13.8-osx-arm64-shared-no-tts.tar.bz2` (release chính thức của k2-fsa/sherpa-onnx) vào `resources/diarize-src/`; cả hai không commit, kiểm SHA-256 cố định trong script, file đã khớp thì không tải lại. Script chép `bin/sherpa-onnx-offline-speaker-diarization` cùng các thư viện ngoài hệ thống mà nó cần vào `resources/diarize/bin/` (đổi đường dẫn sang `@executable_path`, ký ad-hoc lại). `electron-builder.yml` chỉ chép `bin/` vào `Tawny.app/Contents/Resources/diarize`; hai file model chỉ dùng lúc dev và lúc kiểm (#56).
4. Sau `electron-builder`: kiểm `release/mac-arm64/Tawny.app/Contents/Resources/whisper` có `bin/whisper-server` chạy được, không có `ggml-*.bin` nào trong `models/` (#56), có `vad/ggml-silero-v5.1.2.bin`, mọi thư viện ngoài hệ thống nằm cạnh binary, rồi in danh sách file.
5. Sau đó: kiểm `Tawny.app/Contents/Resources/native/tawny-helper` là arm64, in minos (`otool -l`) và dừng nếu lớn hơn 13.0, đã ký và `audio-tap --probe` in đúng một dòng JSON. Kết quả `{"ok":false,"kind":"permission",…}` vẫn đạt: quyền thu âm thanh hệ thống tính cho app chạy lệnh (Terminal), không phải `Tawny.app`.
6. Sau đó: `scripts/fetch-diarize.mjs --check-app` kiểm `Tawny.app/Contents/Resources/diarize` không có file `.onnx` nào (#56), `bin/sherpa-onnx-offline-speaker-diarization` là arm64, mọi thư viện ngoài hệ thống mà binary cần nằm trong `bin/` (`otool -L`) và mọi file có chữ ký hợp lệ (`codesign --verify --strict`). Rồi chạy binary đó trên 1 giây im lặng bằng đúng code của app (`dist-electron/diarize-worker.js`), với model ở `resources/diarize` của máy build (kiểm SHA-256 trước). Thiếu gì thì dừng (mã thoát 1), in thiếu gì và lệnh để có (`node scripts/fetch-diarize.mjs`).
7. Cuối cùng `scripts/check-packaged-launch.mjs` đọc Electron fuses của `Tawny.app` (phải tắt RunAsNode, NODE_OPTIONS, `--inspect`; bật OnlyLoadAppFromAsar và kiểm hash ASAR, xem `electronFuses` trong `electron-builder.yml`), lệch thì dừng. Rồi chạy file thực thi trong `Tawny.app` (dữ liệu ghi vào thư mục tạm qua `--user-data-dir`: bản đóng gói bỏ qua `TAWNY_USER_DATA`), đợi 10 giây, rồi tắt app. App phải còn chạy và đã có tiến trình `Helper (Renderer)` (cửa sổ đã mở). App chết sớm thì lệnh dừng (mã thoát 1), in mã thoát, log và tóm tắt crash report mới nhất trong `~/Library/Logs/DiagnosticReports`.

Chạy thử riêng một bản đã có: `node scripts/check-packaged-launch.mjs /Applications/Tawny.app --seconds 10`.

Tên gói là `Tawny.app` (`productName: Tawny` trong `electron-builder.yml`), file thực thi `Contents/MacOS/Tawny`, helper `Tawny Helper …`, tên hiển thị Tawny (`CFBundleDisplayName`). Đừng đặt `productName` có dấu: bản đóng gói thoát ngay lúc nạp main (SIGTRAP). Chỉ đổi tên file thực thi thì chưa đủ.

App đóng gói không mở được (crash ngay lúc khởi động) thì chạy:

```bash
bash scripts/diagnose-packaged-launch.sh [đường/dẫn/Tawny.app]
```

Script in chữ ký, entitlements, fuse, so hash ASAR trong `Info.plist` với `app.asar`, kiểm tên có dấu (NFC/NFD), rồi chạy thử từng bản sao của app trong thư mục tạm: ký lại như electron-builder (đối chứng), tắt fuse ASAR integrity, bỏ hardened runtime, thêm `allow-unsigned-executable-memory`, bỏ whisper, đổi tên file thực thi không dấu, build lại với `productName` không dấu (`SKIP_REBUILD=1` để bỏ bước này). Cuối cùng in bảng ĐẠT/LỖI và cách đọc. App gốc không bị sửa.

Thiếu binary, thiếu model, model sai SHA-256 hay thư viện không tìm thấy thì lệnh dừng (mã thoát 1), in thiếu gì và lệnh để có, ví dụ:

```text
✗ Chưa đóng gói được: thiếu whisper.cpp cho bản desktop.
  - whisper-server (không có ở resources/whisper/bin/whisper-server hay resources/whisper-dev/bin/whisper-server)
  Cách sửa:
    WHISPER_MODEL=ggml-small-q5_1.bin bash scripts/fetch-whisper.sh
```

`whisper:dev` không build binary khi máy đã có `whisper-server` có Metal trong `PATH` (Homebrew), nên bản đó không được đóng gói; khi đó dùng `fetch-whisper.sh` để có binary tĩnh trong `resources/whisper/bin`. Đóng gói model khác: `WHISPER_MODEL=ggml-large-v3-turbo-q5_0.bin npm run dist:mac`.

`electron-builder.yml` chép `resources/whisper-bundle` vào `Tawny.app/Contents/Resources/whisper`. Chạy từ mã nguồn (`npm run electron:dev`) thì app dùng bản của `npm run whisper:dev` nếu có (mục [Chạy dev với whisper.cpp trên máy](#chạy-dev-với-whispercpp-trên-máy)), không thì dùng thẳng `resources/whisper` trong repo.

## Thư mục dữ liệu và key

Tawny dùng origin `app://tawny`, khoá localStorage `tawny-v1`, IndexedDB `tawny-audio` và thư mục dữ liệu mặc định của Electron theo `productName`: `~/Library/Application Support/Tawny` (Linux `~/.config/Tawny`, Windows `%APPDATA%\Tawny`).

API key của nhà cung cấp trên mạng mã hoá bằng `safeStorage`. Trên macOS và Linux, khoá giải mã nằm trong Keychain (libsecret) tên `<productName> Safe Storage`. Khoá đó bị xoá hay tạo lại (đặt lại Keychain, đổi tên app) thì key đã lưu không giải mã được. App báo rõ (`electron/secret-read.ts`, `src/desktop/key-notice.ts`): thông báo lúc mở app nêu tên nhà cung cấp và link tới Model AI; ô API key ở Model AI ghi key cũ không đọc được nữa; kiểm kết nối báo cùng lý do. Lưu key mới thì hết báo. Windows (DPAPI, khoá nằm trong `Local State` của userData) không bị.

## Linux và Windows

`npm run dist:linux` (AppImage, deb, x64) và `npm run dist:win` (NSIS, x64) chạy cùng các bước với `dist:mac`, trừ icon và helper:

- whisper.cpp: `bash scripts/fetch-whisper.sh` build `whisper-server` v1.7.6 bằng cmake, link tĩnh, tắt `GGML_NATIVE` (bản build chạy trên CPU có AVX2, không phụ thuộc CPU của máy build) và OpenMP (không cần `libgomp`). Windows dùng CRT tĩnh (`/MT`), không cần Visual C++ Redistributable; script chạy trong Git Bash. `whisper-bundle.mjs` chép binary tĩnh, Linux kiểm thêm bằng `ldd`.
- Tách người nói: `fetch-diarize.mjs` tải bản dựng sẵn sherpa-onnx v1.13.8 của k2-fsa cho từng OS (`linux-x64-shared-no-tts`, `win-x64-shared-MT-Release-no-tts`), kiểm SHA-256, chép binary và thư viện onnxruntime cạnh nó vào `resources/diarize/bin` (Linux đọc thư viện qua RUNPATH `$ORIGIN`, Windows đọc DLL cạnh `.exe`). Model giống hệt bản macOS.
- `tawny-helper` chỉ có trên macOS. `build-native.mjs` in "bỏ qua" trên OS khác; `--check-app` kiểm bản đóng gói không chứa helper (`extraResources` của helper nằm trong `mac:`). Preload chỉ đưa `sysAudio`, `calendar`, `meetingDetect` cho renderer trên macOS, nên app không gọi helper, không hỏi lịch định kỳ, không ghi log lỗi lặp. Cài đặt ẩn mục Lịch, Cuộc họp trong lịch, Nhắc trước, App họp dùng micro, Popup nổi (`macOnlyHidden`, `src/config/platform.ts`). Windows vẫn thu âm thanh của máy qua `getDisplayMedia` (loopback); Linux không có loopback trong Chromium nên ẩn thêm lựa chọn "Micro và âm thanh của máy".
- Kiểm bản đóng gói: `whisper-bundle.mjs`, `build-native.mjs`, `fetch-diarize.mjs --check-app` và `check-packaged-launch.mjs` đọc đường dẫn theo OS từ `scripts/app-layout.mjs` (`release/linux-unpacked/tawny`, `release/win-unpacked/Tawny.exe`). `check-packaged-launch.mjs` kiểm fuse, `LICENSE` và `THIRD_PARTY_NOTICES.md` trong thư mục tài nguyên, rồi mở app; Linux không màn hình chạy dưới `xvfb-run -a`, Windows đọc tiến trình qua PowerShell.

CI: job `package-smoke` (`.github/workflows/ci.yml`) build `--dir` trên macOS, Ubuntu 22.04, Windows rồi chạy `check-packaged-launch.mjs`, khi push main hoặc PR đổi `electron/**`, `scripts/**`, `electron-builder.yml`, `package*.json`. Bản smoke không có whisper và model (app chạy được khi thiếu chúng).

## Phát hành và cập nhật tự động

Đẩy tag `v<version>` (trùng `version` trong `package.json`, có mục `## [<version>]` trong `CHANGELOG.md`) thì `.github/workflows/release.yml` build 3 OS song song, kiểm từng bản đóng gói, rồi tạo GitHub Release **draft** kèm DMG, zip, AppImage, deb, exe, `latest*.yml`, `.blockmap` và `SHA256SUMS.txt`. Ghi chú lấy từ `CHANGELOG.md` (`scripts/release-notes.mjs`) cộng cách mở bản chưa ký. Workflow không dùng secret nào ngoài `GITHUB_TOKEN`, chỉ job publish có `contents: write`, action ghim theo SHA. Bấm Publish trên GitHub là phát hành; draft thì app không thấy.

Cập nhật trong app (`electron/updater.ts`, quyết định ở `electron/update-policy.ts`, electron-updater với `publish: github`):

| Bản cài | Có bản mới thì |
| --- | --- |
| Windows (NSIS), Linux AppImage | Tải nền, xong hiện "Restart to update". Người dùng chọn lúc khởi động lại; đang ghi âm thì từ chối và báo dừng ghi trước. |
| macOS | Chỉ báo, nút Download mở trang release. Squirrel.Mac từ chối app chỉ ký ad-hoc, nên không gọi `quitAndInstall`. Khi có Developer ID và notarize: đổi `updateMode` cho `darwin` sang `install` (target `zip` đã có để sinh `latest-mac.yml`). |
| Linux deb | Chỉ báo, nút Download. Không tự cài vì cần quyền root. |

Kiểm 30 giây sau khi mở rồi mỗi 6 giờ, chỉ khi công tắc "Check for updates automatically" (Cài đặt › Updates, lưu ở `userData/updates.json`, mặc định bật) đang bật; "Check now" kiểm ngay. App chỉ gọi `https://github.com/quangphung218/tawny/releases`, không gửi dữ liệu nào khác. electron-updater kiểm sha512 theo `latest*.yml`; bản bằng hay thấp hơn bản đang chạy bị bỏ qua (`isNewer`, `allowDowngrade: false`). Lỗi mạng lúc tự kiểm thì im lặng, lần sau thử lại. Chạy từ mã nguồn (không có `app-update.yml`) thì mục Updates hiện "not available". Chữ của mục này nằm ở vùng `updates` của từ điển (`src/i18n/en/updates.ts`, `src/i18n/vi/updates.ts`), gọi qua `t()`.

## Icon app

Nguồn là SVG 1024×1024 trong `assets/icon/` (3 mẫu, so ở `docs/icon-preview.html`). `npm run dist:mac` tự chạy `npm run icons:build` trước khi đóng gói. Chạy riêng khi đổi mẫu:

```bash
npm run icons:build                                   # mẫu mặc định (SOURCE trong scripts/build-icons.mjs)
npm run icons:build -- assets/icon/tawny-b-wave.svg   # thử mẫu khác
```

Script cần Chromium của Playwright và `iconutil` (macOS), sinh ra `build/icon.icns` (`mac.icon`), `build/icon.png` (cửa sổ và Dock khi `npm run electron:dev`), `build/icons/<cỡ>x<cỡ>.png` từ 16 đến 1024, `public/favicon-16.png`, `public/favicon-32.png`, `public/apple-touch-icon.png`.

Icon menubar vẽ từ `assets/icon/tray.svg` (không ghi) và `assets/icon/tray-rec.svg` (đang ghi), đơn sắc đen trên nền trong. Cùng lệnh sinh ảnh template `public/tray/trayTemplate.png` (16px), `trayTemplate@2x.png` (32px), `trayRecTemplate.png`, `trayRecTemplate@2x.png`; Vite chép chúng vào `dist/tray/`.

## App làm gì khi khởi động

- Tiến trình chính (`electron/whisper.ts`) chọn cổng trống trên `127.0.0.1` theo thứ tự: cổng `17821`, cổng lần trước (lưu ở `userData/whisper.json`), cổng trống bất kỳ. `17821` trống lại thì lần mở sau quay về `17821`. Phải bỏ cổng ưu tiên thì log ghi lý do và cổng đã chọn. Mọi cổng đều bận thì log ghi rõ đã thử những cổng nào, app không chạy server. Sau đó chạy `whisper-server -m <model> --host 127.0.0.1 --port <cổng> --request-path /<32 ký tự hex> -nc --suppress-nst --vad -vm <model VAD>`. Đường dẫn `--request-path` sinh ngẫu nhiên mỗi lần mở app, giữ nguyên khi server tự khởi động lại; địa chỉ báo cho renderer là `http://127.0.0.1:<cổng>/<đường dẫn>`, log ghi `/<ẩn>` thay cho đường dẫn. whisper.cpp trả `Access-Control-Allow-Origin: *` và có `/load` nạp model từ đường dẫn bất kỳ, nên không có đường dẫn này thì trang web khác không gọi được server (#77). Không có `vad/ggml-silero-v5.1.2.bin` (hay file ở `TAWNY_WHISPER_VAD`) thì bỏ `--vad -vm`.
- Chọn model theo thứ tự: `TAWNY_WHISPER_MODEL` (chỉ khi chạy từ mã nguồn), model người dùng chọn ở Model AI (`userData/whisper-model.json`, file nằm trong `userData/models/whisper/`, xem [Model whisper tải thêm](#model-whisper-tải-thêm)), model đóng gói (bản cài từ #56 không có; còn khi chạy từ mã nguồn với `resources/whisper/models`), rồi model đã tải trong `userData/models/whisper/`. Trong một thư mục, dùng `ggml-large-v3-turbo-q5_0.bin` nếu có, không thì file `ggml-*.bin` đầu tiên theo tên (`.part` không tính). Model VAD nằm ở `vad/`, không đặt vào `models/`.
- Chưa có model nào: vẫn chọn cổng và đường dẫn bí mật (renderer có địa chỉ), nhưng không chạy server; request tới server bị từ chối như khi server không lên. Renderer xếp ghi chú vào hàng chờ (mục [Model whisper tải thêm](#model-whisper-tải-thêm)).
- Mỗi lần tạo lời thoại, renderer gửi thêm `no_context=true`, `suppress_nst=true` (có tác dụng cả với server người dùng tự chạy). Khi ghép lời thoại (`whisperLines`, `src/transcript/whisper.ts`), app bỏ đoạn có `no_speech_prob > 0.6` và `avg_logprob < -1`, và bỏ đoạn lặp lại đoạn liền trước (so không kể hoa thường, dấu câu, chữ số; câu từ 3 chữ trở lên). File im lặng thì không có đoạn nào.
- Log của server: `<userData>/logs/whisper-server.log`. Electron đặt `userData` theo `productName` trong `package.json` (`Tawny`), không có thì theo `name`. Máy mới: `~/Library/Application Support/Tawny/logs/whisper-server.log` (Linux `~/.config/Tawny`, Windows `%APPDATA%\Tawny`). Hộp lỗi whisper trong app lấy đường dẫn này từ tiến trình chính (`window.tawny.whisper.log`).
- Server chết khi app đang chạy thì tự khởi động lại một lần trên cùng cổng. Thoát app (⌘Q) thì server bị tắt (SIGTERM, sau 2 giây là SIGKILL).
- Địa chỉ server và đường dẫn log được báo cho giao diện qua preload (`window.tawny.whisper.endpoint`, `window.tawny.whisper.log`).
- Trên macOS app chạy nền khi đóng cửa sổ, có icon menubar và popup nổi, xem [Menubar, popup và chạy nền](#menubar-popup-và-chạy-nền).

Trong giao diện:

- Model chuyển giọng nói mặc định là whisper.cpp; không có lựa chọn Nhận dạng của trình duyệt (Web Speech không chạy trong Electron).
- Ô địa chỉ whisper.cpp ở Model AI hiện địa chỉ server đóng gói. Server đóng gói không chạy trên cổng `17821` (cổng bận) thì ô hiện cổng app đã tự chọn. Người dùng tự đổi sang địa chỉ khác thì app gọi địa chỉ đó; để trống, để địa chỉ mặc định `http://127.0.0.1:17821`, địa chỉ mặc định của các bản trước (dữ liệu lưu từ bản cũ) hoặc đúng địa chỉ đóng gói thì gọi server đóng gói.
- Bản web không có server đóng gói: ô địa chỉ whisper.cpp mặc định là `http://127.0.0.1:17821`, khớp lệnh hướng dẫn `whisper-server ... --host 127.0.0.1 --port 17821` hiện ngay dưới ô.

## Lời thoại trực tiếp

Bản desktop với whisper.cpp chép lời trong lúc ghi (#61), thay cho chép cả file sau khi dừng. Bản web giữ cách cũ.

- `src/recording/live-tap-worklet.ts`: AudioWorklet nhận đồ thị trộn 2 kênh (micro, máy) hoặc chỉ micro, hạ về 16 kHz, gửi khối 100 ms về renderer. `src/recording/live-tap.ts` nối vào `capture.ts` và gửi từng đoạn tới whisper-server (`whisperSegment`, cùng form với chạy cả file).
- `src/transcript/segmenter.ts` chia đoạn theo luật của Minuta: bước 32 ms, mở đoạn lùi 256 ms, đóng sau 800 ms im, bỏ đoạn dưới 192 ms tiếng, cắt ở 25 giây. Tiếng hay im theo RMS so với sàn tiếng ồn tự học (tối thiểu 0,01).
- `src/transcript/live.ts` (`LiveSession`): một request một lúc, theo thứ tự. Hàng đợi rỗng thì mỗi giây gửi tối đa 12 giây cuối của đoạn đang mở để hiện dòng xám (`showInterim`). Mỗi đoạn qua `whisperLines` (lọc đoạn im, lọc câu lặp, kể cả câu lặp dòng cuối của đoạn trước) rồi `appendLine` với mốc trong file. Tạm dừng thì đóng đoạn đang mở và bỏ mẫu lúc dừng, nên mốc khớp file ghi.
- Lúc bắt đầu ghi app nạp sẵn whisper-server. Dừng ghi: lưu file và xoá bản ghi dở như cũ, rồi chép đoạn cuối ("Đang chép đoạn cuối…", tối đa 60 giây) trước khi tóm tắt hay mở Xem lại. Trong lúc đó Tạo lại lời thoại bị chặn.
- Xong mà không lỗi và có dòng: `tsource = 'whisper-local'`, `whisper.live = true`; dòng liền nhau cùng người nói cách ≤ 1,5 giây được gộp. Bật Tách người nói thì gộp sau khi tách (`whisper.post`, `postLive` trong `whisper.ts`: giải mã file lấy kênh máy, tách, gộp, xoá file nếu chọn, tóm tắt). Chép cả file (Tạo lại lời thoại, file tải lên) không gộp dòng.
- Lỗi giữa chừng hay không ra dòng nào: giữ `whisper-pending`, sau khi dừng chạy cả file như trước.
- Ưu tiên đoạn trực tiếp khi đang chép cả file ghi chú khác (phần còn lại của #61), không chạy server thứ hai: mọi request `/inference` của renderer đi qua `src/transcript/whisper-gate.ts`, một request một lúc. Đoạn live đã đóng đi trước; đoạn live vừa xong thì chờ hết lượt macrotask đó mới trao lượt cho đoạn file, để đoạn live kế trong hàng đi liền. Dòng xám chỉ gửi khi không ai giữ hay chờ lượt. Bản desktop chia lượt chép cả file thành đoạn ≤ 30 giây, cắt ở khung im nhất trong 8 giây cuối (`whisper-chunks.ts`), gộp kết quả rồi chạy `whisperLines` một lần trên cả file; đoạn live chờ nhiều nhất một đoạn file. Bản web gửi một request cả file như cũ. `tests/unit/whisper-gate-guard.test.ts` chặn chỗ gọi `/inference` mới không qua gate; `tests/e2e/electron/live-priority.spec.ts` đo bằng server giả xử lý lần lượt (`FAKE_WHISPER_SERIAL=1`, `FAKE_WHISPER_MS_PER_S`).
- Chưa làm: đo trên máy thật tiêu chí "dòng hiện trong khoảng 3 giây" và "dừng sau 30 phút ra đủ lời thoại trong 10 giây" (test chỉ dùng whisper-server giả), và thời gian một đoạn 30 giây với large-v3-turbo (độ trễ thêm tối đa của đoạn live khi đang chép cả file).

## Model whisper tải thêm

Bản cài không có model whisper hay model tách người nói (#56). Spec viết cho bản có model đóng gói; bản desktop khác spec ở chỗ này.

| Model | Cỡ | Nằm ở |
| --- | --- | --- |
| whisper `tiny`, `base-q5_1`, `small-q5_1` (Nên dùng), `medium-q5_0`, `large-v3-turbo-q5_0`, `large-v3-turbo` | 75 MB, 60 MB, 190 MB, 540 MB, 550 MB, 1,6 GB | `<userData>/models/whisper/ggml-*.bin` |
| Tách người nói: pyannote segmentation-3.0 và 3D-Speaker CAM++ | khoảng 36 MB cả hai | `<userData>/models/diarize/*.onnx` |

`<userData>` trên macOS là `~/Library/Application Support/Tawny`. Xoá model whisper bằng nút Xoá trong bảng (model đang dùng thì chọn model khác trước); model tách người nói thì xoá thư mục `models/diarize` khi app đã tắt.

Model AI › Chuyển giọng nói thành chữ có bảng model whisper (#56, `electron/whisper-download.ts`, `src/desktop/whisper-models.ts`, trạng thái dùng chung ở `src/desktop/model-status.ts`). Bảng chỉ hiện khi ô địa chỉ whisper.cpp đang trỏ tới server đóng gói. Chưa có model thì bảng có dòng "Chưa có model chép lời".

- Danh mục cố định trong `electron/whisper-models.ts`: tên, cỡ, chất lượng, tốc độ, URL ở huggingface.co/ggerganov/whisper.cpp, SHA-256 (cùng bảng với `scripts/whisper-dev-env.mjs`). `small-q5_1` có nhãn Nên dùng.
- Chỉ tải khi người dùng bấm Tải. Tải vào `<file>.part`, dùng `Range` để tiếp tục (Tạm dừng, mất mạng, hay tắt app giữa chừng). Tải xong thì kiểm SHA-256 rồi mới đổi tên; sai thì xoá và báo file hỏng. Mỗi model chỉ có một lượt tải.
- Tải tiếp khi mở app (`electron/model-intent.ts`): `userData/models/downloads.json` ghi lượt tải người dùng đã bấm mà chưa xong. Bỏ khỏi file khi Tạm dừng, Huỷ, tải xong, SHA-256 sai, máy chủ từ chối; giữ khi mất mạng hay tắt app giữa chừng. Mở app thì tải tiếp đúng các lượt còn trong file. Tạm dừng rồi tắt app thì mở lại vẫn Tạm dừng. File hỏng thì bỏ qua.
- Tải xong model đầu tiên khi app chưa có model nào: tự dùng model đó. Hai lượt xong cùng lúc thì chỉ lượt xong trước được dùng.
- Dùng model này: lưu lựa chọn vào `userData/whisper-model.json`. Server đang chạy model cũ thì dừng hẳn (không tự chạy lại) và giữ cổng như khi tắt vì rảnh; request sau chạy server với model mới, cùng cổng, cùng `--request-path`. Model đóng gói vẫn chọn lại được, không xoá được.
- Đang tạo lời thoại thì app chặn Dùng model này và Xoá: request tới server đang chạy sẽ bị cắt. Model đang dùng không có nút Xoá.
- Xoá toàn bộ dữ liệu: dừng lượt tải, xoá `downloads.json`, bỏ lựa chọn. Có model đóng gói thì quay về nó; không có thì lần mở sau dùng model đã tải trong `models/whisper`. File model đã tải được giữ lại (không phải dữ liệu cá nhân).

Hàng chờ chép lời (`src/transcript/queue.ts`):

- Dùng server đóng gói mà chưa có model: Tạo lời thoại (sau khi ghi, ở Xem lại, ở nút trong ghi chú, nhập file) không gọi server. Ghi chú giữ `tsource: 'whisper-pending'` và có `whisperQueue` (tóm tắt sau, xoá file sau). Hộp "Chưa có model chép lời" mời tải model nên dùng; đang tải thì chỉ báo sẽ tự chạy. Lời thoại trực tiếp (#61) không bật.
- Model sẵn sàng (tải xong, chọn model, hay lúc mở app đã có): chép lời lần lượt, ghi chú cũ trước, chạy nền. Đang xử lý ghi chú khác thì chờ. Người dùng đã đổi sang server tự chạy thì để nguyên hàng chờ. Ghi chú mất file ghi âm thì bỏ khỏi hàng chờ.
- Tự xoá file ghi âm quá hạn bỏ qua ghi chú đang chờ: đó là bản duy nhất của cuộc họp.
- Thẻ Bắt đầu (first-run) có mục "Model chép lời" với nút Tải về và tiến độ. Tiến độ chỉ vá khung đó, không vẽ lại màn chính.

Model tách người nói (`electron/diarize-models.ts`): bật Tách người nói ở Cài đặt thì tải hai file onnx bằng cùng trình tải (Range, SHA-256, `downloads.json`). Dòng trạng thái dưới công tắc có nút Tải về hay Huỷ. Người đã bật từ bản trước thấy "Chưa tải" kèm nút Tải về; không tự tải.

## Onboarding và tóm tắt nhanh

- Onboarding 4 bước (#65): Tên, Quyền riêng tư, Thử micro, AI tóm tắt. Bước micro đạt khi đo được đủ 6 khung có tiếng; bị từ chối thì chỉ cách mở quyền (nút Mở Cài đặt hệ thống trên macOS và Windows). Bước AI dò Ollama và LM Studio trên máy (chỉ gọi `/api/tags` và `/v1/models`), bấm một model là dùng. Bỏ qua bước nào thì thẻ Bắt đầu ở Trang chủ ghi lại mục đó cho tới khi xong. Bản web không tự dò, có nút Tìm AI trên máy.
- Tóm tắt nhanh khi chưa có AI (#66, `src/ai/local-summary.ts`): ghi xong mà chưa chọn model thì app tự tóm tắt bằng quy tắc trên máy (chọn câu, câu có chốt/quyết định, câu có việc cần làm và hạn), không gọi mạng. Bản này ghi `enhanced.by.provider = 'local'`, có nhãn "Tóm tắt nhanh trên máy, chưa dùng AI" và nút Tóm tắt lại bằng AI. Ghi chú đã có bản AI thì không tự thay bằng bản nhanh.

## Hỏi nhiều cuộc họp

Ngoài spec (`docs/spec/` chỉ có Hỏi đáp trong một ghi chú); anh giao qua issue #64. Có ở cả bản web và desktop.

- Khung "Hỏi nhiều cuộc họp" ở Trang chủ (mọi ghi chú) và ở màn Ghi chú khi đang lọc thư mục hay nhãn (đúng các ghi chú đang hiện, cùng hàm lọc `notesInView()` với danh sách). Code ở `src/ai/ask.ts` (xếp hạng, gói ngữ cảnh) và `src/screens/ask.ts` (khung hỏi, gọi model).
- Chọn ghi chú: khớp từ khoá của câu hỏi trên `noteSearchText` (tên cuộc họp nặng gấp 3) cộng điểm gần đây; câu không có từ khoá thì xếp theo ngày. Gói theo thứ hạng: lượt 1 lấy tóm tắt (hoặc ghi chú tay, hoặc vài dòng lời thoại khi chưa có gì khác), lượt 2 lấy đoạn lời thoại quanh chỗ khớp. Không vượt ngân sách: Ollama và nhà cung cấp trên mạng dùng trần 16K token của `llm.ts`, API tương thích OpenAI trên máy giữ 16 000 ký tự như Hỏi đáp trong ghi chú.
- Câu trả lời trích `[k]`, app đổi thành link "Tên cuộc họp, ngày" mở ghi chú; không trích số nào thì ghi "Cuộc họp đã dùng". Bỏ bớt cuộc họp vì hết chỗ thì ghi "Đã tìm k/N cuộc họp". Ghi chú nguồn đã xoá thì hiện tên kèm "(đã xoá)", không link.
- Lịch sử theo phạm vi ở `state.ask` (tối đa 40 tin mỗi phạm vi), không ghi vào Hỏi đáp của ghi chú nào. Dữ liệu cũ không có `ask` thì tạo khi hỏi.
- Dùng model Hỏi đáp như trong ghi chú; Chỉ trên máy chặn model trên mạng ở `llmChat`. Chưa chọn model thì hộp chỉ tới Model AI. Chưa làm: trả lời bằng tìm từ khoá khi không có AI.

## Menubar, popup và chạy nền

Ghi âm, phát hiện app họp và hẹn giờ tự dừng đều chạy trong renderer của cửa sổ chính. Tiến trình chính chỉ giữ cho renderer sống khi cửa sổ đóng, vẽ icon menubar, hiện popup và chuyển tiếp sự kiện máy ngủ.

### Cửa sổ chính ẩn khi đóng

- Trên macOS, bấm đóng (nút đỏ, ⌘W) chỉ ẩn cửa sổ (`shouldHideOnClose`, `electron/window-life.ts`); renderer không bị huỷ. Cửa sổ đang toàn màn hình thì thoát toàn màn hình rồi mới ẩn.
- Cờ `quitting` (`electron/main.ts`) bật ở `before-quit` (⌘Q, Thoát Tawny trên menubar, `app.quit()`): khi đó cửa sổ đóng thật. Đang ghi thì `will-prevent-unload` hỏi "Ở lại / Vẫn đóng"; chọn Ở lại thì `quitting` về `false`, lần đóng sau lại chỉ ẩn.
- Thoát có hạn chót 10 giây (`QUIT_LIMIT_MS`, `createQuitDeadline` trong `electron/window-life.ts`, #137), đếm từ `before-quit` đầu tiên. Renderer không trả lời `beforeunload` hay một bước `will-quit` không xong thì app ghi bước đang dừng vào `userData/logs/quit.log`, ghi Local Storage xuống đĩa rồi `app.exit(0)`; tiến trình con (helper, whisper-server, tách người nói) được tắt ở `process.on('exit')`. Hạn đủ cho chờ viết lại Local Storage (5 giây) và tắt whisper-server (2 giây). Hộp "Ở lại / Vẫn đóng" dừng hạn chót; chọn Vẫn đóng thì đếm lại đủ 10 giây, chỉ khi đang thoát thật (không phải tải lại trang hay đóng cửa sổ ngoài macOS).
- Bấm icon trên Dock (`activate`) hay Mở Tawny trên menubar gọi `showMainWindow()`: hiện lại đúng cửa sổ đang ẩn, không tạo cửa sổ thứ hai.
- Cửa sổ chính đặt `backgroundThrottling: false` để hẹn giờ (đồng hồ ghi, tự dừng 3 giây, đếm im lặng) không bị Chromium hãm khi cửa sổ ẩn. Mức âm cho phần đếm im lặng đo trong `rec.timer` mỗi giây (`src/recording/capture.ts`), không dựa vào `requestAnimationFrame`.
- Windows và Linux: đóng cửa sổ cuối là thoát app như cũ.

### Icon menubar

`electron/tray.ts` (macOS), ảnh template ở [Icon app](#icon-app):

| Trạng thái | Icon và chữ cạnh icon | Menu |
| --- | --- | --- |
| Không ghi | Cú, không có chữ | Không ghi · Bắt đầu ghi · Mở Tawny · Thoát Tawny |
| Đang ghi | Cú có chấm tròn, đồng hồ `mm:ss` | Đang ghi: <tiêu đề> · Dừng ghi · Mở Tawny · Thoát Tawny |
| Tạm dừng | Như đang ghi, đồng hồ thêm `⏸` | Tạm dừng: <tiêu đề> · Dừng ghi · … |

- Renderer (`src/desktop/menubar.ts`) đọc trạng thái ghi mỗi giây và gửi khi đổi, nên menubar trễ tối đa 1 giây.
- Bắt đầu ghi hiện cửa sổ chính rồi ghi vào cuộc họp trong lịch đang diễn ra; không có thì tạo ghi chú "Ghi nhanh <giờ>". Dừng ghi xử lý như bấm Dừng ghi trong app.
- Phím chụp màn hình ⌘⌥⇧S / Ctrl+Alt+Shift+S (#58, `electron/shortcut.ts` `createShotShortcut`): đăng ký khi `tawny:rec-state` đổi từ không ghi sang đang ghi, gỡ khi dừng ghi, khi renderer mất và khi app thoát. Trùng phím bắt đầu/dừng ghi thì không đăng ký. Bấm thì tiến trình chính chụp bằng `desktopCapturer` nguồn đã chọn ở hộp chọn trong bản ghi này, chưa chọn (hoặc cửa sổ đã đóng) thì màn hình chính (macOS cần quyền Ghi màn hình, chưa có thì báo lỗi), rồi gửi PNG qua `tawny:shot-taken`; renderer lưu vào ghi chú đang ghi tại mốc giây hiện tại.
- Hộp chọn màn hình hay cửa sổ (#125, `electron/capture-source.ts`, `src/media/picker.ts`): nút Chụp màn hình và Quay màn hình mở hộp chọn trong app với ảnh thu nhỏ từ `desktopCapturer.getSources({ types: ['screen', 'window'] })` (`tawny:capture-sources`); chọn thì gửi id qua `tawny:capture-choose` rồi mới gọi `getDisplayMedia`, Esc hay Huỷ thì không chụp gì, không báo lỗi. `setDisplayMediaRequestHandler` trả nguồn đã chọn cho yêu cầu chỉ hình; yêu cầu có âm thanh (đường âm thanh của máy dự phòng) vẫn lấy màn hình chính kèm loopback, không hỏi. Nguồn đã chọn được nhớ tới khi trạng thái ghi đổi (bắt đầu hay dừng ghi).

### Menu ứng dụng, menu chuột phải, thông báo

- Menu ứng dụng (`electron/app-menu.ts`): Tawny (Giới thiệu, Cài đặt… ⌘,, Ẩn, Thoát), Tệp (Ghi chú mới ⌘N, Ghi âm mới ⇧⌘R, Tải file ghi âm lên… ⌘O, Xuất ghi chú ▸ .md/.txt/.srt, Đóng cửa sổ ⌘W), Sửa (thêm Hoàn tác lần xoá gần nhất, Tìm… ⌘F), Xem, Đi tới (⌘1–⌘5, ⌘[ ⌘], Mở nhanh ⌘K), Ghi âm (Bắt đầu/Dừng ghi, Tạm dừng/Ghi tiếp, Đánh dấu, Tóm tắt ⌘↩, Hỏi về ghi chú, ⌘J), Cửa sổ, Trợ giúp (Phím tắt, Hướng dẫn sử dụng). Windows, Linux: Cài đặt và Thoát nằm trong Tệp.
- Mọi item có `label` theo ngôn ngữ của tiến trình chính (`electron/i18n`): role của Electron không có label thì hiện chữ tiếng Anh. Menu dựng lại khi đổi ngôn ngữ và khi trạng thái ghi đổi (nhãn và trạng thái bật của menu Ghi âm, cùng nguồn `tawny:rec-state` với icon menubar).
- Lệnh của app gửi renderer qua `tawny:menu-action` (`src/desktop/app-menu.ts`). Lệnh trùng phím tắt có ⌘ của trang (⌘K, ⌘↩, ⌘J) gửi lại đúng phím đó cho `src/events/keys.ts`. Trang nhận phím trước; phím trang đã `preventDefault` thì menu không chạy lần nữa.
- Chuột phải: trong ô nhập có gợi ý chính tả (khi từ bị gạch), Hoàn tác, Làm lại, Cắt, Sao chép, Dán, Chọn tất cả; ngoài ô nhập mà có chữ đang chọn thì Sao chép. App không gọi `setSpellCheckerLanguages`: trên Windows, Linux lệnh đó tải từ điển từ máy chủ của Google.
- Thông báo xử lý xong (`electron/notify.ts`, `src/desktop/notify.ts`): xử lý nền (tạo lời thoại, tóm tắt) xong hay lỗi thì renderer gửi chữ theo ngôn ngữ giao diện; tiến trình chính chỉ hiện khi cửa sổ ẩn, thu nhỏ hay không focus. Số trên icon Dock đếm từ lần focus cuối. Bấm thông báo thì hiện cửa sổ và mở ghi chú (tab Bản tóm tắt, hoặc ghi chú kèm hộp lỗi có Thử lại). Tắt ở Cài đặt › Ghi chú (`settings.notifyDone`, thiếu là bật).
- File mở từ Finder (`electron/open-files.ts`): thả lên icon Dock, Mở bằng → Tawny. `fileAssociations` (m4a, mp3, wav, role Viewer, rank Alternate) trong `electron-builder.yml`. File đọc ở tiến trình chính (chỉ đuôi âm thanh, tối đa 500 MB) rồi gửi renderer khi trang đã báo sẵn sàng.

### Popup nổi khi vào họp

`electron/meeting-popup.ts`, trang `popup.html` (`src/popup/main.ts`, preload `electron/popup-preload.ts`): thẻ nhỏ ở góc phải trên vùng làm việc của màn hình đang có con trỏ chuột, cách mép 12px, rộng 376px, cao theo nội dung trang báo.

- Cửa sổ `type: 'panel'` trên macOS, không viền, trong suốt, `alwaysOnTop` mức `floating`, hiện ở mọi Space kể cả app toàn màn hình. Hiện bằng `showInactive()` nên không lấy focus của app họp.
- Renderer (`showPopup`, `src/detect/index.ts`) gửi thẻ khi thẻ phát hiện họp hiện ra mà cửa sổ chính đang ẩn hoặc không có focus, chưa ghi, và Cài đặt › Tự phát hiện › Popup nổi khi vào họp (`settings.detect.popup`, chỉ bản desktop, thiếu thì coi như bật) đang bật. Thẻ trong cửa sổ chính đóng thì popup ẩn theo.
- Tự ẩn sau 15 giây; rê chuột vào thì dừng đếm, rời ra thì đếm lại từ đầu.

| Loại thẻ | Tiêu đề | Nút |
| --- | --- | --- |
| App họp dùng micro | `<app> đang dùng micro` | Không hỏi với `<app>` · Bỏ qua · Ghi âm |
| Lịch họp sắp bắt đầu | `Sắp họp: <tiêu đề>` | Bỏ qua · Ghi âm |

Bật nhắc báo mọi người thì thẻ có thêm dòng "Nhớ báo mọi người trước khi ghi.". Bấm vào thẻ rồi nhấn Enter là Ghi âm, Esc là Bỏ qua. Nút trên popup đi cùng luồng với nút của thẻ trong app; Ghi âm hiện cửa sổ chính trước.

### Tự dừng ghi

Renderer tự dừng (như bấm Dừng ghi) và báo lý do bằng toast, không có thẻ hay hộp hỏi:

| Khi | Ở đâu |
| --- | --- |
| App họp nhả micro và không còn app họp nào (ngoài `muted`) giữ micro: chờ `END_STOP_MS` (3 giây), app lấy lại micro trong lúc chờ thì huỷ | `meetingEndCheck`, `src/detect/index.ts` |
| Không có tiếng quá `recording.silenceMin` phút (mặc định 15 cho máy chưa lưu mức khác) | `recWatch`, `src/recording/capture.ts` |
| Ghi chú gắn lịch hôm nay đã quá giờ `end` 5 phút và 2 phút gần nhất không có tiếng | `recWatch` |
| Đủ `recording.maxMin` phút (mặc định 180) | `recWatch` |
| Máy ngủ hay thức dậy (`powerMonitor` `suspend`, `resume`) | `powerStop`, `src/recording/capture.ts` |

### IPC

| Kênh | Chiều | Nội dung | Trong renderer |
| --- | --- | --- | --- |
| `tawny:rec-state` | cửa sổ chính → chính | `{ active, paused, seconds, title }` | `window.tawny.tray.state` |
| `tawny:tray-action` | chính → cửa sổ chính | `'start'`, `'stop'` | `window.tawny.tray.onAction` |
| `tawny:popup-show` | cửa sổ chính → chính | thẻ `{ kind: 'app', app, short }` hoặc `{ kind: 'cal', title, start, left }`, kèm `consent`, `theme` | `window.tawny.popup.show` |
| `tawny:popup-hide` | cửa sổ chính → chính | | `window.tawny.popup.hide` |
| `tawny:popup-show`, `tawny:popup-leave` | chính → popup | thẻ cần vẽ; sắp ẩn (chạy hiệu ứng mờ ra) | `window.tawnyPopup.onShow`, `onLeave` |
| `tawny:popup-size`, `tawny:popup-hover`, `tawny:popup-act` | popup → chính | chiều cao thật; rê chuột; `'rec'`, `'dismiss'`, `'mute'` | `window.tawnyPopup.resize`, `hover`, `act` |
| `tawny:popup-action` | chính → cửa sổ chính | `'rec'`, `'dismiss'`, `'mute'` | `window.tawny.popup.onAction` |
| `tawny:power` | chính → cửa sổ chính | `'suspend'`, `'resume'` | `window.tawny.power.onEvent` |
| `tawny:md-folder` | cửa sổ chính → chính | `pick`, `state`, `sync` (ghi chú kèm hash; lượt hai kèm nội dung các file chính trả về trong `need`), `wipe` | `window.tawny.mdFolder` |

Tiến trình chính kiểm nơi gửi: `rec-state` và `popup-show`/`popup-hide` chỉ nhận từ trang `app://tawny` không phải popup; tin của popup chỉ nhận từ đúng `webContents` của popup. Thẻ được kiểm kiểu và cắt độ dài (`parsePopupCard`).

## Model AI trên mạng (OpenAI, Anthropic, Google, Deepgram)

Chỉ bản desktop gọi được nhà cung cấp trên mạng. Kết nối nghĩa là gọi API liệt kê model của nhà cung cấp bằng key của bạn. Tóm tắt và hỏi đáp qua OpenAI, Anthropic, Google gọi API thật (mục [Tóm tắt và hỏi đáp](#tóm-tắt-và-hỏi-đáp-qua-nhà-cung-cấp-trên-mạng)). Lời thoại chỉ chạy qua whisper.cpp: Model AI không có OpenAI (Whisper), Deepgram ở Bước 1, cấu hình cũ đang chọn chúng tự chuyển sang whisper.cpp (key đã lưu giữ nguyên).

Luồng kết nối:

1. Tắt Chỉ trên máy (hoặc chọn nhà cung cấp rồi bấm "Tắt và chọn").
2. Dán API key, bấm Kết nối. Chưa kết nối thì ô Model khoá, ghi "Bấm Kết nối để lấy danh sách model"; không có model mặc định.
3. Thành công: nhãn "Đã kết nối · N model", ô Model mở với danh sách model thật từ nhà cung cấp, chưa chọn sẵn model nào. Chọn model rồi bấm Lưu.

API mà tiến trình chính gọi (`electron/cloud-models.ts`):

| Nhà cung cấp | API | Model được liệt kê |
| --- | --- | --- |
| OpenAI (Tóm tắt) | `GET https://api.openai.com/v1/models` | `gpt-*`, `chatgpt-*`, `o<số>*`, bỏ embedding, tts, ảnh |
| OpenAI (Chuyển giọng nói)¹ | `GET https://api.openai.com/v1/models` | model có `whisper` hoặc `transcribe` |
| Anthropic | `GET https://api.anthropic.com/v1/models` (đọc hết các trang) | mọi model |
| Google | `GET https://generativelanguage.googleapis.com/v1beta/models` (key trong header `x-goog-api-key`, không nằm trong URL) | model hỗ trợ `generateContent` |
| Deepgram¹ | `GET https://api.deepgram.com/v1/models` | model `stt` có `batch` |

¹ Đang ẩn: Model AI không còn cho chọn OpenAI (Whisper), Deepgram làm nguồn lời thoại nên không có nút Kết nối cho hai dòng này.

Mỗi lần gọi hết giờ sau 10 giây. Gặp 429 hoặc 503, Kết nối tự gọi lại, tổng cộng tối đa 3 lần, chờ luỹ thừa có jitter (`Retry-After` nếu máy chủ gửi). 429 do hết hạn mức (`insufficient_quota`…) thì báo ngay; 401, 403 và các lỗi khác không thử lại.

### Tóm tắt và hỏi đáp qua nhà cung cấp trên mạng

Renderer gửi `tawny:ai-chat` (provider, model, messages, json, temperature) sang tiến trình chính; `electron/cloud-chat.ts` dựng request bằng key đã lưu, đọc stream và gửi từng mẩu chữ về qua `tawny:ai-chat-text`. Prompt tóm tắt, hỏi đáp và bộ phân tích JSON dùng chung với Ollama, LM Studio (`src/ai/summary.ts`, `src/ai/chat.ts`).

| Nhà cung cấp | API | Request |
| --- | --- | --- |
| OpenAI | `POST https://api.openai.com/v1/chat/completions` (`Authorization: Bearer`) | `messages` nguyên dạng, `stream: true`, `temperature`; tóm tắt thêm `response_format: {type: "json_object"}` |
| Anthropic | `POST https://api.anthropic.com/v1/messages` (`x-api-key`, `anthropic-version: 2023-06-01`) | `system` tách riêng, `messages` bắt đầu bằng lượt `user`, `max_tokens: 4096`, `stream: true`, `temperature` |
| Google | `POST https://generativelanguage.googleapis.com/v1beta/models/<model>:streamGenerateContent?alt=sse` (`x-goog-api-key`) | `systemInstruction`, `contents` với vai `user`/`model`, `generationConfig.temperature`; tóm tắt thêm `responseMimeType: application/json` |

- Model không nhận `temperature` hoặc `response_format` (HTTP 400 nhắc tên tham số): gửi lại một lần không có tham số đó.
- Máy chủ quá tải hoặc gọi quá nhanh (HTTP 408, 429, 500, 502, 503, 504, 529 của Anthropic), hoặc đứt mạng trước khi nhận chữ nào: tiến trình chính tự gọi lại tối đa 3 lần, chờ khoảng 1, 2, 4 giây (có jitter, mỗi lần không quá 8 giây, tổng không quá 30 giây); máy chủ gửi `Retry-After` thì chờ đúng bấy nhiêu, quá trần thì báo lỗi ngay. Trong lúc chờ, hộp tiến trình ghi "Máy chủ <tên> đang bận. Đang thử lại (n/3)…" (`tawny:ai-chat-retry`). Không gọi lại khi 429 vì hết hạn mức (OpenAI `insufficient_quota`, Google hạn mức theo ngày), khi 400, 401, 403, 404, khi đã nhận một phần câu trả lời, hay khi người dùng bấm Huỷ.
- Hết giờ tính theo lúc im lặng, không theo tổng thời gian: máy chủ không gửi byte nào trong 120 giây (chờ phần đầu, hoặc giữa hai mẩu stream) thì huỷ request. Câu trả lời dài vẫn stream tiếp miễn còn chữ về; trần tổng 10 phút chỉ chặn stream không bao giờ kết thúc. Bấm Huỷ ở hộp tóm tắt thì tiến trình chính huỷ request (`tawny:ai-chat-abort`).
- Câu trả lời chỉ tính là xong khi stream có dấu kết thúc (OpenAI `finish_reason`, Anthropic `message_stop`, Google `finishReason`). Thiếu dấu kết thúc, dừng vì trần token (`length`, `max_tokens`, `MAX_TOKENS`) hay vì bộ lọc nội dung (`content_filter`, `refusal`, `SAFETY`…) thì báo lỗi, không lưu bản cụt. Ollama và LM Studio theo cùng luật (`done: true`, `finish_reason`); dòng `error` giữa stream thì báo lời của server.
- Giới hạn đầu vào: cùng trần ước lượng 16K token như Ollama (`src/ai/llm.ts`). Lời thoại dài được chia phần, tóm tắt từng phần rồi gộp; Ghi chú tay quá dài thì chặn trước khi gửi, không tốn phí. Nhà cung cấp vẫn trả lỗi quá dài thì báo như bảng dưới.
- Lỗi về renderer chỉ gồm loại lỗi và mã HTTP, không có key hay body thô.

| Tình huống | Thông báo (hộp "Chưa tóm tắt được" hoặc bong bóng "Chưa hỏi được model."; hỏi đáp đã hiện một phần chữ thì giữ chữ đó, ghi "Câu trả lời chưa xong." và không lưu vào lịch sử) |
| --- | --- |
| Key sai (401, 403; Google 400 `API_KEY_INVALID`) | Key không hợp lệ hoặc đã bị thu hồi. |
| Hết hạn mức (429) | Hết hạn mức hoặc gọi quá nhanh. Thử lại sau. |
| Mất mạng, stream đứt | Không tới được <tên>. Kiểm tra mạng rồi thử lại. |
| Máy chủ im lặng quá 120 giây | Máy chủ <tên> không trả lời[ sau khi gửi <n> ký tự], câu trả lời chưa xong nên chưa lưu. Thử lại, hoặc chọn model khác trong Model AI. |
| Stream đóng mà thiếu dấu kết thúc | <tên> dừng giữa chừng, câu trả lời chưa xong nên chưa lưu. Thử lại. |
| Dừng vì trần độ dài câu trả lời | Câu trả lời dài quá giới hạn của model nên bị cắt, chưa lưu. Chọn model khác trong Model AI rồi thử lại. |
| Dừng vì bộ lọc nội dung | <tên> dừng câu trả lời vì bộ lọc nội dung, chưa lưu. Đổi câu hỏi, hoặc chọn model khác trong Model AI. |
| Model không có (404) | <tên> không có model <model>. Bấm Kết nối lại rồi chọn model khác trong Model AI. |
| Nội dung quá dài (400, 413) | Nội dung gửi <tên> dài quá giới hạn của model. Rút gọn Ghi chú tay của cuộc họp rồi thử lại. |
| Máy chủ vẫn quá tải sau khi đã tự gọi lại (500, 502, 503, 504, 529) | Máy chủ <tên> đang quá tải (mã <mã HTTP>), đã tự thử lại nhưng chưa được. Đợi vài phút rồi thử lại, hoặc đổi sang model khác (ví dụ bản Flash / bản mini / bản Haiku). |
| Máy chủ lỗi (mã khác, 400 khác) | Máy chủ <tên> đang lỗi (mã <mã HTTP>). |
| Chưa có key | Cần API key của <tên>. |
| Bản web, hoặc tiến trình chính không nhận lệnh | Kết nối <tên> cần bản desktop Tawny. / Chưa kết nối được <tên>. Thoát hẳn Tawny (⌘Q) rồi mở lại. |

Tóm tắt lỗi (trừ nội dung quá dài và JSON sai định dạng) ghi vào `pstatus` của nhà cung cấp để màn Model AI hiện "Lỗi" như khi Kết nối thất bại. Không bao giờ rơi về kết quả mẫu.

### Key ở đâu

- Key được mã hoá bằng Electron `safeStorage` (Keychain trên macOS) và lưu trong `userData`, không nằm trong `localStorage`.
- Renderer gửi key sang tiến trình chính đúng một lần, lúc bấm Kết nối (`tawny:ai-connect`). Tiến trình chính gọi API bằng `net.fetch`, rồi chỉ trả về danh sách model, loại lỗi và gợi ý `••••` + 4 ký tự cuối. Không có lệnh IPC nào trả key về renderer.
- Ô API key luôn để trống; đã có key thì ô ghi "Đã lưu key ••••1234", dòng gợi ý dưới ô ghi "Đã lưu key kết thúc bằng 1234", ô không còn đánh dấu bắt buộc và có nút Xoá key.
- Key mới chỉ được lưu khi kết nối thành công. Kết nối thất bại thì key cũ (nếu có) giữ nguyên.
- Bỏ trống ô key rồi bấm Kết nối lại thì tiến trình chính dùng key đã lưu.
- Máy không mã hoá được (`safeStorage` không dùng được) thì key được giữ trong cấu hình của app như bản web.
- Kết quả và lỗi không chứa key hay nội dung trả về thô của nhà cung cấp.

### Lỗi và cách xử lý

| Tình huống | Thông báo | Cách xử lý |
| --- | --- | --- |
| Key sai, bị thu hồi (HTTP 401, 403; Google trả 400 `API_KEY_INVALID`) | Key không hợp lệ hoặc đã bị thu hồi. | Tạo key mới ở trang của nhà cung cấp, dán lại, bấm Kết nối lại. |
| Hết hạn mức hoặc gọi quá nhanh (HTTP 429) | Hết hạn mức hoặc gọi quá nhanh. Thử lại sau. | Chờ một lúc hoặc kiểm tra hạn mức, gói trả phí của tài khoản. |
| Mất mạng, hết giờ | Không tới được <tên>. Kiểm tra mạng rồi thử lại. | Kiểm tra mạng, proxy, VPN rồi bấm Kết nối lại. |
| Máy chủ lỗi (HTTP khác, trả về không phải JSON) | Máy chủ <tên> đang lỗi (mã <mã HTTP>). | Thử lại sau. |
| Chưa có key | Cần API key của <tên>. | Dán key rồi bấm Kết nối. |
| Tiến trình chính không nhận lệnh kết nối (IPC bị từ chối, handler lỗi) | Chưa kết nối được <tên>. Thoát hẳn Tawny (⌘Q) rồi mở lại. | Thoát hẳn app bằng ⌘Q rồi mở lại. |
| Tài khoản không có model nào dùng được | Tài khoản <tên> chưa có model nào dùng được. | Kiểm tra quyền của key hoặc dự án trên trang nhà cung cấp. |

Khi kết nối thất bại, nhãn khối chuyển "Lỗi", lỗi hiện ngay dưới ô key, ô Model khoá. Nhà cung cấp và model đang dùng không đổi.

Các trường hợp khác:

- **Đổi key khi đã chọn model**: dán key mới, bấm Kết nối lại. Model đang chọn vẫn có trong danh sách mới thì giữ nguyên.
- **Model đã chọn không còn trong danh sách**: app bỏ chọn, ô Model ghi "Model <tên> không còn trong danh sách. Chọn model khác."; không tự chọn model khác.
- **Xoá key**: hộp xác nhận, rồi xoá key khỏi Keychain cùng trạng thái kết nối và model đã chọn của nhà cung cấp đó. Đang dùng nhà cung cấp này thì phải dán key mới, kết nối và chọn lại model.

Bản web không kết nối nhà cung cấp trên mạng: nút Kết nối khoá kèm "Cần bản desktop", ô Model ghi "Kết nối <tên> cần bản desktop Tawny.". Bản web chỉ kết nối được Chrome, whisper.cpp, Ollama, LM Studio.

## Kiểm tra với whisper thật

1. `WHISPER_MODEL=none bash scripts/fetch-whisper.sh` rồi `npm run dist:mac`, mở `release/mac-arm64/Tawny.app` (hoặc cài từ file .dmg). Bản cài không có model: ở thẻ Bắt đầu hay Model AI › Chuyển giọng nói thành chữ, tải `small-q5_1` (khoảng 190 MB); tải xong app tự dùng nó.
2. Kiểm tra server đã chạy (sau lần tạo lời thoại đầu): `pgrep -fl whisper-server`, và xem log ở trên có dòng `whisper server listening`.
3. Trong app: Ghi âm ngay, nói tiếng Việt khoảng 30 giây, Dừng ghi. Thanh dưới hiện "Đang tạo lời thoại", sau đó có lời thoại tiếng Việt thật (nguồn "whisper.cpp trên máy"). Bước "Đang tóm tắt" cần Ollama hoặc LM Studio đang chạy, đã Kết nối và chọn model trong Model AI (app không có model mặc định).
4. Thoát app bằng ⌘Q, rồi `pgrep -fl whisper-server` không còn kết quả.

Chạy không đóng gói: `npm run electron:dev` sau bước 1 cũng tự chạy server từ `resources/whisper` (khi chưa chạy `npm run whisper:dev`).

Biến môi trường dùng khi thử hoặc test, chỉ khi chạy từ mã nguồn (bản đóng gói bỏ qua):

- `TAWNY_WHISPER_BIN`: đường dẫn whisper-server khác; `off` để không chạy server.
- `TAWNY_WHISPER_MODEL`: đường dẫn file model.

## Chạy dev với whisper.cpp trên máy

Lúc dev, whisper.cpp chạy thẳng trên Mac (Metal), không qua Docker: Docker trên Mac chạy trong máy ảo Linux, không dùng được micro và GPU Metal.

```bash
npm run whisper:dev     # chuẩn bị whisper-server và model, báo Backend: Metal
npm run electron:dev    # dòng đầu in whisper đang dùng
```

`scripts/whisper-dev.mjs` làm lần lượt:

1. Model: `WHISPER_MODEL` (mặc định `ggml-small-q5_1.bin`, khoảng 190 MB) trong `resources/whisper-dev/models/`. Thiếu thì tải từ huggingface.co/ggerganov/whisper.cpp. Mỗi lần chạy đều kiểm SHA-256 theo bảng trong `scripts/whisper-dev-env.mjs`; file sai thì tải lại. Model ngoài bảng cần `WHISPER_MODEL_SHA256`.
2. Model VAD: `ggml-silero-v5.1.2.bin` trong `resources/whisper-dev/vad/`, tải từ huggingface.co/ggml-org/whisper-vad nếu thiếu hoặc sai SHA-256.
3. whisper-server: chạy thử với model như app (`-m <model> --host 127.0.0.1 --port <cổng>`, cổng trống bất kỳ, chỉ để chạy thử) và chỉ nhận bản báo dùng Metal, theo thứ tự `resources/whisper-dev/bin/whisper-server`, `resources/whisper/bin/whisper-server` (`fetch-whisper.sh`), `whisper-server` trong `PATH` (Homebrew). Không bản nào đạt thì build từ mã nguồn, cùng tag và cấu hình Metal với `fetch-whisper.sh` (`WHISPER_TAG` để đổi tag), ra `resources/whisper-dev/bin/whisper-server`.
4. Ghi kết quả vào `resources/whisper-dev/whisper-dev.json`.

Lệnh không tự cài gói hệ thống. Thiếu Xcode Command Line Tools thì chạy `xcode-select --install`, thiếu cmake thì `brew install cmake`, rồi chạy lại.

`npm run electron:dev` (`electron/dev.mjs`) chọn whisper theo thứ tự: `TAWNY_WHISPER_BIN`/`TAWNY_WHISPER_MODEL` bạn tự đặt, kết quả của `whisper:dev` (đặt hai biến này và `TAWNY_WHISPER_VAD` cho Electron), rồi `resources/whisper`. App vẫn tìm whisper và chọn cổng như mục trên (`electron/whisper.ts`): mặc định `127.0.0.1:17821`, cổng bận thì tự lấy cổng khác. `resources/whisper-dev` không được commit. Bản `.app` chỉ nhận binary và model VAD qua `scripts/whisper-bundle.mjs`, không có model whisper (#56) (mục [Đóng gói và chạy](#đóng-gói-và-chạy)).

Kiểm lời thoại thật: `npx playwright test tests/e2e/electron/whisper-dev.spec.ts`. Spec đọc một câu tiếng Việt bằng `say -v Linh` ra file WAV, tải file lên bằng nút Tải file lên ở màn Ghi âm và chờ lời thoại từ whisper-server của `whisper:dev`. Spec thứ hai tải lên 60 giây nhiễu rất nhỏ tự sinh và chờ báo không nghe thấy lời nói nào (0 đoạn). Máy chưa chạy `whisper:dev`, kết quả `whisper:dev` chưa có model VAD, hoặc không có giọng Linh thì ca tương ứng tự bỏ qua.

## tawny-helper: âm thanh của máy, lịch, app họp

`tawny-helper` là chương trình Swift (`native/tawny-helper/`) gọi API gốc của macOS mà Electron không có. Tiến trình chính chạy helper làm tiến trình con, nên macOS hỏi và nhớ quyền cho `Tawny.app`. Chạy helper tay trong Terminal thì quyền tính cho Terminal.

| Mục | Giá trị |
| --- | --- |
| Mã nguồn | `native/tawny-helper/*.swift` (`main.swift`, `AudioTap.swift`, `Calendar.swift`, `MicUsers.swift`, `Output.swift`) |
| Build | `node scripts/build-native.mjs` (`dist:mac` tự chạy): `xcrun swiftc -O -target arm64-apple-macos13.0` (macOS thấp nhất của Electron 44), ký ad-hoc với hardened runtime và `build/entitlements.mac.plist` |
| Kết quả build | `resources/native/tawny-helper` (không commit) |
| Trong `.app` | `Tawny.app/Contents/Resources/native/tawny-helper` (`extraResources` trong `electron-builder.yml`) |
| Kiểm bản đóng gói | `node scripts/build-native.mjs --check-app [đường/dẫn/Tawny.app]`: in minos, báo lỗi nếu lớn hơn 13.0 |
| Cần | Chạy: macOS 13 trở lên, chip Apple (`audio-tap` cần 14.2, `mic-users` cần 14). Build: Xcode Command Line Tools |

Tiến trình chính tìm helper theo thứ tự (`findHelper` trong `electron/system-audio.ts`):

1. `TAWNY_HELPER` (chỉ khi chạy từ mã nguồn): đường dẫn helper khác (test e2e trỏ tới `tests/e2e/electron/fake-helper.mjs`); `off` để tắt hẳn. Đường dẫn không tồn tại thì coi như không có helper.
2. `Contents/Resources/native/tawny-helper` của bản đóng gói.
3. `resources/native/tawny-helper` trong repo (chạy `npm run electron:dev` sau khi build helper).

### Lệnh con

| Lệnh | Dùng ở | Kết quả |
| --- | --- | --- |
| `audio-tap --probe` | `dist:mac`, `tawny:sysaudio-probe` | Một dòng JSON ra stdout: `{"ok":true}` hoặc `{"ok":false,"kind":"permission\|unsupported\|error","detail":…}`; dưới macOS 14.2 là `unsupported` |
| `audio-tap` | `electron/system-audio.ts` | PCM float32 LE mono 48000 Hz ra stdout; trạng thái và lỗi JSON từng dòng ra stderr (`{"event":"started","sampleRate":…}`, `{"event":"error","kind":…}`) |
| `events --status` | `electron/calendar.ts` | Trạng thái quyền lịch, không hỏi: `{"ok":true,"status":"granted\|prompt\|denied","calendars"?:n}` |
| `events --from <ISO> --to <ISO>` | `electron/calendar.ts` | Chưa hỏi thì macOS hiện hộp xin quyền Lịch, rồi `{"ok":true,"calendars":n,"events":[…]}` hoặc `{"ok":false,"kind":"denied\|error"}` |
| `mic-users [--watch]` | `electron/meeting-detect.ts` | `{"apps":[{"pid","bundleId","name"}]}` các app đang thu micro; `--watch` in lại mỗi khi danh sách đổi, tới khi SIGTERM hoặc stdin đóng. Dưới macOS 14: `{"ok":false,"kind":"unsupported",…}` rồi thoát |

Helper giữ stdin mở và tự thoát khi tiến trình chính chết. Thoát app (⌘Q) thì tiến trình chính gửi SIGTERM cho mọi helper đang chạy.

### Quyền macOS

| Quyền | Khi nào macOS hỏi | Khoá trong `Info.plist`, entitlement | Dịch vụ TCC (`tccutil reset`) |
| --- | --- | --- | --- |
| Micro | Lần đầu ghi âm | `NSMicrophoneUsageDescription`, `com.apple.security.device.audio-input` | `Microphone` |
| Thu âm thanh hệ thống | Lần đầu ghi với nguồn "Micro và âm thanh của máy" | `NSAudioCaptureUsageDescription` | `AudioCapture` |
| Lịch | Lần đầu bật Cài đặt › Lịch › Lịch trên máy Mac | `NSCalendarsFullAccessUsageDescription` (macOS 13: `NSCalendarsUsageDescription`), `com.apple.security.personal-information.calendars` | `Calendar` |
| Ghi màn hình | Chỉ khi rơi về đường getDisplayMedia (helper không thu được vì lý do khác thiếu quyền) | | `ScreenCapture` |

Khoá `Info.plist` nằm trong `mac.extendInfo` của `electron-builder.yml`, entitlement trong `build/entitlements.mac.plist`. Chỉ bản đóng gói có các khoá này: kiểm quyền trên `Tawny.app`, không trên `npm run electron:dev`. Cách xoá quyền để macOS hỏi lại: [phat-trien.md](phat-trien.md#lỗi-hay-gặp). Tên dịch vụ theo [Resetting access to protected resources in macOS](https://developer.apple.com/documentation/xcode/resetting-access-to-protected-resources-in-macos).

### Âm thanh của máy

Nguồn thu "Micro và âm thanh của máy" (`recording.source = 'mic-tab'`) thử lần lượt (`startCapture` trong `src/recording/capture.ts`):

1. `tawny-helper audio-tap` (Core Audio tap): renderer gọi `tawny:sysaudio-start`, tiến trình chính chạy helper, chia PCM thành mẩu khoảng 100 ms và gửi qua `MessagePortMain`; renderer phát qua `AudioWorkletNode` (`src/recording/sysaudio.ts`).
2. `getDisplayMedia`, khi helper không thu được: không có helper (`missing`), helper không chạy được trên máy này (`unsupported`: macOS dưới 14.2, sai kiến trúc, dyld lỗi hoặc thoát mà không in gì), lỗi (`error`) hay 2 giây không có mẩu PCM (`nodata`). Tiến trình chính (`setDisplayMediaRequestHandler` trong `electron/main.ts`) trả màn hình đầu tiên kèm `audio: 'loopback'`, không có hộp chọn. Đường này cần quyền Ghi màn hình.
3. Chỉ micro, kèm thông báo "Không thu được âm thanh của máy. Mình chỉ ghi từ micro.", khi getDisplayMedia cũng không thu được. Helper báo thiếu quyền (`permission`) thì vào thẳng bước này, thông báo kèm cách mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Ghi màn hình và âm thanh hệ thống.

Cài đặt › Nâng cao › Quyền của app, hàng "Âm thanh của máy" gọi `tawny:sysaudio-probe` khi mở màn Cài đặt (nhớ kết quả 30 giây):

| Kết quả probe | Badge |
| --- | --- |
| Đang chờ | Đang kiểm tra |
| `ok` (đã cho phép hoặc chưa hỏi) | Thu khi chọn nguồn này |
| `permission` | Đang bị chặn, kèm cách mở lại quyền ngay dưới hàng |
| `unsupported` | Cần macOS 14.2 trở lên, dùng cách thu cũ |
| `error`, `nodata` | Không dùng được |
| `missing` | Theo getDisplayMedia: Thu khi chọn nguồn này, hoặc Không hỗ trợ |

Thu được thì file ghi có 2 kênh: kênh 0 là micro, kênh 1 là âm thanh của máy (`media.channels = 'mic+system'`). Helper chết giữa chừng thì app báo "Âm thanh của máy bị ngắt. Vẫn ghi tiếp từ micro." và ghi tiếp.

### Kiểm tra âm thanh của máy

1. `npm run dist:mac`, mở `release/mac-arm64/Tawny.app`.
2. Cài đặt › Micro và ghi âm › Nguồn thu: chọn "Micro và âm thanh của máy". Ở Nâng cao › Quyền của app, hàng "Âm thanh của máy" hiện "Thu khi chọn nguồn này".
3. Mở một video hoặc cuộc họp có tiếng, hoặc chạy `say "Xin chào, đây là thử thu âm thanh của máy"` trong Terminal.
4. Trang chủ › Ghi âm ngay. Lần đầu macOS hỏi quyền Micro, sau đó hỏi quyền thu âm thanh hệ thống; chọn Cho phép. Thông báo phải là "Đã bắt đầu ghi micro và âm thanh của máy."
5. Ghi khoảng 15 giây rồi Dừng. Mở Ghi âm, nghe lại file: phải có cả tiếng từ loa, không chỉ tiếng micro.
6. Thông báo "Không thu được âm thanh của máy. Mình chỉ ghi từ micro." hoặc file không có tiếng loa: mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Ghi màn hình và âm thanh hệ thống, bật Tawny (có thể hiện là Tawny), thoát hẳn app (⌘Q) rồi mở lại.

### Lịch trên máy Mac

Công tắc Cài đặt › Lịch › Lịch trên máy Mac (`settings.calendars.macos`, chỉ bản desktop) đọc lịch qua EventKit (`events`), gồm cả tài khoản Google, Exchange đã thêm vào app Lịch. `src/calendar/sync.ts`:

- Đồng bộ khi mở app, khi focus cửa sổ, mỗi 10 phút và khi bật công tắc.
- Sự kiện hôm nay và ngày mai thành ghi chú lịch; bỏ sự kiện cả ngày.
- Ghi chú đã có nội dung (ghi chú tay, lời thoại, file ghi âm, tóm tắt, thư mục, nhãn…) không bị sửa hay xoá. Sự kiện bị huỷ thì chỉ xoá ghi chú chưa có nội dung.
- Dòng phụ của công tắc theo trạng thái: "Đang xin quyền đọc lịch…", "Đã kết nối · N lịch", "macOS đang chặn quyền đọc lịch" (kèm cách mở lại quyền).

Lần đầu `events --from … --to …` chờ tới 120 giây để người dùng bấm hộp xin quyền.

### Phát hiện app họp

Bật Cài đặt › Tự phát hiện › App họp dùng micro (`settings.detect.apps`) và đã qua onboarding thì tiến trình chính chạy một `mic-users --watch` cho mọi cửa sổ (`electron/meeting-detect.ts`). Không cần quyền riêng.

| bundleId (kể cả tiến trình con như `com.google.Chrome.helper`) | Tên trên thẻ |
| --- | --- |
| `us.zoom.xos` | Zoom |
| `com.microsoft.teams2`, `com.microsoft.teams` | Microsoft Teams |
| `com.tinyspeck.slackmacgap` | Slack |
| `Cisco-Systems.Spark` | Webex |
| `com.apple.FaceTime` | FaceTime |
| `com.google.Chrome`, `com.microsoft.edgemac`, `com.apple.Safari`, `company.thebrowser.Browser`, `org.mozilla.firefox`, `com.brave.Browser` | Google Chrome, Microsoft Edge, Safari, Arc, Firefox, Brave, kèm "(có thể là Google Meet)" |

- Tiến trình của Tawny và helper bị bỏ qua.
- App vừa bật micro thì thẻ "<tên app> đang dùng micro" hiện ở góc màn hình, mỗi lần app đó bật micro một lần; không hiện khi đang ghi. Thẻ có Bỏ qua, "Không hỏi với <tên app>", Ghi âm. Đang có cuộc họp trong lịch thì Ghi âm ghi vào ghi chú của cuộc họp đó, không thì tạo ghi chú "Họp <tên app> <giờ>". Cửa sổ chính đang ẩn hay không có focus thì thẻ hiện thêm thành [popup nổi](#popup-nổi-khi-vào-họp).
- Đang ghi mà app họp nhả micro thì 3 giây sau tự dừng ghi, xem [Tự dừng ghi](#tự-dừng-ghi).
- Dòng phụ của công tắc: "đang theo dõi", "máy này không hỗ trợ" (không có helper), "lỗi khi theo dõi, tắt rồi bật lại để thử lại" (helper thoát ngang).

## Agent CLI trên máy (#55)

Tính năng ngoài spec (`docs/spec/` không có), anh giao qua issue #55 ngày 04/12/2026; đây là chỗ cố ý khác spec. Chỉ bản desktop, macOS và Linux. Windows chưa hỗ trợ: shim `.cmd` của npm cần `cmd.exe`, không truyền prompt nguyên văn được; màn Model AI ghi "Chưa hỗ trợ trên Windows".

- **Model AI › Agent trên máy** (`src/agents/view.ts`): liệt kê Claude Code, Codex CLI, Gemini CLI, Aider kèm phiên bản (`<cli> --version`), "Không tìm thấy" kèm lệnh cài; thêm, sửa, xoá lệnh tự thêm. Mẫu lệnh là dữ liệu (`BUILTIN_AGENTS` trong `electron/agent-runner.ts`), không cờ bỏ qua quyền nào: `claude -p {prompt} --output-format stream-json --verbose`, `codex exec --skip-git-repo-check {prompt}`, `gemini -p {prompt}`, `aider --message {prompt}`. Thư mục làm việc là thư mục thường người dùng vừa chọn: Codex cần `--skip-git-repo-check` để chạy ngoài git repo; Gemini ≥ 0.40 thoát lỗi ở thư mục chưa trust nên chạy kèm biến `GEMINI_CLI_TRUST_WORKSPACE=true` (trust cho phiên đó, không lưu; bản < 0.40 không nhận cờ `--skip-trust` nên không dùng cờ).
- **Gửi cho agent…** (menu **⋯** của ghi chú): chọn agent, thư mục làm việc (nhớ theo thư mục của ghi chú, `settings.agents.dirs`), việc cần làm (viết tài liệu nháp, tạo task từ việc cần làm, tự viết yêu cầu), có kèm lời thoại không (mặc định không). Prompt là yêu cầu cộng bản Markdown của Xuất file (`noteMarkdown`).
- Output hiện dần trong hộp (issue đề xuất drawer; `overlays/drawer.ts` của app là menu thanh bên nên dùng hộp `modal-lg`). Đóng hộp khi đang chạy là Dừng, như Viết tài liệu. **Lưu vào ghi chú** thêm mục `## Agent: <tên>` vào cuối ghi chú tay: câu trả lời cuối (`result` của stream-json), không có thì toàn bộ stdout. Danh sách file đổi trong thư mục làm việc kèm **Mở trong thư mục**.
- **Chỉ trên máy** đang bật thì không chạy agent: agent có thể gửi ghi chú lên dịch vụ đám mây của nó. Hộp ghi lý do kèm nút mở Model AI.

Tiến trình chính (`electron/agents.ts`) quyết cái gì được chạy, renderer chỉ gửi id agent, thư mục và prompt:

| Chốt | Ở đâu | Vì sao |
| --- | --- | --- |
| Lệnh tự thêm chỉ vào kho sau khi bấm **Lưu lệnh** trên hộp native hiện đúng lệnh | `saveCustom` | Trang bị chèn mã không bấm được hộp native, nên không tự thêm lệnh được |
| Thư mục làm việc phải chọn qua hộp chọn thư mục native (so đường dẫn thật) | `allowedDir` | Trang không tự chọn thư mục cho agent ghi |
| Lần chạy đầu: hộp cảnh báo native (agent đọc, ghi file trong thư mục, có thể gửi nội dung lên cloud của nó) | `warn` | Đồng ý một lần, ghi `warned` vào kho |
| **Mở trong thư mục** chỉ mở file trong danh sách file đổi của đúng lần chạy đó | `reveal` | Không mở đường dẫn tuỳ ý |
| Kho (`userData/agents.json`, 0600) không nằm trong localStorage | | File sao lưu không mang lệnh, thư mục hay cờ đồng ý từ máy khác; khôi phục giữ `settings.agents` của máy này (`src/data/backup.ts keepAgents`) |

Chạy: tách mẫu lệnh thành argv (`splitTemplate`, nháy như shell, không mở rộng `$`, `~`, glob), `{prompt}` thành đúng một tham số, mẫu không có `{prompt}` thì prompt đi qua stdin, `{cwd}` là thư mục làm việc. Prompt quá 100 KB không đưa vào argv (Linux giới hạn một tham số 128 KB): báo tắt lời thoại hoặc dùng lệnh qua stdin. Agent chạy qua login shell (`<shell> -lc 'exec "$0" "$@"' <đường dẫn tuyệt đối> <tham số>`, shell từ `os.userInfo()`, fish và shell không POSIX dùng `/bin/zsh`) với env tối thiểu (HOME, USER, LOGNAME, SHELL, LANG, TERM, NO_COLOR): agent nhận PATH và biến trong `.zprofile`/`.bash_profile` như ở Terminal, không nhận env của Tawny. PATH để tìm CLI dò một lần mỗi phiên, lúc mục Agent cần lần đầu (không lúc mở app), cộng các thư mục hay gặp (`/opt/homebrew/bin`, `~/.local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.volta/bin`, `~/.cargo/bin`). Agent là nhóm tiến trình riêng: **Dừng** gửi SIGINT cả nhóm, 5 giây chưa thoát thì SIGKILL; quá 30 phút tự dừng. App thoát, renderer crash, Xoá toàn bộ dữ liệu đều dừng agent đang chạy; Xoá toàn bộ dữ liệu xoá cả `agents.json`.

File đổi: liệt kê thư mục làm việc trước và sau khi chạy (mtime và cỡ, bỏ `.git`, `node_modules`, `dist`…, tối đa 20 000 mục, sâu 8 tầng, dùng `fs/promises` để không chặn tiến trình chính). Chạm giới hạn thì báo "danh sách có thể thiếu" và không suy ra file đã xoá.

Log `userData/logs/agent.log`: agent, tên file lệnh, thư mục, mã thoát, thời gian. Không ghi prompt hay output (nội dung cuộc họp). Agent dùng đăng nhập của chính CLI; Tawny không đọc hay lưu.

IPC `tawny:agents` (invoke, chỉ trang `app://tawny`): `list`, `save`, `remove`, `pick-dir`, `dir-ok`, `warn`, `run`, `stop`, `reveal`; output về qua `tawny:agent-out` (`window.tawny.agents`). Dev và e2e: `TAWNY_AGENT_PATH` (bản đóng gói bỏ qua) thay PATH và chạy thẳng không qua login shell; `tests/e2e/electron/launch.ts` đặt rỗng để spec không thấy CLI thật của máy. Agent giả: `tests/e2e/electron/fake-agent.mjs`.

## Người nói trong lời thoại

Hai mức, đều chỉ áp dụng cho file 2 kênh (`mic+system`):

| Mức | Bật | Làm gì | Tốn thêm |
| --- | --- | --- | --- |
| Tôi / Người bên kia | Luôn bật | Sau whisper, mỗi đoạn lời thoại thuộc kênh có năng lượng lớn hơn từ 1,5 lần (`src/transcript/channels.ts`): micro là Tôi (tên trong Tài khoản), máy là "Người bên kia". Gần bằng nhau hay im lặng thì giữ người nói của đoạn trước. | Không thêm model. Chỉ giữ năng lượng từng khung 100 ms, khoảng 288 KB cho 60 phút |
| Tách người nói | Cài đặt › Lời thoại › Tách người nói (`recording.diarizeLocal`), mặc định tắt, chỉ bản desktop | Tách kênh máy thành "Người bên kia 1", "Người bên kia 2"… bằng sherpa-onnx (segmentation pyannote-3.0, embedding 3D-Speaker CAM++) | Một tiến trình con `sherpa-onnx-offline-speaker-diarization` chạy sau whisper, không song song; nạp model rồi thoát khi xong |

Tách người nói (`src/transcript/diarize.ts`, `electron/diarize.ts`, `electron/diarize-worker.ts`):

- Chỉ chạy khi lời thoại có đoạn của Người bên kia. Thanh dưới hiện "Đang tách người nói", bấm Huỷ được.
- Renderer gửi WAV 16 kHz mono của kênh máy; tiến trình chính ghi ra file tạm và xoá khi xong.
- Quá giờ sau 120 giây cộng nửa độ dài audio. Huỷ, quá giờ, lỗi hay chỉ nghe thấy một người thì giữ Tôi / Người bên kia.
- Tiến trình chính chạy binary C++ của sherpa-onnx, không dùng addon `sherpa-onnx-node`: Electron chặn external buffer mà addon tạo ("External buffers are not allowed").
- Binary ở `resources/diarize` (`npm run diarize:fetch`), trong `.app` là `Contents/Resources/diarize`. Model lấy ở đó nếu đủ (chạy từ mã nguồn), không thì ở `<userData>/models/diarize` (tải trong app, #56). `TAWNY_DIARIZE_DIR` trỏ tới thư mục khác có cùng cấu trúc, `TAWNY_DIARIZE_CATALOG` đổi URL và SHA-256 để test (chỉ khi chạy từ mã nguồn). Thiếu model thì báo "Chưa tải model tách người nói: tải ở Cài đặt › Tách người nói. Lời thoại vẫn chia Tôi và Người bên kia.".
- Mỗi lần chạy ghi một dòng vào `<userData>/logs/diarize.log`: độ dài audio, thời gian, số người, RSS (lần đo cuối, `ps` mỗi nửa giây) và đỉnh RSS của tiến trình tách. Đỉnh RSS là số lớn hơn giữa `ps` và rusage lúc tiến trình thoát (trên macOS binary chạy dưới `/usr/bin/time -l`), nên audio ngắn vẫn có số.

Đo bộ nhớ trên máy dev với model thật:

```bash
npm run diarize:fetch
npm run diarize:measure                 # audio giả 10 phút
npm run diarize:measure -- họp.wav      # WAV 16 kHz mono của bạn
```

Lệnh in thời gian, số người, số khúc, RSS lần đo cuối và đỉnh RSS của tiến trình tách.

## Lưu ghi chú khi gõ

- Ô tiêu đề và ô ghi chú tay không ghi `localStorage` theo từng phím (#71): ghi cả kho mỗi phím tốn khoảng 20 ms khi kho có 30 cuộc họp một giờ. State trong bộ nhớ đổi ngay; lần ghi gộp lại, chạy 400 ms sau phím cuối, muộn nhất 2 giây khi gõ liên tục (`saveSoon`, `src/data/save.ts`). Mọi thao tác khác (bấm nút, đổi cài đặt, dòng lời thoại) vẫn gọi `save()` ghi ngay, kèm luôn chữ đang chờ.
- Lưu ngay khi rời ô, cửa sổ mất focus, bị ẩn, tải lại hay thoát (⌘Q).
- Sau mỗi lần lưu gộp, renderer gọi `tawny:flush-storage`; tiến trình chính chạy `session.flushStorageData()` để Chromium ghi `localStorage` xuống đĩa ngay, không chờ vài giây (QA-001). App bị tắt ngang thì chỉ mất chữ gõ trong quãng chờ lưu gộp.
- Mỗi phím còn ghi khoá nháp nhỏ `tawny-draft-v1` (`DRAFT_KEY`, `src/data/store.ts`): chỉ các ô đang chờ lưu gộp (`{ edits: [{ id, field, value }] }`), không ghi cả kho. Lưu gộp hay `save()` thành công thì bỏ nháp; Xoá toàn bộ và Đặt lại cũng bỏ nháp.
- Renderer crash hay treo rồi tải lại (#87) trước lần lưu gộp: nháp đã nằm ở tiến trình storage của Chromium nên còn. Lúc mở, `load()` áp nháp vào ghi chú, ghi vào khoá chính rồi bỏ nháp. Nháp của ghi chú không còn (đã xoá, dữ liệu đã đặt lại) thì bỏ qua.

## Test tự động

`tests/e2e/electron/whisper.spec.ts` chạy app với whisper-server giả (`fake-whisper-server.mjs`, nhận cùng tham số và trả JSON như `/inference`) và Ollama giả: ghi rồi dừng thấy "Đang tạo lời thoại" rồi "Đang tóm tắt" (GA-26), server tự khởi động lại khi chết, thoát app thì không còn tiến trình. Các test Electron khác chạy với `TAWNY_WHISPER_BIN=off`.

`diarize-native.spec.ts` chạy tách người nói thật trong Electron: app chạy binary và model ở `resources/diarize` trên WAV do `say` đọc bằng hai giọng, qua IPC `tawny:diarize`, rồi kiểm khúc người nói và `diarize.log`. Chưa chạy `npm run diarize:fetch` thì spec tự bỏ qua.

`system-audio.spec.ts`, `calendar.spec.ts`, `meeting-detect.spec.ts` và `speakers.spec.ts` trong `tests/e2e/electron/` chạy app với `TAWNY_HELPER` trỏ tới `fake-helper.mjs`: helper giả nhận cùng lệnh con, `FAKE_HELPER_MODE` giả lỗi quyền, helper chết, kênh máy im lặng, lịch bị chặn hay Zoom bật micro.

`menubar-popup.spec.ts` dùng cùng helper giả (`FAKE_HELPER_MODE=mic-users`, danh sách app giữ micro đọc từ `FAKE_MIC_FILE`): đóng cửa sổ chính thì renderer vẫn sống và `activate` hiện lại cửa sổ đó; cửa sổ ẩn mà Zoom bật micro thì popup hiện không lấy focus, Ghi âm trên popup mở cửa sổ chính và ghi; Zoom nhả micro thì tự dừng sau 3 giây, nhả rồi bật lại trong 1 giây thì vẫn ghi; tắt Popup nổi khi vào họp thì không có popup. Icon menubar không chụp hay bấm được bằng Playwright: spec chỉ kiểm tin `tawny:rec-state`, menu kiểm bằng `tests/unit/tray-model.test.ts`.

## Kho ghi chú dạng file (#160)

- Bản desktop giữ mỗi ghi chú thành hai file trong `userData/notes/`: `<id>.json` (ghi chú bỏ lời thoại) và `<id>.t.json` (lời thoại); `index.json` giữ thứ tự. `localStorage` `tawny-v1` chỉ còn cài đặt, mẫu, thư mục, kèm `notesStore: 'files'`. Spec viết cho Chrome giữ cả kho trong `tawny-v1`; bản web vẫn như vậy.
- Lý do: `localStorage` của trang chỉ chứa khoảng 5,2 triệu ký tự (50–60 giờ lời thoại). Không dùng IndexedDB vì LevelDB của nó giữ bản ghi đã xoá trong file `.ldb` tới lần compaction (đo trên Electron 44), phá bảo đảm #136; `clearStorageData` thì xoá luôn file ghi âm.
- Mỗi lần lưu chỉ gửi ghi chú đổi (`src/data/notes-store.ts`); tiến trình chính ghi journal, ghi từng file (tmp + fsync + rename), ghi index rồi xoá journal. Lần lưu cuối lúc đóng trang ghi đồng bộ (`sendSync`).
- Lần mở đầu tiên sau khi cập nhật: chuyển ghi chú từ `tawny-v1` sang file (ghi vào thư mục tạm, đếm lại rồi mới đổi tên). Bản cũ giữ ở `tawny-v1-premigrate` và `notes-premigrate.json` tới lần mở thành công sau, hay tới khi xoá một ghi chú.
- Đĩa là nguồn sự thật: đã có `notes/index.json` thì app luôn đọc từ đó; `tawny-v1` dạng cũ (bản Tawny cũ ghi lại) được chép sang khoá `tawny-v1-legacy-<thời điểm>`. Có `tawny-v1` rút gọn mà không có kho trên đĩa, hay kho đọc lỗi: app không lưu gì cho tới khi người dùng Xoá toàn bộ dữ liệu.
