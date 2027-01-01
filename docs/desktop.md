# Bản desktop: tham chiếu kỹ thuật

Trang này dành cho người phát triển bản desktop (Electron). Trang mô tả chỗ bản desktop khác spec viết cho Chrome và cách các phần của bản desktop chạy.

Trang gồm các chủ đề sau:

- whisper.cpp đóng gói sẵn, cách đóng gói và kiểm bản `.app`.
- Menubar và popup nổi.
- Kết nối model AI trên mạng.
- `tawny-helper`: âm thanh của máy, lịch, phát hiện app họp.
- Người nói trong lời thoại, agent CLI trên máy và cách kiểm thủ công.

Cài đặt và các lệnh thường dùng nằm ở [phat-trien.md](phat-trien.md). Hướng dẫn cho người dùng nằm ở [huong-dan-su-dung.md](huong-dan-su-dung.md).

Bản desktop đóng gói `whisper-server` của whisper.cpp. Đây là cách tạo lời thoại mặc định và không cần cấu hình (docs/spec/ban-giao-dev.md mục 5, quyen-va-chinh-sach.md mục 3). Lúc mở app, app chỉ chọn cổng. Server chạy khi có request đầu tiên, ví dụ khi bắt đầu ghi hay khi chọn Tạo lại lời thoại. Lúc đó thanh xử lý báo "Đang nạp model…" trong khoảng 0,5 giây. Server tắt sau 10 phút không có request. Nhờ vậy model 289–627 MB không nằm trong bộ nhớ cả ngày (#88, `electron/whisper-demand.ts`).

## Build whisper.cpp và tải model

Trước khi build, cài `git`, `cmake`, `curl` và Xcode Command Line Tools. Trên macOS, cài cmake bằng `brew install cmake`. Sau đó chạy script sau:

```bash
bash scripts/fetch-whisper.sh
```

Script làm lần lượt các bước sau:

- Build `whisper-server` từ whisper.cpp theo tag cố định (`WHISPER_TAG`, mặc định trong script). Bản build bật Metal trên macOS, link tĩnh và ra `resources/whisper/bin/whisper-server`.
- Tải model theo `WHISPER_MODEL` vào `resources/whisper/models/`. Mặc định là `ggml-large-v3-turbo-q5_0.bin`, khoảng 550 MB. Model này chỉ dùng khi chạy từ mã nguồn. Bản đóng gói không chứa model whisper (#56). Để không tải model, chạy `WHISPER_MODEL=none bash scripts/fetch-whisper.sh`.
- Tải model VAD `ggml-silero-v5.1.2.bin` (huggingface.co/ggml-org/whisper-vad) vào `resources/whisper/vad/`.

Không commit binary, mã nguồn và model. `.gitignore` đã bỏ qua các file này.

## Đóng gói và chạy

```bash
npm run dist:mac        # release/Tawny-<version>-mac-arm64.dmg
npm run dist:linux      # release/Tawny-<version>-linux-x64.AppImage, .deb (chạy trên Linux)
npm run dist:win        # release/Tawny-<version>-win-x64.exe (chạy trên Windows)
```

`npm run dist:mac` chạy ba script, mỗi script hai lần: trước và sau `electron-builder`. Ba script là `scripts/whisper-bundle.mjs`, `scripts/build-native.mjs` và `scripts/fetch-diarize.mjs`. Cuối cùng lệnh chạy thử app. Các bước như sau:

1. Trước khi build, script lấy `whisper-server` từ `resources/whisper/bin` (`fetch-whisper.sh`). Nếu không có, script lấy từ `resources/whisper-dev/bin` (`whisper:dev`). Script lấy model VAD từ `vad/` theo cùng thứ tự và kiểm SHA-256. Sau đó script chép binary, model VAD và các thư viện ngoài hệ thống mà binary cần vào `resources/whisper-bundle/` (không commit). Với mỗi thư viện, script đổi đường dẫn sang `@executable_path` rồi ký ad-hoc lại. Ví dụ: `libomp` của Homebrew. Script không chép model whisper (#56). Người dùng tải model whisper trong app, xem [Model whisper tải thêm](#model-whisper-tải-thêm).
2. Trước khi build, `scripts/build-native.mjs` build `tawny-helper` từ `native/tawny-helper/*.swift` (`xcrun swiftc`, `arm64-apple-macos13.0`). Script ký ad-hoc helper với hardened runtime và `build/entitlements.mac.plist`, rồi đặt helper vào `resources/native/` (không commit). Sau đó script chạy `tawny-helper audio-tap --probe`. Nếu thiếu Xcode Command Line Tools hay `swiftc`, script dừng và in `xcode-select --install`.
3. Trước khi build, `scripts/fetch-diarize.mjs` tải hai thứ:

   - Model segmentation pyannote-3.0 và embedding 3D-Speaker CAM++ của sherpa-onnx, vào `resources/diarize/`.
   - Gói `sherpa-onnx-v1.13.8-osx-arm64-shared-no-tts.tar.bz2` (release chính thức của k2-fsa/sherpa-onnx), vào `resources/diarize-src/`.

   Không commit cả hai. Script kiểm SHA-256 cố định trong script. Nếu file đã khớp, script không tải lại. Script chép `bin/sherpa-onnx-offline-speaker-diarization` và các thư viện ngoài hệ thống mà binary cần vào `resources/diarize/bin/`. Script cũng biên dịch `voice-embed` (`native/voice-embed/voice-embed.c`) với C API trong gói đó và đặt vào cùng thư mục. Script đổi đường dẫn sang `@executable_path` và ký ad-hoc lại. `electron-builder.yml` chỉ chép `bin/` vào `Tawny.app/Contents/Resources/diarize`. Hai file model chỉ dùng lúc dev và lúc kiểm (#56).
4. Sau `electron-builder`, script kiểm `release/mac-arm64/Tawny.app/Contents/Resources/whisper` theo các điều kiện sau:

   - `bin/whisper-server` chạy được.
   - `models/` không có file `ggml-*.bin` nào (#56).
   - Có `vad/ggml-silero-v5.1.2.bin`.
   - Mọi thư viện ngoài hệ thống nằm cạnh binary.

   Sau đó script in danh sách file.
5. Sau đó script kiểm `Tawny.app/Contents/Resources/native/tawny-helper` theo các điều kiện sau:

   - Helper là arm64.
   - minos (in bằng `otool -l`) không lớn hơn 13.0. Nếu lớn hơn, lệnh dừng.
   - Helper đã ký.
   - `audio-tap --probe` in đúng một dòng JSON.
   - `decode --probe` và `ocr --probe` in `{"ok":true}`.
   - `ocr --serve` với stdin rỗng in `{"ok":true,"serve":true}` rồi thoát.

   Kết quả `{"ok":false,"kind":"permission",…}` vẫn đạt. Lý do là quyền thu âm thanh hệ thống tính cho app chạy lệnh (Terminal), không tính cho `Tawny.app`.
6. Sau đó `scripts/fetch-diarize.mjs --check-app` kiểm `Tawny.app/Contents/Resources/diarize` theo các điều kiện sau:

   - Không có file `.onnx` nào (#56).
   - `bin/sherpa-onnx-offline-speaker-diarization` là arm64.
   - Mọi thư viện ngoài hệ thống mà binary cần nằm trong `bin/` (`otool -L`).
   - Mọi file có chữ ký hợp lệ (`codesign --verify --strict`).

   Script kiểm `bin/voice-embed` theo cùng các điều kiện, thêm minos không lớn hơn 13.0, rồi chạy thử trên 8 giây tiếng máy tạo.

   Rồi script chạy binary tách người nói trên 1 giây im lặng bằng đúng code của app (`dist-electron/diarize-worker.js`). Model lấy ở `resources/diarize` của máy build, kiểm SHA-256 trước. Nếu thiếu gì, script dừng với mã thoát 1. Script in thứ còn thiếu và lệnh để có nó (`node scripts/fetch-diarize.mjs`).
7. Cuối cùng `scripts/check-packaged-launch.mjs` đọc Electron fuses của `Tawny.app`. Các fuse RunAsNode, NODE_OPTIONS và `--inspect` phải tắt. OnlyLoadAppFromAsar và kiểm hash ASAR phải bật. Xem `electronFuses` trong `electron-builder.yml`. Nếu fuse lệch, lệnh dừng. Sau đó script chạy file thực thi trong `Tawny.app`, đợi 10 giây rồi tắt app. Dữ liệu ghi vào thư mục tạm qua `--user-data-dir`, vì bản đóng gói bỏ qua `TAWNY_USER_DATA`. App phải còn chạy và đã có tiến trình `Helper (Renderer)`, tức là cửa sổ đã mở. Nếu app thoát sớm, lệnh dừng với mã thoát 1. Lệnh in mã thoát, log và tóm tắt crash report mới nhất trong `~/Library/Logs/DiagnosticReports`.

Để chạy thử riêng một bản đã đóng gói, chạy `node scripts/check-packaged-launch.mjs /Applications/Tawny.app --seconds 10`.

Tên gói là `Tawny.app` (`productName: Tawny` trong `electron-builder.yml`). File thực thi là `Contents/MacOS/Tawny`, helper là `Tawny Helper …`, tên hiển thị là Tawny (`CFBundleDisplayName`). Không đặt `productName` có dấu. Bản đóng gói có tên có dấu thoát ngay lúc nạp main (SIGTRAP). Chỉ đổi tên file thực thi thì chưa đủ.

Nếu app đóng gói không mở được (crash ngay lúc khởi động), chạy:

```bash
bash scripts/diagnose-packaged-launch.sh [đường/dẫn/Tawny.app]
```

Script in chữ ký, entitlements và fuse. Script so hash ASAR trong `Info.plist` với `app.asar` và kiểm tên có dấu (NFC/NFD). Sau đó script chạy thử các bản sao của app trong thư mục tạm, theo các cách sau:

- Ký lại như electron-builder (đối chứng).
- Tắt fuse ASAR integrity.
- Bỏ hardened runtime.
- Thêm `allow-unsigned-executable-memory`.
- Bỏ whisper.
- Đổi tên file thực thi không dấu.
- Build lại với `productName` không dấu. Đặt `SKIP_REBUILD=1` để bỏ bước này.

Cuối cùng script in bảng ĐẠT/LỖI và cách đọc bảng. Script không sửa app gốc.

Nếu thiếu binary, thiếu model VAD, model VAD sai SHA-256 hay không tìm thấy thư viện, lệnh dừng với mã thoát 1. Lệnh in thứ còn thiếu và lệnh để có nó, ví dụ:

```text
✗ Chưa đóng gói được: thiếu whisper.cpp cho bản desktop.
  - whisper-server (không có ở resources/whisper/bin/whisper-server hay resources/whisper-dev/bin/whisper-server)
  Cách sửa:
    WHISPER_MODEL=none bash scripts/fetch-whisper.sh
```

`whisper:dev` không build binary khi `PATH` đã có `whisper-server` có Metal (Homebrew). Bản Homebrew đó không được đóng gói. Khi đó, chạy `fetch-whisper.sh` để có binary tĩnh trong `resources/whisper/bin`. `WHISPER_MODEL` không có tác dụng với `npm run dist:mac`, vì bản đóng gói không chứa model whisper (#56). Người dùng tải model trong app vào `<userData>/models/whisper`, hoặc nhập file model từ đĩa.

`electron-builder.yml` chép `resources/whisper-bundle` vào `Tawny.app/Contents/Resources/whisper`. Khi chạy từ mã nguồn (`npm run electron:dev`), app dùng bản của `npm run whisper:dev` nếu có. Xem mục [Chạy dev với whisper.cpp trên máy](#chạy-dev-với-whispercpp-trên-máy). Nếu không có, app dùng thẳng `resources/whisper` trong repo.

## Thư mục dữ liệu và key

Tawny dùng origin `app://tawny`, khoá localStorage `tawny-v1` và IndexedDB `tawny-audio`. Thư mục dữ liệu là thư mục mặc định của Electron theo `productName`:

- macOS: `~/Library/Application Support/Tawny`.
- Linux: `~/.config/Tawny`.
- Windows: `%APPDATA%\Tawny`.

API key của nhà cung cấp trên mạng được mã hoá bằng `safeStorage`. Trên macOS và Linux, khoá giải mã nằm trong Keychain (libsecret) tên `<productName> Safe Storage`. Nếu khoá đó bị xoá hay tạo lại, key đã lưu không giải mã được nữa. Ví dụ: đặt lại Keychain hoặc đổi tên app. Khi đó app báo rõ ở ba chỗ (`electron/secret-read.ts`, `src/desktop/key-notice.ts`):

- Thông báo lúc mở app nêu tên nhà cung cấp và link tới Model AI.
- Ô API key ở Model AI ghi key cũ không đọc được nữa.
- Kiểm kết nối báo cùng lý do.

Lưu key mới thì hết báo. Windows không bị lỗi này. Windows dùng DPAPI, khoá nằm trong `Local State` của userData.

## Linux và Windows

`npm run dist:linux` (AppImage, deb, x64) và `npm run dist:win` (NSIS, x64) chạy cùng các bước với `dist:mac`, trừ icon và helper. Các điểm khác như sau:

- **whisper.cpp**: `bash scripts/fetch-whisper.sh` build `whisper-server` v1.7.6 bằng cmake, link tĩnh. Script tắt `GGML_NATIVE` để bản build chạy trên CPU có AVX2, không phụ thuộc CPU của máy build. Script tắt OpenMP để không cần `libgomp`. Windows dùng CRT tĩnh (`/MT`), nên không cần Visual C++ Redistributable. Trên Windows, script chạy trong Git Bash. `whisper-bundle.mjs` chép binary tĩnh. Trên Linux, script kiểm thêm bằng `ldd`.
- **Tách người nói**: `fetch-diarize.mjs` tải bản dựng sẵn sherpa-onnx v1.13.8 của k2-fsa cho từng OS (`linux-x64-shared-no-tts`, `win-x64-shared-MT-Release-no-tts`). Script kiểm SHA-256, rồi chép binary và thư viện onnxruntime vào `resources/diarize/bin`. Linux đọc thư viện qua RUNPATH `$ORIGIN`. Windows đọc DLL nằm cạnh `.exe`. `voice-embed` cần `gcc` trên Linux và `gcc` của MinGW-w64 trên Windows. Model giống hệt bản macOS.
- **tawny-helper**: `tawny-helper` chỉ có trên macOS. Trên OS khác, `build-native.mjs` in "bỏ qua". `--check-app` kiểm bản đóng gói không chứa helper, vì `extraResources` của helper nằm trong `mac:`. Preload chỉ đưa `sysAudio`, `calendar`, `meetingDetect` cho renderer trên macOS. Vì vậy trên OS khác, app không gọi helper, không hỏi lịch định kỳ và không ghi log lỗi lặp lại. Cài đặt ẩn các mục Lịch, Cuộc họp trong lịch, Nhắc trước, App họp dùng micro, Popup nổi (`macOnlyHidden`, `src/config/platform.ts`). Windows vẫn thu âm thanh của máy qua `getDisplayMedia` (loopback). Chromium trên Linux không có loopback, nên Linux ẩn thêm lựa chọn "Micro và âm thanh của máy".
- **Kiểm bản đóng gói**: `whisper-bundle.mjs`, `build-native.mjs`, `fetch-diarize.mjs --check-app` và `check-packaged-launch.mjs` đọc đường dẫn theo OS từ `scripts/app-layout.mjs`. Ví dụ: `release/linux-unpacked/tawny`, `release/win-unpacked/Tawny.exe`. `check-packaged-launch.mjs` kiểm fuse, `LICENSE` và `THIRD_PARTY_NOTICES.md` trong thư mục tài nguyên, rồi mở app. Trên Linux không có màn hình, script chạy dưới `xvfb-run -a`. Trên Windows, script đọc tiến trình qua PowerShell.

CI có job `package-smoke` (`.github/workflows/ci.yml`). Job chạy khi push main, hoặc khi PR đổi `electron/**`, `scripts/**`, `electron-builder.yml`, `package*.json`. Job build `--dir` trên macOS, Ubuntu 22.04 và Windows, rồi chạy `check-packaged-launch.mjs`. Bản smoke không có whisper và model. App vẫn chạy được khi thiếu chúng.

## Phát hành và cập nhật tự động

Để phát hành, đẩy tag `v<version>`. Tag phải trùng `version` trong `package.json`. `CHANGELOG.md` phải có mục `## [<version>]`. Commit của tag phải có một lần chạy CI xanh khi push lên `main` (#242). Job đầu `ci-green` kiểm việc này. Nếu chưa có, workflow dừng trước khi build. Tag đẩy lúc CI chưa xong thì chờ CI xanh rồi chạy lại workflow. Khi có tag, `.github/workflows/release.yml` build 3 OS song song và kiểm từng bản đóng gói. Sau đó workflow tạo GitHub Release **draft** kèm DMG, zip, AppImage, deb, exe, `latest*.yml`, `latest-mac.yml.sig`, `.blockmap` và `SHA256SUMS.txt`. Bản phát hành có thêm `Tawny-mac-arm64.dmg`, bản sao của DMG với tên không có số phiên bản (#322). README và [trang cài đặt](install.md) trỏ tới file này qua `releases/latest/download/`. Bộ cập nhật không dùng file này. Ghi chú phát hành lấy từ `CHANGELOG.md` (`scripts/release-notes.mjs`), cộng cách mở bản chưa ký.

Workflow dùng 2 secret: `GITHUB_TOKEN` và `TAWNY_UPDATE_SIGNING_KEY`. `TAWNY_UPDATE_SIGNING_KEY` là khoá bí mật Ed25519 (PEM PKCS#8) và chỉ nằm trong env của bước "Sign latest-mac.yml". Bước này chạy `scripts/sign-update-feed.mjs`:

1. Ký đúng byte của `latest-mac.yml` bằng `crypto.sign(null, data, key)` và ghi chữ ký base64 vào `latest-mac.yml.sig`.
2. Kiểm lại chữ ký bằng khoá công khai trong `electron/update-key.ts`. Nếu hai khoá không khớp, bước này báo `::error::` và dừng release.
3. Nếu thiếu secret khi release một tag `v*`, bước này báo `::error::` và dừng release (#242). Release thiếu `latest-mac.yml.sig` thì bản macOS thôi tự cập nhật. Chạy script ngoài tag `v*` mà thiếu secret thì chỉ báo `::warning::`.

Để đổi khoá, sửa `UPDATE_PUBLIC_KEY` trong `electron/update-key.ts` và secret cùng lúc. Bản đã cài chỉ nhận chữ ký của khoá cũ, nên các bản đó chỉ báo bản mới, không tự cài.

Chỉ job publish có `contents: write`. Mọi action được ghim theo SHA. Bấm Publish trên GitHub để phát hành. App không thấy bản draft.

Cập nhật trong app dùng electron-updater với `publish: github`. Code nằm ở `electron/updater.ts`, quyết định nằm ở `electron/update-policy.ts`. Cách xử lý khi có bản mới:

| Bản cài | Có bản mới thì |
| --- | --- |
| Windows (NSIS), Linux AppImage | Tải nền, xong hiện "Restart to update". Người dùng chọn lúc khởi động lại; đang ghi âm thì từ chối và báo dừng ghi trước. |
| macOS | Tải nền zip trong `latest-mac.yml`, báo %, kiểm rồi hiện "Restart to update". Không bấm thì cài lúc thoát. Squirrel.Mac từ chối app ký ad-hoc, nên app không gọi `quitAndInstall` mà dùng bộ cài riêng (`electron/mac-update.ts`). Chạy từ DMG, App Translocation hay thư mục không ghi được: chỉ báo, nút Release page mở trang release. |
| Linux deb | Chỉ báo, nút Release page. Không tự cài vì cần quyền root. |

App kiểm bản mới 30 giây sau khi mở, rồi mỗi 6 giờ. App chỉ kiểm khi công tắc "Check for updates automatically" đang bật. Công tắc nằm ở Cài đặt › Updates, lưu ở `userData/updates.json`, mặc định bật. Nút "Check now" kiểm ngay.

Bộ cài macOS (`electron/mac-update.ts`) chạy theo thứ tự sau:

1. Tải `latest-mac.yml` và `latest-mac.yml.sig` từ `https://github.com/quangphung218/tawny/releases/download/v<version>/`. Kiểm chữ ký Ed25519 trên đúng byte đã tải bằng khoá công khai trong `electron/update-key.ts`. Sau đó mới đọc YAML. `version` trong file đã ký phải bằng phiên bản đang tải. App không dùng `files` mà electron-updater đọc từ file chưa ký.
2. Nếu thiếu `.sig` (404, rỗng) hay chữ ký sai, app không tải zip và không cài. Mục Updates báo bản này không có chữ ký cập nhật hợp lệ. Release page là nút chính, như chế độ chỉ báo. Lần tự kiểm sau không tải lại phiên bản đó, chỉ "Check now" thử lại. Lỗi mạng hay mã HTTP khác (5xx) là lỗi mạng, kèm Retry.
3. Tải zip từ cùng thư mục release vào `userData/tawny-updater/`. Tên file lấy từ `latest-mac.yml` đã ký.
4. So size và sha512 với `latest-mac.yml` đã ký. Giải nén bằng `ditto`, rồi chạy `codesign --verify --deep --strict`. Bundle id phải là `app.tawny.desktop`, phiên bản phải khớp. Sai một bước thì app báo lỗi kèm Retry và Release page.
5. Lúc thoát, một script `sh` tách khỏi app chờ app thoát. Script đổi tên bản cũ thành `.Tawny.app.tawny-old` rồi đặt bản mới vào chỗ cũ. Nếu người dùng bấm Restart, script mở bản mới.
6. Bản mới ghi file `started` khi chạy lên, rồi bản cũ mới bị xoá. Nếu một bước hỏng, hay bản mới không chạy lên trong 90 giây, script trả bản cũ về chỗ cũ. Lần mở sau, app báo lỗi cài và không tự tải lại phiên bản đó.

Bản ký ad-hoc đổi mã băm sau mỗi lần cập nhật. Vì vậy macOS có thể hỏi lại quyền Micro, Âm thanh hệ thống, Lịch và mật khẩu Keychain. App báo trước điều này ở trạng thái "ready".

App chỉ gọi `https://github.com/quangphung218/tawny/releases` và không gửi dữ liệu nào khác. Trên Windows và Linux, electron-updater kiểm sha512 theo `latest.yml` và `latest-linux.yml`; hai file này chưa có chữ ký. Bản bằng hay thấp hơn bản đang chạy bị bỏ qua (`isNewer`, `allowDowngrade: false`). Nếu lỗi mạng lúc tự kiểm, app không báo và thử lại ở lần sau. Khi chạy từ mã nguồn (không có `app-update.yml`), mục Updates hiện "not available". e2e (`tests/e2e/electron/updates.spec.ts`) đặt `TAWNY_UPDATE_FEED`, `TAWNY_UPDATE_TARGET` và `TAWNY_UPDATE_PUBKEY` (khoá công khai thử, PEM). Spec sinh cặp khoá lúc chạy và ký feed giả. Bản đóng gói bỏ qua cả 3 biến. Chữ của mục này nằm ở vùng `updates` của từ điển (`src/i18n/en/updates.ts`, `src/i18n/vi/updates.ts`) và được gọi qua `t()`.

## Icon app

Nguồn icon là SVG 1024×1024 trong `assets/icon/`. Thư mục có 3 mẫu, so sánh ở `docs/icon-preview.html`. `npm run dist:mac` tự chạy `npm run icons:build` trước khi đóng gói. Khi đổi mẫu, chạy riêng lệnh:

```bash
npm run icons:build                                   # mẫu mặc định (SOURCE trong scripts/build-icons.mjs)
npm run icons:build -- assets/icon/tawny-b-wave.svg   # thử mẫu khác
```

Script cần Chromium của Playwright và `iconutil` (macOS). Script sinh ra các file sau:

- `build/icon.icns` (`mac.icon`).
- `build/icon.png` (cửa sổ và Dock khi `npm run electron:dev`).
- `build/icons/<cỡ>x<cỡ>.png` từ 16 đến 1024.
- `public/favicon-16.png`, `public/favicon-32.png`, `public/apple-touch-icon.png`.

Icon menubar vẽ từ `assets/icon/tray.svg` (không ghi) và `assets/icon/tray-rec.svg` (đang ghi). Icon đơn sắc đen trên nền trong suốt. Cùng lệnh đó sinh ảnh template `public/tray/trayTemplate.png` (16px), `trayTemplate@2x.png` (32px), `trayRecTemplate.png` và `trayRecTemplate@2x.png`. Vite chép các ảnh này vào `dist/tray/`.

## App làm gì khi khởi động

- **Chọn cổng**: tiến trình chính (`electron/whisper.ts`) chọn cổng trống trên `127.0.0.1` theo thứ tự sau:

  1. Cổng `17821`.
  2. Cổng lần trước, lưu ở `userData/whisper.json`.
  3. Cổng trống bất kỳ.

  Khi `17821` trống lại, lần mở sau quay về `17821`. Nếu phải bỏ cổng ưu tiên, log ghi lý do và cổng đã chọn. Nếu mọi cổng đều bận, log ghi các cổng đã thử và app không chạy server.
- **Chạy server**: tiến trình chính chạy `whisper-server -m <model> --host 127.0.0.1 --port <cổng> --request-path /<32 ký tự hex> -nc --suppress-nst --vad -vm <model VAD>`. Nếu không có `vad/ggml-silero-v5.1.2.bin` (hay file ở `TAWNY_WHISPER_VAD`), lệnh bỏ `--vad -vm`.
- **Làm nóng (#192)**: khi server chạy với `--vad` trả lời `GET /`, tiến trình chính gửi một request trước mọi request của renderer. Request này có 1 giây im lặng, `vad=false` và `response_format=json`. Lý do: whisper.cpp v1.7.6 dò lại ngôn ngữ cho mọi reply `verbose_json` trên mel của request trước. Nếu request đầu tiên của server vừa chạy không có tiếng, mel rỗng và server dừng với `SIGSEGV`. Lượt tự khởi động lại sau khi server thoát cũng làm nóng, và request tới trong lúc đó chờ. Log ghi `whisper-server warm-up done in <n> ms`.
- **Đường dẫn bí mật**: đường dẫn `--request-path` sinh ngẫu nhiên mỗi lần mở app. Đường dẫn giữ nguyên khi server tự khởi động lại. Renderer nhận địa chỉ `http://127.0.0.1:<cổng>/<đường dẫn>`. Log ghi `/<ẩn>` thay cho đường dẫn. whisper.cpp trả `Access-Control-Allow-Origin: *` và có `/load` nạp model từ đường dẫn bất kỳ. Vì vậy, trang web khác không có đường dẫn này thì không gọi được server (#77).
- **Chọn model**: app chọn model theo thứ tự sau:

  1. `TAWNY_WHISPER_MODEL`, chỉ khi chạy từ mã nguồn.
  2. Model người dùng chọn ở Model AI (`userData/whisper-model.json`). File model nằm trong `userData/models/whisper/`, xem [Model whisper tải thêm](#model-whisper-tải-thêm).
  3. Model đóng gói. Bản cài từ #56 không có model này. Khi chạy từ mã nguồn, model nằm ở `resources/whisper/models`.
  4. Model đã tải trong `userData/models/whisper/`.

  Trong một thư mục, app dùng `ggml-large-v3-turbo-q5_0.bin` nếu có. Nếu không, app dùng file `ggml-*.bin` đầu tiên theo tên, không tính file `.part`. Model VAD nằm ở `vad/`, không đặt vào `models/`.
- **Chưa có model nào**: app vẫn chọn cổng và đường dẫn bí mật, nên renderer có địa chỉ. Nhưng app không chạy server. Request tới server bị từ chối như khi server không lên. Renderer xếp ghi chú vào hàng chờ (mục [Model whisper tải thêm](#model-whisper-tải-thêm)).
- **Tham số mỗi request**: mỗi lần tạo lời thoại, renderer gửi thêm `no_context=true` và `suppress_nst=true`. Hai tham số này có tác dụng cả với server người dùng tự chạy.
- **Ghép lời thoại** (`whisperLines`, `src/transcript/whisper.ts`): app bỏ hai loại đoạn sau:

  - Đoạn có `no_speech_prob > 0.6` và `avg_logprob < -1`.
  - Đoạn lặp lại đoạn liền trước. App so sánh không kể hoa thường, dấu câu, chữ số, và chỉ với câu từ 3 chữ trở lên.

  File im lặng thì không có đoạn nào.
- **Log của server**: log nằm ở `<userData>/logs/whisper-server.log`. Electron đặt `userData` theo `productName` trong `package.json` (`Tawny`). Nếu không có `productName`, Electron dùng `name`. Trên máy mới, đường dẫn là `~/Library/Application Support/Tawny/logs/whisper-server.log` (Linux `~/.config/Tawny`, Windows `%APPDATA%\Tawny`). Hộp lỗi whisper trong app lấy đường dẫn này từ tiến trình chính (`window.tawny.whisper.log`).
- **Khởi động lại**: nếu server dừng bất thường khi app đang chạy, app tự khởi động lại server một lần trên cùng cổng. Khi thoát app (⌘Q), app tắt server bằng SIGTERM, sau 2 giây bằng SIGKILL.
- **Server của lần chạy trước (#400)**: nếu app bị tắt đột ngột, server vẫn chạy. App ghi mỗi server đã mở vào `<userData>/servers.json`. Lần mở sau, app đọc file này và dừng các server còn chạy. App chỉ dừng tiến trình khớp pid, giờ bắt đầu, đường dẫn binary và tham số. Server do bạn tự chạy không bị dừng. Bản Windows chưa có bước này.
- **Báo cho giao diện**: preload báo địa chỉ server và đường dẫn log cho giao diện (`window.tawny.whisper.endpoint`, `window.tawny.whisper.log`).
- **Chạy nền**: trên macOS, app chạy nền khi đóng cửa sổ, có icon menubar và popup nổi. Xem [Menubar, popup và chạy nền](#menubar-popup-và-chạy-nền).

Trong giao diện, bản desktop có các điểm sau:

- Model chuyển giọng nói mặc định là whisper.cpp. Không có lựa chọn Nhận dạng của trình duyệt, vì Web Speech không chạy trong Electron.
- Ô địa chỉ whisper.cpp ở Model AI hiện địa chỉ server đóng gói. Nếu cổng `17821` bận, ô hiện cổng app đã tự chọn. Nếu người dùng đổi sang địa chỉ khác, app gọi địa chỉ đó. App gọi server đóng gói khi ô có một trong các giá trị sau:

  - Ô để trống.
  - Địa chỉ mặc định `http://127.0.0.1:17821`.
  - Địa chỉ mặc định của các bản trước (dữ liệu lưu từ bản cũ).
  - Đúng địa chỉ đóng gói.
- Bản web không có server đóng gói. Ô địa chỉ whisper.cpp của bản web mặc định là `http://127.0.0.1:17821`. Địa chỉ này khớp lệnh hướng dẫn `whisper-server ... --host 127.0.0.1 --port 17821` hiện ngay dưới ô.

## Lời thoại trực tiếp

Bản desktop với whisper.cpp chép lời trong lúc ghi (#61). Cách cũ chép cả file sau khi dừng. Bản web giữ cách cũ.

- `src/recording/live-tap-worklet.ts` là AudioWorklet. Worklet nhận đồ thị trộn 2 kênh (micro, máy) hoặc chỉ micro. Worklet hạ mẫu về 16 kHz và gửi khối 100 ms về renderer. `src/recording/live-tap.ts` nối vào `capture.ts` và gửi từng đoạn tới whisper-server. Hàm gửi là `whisperSegment`, cùng form với chạy cả file.
- `src/transcript/segmenter.ts` chia đoạn. Bốn luật đầu theo Minuta:

  - Bước 32 ms.
  - Mở đoạn lùi 256 ms.
  - Đóng đoạn sau 800 ms im.
  - Bỏ đoạn dưới 192 ms tiếng.
  - Đoạn đã có 2 giây mà người nói nghỉ 400 ms: cắt ngay (#330). App giữ 256 ms im ở cuối đoạn, như khi đóng vì im.
  - Đoạn dài từ 6 giây mà người nói chưa nghỉ đủ 800 ms: cắt ở giữa khoảng nghỉ dài nhất đã có (#330). Khoảng nghỉ phải dài ít nhất 400 ms khi đoạn dài 6 giây. Mức này giảm dần còn 200 ms khi đoạn dài 7 giây.
  - Đoạn dài 7,5 giây mà không có khoảng nghỉ: cắt ở chỗ nhỏ tiếng nhất trong 4 giây cuối. Đoạn sau lặp lại 1 giây âm thanh (`overlap`).

  Mỗi khung là tiếng hay im tuỳ theo RMS so với sàn tiếng ồn tự học (tối thiểu 0,01).
- `src/transcript/live.ts` (`LiveSession`) gửi một request một lúc, theo thứ tự. App chỉ gửi đoạn đã đóng, không gửi đoạn đang mở để xem trước. Chữ hiện ra là chữ đã chép xong (#330). Mỗi đoạn đi qua `whisperLines`, rồi `appendLine` với mốc trong file. `whisperLines` lọc đoạn im và câu lặp, kể cả câu lặp dòng cuối của đoạn trước. Khi tạm dừng, app đóng đoạn đang mở và bỏ mẫu lúc dừng. Nhờ vậy mốc thời gian khớp file ghi.
- Whisper hay sai dấu khi nghe một câu ngắn đứng riêng. Vì vậy `LiveSession` gửi kèm âm thanh của các đoạn ngay trước (#330):

  1. App chỉ gửi kèm khi đoạn mới nối liền lời đang nói và hàng đợi trống. Các đoạn phải cùng track và cùng ngôn ngữ. Request dài tối đa 8 giây (`CONTEXT_S`).
  2. `dropKnown` (`whisper-lines.ts`) so chữ nghe lại với chữ đã có. Hàm tìm chỗ bắt đầu của đoạn mới và bỏ phần chữ trước chỗ đó.
  3. Con số có thể nằm hai bên chỗ cắt ("một trăm | hai mươi triệu"). Khi đó app lấy con số của lần nghe liền cả hai đoạn ("120 triệu"). Dòng trước bỏ con số cũ.
  4. Nếu lần nghe liền không có dấu câu ở chỗ cắt, câu của dòng trước chưa hết. App bỏ dấu chấm ở cuối dòng đó. Dấu phẩy không tính, trừ khi nó ở giữa con số và đơn vị. Lý do: whisper hay đặt dấu phẩy giữa hai câu tiếng Việt đã hết. Nếu phần gửi kèm chỉ là dòng đó, dòng lấy luôn chữ nghe lại.
  5. App không đổi dòng mà người dùng đã sửa, đang sửa, đang focus hay đang chọn chữ (`fixLine` trong `recording/live.ts`).
  6. Nếu chữ nghe lại khác quá 35 %, app gửi lại riêng đoạn mới. App cũng làm vậy khi không còn chữ nào cho đoạn mới, hay khi con số cần sửa nằm ở dòng không đổi được.
- Bản ghi 2 kênh có hai track, "Bạn" và "Người khác" (#287). Mỗi track có bộ chia đoạn, dòng cuối và chữ chờ riêng. Hai track dùng chung hàng đợi:

  - Đoạn đóng trước được gửi trước. Đoạn của "Bạn" chờ các đoạn của "Người khác" bắt đầu trước khi nó hết.
  - App chỉ ghép các đoạn cùng track và cùng ngôn ngữ.
  - Dòng mới vào đúng chỗ theo giờ nói (`appendLine`, `insertToWindow`). Các dòng khác giữ nguyên node trong trang.
- `src/transcript/bleed.ts` tìm tiếng của người khác lọt vào micro khi bạn không đeo tai nghe. App so phổ của micro với phổ của kênh máy trong 6 giây gần nhất để tìm độ trễ và mức lọt. Phần micro chỉ có tiếng lọt vào thì bị tắt tiếng. Sau đó `dropEcho` (`whisper-lines.ts`) bỏ câu lặp của "Bạn" khi đủ ba điều. Phần lớn câu nằm trong lúc người khác nói. Từ 70 % chữ của câu nằm gần liền nhau trong lời của họ. Micro không khác hẳn kênh máy ở khoảng đó (`Bleed.maybe`).
- Ngôn ngữ của track nằm ở `note.trackLang` (`src/data/meeting-lang.ts`), kèm giây bắt đầu áp dụng. Thứ tự ưu tiên: người dùng chọn cho track, ngôn ngữ app tự nhận, ngôn ngữ cuộc họp. App tự nhận cho cả hai track khi cuộc họp để Tự nhận diện. Với cài đặt mặc định (`settings.languageFollowsUi`), app chỉ tự nhận cho "Người khác" (#363). `LiveLangs` cộng xác suất ngôn ngữ mà whisper-server trả kèm mỗi đoạn (`LangVote`). Đoạn không ra chữ (tiếng gõ phím) không được tính, vì server trả xác suất của request trước. Nghe đủ 30 giây có lời thì app khoá ngôn ngữ của track đó. Lượt chép cả file cũng nhận ngôn ngữ theo cách này. Nếu có đoạn đã chép bằng ngôn ngữ khác, app chép lại cả file sau khi dừng.
- Với cài đặt mặc định, `LangVote` gửi đoạn của "Người khác" bằng ngôn ngữ đang đoán, lúc đầu là ngôn ngữ cuộc họp (#363):

  - whisper-server tính xác suất từ âm thanh, không theo ngôn ngữ được gửi. Vì vậy app chỉ gửi lại đoạn khi nghe ra thứ tiếng kia.
  - App chỉ chọn thứ tiếng kia khi đã nghe từ 3 giây có lời. Xác suất của nó phải đứng đầu và gấp đôi ngôn ngữ cuộc họp. Các ca khác dùng ngôn ngữ cuộc họp.
  - Nếu server không trả `language_probabilities`, app gửi `auto`.
  - Bản web gửi cả file trong một request, nên app gửi `auto`.
  - Khi hai bên nói hai thứ tiếng, `dropEcho` không gỡ được câu lặp của "Bạn" vì chữ không trùng. Nếu nghi có câu lặp như vậy, app chép lại cả file sau khi dừng.
  - Nếu lời thoại trực tiếp lỗi giữa chừng, app không khoá ngôn ngữ. Lượt chép cả file tự nhận lại.
- Người nói có thể đổi tiếng giữa cuộc họp (#393). `LangTimeline` (`src/transcript/lang-timeline.ts`) giữ ngôn ngữ của track theo từng phần, cho cả lúc ghi và lượt chép cả file:

  1. Sau khi khoá ngôn ngữ, app vẫn đọc xác suất trong mỗi phản hồi. Việc này không tốn thêm request.
  2. App nghe rõ thứ tiếng khác (xác suất từ 0,75) đủ 3 giây liền thì mở phần mới từ câu đầu của dãy đó.
  3. Một request có thể chứa hai thứ tiếng nhưng chỉ có một bộ xác suất. Khi đó `src/transcript/lang-cut.ts` chia âm thanh ở các khoảng nghỉ. App hỏi whisper từng mẩu, lùi từ phía tiếng mới, và dừng ở mẩu đầu tiên rõ là tiếng cũ. Mẩu nghe không rõ (xác suất dưới 0,75) không dời chỗ đổi.
  4. Lúc ghi, app chỉ hỏi như vậy sau khi dừng, để không làm chậm chữ. Nếu chỗ đổi nằm sớm hơn, app chép lại cả file.
  5. `note.trackLang` giữ một mục cho mỗi phần. Ngôn ngữ người dùng đã chọn không bị ghi đè.
- Lượt chép cả file gửi riêng từng track, nên lượt của người kia là im lặng. VAD bỏ im lặng đó, và một segment của whisper có thể chứa lời của hai lượt (#389). `src/transcript/turns.ts` chia segment như vậy:

  1. Mốc của token (`words`) là mốc trong âm thanh đã bỏ im lặng, nên không cho biết khoảng nghỉ. App đo tiếng nói của hai track để tìm các khoảng track này im mà người kia nói.
  2. App chia token theo tỉ lệ tiếng nói trước và sau khoảng đó, ưu tiên chỗ có dấu câu.
  3. Khoảng im phải dài từ 0,5 giây. Khoảng im 0,3–0,5 giây chỉ được chia ở chỗ có dấu câu.
- Khi máy bận, Chromium có thể bỏ vài khối âm thanh (#404). Mốc trong file webm vẫn đúng, nhưng `decodeAudioData` nối liền các mẫu còn lại. App bù im lặng cho cả hai track:

  - File: `src/transcript/webm-gaps.ts` đọc mốc của từng gói Opus. `decode16k` (`whisper.ts`) chèn im lặng, nên Tách người nói và mẫu giọng cũng đúng mốc.
  - Lúc ghi: worklet gửi kèm hiệu số giữa đồng hồ và số mẫu đã nhận. `src/recording/lost-sound.ts` phân biệt khối tới trễ với khối bị mất, rồi gọi `LiveSession.skip`.
  - Một chỗ mất dài hơn 10 phút không được chèn (`MAX_GAP_S`), vì đó là lúc máy ngủ.
  - File nhập giải mã bằng `tawny-helper` không đi qua bước này.
- Sau khi cắt ở chỗ không có khoảng nghỉ, `whisper-lines.ts` bỏ chữ cuối của đoạn trước (`dropClipped`), vì chữ đó có thể bị cụt. Hàm `dropOverlap` bỏ chữ lặp ở đầu đoạn sau. Nếu đoạn sau không lặp lại chữ nào của đoạn trước, app đưa chữ đã bỏ trở lại.
- Một request tốn thời gian gần như nhau dù đoạn ngắn hay dài. Vì vậy `LiveSession` ghép các đoạn liền nhau đang chờ thành một request, tối đa 25 giây.
- Lúc bắt đầu ghi, app nạp sẵn whisper-server. Khi dừng ghi, app lưu file và xoá bản ghi dở như cũ. Sau đó app chép đoạn cuối ("Đang chép đoạn cuối…", tối đa 60 giây) trước khi tóm tắt hay mở Xem lại. Trong lúc đó, Tạo lại lời thoại bị chặn.
- Nếu xong mà không lỗi và có dòng, app ghi `tsource = 'whisper-local'` và `whisper.live = true`. Các dòng liền nhau cùng người nói, cách nhau ≤ 1,5 giây, được gộp. Nếu bật Tách người nói, app gộp sau khi tách (`whisper.post`, `postLive` trong `whisper.ts`). Thứ tự là: giải mã file lấy kênh máy, tách, gộp, xoá file nếu chọn, rồi tóm tắt. Chép cả file (Tạo lại lời thoại, file tải lên) không gộp dòng.
- Nếu lỗi giữa chừng hay không ra dòng nào, app giữ `whisper-pending`. Sau khi dừng, app chạy cả file như trước.
- App ưu tiên đoạn trực tiếp khi đang chép cả file của ghi chú khác (phần còn lại của #61). Mọi request `/inference` của renderer đi qua `src/transcript/whisper-gate.ts`, một request một lúc. Đoạn live đã đóng đi trước. Khi một đoạn live vừa xong, gate chờ hết lượt macrotask đó rồi mới trao lượt cho đoạn file. Nhờ vậy đoạn live kế tiếp trong hàng đi liền.
- Bản desktop chia lượt chép cả file thành đoạn ≤ 30 giây (`whisper-chunks.ts`). Mỗi đoạn cắt ở khung im nhất trong 8 giây cuối. App gộp kết quả rồi chạy `whisperLines` một lần trên cả file. Đoạn live chờ nhiều nhất một đoạn file. Bản web gửi một request cả file như cũ.
- `tests/unit/whisper-gate-guard.test.ts` chặn chỗ gọi `/inference` mới không qua gate. `tests/e2e/electron/live-priority.spec.ts` đo bằng server giả xử lý lần lượt (`FAKE_WHISPER_SERIAL=1`, `FAKE_WHISPER_MS_PER_S`).
- `npm run test:live-latency` đo độ trễ từng câu bằng whisper-server thật và giọng `say`. Kết quả mới nhất ở [reports/live-latency-2026-12-29.md](reports/live-latency-2026-12-29.md).
- Phần chưa làm: đo thời gian chép một đoạn 30 giây với large-v3-turbo. Số này là độ trễ thêm tối đa của đoạn live khi đang chép cả file.

### Model nhanh khi model đang chọn không theo kịp

Với model lớn, một request có thể lâu hơn lời nói (#330). Khi đó app chép phần trực tiếp bằng model nên dùng (`small-q5_1`), nếu máy đã tải model này và nó nhỏ hơn model đang chọn. Không có model nhỏ thì app dùng model đang chọn như cũ. App không đổi model nếu người dùng tự chạy whisper-server.

1. `src/recording/live-model.ts` đo thời gian xử lý từng request, không tính lúc chờ lượt. Một request lâu hơn 4 giây, hoặc hai request liền nhau lâu hơn 2,5 giây, là không theo kịp.
2. App chạy whisper-server thứ hai (`electron/whisper-live.ts`) với model nhỏ. Server này có cổng và đường dẫn bí mật riêng. Nó tắt sau 2 phút không có request, và tắt khi thoát app.
3. Các đoạn sau đi tới server thứ hai, tới hết bản ghi. Nếu server này lỗi, app gửi lại đoạn đó tới server chính.
4. Khi dừng ghi, lời thoại trực tiếp dùng được ngay. `whisperQueue.redo` nhớ rằng app còn phải chép lại cả file bằng model đang chọn.
5. App chép lại cả file, rồi tóm tắt. Nếu app tắt giữa chừng, lần mở sau app chép tiếp. Nếu chép lại không thành, app dùng lời thoại trực tiếp. Khi đó app giữ file ghi âm, kể cả khi người dùng đã chọn **Chỉ giữ lời thoại**.

Khi chép lại, app chia file thành các đoạn tối đa 30 giây. Đoạn nào có dòng người dùng đã sửa, đã đổi người nói, đang mở ô sửa hay đã xoá (`tGone`) thì app giữ nguyên lời thoại trực tiếp của cả đoạn đó (`liveChunks`). App không cắt âm thanh theo mốc của dòng đã sửa, vì whisper bỏ mất chữ khi âm thanh bị cắt giữa câu. Dòng nằm trên ranh giới của hai đoạn thì app giữ cả hai đoạn. Nếu chép lại bị lỗi, bị huỷ hay không ra dòng nào, app giữ lời thoại trực tiếp rồi làm tiếp các bước sau.

### Dịch trực tiếp

App dịch câu tiếng Anh và tiếng Nhật của "Người khác" sang tiếng Việt trong lúc ghi (#287, #328, #329). Mặc định tắt (`recording.translate`). Model là Hy-MT3 1.8B (GGUF, Apache-2.0, 1,35 GB), chạy bằng `llama-server` của llama.cpp. Không có chữ nào ra khỏi máy.

1. `LiveSession` chép xong một câu. Câu gốc hiện ngay.
2. `src/recording/live-translate.ts` chọn câu cần dịch: track "Người khác" và ngôn ngữ đã dùng để chép là `en` hoặc `ja`.
3. `Translator` (`src/transcript/translate.ts`) xếp hàng và gửi một request một lúc. Câu mới nhất đi trước. Request kèm 4 câu trước và các tên có trong câu (danh sách Tên và thuật ngữ, từ điển riêng).
4. `electron/translate.ts` soạn đề bài (`translate-text.ts`) và gọi `llama-server`. Câu trả về rỗng, quá dài hay mất tên thì app bỏ.
5. Bản dịch thay chỗ câu gốc ở màn đang ghi và cửa sổ nổi. App lưu câu dịch đã hiện vào `n.captions`, để sau cuộc họp đánh dấu các dòng có bản dịch khác.

Các luật của hàng đợi:

- Câu chưa có bản dịch sau 8 giây kể từ lúc câu gốc hiện thì app bỏ (`LATE_MS`).
- Whisper đang chép một đoạn thì app huỷ request dịch và gửi lại sau. Mỗi câu nhường một lần. Mỗi lượt bận nhường tối đa 2,5 giây (`HOLD_MS`).
- Lỗi dịch không hiện thông báo và không đụng tới phần ghi hay chép lời.

`llama-server` chỉ chạy khi đang ghi có bật dịch (`live`), hoặc khi đang dịch lời thoại của một ghi chú (`note`):

- Server nghe ở 127.0.0.1, cổng trống bất kỳ. Mỗi lần chạy có key mới, truyền qua biến môi trường `LLAMA_API_KEY`.
- Tham số giới hạn tài nguyên (`llamaArgs`): ngữ cảnh 2048 token, một slot, tối đa 4 luồng CPU, không giữ prompt trong RAM (`--cache-ram 0`).
- Khi không còn việc nào cần server, renderer thoát hay thoát app, tiến trình chính dừng server. Việc `note` không gửi câu nào trong 60 giây thì tiến trình chính coi như đã xong. Tiến trình chính tự theo trạng thái ghi, không chờ renderer báo.
- Server thoát giữa chừng thì câu sau chạy lại server, tối đa 3 lần trong một lượt.
- Log ở `<userData>/logs/llama-server.log`. Log không có lời thoại.

#### Dịch lời thoại sau cuộc họp

`src/transcript/translate-note.ts` dịch lời thoại của ghi chú ở nền, mỗi lúc một ghi chú, mỗi request một câu.

1. Ghi chú có `n.tr.on` và còn dòng chưa có bản dịch đúng với chữ hiện tại thì được dịch.
2. App chờ khi đang ghi, chép lời, tách người nói hay tóm tắt, và khi hộp Xem lại đang mở.
3. Tiếng Việt được dịch sang tiếng Anh. Thứ tiếng khác được dịch sang tiếng Việt (`targetOf`).
4. Bản dịch nằm ở phần tử thứ 6 của dòng: `{ s: câu gốc, t: bản dịch, c?: 1, old?: 1 }`. `c` là dấu khác phụ đề. `old` là dòng chờ dịch lại vì danh sách tên vừa đổi: bản cũ vẫn hiện tới khi có bản mới. App lưu mỗi 5 giây.
5. `s` khác chữ hiện tại thì bản dịch không hiện, và dòng đó được dịch lại.

Các luật khác:

- `t` rỗng nghĩa là model trả câu không dùng được. Dòng đó hiện câu gốc.
- Mỗi câu được chờ tối đa 30 giây (`NOTE_ANSWER_MS`). Một dòng không có câu trả lời 3 lần (`MAX_MISS`) thì app bỏ qua dòng đó trong phiên, hiện câu gốc và dịch dòng sau.
- App thôi ghi chú đó trong phiên và hiện một thông báo khi 3 dòng liên tiếp bị bỏ qua (`MAX_SKIP`), hay khi server không chạy được.
- Khi cách xem đổi mà người dùng không bấm công tắc, app vẽ lại chữ của các dòng (`syncRows`). Ví dụ: vừa dịch xong. Dòng đang sửa giữ nguyên.
- Khi xem Bản dịch hoặc Song song, thanh tìm tìm cả trong bản dịch. Thay chỉ đổi bản gốc.
- Tên trùng một từ tiếng Anh thông thường ("Hope", "Will") vẫn có trong đề bài. App chỉ bỏ bản dịch mất tên này khi tên viết hoa và đứng sau một từ khác trong câu.
- Bản tóm tắt, chữ gửi agent và thư mục Markdown luôn dùng bản gốc. Sao chép và xuất file theo cách xem.
- Danh sách Tên và thuật ngữ ở `src/data/terms.ts`. Ghi chú chỉ lưu từ người dùng thêm và bỏ (`n.terms`). `src/data/kana.ts` nhận ra tên viết bằng katakana.

Đo với model thật: `TRANSLATE_MODEL=<file .gguf> npm run test:translate-note`. Kết quả ở [reports/translate-after-meeting-2026-12-28.md](reports/translate-after-meeting-2026-12-28.md).

#### Model và server dịch

Model tải bằng trình tải của model whisper (`electron/whisper-download.ts`, `TRANSLATE_MODEL`) vào `<userData>/models/translate`. Xoá toàn bộ dữ liệu dừng server và làm rỗng log, nhưng giữ model đã tải (như model whisper).

Để build server lúc dev, chạy `bash scripts/fetch-llama.sh`. Không có binary thì app không hiện nút **Dịch**. `scripts/whisper-bundle.mjs` chép và kiểm binary cho bản đóng gói (`Contents/Resources/llama/bin`).

Đo với model thật: `TRANSLATE_MODEL=<file .gguf> npm run test:translate-latency`. Kết quả ở [reports/live-translation-2026-12-28.md](reports/live-translation-2026-12-28.md).

## Model whisper tải thêm

Bản cài không có model whisper hay model tách người nói (#56). Spec viết cho bản có model đóng gói. Bản desktop khác spec ở chỗ này.

| Model | Cỡ | Nằm ở |
| --- | --- | --- |
| whisper `tiny`, `base-q5_1`, `small-q5_1` (Nên dùng), `medium-q5_0`, `large-v3-turbo-q5_0`, `large-v3-turbo` | 75 MB, 60 MB, 190 MB, 540 MB, 550 MB, 1,6 GB | `<userData>/models/whisper/ggml-*.bin` |
| Tách người nói: pyannote segmentation-3.0 và 3D-Speaker CAM++ | khoảng 36 MB cả hai | `<userData>/models/diarize/*.onnx` |

Trên macOS, `<userData>` là `~/Library/Application Support/Tawny`. Để xoá model whisper, bấm nút Xoá trong bảng. Nếu model đang dùng, chọn model khác trước. Để xoá model tách người nói, tắt app rồi xoá thư mục `models/diarize`.

Model AI › Chuyển giọng nói thành chữ có bảng model whisper (#56). Code nằm ở `electron/whisper-download.ts` và `src/desktop/whisper-models.ts`. Trạng thái dùng chung nằm ở `src/desktop/model-status.ts`. Bảng chỉ hiện khi ô địa chỉ whisper.cpp đang trỏ tới server đóng gói. Nếu chưa có model, bảng có dòng "Chưa có model chép lời".

- **Danh mục**: danh mục cố định nằm trong `electron/whisper-models.ts`. Mỗi model có tên, cỡ, chất lượng, tốc độ, URL ở huggingface.co/ggerganov/whisper.cpp và SHA-256. Danh mục dùng cùng bảng với `scripts/whisper-dev-env.mjs`. `small-q5_1` có nhãn Nên dùng.
- **Tải**: app tải khi người dùng bấm Tải. Màn chào tự tải model nên dùng nếu máy chưa có model (#321). App tải vào `<file>.part`. App dùng `Range` để tải tiếp sau khi Tạm dừng, mất mạng hay tắt app giữa chừng. Tải xong, app kiểm SHA-256 rồi mới đổi tên. Nếu SHA-256 sai, app xoá file và báo file hỏng. Mỗi model chỉ có một lượt tải.
- **Tải tiếp khi mở app** (`electron/model-intent.ts`): `userData/models/downloads.json` ghi các lượt tải chưa xong. App bỏ lượt khỏi file khi Tạm dừng, Huỷ, tải xong, SHA-256 sai, máy chủ từ chối hay thư mục model không cho ghi. App giữ lượt khi mất mạng, ổ đĩa đầy hay tắt app giữa chừng. Khi mở app, app tải tiếp đúng các lượt còn trong file. Nếu Tạm dừng rồi tắt app, lượt đó vẫn Tạm dừng khi mở lại. Nếu file hỏng, app bỏ qua file.
- **Lượt tải bị dừng** (#321): nếu 15 giây không có byte mới, app cắt kết nối và báo `stalled`. Nếu mất kết nối, app báo `network`. Với hai lỗi này, app tự thử lại sau 2, 4, 8 rồi 15 giây, từ chỗ dừng. App giữ thông báo lỗi tới khi có byte mới. Nếu ổ đĩa đầy (`disk`) hay thư mục model không cho ghi (`write`), app chờ người dùng bấm Thử lại.
- **Model đầu tiên**: khi app chưa có model nào, model tải xong đầu tiên được dùng ngay. Nếu hai lượt xong cùng lúc, chỉ lượt xong trước được dùng.
- **Dùng model này**: app lưu lựa chọn vào `userData/whisper-model.json`. Nếu server đang chạy model cũ, app dừng hẳn server (không tự chạy lại) và giữ cổng như khi tắt vì rảnh. Request sau chạy server với model mới, cùng cổng, cùng `--request-path`. Model đóng gói vẫn chọn lại được nhưng không xoá được.
- **Khi đang tạo lời thoại**: app chặn Dùng model này và Xoá, vì request tới server đang chạy sẽ bị cắt. Model đang dùng không có nút Xoá.
- **Xoá toàn bộ dữ liệu**: app dừng lượt tải, xoá `downloads.json` và bỏ lựa chọn model. Nếu có model đóng gói, app quay về model đó. Nếu không, lần mở sau app dùng model đã tải trong `models/whisper`. App giữ lại file model đã tải, vì file model không phải dữ liệu cá nhân.

Hàng chờ chép lời (`src/transcript/queue.ts`) chạy như sau:

- Khi dùng server đóng gói mà chưa có model, Tạo lời thoại không gọi server. Quy tắc này áp dụng sau khi ghi, ở Xem lại, ở nút trong ghi chú và khi nhập file. Ghi chú giữ `tsource: 'whisper-pending'` và có `whisperQueue` (tóm tắt sau, xoá file sau). Hộp "Chưa có model chép lời" mời tải model nên dùng. Nếu model đang tải và ghi chú đang mở, app không mở hộp. Lời thoại trực tiếp (#61) không bật.
- Ghi chú đang chờ có nhãn "Chờ lời thoại" và khung tiến độ (`src/transcript/wait.ts`, #321). Lúc vừa ghi xong, nếu khung nằm ngoài màn hình, app mở khung Lời thoại hay cuộn tới khung. Nếu người dùng đang gõ, app chỉ hiện thông báo ngắn. Khung báo một trong bốn trạng thái: đang tải, bị dừng, chưa tải, chờ tới lượt. App chỉ đổi chữ trong khung, không vẽ lại màn, vì người dùng có thể đang gõ ghi chú. Nếu lượt chép bị lỗi hay bị huỷ, ghi chú không còn là đang chờ và có lại nút Tạo lời thoại.
- Khi model sẵn sàng, app chép lời lần lượt ở nền, ghi chú cũ trước. Model sẵn sàng khi tải xong, khi chọn model, hay khi đã có lúc mở app. Nếu app đang xử lý ghi chú khác, hàng chờ phải chờ. Nếu người dùng đã đổi sang server tự chạy, app để nguyên hàng chờ. Ghi chú mất file ghi âm bị bỏ khỏi hàng chờ.
- Tự xoá file ghi âm quá hạn bỏ qua ghi chú đang chờ. File đó là bản duy nhất của cuộc họp.
- Tự xoá cũng bỏ qua file ghi âm chưa được chép, kể cả khi ghi chú không ở trong hàng chờ (`unheard`, `src/transcript/live.ts`). Ghi chú không có dòng lời thoại nào thì tính là chưa được chép, trừ khi app đã nghe và không thấy tiếng nói (#402).

App tắt trước khi chép lời xong (#358):

1. App lưu `whisperQueue` cùng lần lưu với `n.audio`: khi dừng ghi, khi khôi phục bản ghi và khi nhập file. App bỏ cờ này khi lời thoại đã lưu.
2. Lần mở sau, hàng chờ chép lại cả file. Các dòng người dùng đã sửa hay đã xoá giữ nguyên. Sau đó app tóm tắt, nếu tự tóm tắt đang bật.
3. Lời thoại trực tiếp mới có một phần thì ghi chú giữ `tsource: 'whisper-pending'`. Nếu lượt chép bị lỗi, app không lấy phần này làm bản cuối.
4. Hàng chờ bỏ qua ghi chú đang chép đoạn cuối, đang mở ở Xem lại hay đang được chép. Mỗi file chỉ có một lượt chép.
5. Hàng chờ tự chạy một ghi chú tối đa 3 lượt (`AUTO_TRIES`), mỗi lần mở app một lượt. Lượt tự chạy bị lỗi thì app hiện thông báo, không mở hộp.
6. Nếu người dùng huỷ, app ghi `whisperQueue.stopped` và không tự chép nữa. Nếu file không có lời nói, app bỏ cờ.

Ghi chú của bản cũ có file ghi âm, chưa có lời thoại và không có cờ thì app không tự chép. Ghi chú này có nhãn "Chưa có lời thoại" và nút chính là **Tạo lời thoại**.
- Thẻ Bắt đầu (first-run) có mục "Model chép lời" với nút Tải về và tiến độ. Tiến độ chỉ cập nhật khung đó, không vẽ lại màn chính.

Model tách người nói (`electron/diarize-models.ts`) dùng cùng trình tải (Range, SHA-256, `downloads.json`). Khi bật Tách người nói ở Cài đặt, app tải hai file onnx. Dòng trạng thái dưới công tắc có nút Tải về hay Huỷ. Người đã bật từ bản trước thấy "Chưa tải" kèm nút Tải về. App không tự tải.

## Onboarding và tóm tắt nhanh

- **Onboarding một màn chào** (#190): màn này thay 4 bước của #65.
  - Màn có ô tên, ba ý chính về quyền riêng tư, hai thẻ trạng thái và nút Bắt đầu dùng Tawny.
  - Màn hỏi ngôn ngữ cuộc họp (#318) và tự tải model chép lời nên dùng (#321). Sau Xoá toàn bộ dữ liệu, app chờ tiến trình chính dọn xong rồi mới tải.
  - Bấm Bắt đầu là đồng ý chính sách: app ghi `policyAccepted = { at: hôm nay, version: 1 }`.
  - Thẻ AI tự dò Ollama và LM Studio trên máy (bản desktop), chỉ gọi `/api/tags` và `/v1/models`. Thẻ chỉ báo kết quả, không chọn model. Bản web không dò.
  - Màn chào không mở micro. Thử micro ở màn Kiểm tra trước khi ghi.
  - Không còn thẻ Bắt đầu ở Trang chủ. `firstRun.done` vẫn ghi các bước đã làm; app chỉ dùng nó cho thông báo tóm tắt đầu tiên.
- **Tóm tắt nhanh khi chưa có AI** (#66, `src/ai/local-summary.ts`): khi ghi xong mà chưa chọn model, app tự tóm tắt trên máy. App dùng quy tắc và không gọi mạng. Quy tắc gồm: chọn câu, lấy câu có chốt/quyết định, lấy câu có việc cần làm và hạn. Bản này ghi `enhanced.by.provider = 'local'`. Bản có nhãn "Tóm tắt nhanh trên máy, chưa dùng AI" và nút Tóm tắt lại bằng AI. Nếu ghi chú đã có bản AI, app không tự thay bằng bản nhanh.

## Hỏi nhiều cuộc họp

Tính năng này nằm ngoài spec. `docs/spec/` chỉ có Hỏi đáp trong một ghi chú. Anh giao tính năng qua issue #64. Tính năng có ở cả bản web và desktop.

- **Vị trí**: khung "Hỏi nhiều cuộc họp" có ở hai chỗ:

  - Trang chủ: hỏi trên mọi ghi chú.
  - Màn Ghi chú khi đang lọc thư mục hay nhãn: hỏi trên đúng các ghi chú đang hiện. Màn này dùng cùng hàm lọc `notesInView()` với danh sách.

  Code nằm ở `src/ai/ask.ts` (xếp hạng, gói ngữ cảnh) và `src/screens/ask.ts` (khung hỏi, gọi model).
- **Chọn ghi chú**: app khớp từ khoá của câu hỏi trên `noteSearchText` và cộng điểm gần đây. Tên cuộc họp nặng gấp 3. Nếu câu hỏi không có từ khoá, app xếp theo ngày.
- **Gói ngữ cảnh**: app gói theo thứ hạng, qua hai lượt:

  - Lượt 1 lấy tóm tắt. Nếu không có tóm tắt, lượt 1 lấy ghi chú tay, hoặc vài dòng lời thoại khi chưa có gì khác.
  - Lượt 2 lấy đoạn lời thoại quanh chỗ khớp.

  Ngữ cảnh không vượt ngân sách. Ollama và nhà cung cấp trên mạng dùng trần 16K token của `llm.ts`. API tương thích OpenAI trên máy giữ trần 16 000 ký tự như Hỏi đáp trong ghi chú.
- **Trích nguồn**: câu trả lời trích `[k]`. App đổi `[k]` thành link "Tên cuộc họp, ngày" mở ghi chú. Nếu câu trả lời không trích số nào, app ghi "Cuộc họp đã dùng". Nếu phải bỏ bớt cuộc họp vì hết chỗ, app ghi "Đã tìm k/N cuộc họp". Nếu ghi chú nguồn đã xoá, app hiện tên kèm "(đã xoá)" và không có link.
- **Lịch sử**: lịch sử lưu theo phạm vi ở `state.ask`, tối đa 40 tin mỗi phạm vi. Lịch sử không ghi vào Hỏi đáp của ghi chú nào. Nếu dữ liệu cũ không có `ask`, app tạo khi hỏi.
- **Model**: khung dùng model Hỏi đáp như trong ghi chú. Nếu chưa chọn model, hộp chỉ tới Model AI. Chưa làm: trả lời bằng tìm từ khoá khi không có AI.

## Hệ thiết kế dịu (#185)

Giao diện khác prototype ở mọi màn. Anh giao việc này qua issue #185. Mục tiêu: mỗi màn chỉ có một điểm nhấn, là nút chính.

- **Vị trí**: các luật nằm trong `src/styles/system.css`. File này nạp sau cùng trong `src/main.ts`. Năm file CSS gốc giữ nguyên văn prototype.
- **Bật**: luật chỉ áp khi `<html>` có `data-ds="calm"` (`index.html`). Selector bọc trong `:where()` nên không tăng độ ưu tiên.
- **Nút**: nút có ba cấp. Nút chính có viền mực 2px và bóng lệch cứng, cao 44px. Nút phụ cao 36px, viền 1px, không bóng. Nút ẩn không có viền. Nút chính ở thanh bên phẳng, vì thanh bên lặp lại trên mọi màn.
- **Trạng thái**: `.badge` là chấm màu cộng chữ, không viền, không nền.
- **Thẻ**: thẻ phẳng, viền 1px, bo góc 16px. Chỉ lớp nổi (menu, hộp thoại, bảng lệnh, thông báo) có bóng `--lift`. Thanh Đang họp giữ bóng lệch cứng.
- **Chữ**: chữ có năm cỡ: 30, 20, 16, 15, 13 px. Nhãn nhỏ (`.eyebrow`, `.side-label`) không viết hoa.
- **Màu**: `--brand` cho hành động chính và mục đang chọn. `--sun` chỉ cho thời gian. Mục đang chọn ở thanh bên dùng nền trắng và icon tím, không dùng nền vàng.
- **Kiểm thử**: `tests/e2e/design-system.spec.ts` kiểm sáu màn chính ở 1280×820. `tests/e2e/parity.spec.ts` bỏ `data-ds` ở trang app trước khi so với prototype.

## Menubar, popup và chạy nền

Ghi âm, phát hiện app họp và hẹn giờ tự dừng đều chạy trong renderer của cửa sổ chính. Tiến trình chính chỉ có các nhiệm vụ sau:

- Giữ renderer chạy khi cửa sổ đóng.
- Vẽ icon menubar.
- Hiện popup.
- Chuyển tiếp sự kiện máy ngủ.

### Cửa sổ chính ẩn khi đóng

- Trên macOS, bấm đóng (nút đỏ, ⌘W) chỉ ẩn cửa sổ (`shouldHideOnClose`, `electron/window-life.ts`). Renderer không bị huỷ. Nếu cửa sổ đang toàn màn hình, app thoát toàn màn hình rồi mới ẩn.
- Cờ `quitting` (`electron/main.ts`) bật ở `before-quit` (⌘Q, Thoát Tawny trên menubar, `app.quit()`). Khi cờ bật, cửa sổ đóng thật. Nếu đang ghi hay còn thứ chưa lưu (#405), `will-prevent-unload` hỏi "Ở lại / Vẫn đóng". Nếu chọn Ở lại, `quitting` về `false` và lần đóng sau lại chỉ ẩn.
- Thoát có hạn chót 10 giây, đếm từ `before-quit` đầu tiên (`QUIT_LIMIT_MS`, `createQuitDeadline` trong `electron/window-life.ts`, #137).
  - Nếu renderer không trả lời `beforeunload`, hay một bước `will-quit` không xong, app ghi bước đang dừng vào `userData/logs/quit.log`. Sau đó app ghi Local Storage xuống đĩa rồi gọi `app.exit(0)`.
  - Các tiến trình con (helper, whisper-server, tách người nói) được tắt ở `process.on('exit')`.
  - Thư mục Markdown (#216): `before-quit` gọi `flushMdFolder()`. Lần ghi đang chạy dừng, chỉ mục được lưu, mọi file tạm đang ghi (tối đa 8, #291) bị xoá. Bước này chạy đồng bộ, mất vài ms. `will-quit` gọi lại một lần, vì file tạm có `open` còn chờ lúc `before-quit` chỉ hiện ra sau đó.
  - Hạn 10 giây đủ để chờ viết lại Local Storage (5 giây) và tắt whisper-server (2 giây).
  - Hộp "Ở lại / Vẫn đóng" dừng hạn chót. Nếu chọn Vẫn đóng, hạn chót đếm lại đủ 10 giây. Quy tắc này chỉ áp dụng khi app đang thoát thật. Quy tắc không áp dụng khi tải lại trang hay đóng cửa sổ ngoài macOS.
- Hạn chót thứ hai nằm ngoài app (`electron/quit-guard.ts`, #137), chỉ có trên macOS và Linux. Hẹn giờ 10 giây không chạy khi luồng chính đứng trong Chromium.
  - Đã đo hai chỗ đứng trên macOS. Chỗ thứ nhất: đóng cửa sổ khi GPU process không trả lời. Chỗ thứ hai: Chromium chờ thread pool sau khi vòng lặp chính kết thúc.
  - Lúc hạn 10 giây bắt đầu đếm, app chạy một script bash thành tiến trình riêng. App thoát thì script tự thoát. Hộp "Ở lại / Vẫn đóng" dừng script, như với hạn 10 giây.
  - Quá 12 giây mà app còn chạy, script ghi `quit.log` và gửi SIGTERM cho các tiến trình con của app. Nửa giây sau, script gửi SIGKILL cho app và các tiến trình còn lại.
  - Tên bước trong `quit.log` cho biết app đứng ở đâu lúc đóng cửa sổ. `main window closed`: JavaScript của app, trong một listener `closed`. `destroying another window` và `main window closed (listeners done)`: Chromium, lúc huỷ cửa sổ. Ngoại lệ: listener `closed` của cửa sổ nổi chạy trong bước `destroying another window`.
  - Khi thoát, cửa sổ chính đóng trước cửa sổ nổi và cửa sổ in PDF (`closeMainFirst`). Nhờ vậy lần lưu cuối và hộp "Ở lại / Vẫn đóng" chạy trước chỗ app có thể đứng.
  - AppImage đã tải xong bản mới thì bỏ cả hai hạn chót ở sự kiện `quit`, vì `electron-updater` thay file app ngay lúc đó.
  - Trong lúc app ghi ghi chú xuống đĩa, script không đếm. Script chờ thêm tối đa 60 giây.
  - Script chỉ dừng tiến trình cùng nhóm với app và các nhóm ghi ở `electron/child-groups.ts`. Nếu `spawn` có `detached: true` và tiến trình phải dừng cùng app, gọi `ownGroup()`. Script cài bản mới không gọi, nên chạy tiếp và cài được.
- Bấm icon trên Dock (`activate`) hay Mở Tawny trên menubar gọi `showMainWindow()`. Hàm này hiện lại đúng cửa sổ đang ẩn, không tạo cửa sổ thứ hai.
- Cửa sổ chính đặt `backgroundThrottling: false`. Nhờ vậy Chromium không hãm hẹn giờ (đồng hồ ghi, tự dừng 3 giây, đếm im lặng) khi cửa sổ ẩn. Mức âm cho phần đếm im lặng đo trong `rec.timer` mỗi giây (`src/recording/capture.ts`), không dựa vào `requestAnimationFrame`.
- Trên Windows và Linux, đóng cửa sổ cuối là thoát app như cũ.

### Icon menubar

`electron/tray.ts` (macOS) vẽ icon menubar. Ảnh template nằm ở mục [Icon app](#icon-app).

| Trạng thái | Icon và chữ cạnh icon | Menu |
| --- | --- | --- |
| Không ghi | Cú, không có chữ | Không ghi · Bắt đầu ghi · Mở Tawny · Thoát Tawny. Đang hỏi ghi: thêm Ghi lại, Bỏ qua, Luôn ghi. Có kết quả: thêm Mở biên bản hoặc Mở ghi chú, Thử lại |
| Đang ghi | Cú có chấm tròn, đồng hồ `mm:ss` | Đang ghi: <tiêu đề> · Tạm dừng · Đánh dấu khoảnh khắc · Dừng ghi · Ẩn (hoặc Hiện) cửa sổ lời thoại · Mở Tawny · Thoát Tawny. Đang hỏi kết thúc: thêm Ghi tiếp, và Dừng và ghi khi cuộc họp khác đã bắt đầu |
| Tạm dừng | Như đang ghi, đồng hồ thêm `⏸` | Tạm dừng: <tiêu đề> · Dừng ghi · … |

- **Cập nhật trạng thái**: renderer (`src/desktop/menubar.ts`) đọc trạng thái ghi mỗi giây và gửi khi trạng thái đổi. Vì vậy menubar trễ tối đa 1 giây.
- **Lệnh ghi**: Bắt đầu ghi hiện cửa sổ chính rồi ghi vào cuộc họp trong lịch đang diễn ra. Nếu không có cuộc họp nào, app tạo ghi chú "Ghi nhanh <giờ>". Dừng ghi xử lý như bấm Dừng ghi trong app.
- **Phím chụp màn hình** ⌘⌥⇧S / Ctrl+Alt+Shift+S (#58, `createShotShortcut` trong `electron/shortcut.ts`):

  - App đăng ký phím khi `tawny:rec-state` đổi từ không ghi sang đang ghi. App gỡ phím khi dừng ghi, khi renderer không còn và khi app thoát. Nếu trùng phím bắt đầu/dừng ghi, app không đăng ký.
  - Khi bấm phím, tiến trình chính chụp bằng `desktopCapturer`. Nguồn chụp là nguồn đã chọn ở hộp chọn trong bản ghi này. Nếu chưa chọn nguồn, hoặc cửa sổ nguồn đã đóng, app chụp màn hình chính. Trên macOS, chụp màn hình chính cần quyền Ghi màn hình. Nếu chưa có quyền, app báo lỗi.
  - Sau đó tiến trình chính gửi PNG qua `tawny:shot-taken`. Renderer lưu ảnh vào ghi chú đang ghi tại mốc giây hiện tại.
- **Hộp chọn màn hình hay cửa sổ** (#125, `electron/capture-source.ts`, `src/media/picker.ts`):

  - Nút Chụp màn hình và Quay màn hình mở hộp chọn trong app. Hộp có ảnh thu nhỏ từ `desktopCapturer.getSources({ types: ['screen', 'window'] })` (`tawny:capture-sources`).
  - Khi chọn, renderer gửi id qua `tawny:capture-choose` rồi mới gọi `getDisplayMedia`. Nếu bấm Esc hay Huỷ, app không chụp gì và không báo lỗi.
  - Từ Electron 45, `getDisplayMedia` xin quyền `display-capture`. `electron/permission.ts` chỉ cho trang của app dùng quyền này.
  - `setDisplayMediaRequestHandler` trả nguồn đã chọn cho yêu cầu chỉ có hình. Yêu cầu có âm thanh (đường âm thanh của máy dự phòng) vẫn lấy màn hình chính kèm loopback và không hỏi.
  - App nhớ nguồn đã chọn tới khi trạng thái ghi đổi (bắt đầu hay dừng ghi).
- **Tự chụp slide** (#266, `src/media/auto-shot.ts`, `src/media/slide-watch.ts`), mặc định tắt, chỉ bản desktop:

  - Người dùng chọn một cửa sổ. Renderer gửi id qua `tawny:capture-arm`, rồi gọi `getDisplayMedia` chỉ hình, tối đa 2 khung/giây.
  - Hộp chọn không liệt kê cửa sổ của Tawny. Sau mỗi lần mở luồng hình, renderer bỏ cửa sổ đã dành, nên chụp tay không lấy nhầm.
  - Tiến trình chính chỉ trả đúng cửa sổ đó, một lần. Nếu cửa sổ không còn, yêu cầu lỗi. Đường này không dùng `pickVideo`, nên không bao giờ chụp cả màn hình.
  - Mỗi giây, renderer thu khung về 320×180 và so theo ô. Ô đang động không được so. Nếu các ô đó chiếm từ 30 % khung, app không giữ ảnh.
  - Khung đứng yên 4 giây thì được so với mọi ảnh đã giữ trong bản ghi. Slide đã có thì bỏ qua. Slide chỉ hiện thêm dòng thì ảnh mới thay ảnh cũ.
  - Ô động chia hai loại. Ô người (không giống nền trang từ lâu) được nhớ kèm ảnh. Ô trang đang động (slide vừa bị lướt nhanh) chỉ bị loại tạm thời.
  - Khi còn ô trang đang động, app không thay ảnh cũ. App chờ tối đa 20 giây; nếu khung vẫn khác thì app giữ thêm ảnh.
  - Ảnh không lưu được thì slide đó được chụp lại ở lần so sau. Sau 3 lần lỗi liền, app dừng tự chụp.
  - Ảnh là JPEG, có `auto: true` trong `note.shots`. App đọc chữ của ảnh khi sang slide khác hoặc khi dừng.
  - Khi không có khung mới trong 5 giây, renderer hỏi `tawny:capture-visible` để phân biệt slide đứng yên với cửa sổ thu nhỏ.
  - Hình camera là khung không có nền trang và có chuyển động ở phần giữa. App chỉ giữ 5 ảnh loại này mỗi bản ghi, rồi nút báo "Đang bỏ qua hình camera".
  - Khi ảnh được thay, `slide` trong `note.shots` giữ id của ảnh đầu tiên. Nút xoá dùng mã này, vì id ảnh đổi sau mỗi lần thay.
  - Nếu cửa sổ không gửi khung hình nào trong 10 giây sau khi chọn, app đóng luồng và báo lỗi.
  - Bản web không có tính năng này, vì trình duyệt cho chọn cả màn hình và app không giới hạn được ở một cửa sổ.

### Điều hướng (#189)

Prototype có 7 mục ở thanh bên. App chỉ giữ Trang chủ, Ghi chú, Việc cần làm, mục Thư mục, và dòng Cài đặt ở đáy thanh bên.

- **Model AI** và **Mẫu ghi chú** là mục trong Cài đặt. Cài đặt có 10 mục, xem bảng mục Cài đặt trong `docs/huong-dan-su-dung.md`.
- **Model AI** trong Cài đặt có ba dòng, mỗi dòng một trạng thái. Lưới nhà cung cấp, địa chỉ và key nằm ở trang con `#/settings/ai` (nút Đổi nhà cung cấp).
- **Ghi âm** là bộ lọc Có ghi âm ở màn Ghi chú. Nút Tải file lên nằm ở đầu màn Ghi chú. Nút Xoá ghi âm nằm ở dải ghi âm của ghi chú.
- **Địa chỉ cũ** chuyển hướng tại chỗ (`history.replaceState`, `src/router/index.ts`): `#/ai` → `#/settings#ai`, `#/templates` → `#/settings#templates`, `#/recordings` → `#/notes` lọc Có ghi âm. Neo cũ `#/settings#account`, `#appearance`, `#transcript`, `#notes`, `#calendar` trỏ vào mục đã gộp.
- Chỗ vẽ lại theo trạng thái nền (updater, tự phát hiện, âm thanh của máy) chỉ vẽ ở trang Cài đặt chính (`settingsHome()`). Lý do: không đè ô đang gõ trên form nhà cung cấp.

### Menu ứng dụng, menu chuột phải, thông báo

- **Menu ứng dụng** (`electron/app-menu.ts`) có các menu sau:

  - Tawny: Giới thiệu, Cài đặt… ⌘,, Ẩn, Thoát.
  - Tệp: Ghi chú mới ⌘N, Ghi âm mới ⇧⌘R, Tải file ghi âm lên… ⌘O, Xuất ghi chú ▸ .md/.txt/.srt, Đóng cửa sổ ⌘W.
  - Sửa: thêm Hoàn tác lần xoá gần nhất, Tìm… ⌘F.
  - Xem: thêm Đổi giao diện sáng/tối (#189: nút đổi giao diện ở chân thanh bên đã bỏ).
  - Đi tới: Trang chủ ⌘1, Ghi chú ⌘2, Việc cần làm ⌘3, Model AI (mở Cài đặt › Model AI), ⌘[ ⌘], Mở nhanh ⌘K.
  - Ghi âm: Bắt đầu/Dừng ghi, Tạm dừng/Ghi tiếp, Đánh dấu, Tóm tắt ⌘↩, Hỏi về ghi chú, ⌘J.
  - Cửa sổ.
  - Trợ giúp: Phím tắt, Hướng dẫn sử dụng.

  Trên Windows và Linux, Cài đặt và Thoát nằm trong menu Tệp.
- **Ngôn ngữ lần mở đầu** (#318): khi chưa có dữ liệu, app theo ngôn ngữ của máy. Máy tiếng Việt thì dùng tiếng Việt, máy khác thì dùng tiếng Anh.
  - Renderer đọc `navigator.language` (`systemLocale()` trong `src/i18n/index.ts`). Tiến trình chính đọc `app.getLocale()` khi chưa có `ui-locale.json`.
  - `settings.languageFollowsUi` là `true` khi người dùng chưa tự chọn ngôn ngữ cuộc họp. Khi đó, đổi ngôn ngữ giao diện thì ngôn ngữ cuộc họp đổi theo.
  - Dữ liệu cũ không có trường này. App giữ nguyên ngôn ngữ cuộc họp đã lưu.
  - Mỗi ghi chú lưu ngôn ngữ cuộc họp lúc bắt đầu ghi hoặc lúc nhập file (`note.recLang`, `src/data/meeting-lang.ts`).
  - Khi chép lời, app dùng `note.recLang`. Vì vậy bản đang ghi và ghi chú còn chờ model không đổi ngôn ngữ theo giao diện.
  - Nếu người dùng tự chọn ngôn ngữ cuộc họp trong Cài đặt, app dùng lựa chọn đó cho mọi ghi chú.
- **Ngôn ngữ của menu**: mọi item có `label` theo ngôn ngữ của tiến trình chính (`electron/i18n`). Nếu item dùng role của Electron mà không có label, menu hiện chữ tiếng Anh. Menu dựng lại khi đổi ngôn ngữ và khi trạng thái ghi đổi. Khi trạng thái ghi đổi, nhãn và trạng thái bật của menu Ghi âm đổi theo. Menu dùng cùng nguồn `tawny:rec-state` với icon menubar.
- **Lệnh của menu**: lệnh của app gửi tới renderer qua `tawny:menu-action` (`src/desktop/app-menu.ts`). Lệnh trùng phím tắt có ⌘ của trang (⌘K, ⌘↩, ⌘J) gửi lại đúng phím đó cho `src/events/keys.ts`. Trang nhận phím trước. Nếu trang đã `preventDefault` phím đó, menu không chạy lần nữa.
- **Chuột phải**: trong ô nhập, menu có Hoàn tác, Làm lại, Cắt, Sao chép, Dán, Chọn tất cả. Khi từ bị gạch, menu có thêm gợi ý chính tả. Ngoài ô nhập, nếu có chữ đang chọn, menu có Sao chép. App không gọi `setSpellCheckerLanguages`. Trên Windows và Linux, lệnh đó tải từ điển từ máy chủ của Google.
- **Thông báo xử lý xong** (`electron/notify.ts`, `src/desktop/notify.ts`):

  - Khi xử lý nền (tạo lời thoại, tóm tắt) xong hay lỗi, renderer gửi chữ theo ngôn ngữ giao diện. Tiến trình chính chỉ hiện thông báo khi cửa sổ ẩn, thu nhỏ hay không có focus.
  - Số trên icon Dock đếm từ lần focus cuối.
  - Bấm thông báo thì app hiện cửa sổ và mở ghi chú. App mở tab Bản tóm tắt, hoặc mở ghi chú kèm hộp lỗi có Thử lại.
  - Để tắt thông báo, vào Cài đặt › Ghi chú (`settings.notifyDone`, thiếu thì coi như bật).
- **File mở từ Finder** (`electron/open-files.ts`): người dùng thả file lên icon Dock, hoặc chọn Mở bằng → Tawny. `electron-builder.yml` khai báo `fileAssociations` (m4a, mp3, wav, role Viewer, rank Alternate). Tiến trình chính đọc file, chỉ nhận đuôi âm thanh, tối đa 500 MB. Sau đó tiến trình chính gửi file cho renderer khi trang đã báo sẵn sàng.

### Màn đang ghi

Khi người dùng mở đúng ghi chú đang ghi, `renderEditor` trả về màn đang ghi (#329). HTML ở `src/screens/rec-live.ts`, phần chạy ở `src/recording/live-stage.ts`, CSS ở `src/styles/screen-recording-live.css`. Dừng ghi thì màn ghi chú thường hiện lại.

Dữ liệu trên màn:

- Câu lớn là câu mới nhất theo giờ nói. Mỗi câu ở lại ít nhất 1,5 giây (`Hold` trong `src/detect/voices.ts`, dùng chung với cửa sổ nổi).
- Màu nền và tên thuộc về câu đang hiện, không theo mức âm. `src/recording/line-voice.ts` giữ người nói của mỗi câu, chốt lúc câu tới. Hai thứ này chỉ đổi cùng lúc với chữ.
- App chỉ biết người nói khi câu được chép từ kênh riêng và bản ghi có hai kênh. Nếu không, màu là `--voice-none` và không có tên.
- Lượt chưa có chữ (`LiveSession.turns`) là một hàng chấm dưới câu lớn, tối đa 2 hàng (`MAX_TURNS`). Phần còn lại là một con số ở cuối hàng dưới. Màn có sẵn các node này và chỉ ẩn hiện chúng.
- Trong bản ghi hai kênh, `fit()` luôn chừa chỗ cho một hàng chấm. Hàng thứ hai chỉ hiện khi còn chỗ.
- Nhãn và sóng theo mức âm hai kênh, đo 10 lần mỗi giây. Cửa sổ chính không có focus thì đo 5 lần mỗi giây. Khi im lặng, tạm dừng, ẩn cửa sổ hay bật Giảm chuyển động, app không vẽ khung sóng nào.
- Vòng đo `levelLoop` (`src/recording/capture.ts`) chỉ chạy khi trang có vạch mức âm `.lvl`, ví dụ thanh nổi ở màn khác.
- Các câu trước và phần đọc lại là cùng một `#transcript-list`. Đọc lại chỉ mở rộng khung, nên vùng chọn chữ và chỗ đang đọc còn nguyên.
- Chỉ thao tác của người dùng mở hay đóng đọc lại. App tự cuộn thì không.
- Màn này không có ô Hỏi đáp, Tóm tắt và nhãn. Nếu người dùng đang gõ ở đó khi bắt đầu ghi, app lưu chữ rồi chuyển focus sang ô ghi chú. Câu hỏi gõ dở nằm ở `ui.chatDraft`, theo ghi chú.

Khi sửa màn này:

- Giữ chuỗi phần tử cha của ô ghi chú và ô tên giống màn ghi chú thường (`.editor` › `.editor-grid` › `.pane-notes` › `.pane-body`). Nếu ô đổi cha, Chromium xoá lịch sử ⌘Z.
- Không gỡ node trong lúc cập nhật. Dùng `setText`, class hoặc `hidden`. Gỡ node làm ⌘Z của ô đang gõ bị chia nhóm.
- Đặt `data-keep` cho phần do `live-stage.ts` cập nhật. Thiếu thuộc tính này thì `morph` xoá chữ và canvas.

Bề rộng ghi chú lưu ở `settings.recNotesW` (px). App giới hạn từ 280 px tới nửa cửa sổ mỗi lần vẽ và không sửa số đã lưu.

### Màn ghi chú cuộc họp

Ghi chú có lời thoại, file ghi âm hoặc biên bản dùng màn cuộc họp (#351). Ghi chú trống và ghi chú chỉ gõ tay dùng màn cũ. Hàm `isMeeting()` quyết định.

- Phép tính cột, chương và cờ nằm ở `src/transcript/strip.ts`. Trang gửi đi (`src/export/minutes-page.ts`) dùng chung các hàm này nên số trên cờ khớp nhau.
- `src/screens/note-strip.ts` dựng dải và thanh mỏng. `drawStrip()` chạy cuối mỗi lần vẽ màn và chỉ thay HTML khi HTML khác đi.
- `stripTick()` chạy theo sự kiện `timeupdate` của `#note-audio`. Hàm này chỉ dời kim và đổi chữ. Khi dừng phát, app không vẽ khung hình nào.
- `renderMeeting()` ở `src/screens/editor.ts` dựng ba tab: **Biên bản**, **Lời thoại**, **Ghi chú của tôi** (#394). Hỏi đáp mở trong tab Lời thoại.
- `src/transcript/quotes.ts` tìm câu gốc của mỗi quyết định theo bảy bước của #394. App lưu kết quả ở `enhanced.sources`. Không chắc thì app lưu `q: null` và màn ghi "Chưa tìm thấy câu gốc".
- Cờ trên dải, số, nút phát và trang gửi đi đều lấy giờ từ `sourceTimes()`. Không lấy giờ từ `enhanced.times`.
- `unheard()` ở `src/transcript/words.ts` tìm số trong quyết định mà câu gốc không có. Màn chỉ tô số đó, không bao giờ nói số nào đúng.
- Câu gốc không ra ngoài khi công tắc **Câu gốc của quyết định** tắt. Mọi nơi gửi đi lấy câu qua `quotesOut()` ở `src/export/share-parts.ts`.
- `src/screens/strip-motion.ts` chạy chuyển động từ màn đang ghi sang dải, một lần sau khi người dùng bấm Dừng ghi. `stageBefore()` chụp màn đang ghi trước khi vẽ, `afterRender()` chạy chuyển động sau `drawStrip()`. Màn mới đã ở trạng thái cuối ngay từ đầu, nên kết thúc sớm chỉ là bỏ animation.
- Trình phát cũ, thanh phiên bản và tab Phân tích không còn trên màn này. Các việc đó nằm trong menu ⋯.

Khi sửa màn này:

- Dùng `scrollToLine()` để đưa một câu ra trước mắt. `scrollIntoView` cuộn cả trang và đẩy biên bản đi.
- Giữ `data-keep` ở `#strip-box`, `#strip-bar` và `#strip-ghost`. Thiếu thuộc tính này thì `morph` xoá dải, hoặc xoá bản sao của màn đang ghi giữa lúc chuyển động.
- Tắt transition ở phần tử mà code đổi kích thước rồi đo ngay. Khi bật Giảm chuyển động, `overrides.css` làm mọi thuộc tính đổi trễ một khung hình.

### Cửa sổ nổi đi cùng cuộc họp

App có một cửa sổ nổi (#288, #328). Cửa sổ dùng `electron/meeting-popup.ts` và trang `popup.html` (`src/popup/main.ts`, preload `electron/popup-preload.ts`). Nội dung đổi theo thứ tự sau:

1. Thẻ hỏi ghi (`card`), do `src/detect/index.ts` gửi.
2. Lời thoại trực tiếp (`bar`), do `src/detect/companion.ts` gửi khi đang ghi.
3. Câu hỏi kết thúc (`bar` có `end`).
4. Kết quả (`after`): đang viết, biên bản, lời thoại, đã lưu, lỗi, hoặc lý do bản ghi dừng vì mất nguồn âm thanh.

Khi nào cửa sổ hiện:

- Đang ghi, cửa sổ chính mất focus quá 800 ms (`FRONT_MS`) hoặc ẩn: hiện lời thoại. Cửa sổ chính có focus lại: ẩn.
- Tiến trình chính báo focus qua `tawny:window-front`. Trên macOS, app chờ sự kiện `did-resign-active`, vì hộp thoại của chính Tawny cũng lấy focus của cửa sổ chính.
- Câu hỏi kết thúc hiện cả khi cửa sổ chính ở trước, và cả khi người dùng đã ẩn cửa sổ nổi.
- Dừng ghi khi cửa sổ nổi đang hiện: cửa sổ ở lại và báo kết quả, thay cho thông báo macOS. Cài đặt `notifyDone` không tắt kết quả này.
- Thẻ hỏi ghi của cuộc họp sau thay chỗ kết quả.
- Micro bị ngắt mà app vẫn ghi người khác (`warn: 'lost'`): cửa sổ hiện cả khi người dùng đã ẩn nó. Xem [Micro bị ngắt khi đang ghi](#micro-bị-ngắt-khi-đang-ghi).

Cửa sổ và vị trí:

- Cửa sổ có `type: 'panel'` trên macOS, trong suốt, `alwaysOnTop` mức `floating`. Cửa sổ hiện ở mọi Space, kể cả app toàn màn hình.
- Cửa sổ không nhận focus: `showInactive()` và `focusable: false`. Phím tắt của thẻ là phím toàn cục, chỉ có khi thẻ hiện (`onCard`). Mọi nút khác có trong menu của icon menubar.
- Khung cửa sổ cố định, chỉ tờ giấy bên trong đổi cỡ. Con trỏ ở ngoài tờ giấy thì chuột đi tới app phía sau (`setIgnoreMouseEvents`).
- Tờ giấy neo vào một trong bốn góc (`electron/popup-place.ts`). Thả ra sau khi kéo thì cửa sổ vào góc gần nhất. Góc và màn hình lưu ở `userData/popup-place.json`; Xoá toàn bộ dữ liệu xoá file này.
- Nếu màn hình đã lưu không còn, app dùng màn hình có con trỏ. Cắm lại màn hình thì cửa sổ về chỗ cũ.
- Thẻ nằm trong 75% phía trên của màn hình. Tấm cao thì không theo giới hạn này.
- `setContentProtection(true)` yêu cầu macOS bỏ cửa sổ khỏi ảnh chụp. App chụp bằng ScreenCaptureKit vẫn có thể thấy cửa sổ, nên UI và tài liệu không hứa điều này.
- Khi trang popup crash, app tạo lại cửa sổ một lần. Khi renderer chính crash, tiến trình chính ẩn cửa sổ.

Trang `src/popup/main.ts` chọn cỡ:

| Cỡ | Khi nào |
| --- | --- |
| Thẻ 340px | Mặc định, và khi có câu mới, cảnh báo hay câu hỏi |
| Viên 176px | 12 giây không có tiếng và không có câu mới; đang viết biên bản quá 10 giây; người dùng kéo tay nắm |
| Tấm cao, tối đa 600px | Người dùng bấm hay kéo tay nắm |

- Cỡ mà người dùng chọn được giữ tới khi họ đổi.
- Mỗi câu ở lại ít nhất 1,5 giây (`STAY_MS`). Trang chỉ nhận câu đã chép xong.
- Tên người nói theo mức âm hai kênh (`src/detect/voices.ts`): đổi sau 0,3 giây có tiếng, mỗi tên ở lại ít nhất 1,2 giây. Bản ghi một kênh không có tên.
- Sóng chỉ vẽ khi có mức âm mới, không dùng `requestAnimationFrame`. Khi im lặng, trang không vẽ khung nào.
- Mỗi câu có `voice` (`me`, `them` hoặc trống) cho màu, và `who` cho tên. Màu và tên của vùng câu chỉ đổi cùng lúc với chữ. Khi người dùng đổi tên hay đổi người nói, app gửi lại các câu.
- `id` của câu là vị trí trong lời thoại. Khi một câu tới muộn chen vào giữa, trang tìm lại câu đang hiện theo chữ và giờ.
- Trường `tr` cho bản dịch đang trống.
- Thẻ hỏi ghi tự ẩn sau 10 giây (`AUTO_HIDE_MS`), kết quả sau 20 giây (`RESULT_MS`). Rê chuột thì dừng đếm. Kết quả lỗi và lý do tự dừng không tự ẩn.
- `recStop()` nhận lý do bắt buộc (`StopReason`, #366). Lý do khác `user` là app tự dừng: cửa sổ nổi hiện lý do đó (`StopState`) thay cho "Đang viết biên bản". Kết quả sau đó đi bằng thông báo macOS. Chép lời hay tóm tắt lỗi thì lỗi và nút Thử lại thay lý do, trừ `lost-mic` và `lost-both`.
- Bản web không có cửa sổ nổi nên giữ thẻ trong trang của prototype.

Renderer (`src/detect/index.ts`) quyết định khi nào hỏi:

1. App họp bật micro: `calMeetingFor` tìm cuộc họp trong lịch, từ 10 phút trước giờ bắt đầu tới giờ kết thúc. Sự kiện có link của app khác thì không khớp.
2. Cuộc họp trong lịch bắt đầu: `detectCheck` chạy mỗi 15 giây, kể cả khi cửa sổ chính ẩn. Thẻ hiện trong 10 phút đầu.
3. Mỗi cuộc họp chỉ hỏi một lần. Thẻ theo lịch hết giờ mà chưa ai trả lời thì không tính là đã hỏi. Khi đó app bật micro sẽ hỏi thêm một lần.
4. App nhả rồi lấy lại micro trong 2 phút (`REJOIN_MS`) thì vẫn là cuộc họp cũ. Quá mốc đó là cuộc gọi mới: cuộc họp đã ghi hoặc đã Bỏ qua không chặn cuộc gọi này.
5. Bấm Luôn ghi trên thẻ thì app lưu lựa chọn và ghi cuộc họp đó. App đang đặt Luôn ghi mà phải hỏi vì có hộp thoại mở: khi thẻ tự ẩn, app ghi (`alwaysNow`).

Lựa chọn nằm ở `settings.detect.choices` (`src/config/detect.ts`), theo tên app hoặc `calendar`:

| App | Cuộc họp trong lịch | Tới giờ, app chưa bật micro | App bật micro |
| --- | --- | --- | --- |
| Hỏi | Hỏi | thẻ | thẻ, nếu chưa trả lời |
| Hỏi | Luôn ghi | thẻ | tự ghi |
| Hỏi | Không ghi | không gì | thẻ |
| Luôn ghi | bất kỳ | không gì | tự ghi |
| Không ghi | bất kỳ | không gì | không gì |

Tên app của trình duyệt lấy từ link họp trong sự kiện (`Note.meetApp`). Không có link thì thẻ ghi tên trình duyệt, và Luôn ghi không áp dụng.

Bấm Ghi lại gọi thẳng `recStart` với `quick`: không đếm ngược, không đổi màn. Nếu có hộp nào mở ra trong lúc chuẩn bị, cửa sổ chính hiện lên.

Nếu `settings.detect.popup` là `false`, app hỏi bằng thông báo macOS (`showMeetingNotice`, `electron/notify.ts`). Nút trên thông báo cần `NSUserNotificationAlertStyle: alert` trong `Info.plist`. Nếu macOS từ chối thông báo, app hiện thẻ nổi.

### Khi app họp nhả micro

Khi app của bản ghi tắt micro, app chờ 3 giây (`END_ASK_MS`), kể cả khi app gọi khác còn giữ micro. Sau đó cửa sổ nổi hỏi "Cuộc họp đã kết thúc?". App không tự dừng. Câu hỏi hiện cả với bản ghi bắt đầu từ chỗ khác, và cả khi thẻ nổi tắt. App đặt Không ghi thì không tính.

Khi đang hỏi mà app họp bật lại micro, có hai trường hợp:

- Cùng cuộc họp (trong `REJOIN_MS` và lịch không cho ra ghi chú khác): câu hỏi mất.
- Cuộc họp khác: câu hỏi ở lại. Khi bản ghi dừng và app vẫn giữ micro, app hỏi hoặc tự ghi cuộc họp mới (`startNextMeeting`).

Đang ghi A mà cuộc họp B trong lịch bắt đầu, app hỏi kèm tên B (#398). `joinedMeeting` quyết định theo hai dấu hiệu:

- App khác của B bật micro: hỏi khi app của A đã tắt micro 3 giây. Nếu cả hai app cùng giữ micro thì hỏi sau 6 giây (`BOTH_MS`).
- App của A tắt rồi bật lại micro: chỉ hỏi khi B đã tới giờ. A phải đã hết giờ, hoặc B bắt đầu sau lúc ghi A. Nếu app bật lại trước giờ B thì A phải hết giờ không muộn hơn giờ B bắt đầu.

Nút **Dừng và ghi** (`switch`) dừng A, chờ lưu xong, rồi ghi B. Khi hỏi, app đặt một dấu có `next` vào `Note.marks` của A. **Ghi tiếp** xoá dấu đó và tắt câu hỏi về cuộc họp khác tới hết bản ghi. Bảng đầy đủ: `tests/unit/meeting-switch.test.ts`.

### Tự dừng ghi

Renderer tự dừng ghi (như bấm Dừng ghi) và báo lý do bằng toast. App không hiện thẻ hay hộp hỏi. Các trường hợp tự dừng:

| Khi | Ở đâu |
| --- | --- |
| Không có tiếng quá `recording.silenceMin` phút (mặc định 15 cho máy chưa lưu mức khác) | `recWatch`, `src/recording/capture.ts` |
| Ghi chú gắn lịch hôm nay đã quá giờ kết thúc 5 phút (giờ muộn hơn giữa ghi chú và lịch) và 2 phút gần nhất không có tiếng | `recWatch` |
| Đủ `recording.maxMin` phút (mặc định 180) | `recWatch` |
| Máy ngủ hay thức dậy (`powerMonitor` `suspend`, `resume`) | `powerStop`, `src/recording/capture.ts` |

### IPC

| Kênh | Chiều | Nội dung | Trong renderer |
| --- | --- | --- | --- |
| `tawny:rec-state` | cửa sổ chính → chính | `{ active, paused, seconds, title }` | `window.tawny.tray.state` |
| `tawny:window-front` | chính → cửa sổ chính | `'front'`, `'blur'`, `'hidden'` | `window.tawny.window.onFront` |
| `tawny:tray-action` | chính → cửa sổ chính | mục đã bấm trong menu: `'start'`, `'stop'`, `'pause'`, `'resume'` và các nút của cửa sổ nổi | `window.tawny.tray.onAction` |
| `tawny:popup-show` | cửa sổ chính → chính | `{ kind: 'card', app, title, always }`, `{ kind: 'bar', title, live, other, quiet, remind, end, next, note, warn }` hoặc `{ kind: 'after', state, title, line, kept, step }`, kèm `theme` | `window.tawny.popup.show` |
| `tawny:popup-live` | cửa sổ chính → chính → popup | `{ seconds, paused, mic, sys, who, writing }`, đo 10 lần mỗi giây, chỉ gửi khi đổi | `window.tawny.popup.live`, `window.tawnyPopup.onLive` |
| `tawny:popup-lines` | cửa sổ chính → chính → popup | 200 câu cuối `{ id, text, t, voice, who, tr, wait, note }`, chỉ gửi khi đổi. Popup bỏ câu có `note` khác bản ghi đang hiện (#399) | `window.tawny.popup.lines`, `window.tawnyPopup.onLines` |
| `tawny:popup-notice`, `tawny:popup-main` | cửa sổ chính → chính | chữ của thông báo macOS; hiện cửa sổ chính | `window.tawny.popup.notify`, `openMain` |
| `tawny:popup-hide` | cửa sổ chính → chính | | `window.tawny.popup.hide` |
| `tawny:popup-show`, `tawny:popup-place`, `tawny:popup-leave` | chính → popup | nội dung cần vẽ; góc và chiều cao tấm cao; sắp ẩn (chạy hiệu ứng mờ ra) | `window.tawnyPopup.onShow`, `onPlace`, `onLeave` |
| `tawny:popup-size`, `tawny:popup-hover`, `tawny:popup-drag`, `tawny:popup-act` | popup → chính | khung tờ giấy; rê chuột; kéo; nút đã bấm | `window.tawnyPopup.resize`, `hover`, `drag`, `act` |
| `tawny:popup-action` | chính → cửa sổ chính | nút ở trên, thêm `'timeout'` (thẻ hay kết quả tự ẩn) và `'fallback'` (thông báo macOS không hiện được) | `window.tawny.popup.onAction` |
| `tawny:disk-free` | cửa sổ chính → chính | số byte còn trống ở ổ chứa `userData`, `null` khi không đọc được (#405) | `window.tawny.diskFree` |
| `tawny:unsaved` | cửa sổ chính → chính | Hai giá trị `true`/`false`: còn ghi chú hay file ghi âm chưa lưu được; bản ghi vừa dừng đang được lưu. Tiến trình chính dùng cho hộp hỏi lúc thoát và nút Khởi động lại để cập nhật. | `window.tawny.unsaved` |
| `tawny:download-failed` | chính → cửa sổ chính | tên file tải về bị lỗi giữa chừng | `window.tawny.onDownloadFailed` |
| `tawny:power` | chính → cửa sổ chính | `'suspend'`, `'resume'` | `window.tawny.power.onEvent` |
| `tawny:md-folder` | cửa sổ chính → chính | `pick`, `state`, `sync` (ghi chú kèm hash; lượt hai kèm nội dung các file chính trả về trong `need`; ghi async, không chặn tiến trình chính, #216; tối đa 8 file cùng lúc, rename theo thứ tự ghi chú, #291), `wipe`, `stop` (tắt: lần ghi đang chạy dừng) | `window.tawny.mdFolder` |
| `tawny:inbox` | cửa sổ chính → chính | `pick`, `icloud`, `state`, `off`, `next`, `read`, `done`, `fail`, `release` (#157). Renderer chỉ nhận mã lượt nhập, không gửi đường dẫn. | `window.tawny.inbox` |
| `tawny:inbox-file` | chính → cửa sổ chính | trạng thái thư mục: `dir`, `status`, số file chờ nhập, file lỗi | `window.tawny.inbox.onChange` |
| `tawny:send` | cửa sổ chính → chính | `state`, `slack-add`, `notion-connect`, `notion-search`, `notion-target`, `remove`, `test`, `send`, `reset` (#155). Không lệnh nào trả webhook hay token. | `window.tawny.send` |
| `tawny:send-link`, `tawny:send-linked` | chính → cửa sổ chính → chính | link trang Notion của ghi chú, trước và sau mỗi lô. Tiến trình chính chờ link ghi xong xuống đĩa rồi mới gửi tiếp. Sau 10 giây không có trả lời thì dừng gửi. | `window.tawny.send.onLink` |
| `tawny:share-pdf` | cửa sổ chính → chính | HTML tự chứa của trang chia sẻ (#158); trả byte của file PDF. Chân trang (tên, ngày, số trang) lấy từ `<title>` và `<meta name="footer">` của trang; thiếu thẻ meta thì không có chân trang. Trang nạp trong cửa sổ ẩn có sandbox, tắt JavaScript, session trong bộ nhớ chặn mọi request; cửa sổ đóng cả khi lỗi, hạn 120 giây | `window.tawny.sharePdf` |

Tiến trình chính kiểm nơi gửi. `rec-state` và các tin popup của cửa sổ chính chỉ nhận từ trang `app://tawny` không phải popup. Tin của popup chỉ nhận từ đúng `webContents` của popup. Nội dung được kiểm kiểu và cắt độ dài (`parsePopupView`).

### Thư mục nhập tự động (#157)

`electron/inbox-core.ts` chọn và chuyển file. `electron/inbox.ts` theo dõi thư mục. `src/recording/inbox.ts` tạo ghi chú. Mỗi lúc chỉ nhập một file:

1. Tiến trình chính quét thư mục. File đủ điều kiện khi cỡ và mtime đứng yên 3 giây và dữ liệu đã có trên đĩa.
2. Tiến trình chính mở file, băm SHA-256, đọc ngày ghi trong `mvhd`, rồi cấp một mã lượt nhập.
3. Renderer đọc từng phần tối đa 8 MB, lưu âm thanh, rồi lưu ghi chú mang hash (`Note.inbox`).
4. Khi ghi chú đã xuống đĩa, renderer gọi `done`.
5. Tiến trình chính ghi hash vào `userData/inbox.json`, rồi chuyển file vào `Imported/`.

Nếu app thoát trước bước 5, lần sau file được đưa lại. Renderer thấy ghi chú đã mang hash đó nên không tạo thêm. Nếu app thoát giữa hai việc của bước 5, lần sau tiến trình chính chỉ chuyển file.

- **iCloud**: file chưa tải về là file `.icloud`, hoặc file có cỡ mà `blocks` bằng 0. Một tiến trình con nhờ iCloud tải file, nên tiến trình chính không chờ.
- **Quét lại**: khi `fs.watch` báo đổi, khi máy thức dậy, và mỗi 60 giây.
- **File lỗi**: ở lại thư mục. `inbox.json` nhớ tên, cỡ và mtime. App thử lại khi file đổi.
- **Chưa lưu được**: file ở lại thư mục. App thử lại sau 1 phút, rồi chờ gấp đôi mỗi lần, tối đa 60 phút.
- **Chữ đang gõ**: nhập nền vẽ lại màn đang mở. `src/core/morph.ts` giữ chữ chưa lưu của ô `input` và `textarea`, kể cả ô password. Checkbox, radio, select và thanh trượt theo HTML mới. Code lưu hay đặt lại ô thì gọi `settle()`.
- **Lời thoại**: ghi chú vào hàng chờ chép lời (`src/transcript/queue.ts`). Cờ `quiet` chặn hộp thoại và đổi tab. Sau 3 lượt lỗi, hàng chờ thôi tự chạy ghi chú đó.
- **Xoá toàn bộ**: dừng theo dõi và xoá `inbox.json`. File của người dùng giữ nguyên.

## Model AI trên mạng (OpenAI, Anthropic, Google, Deepgram)

Chỉ bản desktop gọi được nhà cung cấp trên mạng. Kết nối nghĩa là gọi API liệt kê model của nhà cung cấp bằng key của người dùng. Tóm tắt và hỏi đáp qua OpenAI, Anthropic, Google gọi API thật. Xem mục [Tóm tắt và hỏi đáp](#tóm-tắt-và-hỏi-đáp-qua-nhà-cung-cấp-trên-mạng).

Lời thoại chỉ chạy qua whisper.cpp. Bước 1 của Model AI không có OpenAI (Whisper) và Deepgram. Cấu hình cũ đang chọn hai nhà cung cấp này tự chuyển sang whisper.cpp. Key đã lưu giữ nguyên.

Để kết nối nhà cung cấp:

1. Chọn nhà cung cấp. App không có công tắc Chỉ trên máy (#275), nên thẻ nào cũng chọn được ngay.
2. Dán API key. Trước khi kết nối, ô Model khoá và ghi "Bấm Kết nối để lấy danh sách model". Không có model mặc định.
3. Bấm Kết nối. Khi kết nối thành công, nhãn ghi "Đã kết nối · N model". Ô Model mở với danh sách model thật từ nhà cung cấp, chưa chọn sẵn model nào.
4. Chọn model.
5. Bấm Lưu.

Tiến trình chính gọi các API sau (`electron/cloud-models.ts`):

| Nhà cung cấp | API | Model được liệt kê |
| --- | --- | --- |
| OpenAI (Tóm tắt) | `GET https://api.openai.com/v1/models` | `gpt-*`, `chatgpt-*`, `o<số>*`, bỏ embedding, tts, ảnh |
| OpenAI (Chuyển giọng nói)¹ | `GET https://api.openai.com/v1/models` | model có `whisper` hoặc `transcribe` |
| Anthropic | `GET https://api.anthropic.com/v1/models` (đọc hết các trang) | mọi model |
| Google | `GET https://generativelanguage.googleapis.com/v1beta/models` (key trong header `x-goog-api-key`, không nằm trong URL) | model hỗ trợ `generateContent` |
| Deepgram¹ | `GET https://api.deepgram.com/v1/models` | model `stt` có `batch` |

¹ Đang ẩn. Model AI không còn cho chọn OpenAI (Whisper), Deepgram làm nguồn lời thoại. Vì vậy hai dòng này không có nút Kết nối.

Mỗi lần gọi hết giờ sau 10 giây. Khi gặp 429 hoặc 503, Kết nối tự gọi lại, tổng cộng tối đa 3 lần. Thời gian chờ tăng theo luỹ thừa, có jitter. Nếu máy chủ gửi `Retry-After`, app chờ theo giá trị đó. Nếu 429 do hết hạn mức (`insufficient_quota`…), app báo ngay. Lỗi 401, 403 và các lỗi khác không thử lại.

### Tóm tắt và hỏi đáp qua nhà cung cấp trên mạng

Renderer gửi `tawny:ai-chat` (provider, model, messages, json, temperature) sang tiến trình chính. `electron/cloud-chat.ts` dựng request bằng key đã lưu và đọc stream. Tiến trình chính gửi từng mẩu chữ về qua `tawny:ai-chat-text`. Prompt tóm tắt, prompt hỏi đáp và bộ phân tích JSON dùng chung với Ollama, LM Studio (`src/ai/summary.ts`, `src/ai/chat.ts`).

| Nhà cung cấp | API | Request |
| --- | --- | --- |
| OpenAI | `POST https://api.openai.com/v1/chat/completions` (`Authorization: Bearer`) | `messages` nguyên dạng, `stream: true`, `temperature`; tóm tắt thêm `response_format: {type: "json_object"}` |
| Anthropic | `POST https://api.anthropic.com/v1/messages` (`x-api-key`, `anthropic-version: 2023-06-01`) | `system` tách riêng, `messages` bắt đầu bằng lượt `user`, `max_tokens: 4096`, `stream: true`, `temperature` |
| Google | `POST https://generativelanguage.googleapis.com/v1beta/models/<model>:streamGenerateContent?alt=sse` (`x-goog-api-key`) | `systemInstruction`, `contents` với vai `user`/`model`, `generationConfig.temperature`; tóm tắt thêm `responseMimeType: application/json` |

- **Tham số không hỗ trợ**: model có thể không nhận `temperature` hoặc `response_format` (HTTP 400 nhắc tên tham số). Khi đó app gửi lại một lần không có tham số đó.
- **Tự gọi lại**: tiến trình chính tự gọi lại trong các trường hợp sau:

  - Máy chủ quá tải hoặc gọi quá nhanh: HTTP 408, 429, 500, 502, 503, 504, hay 529 của Anthropic.
  - Đứt mạng trước khi nhận chữ nào.

  App gọi lại tối đa 3 lần, chờ khoảng 1, 2, 4 giây. Thời gian chờ có jitter, mỗi lần không quá 8 giây, tổng không quá 30 giây. Nếu máy chủ gửi `Retry-After`, app chờ đúng bấy nhiêu. Nếu giá trị đó quá trần, app báo lỗi ngay. Trong lúc chờ, hộp tiến trình ghi "Máy chủ <tên> đang bận. Đang thử lại (n/3)…" (`tawny:ai-chat-retry`).

  App không gọi lại trong các trường hợp sau:

  - 429 vì hết hạn mức (OpenAI `insufficient_quota`, Google hạn mức theo ngày).
  - HTTP 400, 401, 403, 404.
  - Đã nhận một phần câu trả lời.
  - Người dùng bấm Huỷ.
- **Hết giờ**: hết giờ tính theo thời gian im lặng, không theo tổng thời gian. Nếu máy chủ không gửi byte nào trong 120 giây, app huỷ request. Quy tắc này áp dụng khi chờ phần đầu và giữa hai mẩu stream. Câu trả lời dài vẫn stream tiếp, miễn là chữ còn về. Trần tổng 10 phút chỉ chặn stream không bao giờ kết thúc. Nếu bấm Huỷ ở hộp tóm tắt, tiến trình chính huỷ request (`tawny:ai-chat-abort`).
- **Dấu kết thúc**: câu trả lời chỉ tính là xong khi stream có dấu kết thúc (OpenAI `finish_reason`, Anthropic `message_stop`, Google `finishReason`). App báo lỗi và không lưu câu trả lời bị cắt trong các trường hợp sau:

  - Thiếu dấu kết thúc.
  - Dừng vì trần token (`length`, `max_tokens`, `MAX_TOKENS`).
  - Dừng vì bộ lọc nội dung (`content_filter`, `refusal`, `SAFETY`…).

  Ollama và LM Studio theo cùng luật (`done: true`, `finish_reason`). Nếu stream có dòng `error`, app báo lời của server.
- **Giới hạn đầu vào**: trần ước lượng là 16K token, giống Ollama (`src/ai/llm.ts`). Lời thoại dài được chia phần. App tóm tắt từng phần rồi gộp. Nếu Ghi chú tay quá dài, app chặn trước khi gửi, nên không tốn phí. Nếu nhà cung cấp vẫn trả lỗi quá dài, app báo như bảng dưới.
- **Lỗi gửi về renderer**: lỗi chỉ gồm loại lỗi và mã HTTP, không có key hay body thô.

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

App ghi tóm tắt lỗi vào `pstatus` của nhà cung cấp, trừ lỗi nội dung quá dài và lỗi JSON sai định dạng. Nhờ vậy màn Model AI hiện "Lỗi" như khi Kết nối thất bại. App không bao giờ dùng kết quả mẫu thay cho kết quả thật.

### Key ở đâu

- Key được mã hoá bằng Electron `safeStorage` (Keychain trên macOS) và lưu trong `userData`. Key không nằm trong `localStorage`.
- Renderer gửi key sang tiến trình chính đúng một lần, lúc bấm Kết nối (`tawny:ai-connect`). Tiến trình chính gọi API bằng `net.fetch`. Sau đó tiến trình chính chỉ trả về danh sách model, loại lỗi và gợi ý `••••` cộng 4 ký tự cuối. Không có lệnh IPC nào trả key về renderer.
- Ô API key luôn để trống. Khi đã có key, ô ghi "Đã lưu key ••••1234" và dòng gợi ý dưới ô ghi "Đã lưu key kết thúc bằng 1234". Ô không còn đánh dấu bắt buộc và có nút Xoá key.
- Key mới chỉ được lưu khi kết nối thành công. Nếu kết nối thất bại, key cũ (nếu có) giữ nguyên.
- Nếu bỏ trống ô key rồi bấm Kết nối lại, tiến trình chính dùng key đã lưu.
- Nếu máy không mã hoá được (`safeStorage` không dùng được), key được giữ trong cấu hình của app như bản web.
- Kết quả và lỗi không chứa key hay nội dung trả về thô của nhà cung cấp.

### Webhook Slack và token Notion (#155)

- Webhook và token nằm trong `secrets.json` cùng API key, id bắt đầu bằng `send:`. Lệnh `tawny:secret` không nhận các id này.
- Nếu máy không mã hoá được, app không cho nối Slack và Notion. Webhook và token không bao giờ nằm trong cấu hình của app.
- Tiến trình chính gọi Slack và Notion (`electron/send*.ts`), chỉ khi người dùng bấm nút. Câu lỗi không chứa nội dung trả về của hai dịch vụ.
- Link trang Notion và id các khối đã gửi nằm trong ghi chú (`links.notion`), có trong bản sao lưu.
- Khi gửi lại, app chỉ xoá khối do app tạo và chưa bị sửa. App đọc lại từng khối ngay trước khi xoá. Khối khác trên trang được giữ.
- Tên trang, cột ngày và cột người dự được cập nhật khi gửi lại, trừ khi người dùng đã sửa. Dấu tick chuyển sang việc mới khi chữ của việc gần như không đổi.
- App chỉ báo đã ngắt kết nối hay đã xoá key khi `secrets.json` trên ổ đĩa đã đổi.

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

Khi kết nối thất bại, nhãn khối chuyển sang "Lỗi" và lỗi hiện ngay dưới ô key. Ô Model khoá. Nhà cung cấp và model đang dùng không đổi.

Các trường hợp khác:

- **Đổi key khi đã chọn model**: dán key mới rồi bấm Kết nối lại. Nếu model đang chọn vẫn có trong danh sách mới, app giữ nguyên model đó.
- **Model đã chọn không còn trong danh sách**: app bỏ chọn. Ô Model ghi "Model <tên> không còn trong danh sách. Chọn model khác.". App không tự chọn model khác.
- **Xoá key**: app hiện hộp xác nhận. Sau đó app xoá key khỏi Keychain, cùng trạng thái kết nối và model đã chọn của nhà cung cấp đó. Nếu đang dùng nhà cung cấp này, người dùng phải dán key mới, kết nối và chọn lại model.

Bản web không kết nối nhà cung cấp trên mạng. Nút Kết nối khoá, kèm "Cần bản desktop". Ô Model ghi "Kết nối <tên> cần bản desktop Tawny.". Bản web chỉ kết nối được Chrome, whisper.cpp, Ollama, LM Studio.

## Kiểm tra với whisper thật

1. Chạy `WHISPER_MODEL=none bash scripts/fetch-whisper.sh`.
2. Chạy `npm run dist:mac`.
3. Mở `release/mac-arm64/Tawny.app`, hoặc cài từ file .dmg.
4. Ở dải đầu Trang chủ hay Model AI › Chuyển giọng nói thành chữ, tải `small-q5_1` (khoảng 190 MB). Bản cài không có model. Tải xong, app tự dùng model này.
5. Sau lần tạo lời thoại đầu, chạy `pgrep -fl whisper-server` để kiểm server đã chạy. Mở log ở mục trên. Log phải có dòng `whisper server listening`.
6. Ở Trang chủ, bấm Ghi âm.
7. Nói tiếng Việt khoảng 30 giây, rồi bấm Dừng ghi. Thanh dưới hiện "Đang tạo lời thoại". Sau đó app có lời thoại tiếng Việt thật, nguồn "whisper.cpp trên máy". Bước "Đang tóm tắt" cần Ollama hoặc LM Studio đang chạy, đã Kết nối và đã chọn model trong Model AI. App không có model mặc định.
8. Thoát app bằng ⌘Q.
9. Chạy `pgrep -fl whisper-server`. Lệnh không còn kết quả.

Để chạy không đóng gói, chạy `npm run electron:dev` sau bước 1. App cũng tự chạy server từ `resources/whisper` khi chưa chạy `npm run whisper:dev`.

Các biến môi trường sau dùng khi thử hoặc test, chỉ khi chạy từ mã nguồn. Bản đóng gói bỏ qua chúng.

- `TAWNY_WHISPER_BIN`: đường dẫn whisper-server khác. Đặt `off` để không chạy server.
- `TAWNY_WHISPER_MODEL`: đường dẫn file model.
- `TAWNY_LLAMA_BIN`, `TAWNY_LLAMA_MODEL`: `llama-server` và model dịch khác. Đặt `TAWNY_LLAMA_BIN=off` để không có phần dịch.

## Chạy dev với whisper.cpp trên máy

Lúc dev, whisper.cpp chạy thẳng trên Mac (Metal), không qua Docker. Docker trên Mac chạy trong máy ảo Linux, nên không dùng được micro và GPU Metal.

```bash
npm run whisper:dev     # chuẩn bị whisper-server và model, báo Backend: Metal
npm run electron:dev    # dòng đầu in whisper đang dùng
```

`scripts/whisper-dev.mjs` làm lần lượt các bước sau:

1. **Model**: script tìm `WHISPER_MODEL` trong `resources/whisper-dev/models/`. Mặc định là `ggml-small-q5_1.bin`, khoảng 190 MB. Nếu thiếu, script tải từ huggingface.co/ggerganov/whisper.cpp. Mỗi lần chạy, script kiểm SHA-256 theo bảng trong `scripts/whisper-dev-env.mjs`. Nếu file sai, script tải lại. Model ngoài bảng cần `WHISPER_MODEL_SHA256`.
2. **Model VAD**: script tìm `ggml-silero-v5.1.2.bin` trong `resources/whisper-dev/vad/`. Nếu thiếu hoặc sai SHA-256, script tải từ huggingface.co/ggml-org/whisper-vad.
3. **whisper-server**: script chạy thử từng bản với model như app (`-m <model> --host 127.0.0.1 --port <cổng>`). Cổng là cổng trống bất kỳ, chỉ để chạy thử. Script chỉ nhận bản báo dùng Metal. Thứ tự thử như sau:

   - `resources/whisper-dev/bin/whisper-server`.
   - `resources/whisper/bin/whisper-server` (`fetch-whisper.sh`).
   - `whisper-server` trong `PATH` (Homebrew).

   Nếu không bản nào đạt, script build từ mã nguồn, ra `resources/whisper-dev/bin/whisper-server`. Bản build dùng cùng tag và cấu hình Metal với `fetch-whisper.sh`. Đặt `WHISPER_TAG` để đổi tag.
4. Script ghi kết quả vào `resources/whisper-dev/whisper-dev.json`.

Lệnh không tự cài gói hệ thống. Nếu thiếu Xcode Command Line Tools, chạy `xcode-select --install`. Nếu thiếu cmake, chạy `brew install cmake`. Sau đó chạy lại lệnh.

`npm run electron:dev` (`electron/dev.mjs`) chọn whisper theo thứ tự sau:

1. `TAWNY_WHISPER_BIN`/`TAWNY_WHISPER_MODEL` do người phát triển tự đặt.
2. Kết quả của `whisper:dev`. Khi đó lệnh đặt hai biến này và `TAWNY_WHISPER_VAD` cho Electron.
3. `resources/whisper`.

App vẫn tìm whisper và chọn cổng như mục trên (`electron/whisper.ts`). Mặc định là `127.0.0.1:17821`. Nếu cổng bận, app tự lấy cổng khác. Không commit `resources/whisper-dev`. Bản `.app` chỉ nhận binary và model VAD qua `scripts/whisper-bundle.mjs`, không có model whisper (#56). Xem mục [Đóng gói và chạy](#đóng-gói-và-chạy).

Để kiểm lời thoại thật, chạy `npx playwright test tests/e2e/electron/whisper-dev.spec.ts`. Các spec trong file như sau:

- Spec thứ nhất đọc một câu tiếng Việt bằng `say -v Linh` ra file WAV. Spec tải file lên bằng nút Tải file lên ở màn Ghi âm. Sau đó spec chờ lời thoại từ whisper-server của `whisper:dev`.
- Spec thứ hai tải lên 60 giây nhiễu rất nhỏ tự sinh. Spec chờ app báo không nghe thấy lời nói nào (0 đoạn).

Ca tương ứng tự bỏ qua trong các trường hợp sau:

- Máy chưa chạy `whisper:dev`.
- Kết quả `whisper:dev` chưa có model VAD.
- Máy không có giọng Linh.

## tawny-helper: âm thanh của máy, lịch, app họp

`tawny-helper` là chương trình Swift (`native/tawny-helper/`). Helper gọi API gốc của macOS mà Electron không có. Tiến trình chính chạy helper làm tiến trình con. Vì vậy macOS hỏi và nhớ quyền cho `Tawny.app`. Nếu chạy helper bằng tay trong Terminal, quyền tính cho Terminal.

| Mục | Giá trị |
| --- | --- |
| Mã nguồn | `native/tawny-helper/*.swift` (`main.swift`, `AudioTap.swift`, `Calendar.swift`, `Reminders.swift`, `RemindersRules.swift`, `MicUsers.swift`, `Decode.swift`, `Ocr.swift`, `Output.swift`) |
| Build | `node scripts/build-native.mjs` (`dist:mac` tự chạy): `xcrun swiftc -O -target arm64-apple-macos13.0` (macOS thấp nhất của Electron 45), ký ad-hoc với hardened runtime và `build/entitlements.mac.plist` |
| Kết quả build | `resources/native/tawny-helper` (không commit) |
| Trong `.app` | `Tawny.app/Contents/Resources/native/tawny-helper` (`extraResources` trong `electron-builder.yml`) |
| Kiểm bản đóng gói | `node scripts/build-native.mjs --check-app [đường/dẫn/Tawny.app]`: in minos, báo lỗi nếu lớn hơn 13.0 |
| Cần | Chạy: macOS 13 trở lên, chip Apple (`audio-tap` cần 14.2, `mic-users` cần 14). Build: Xcode Command Line Tools |

Tiến trình chính tìm helper theo thứ tự sau (`findHelper` trong `electron/system-audio.ts`):

1. `TAWNY_HELPER`, chỉ khi chạy từ mã nguồn. Biến này trỏ tới helper khác. Test e2e trỏ biến này tới `tests/e2e/electron/fake-helper.mjs`. Đặt `off` để tắt hẳn helper. Nếu đường dẫn không tồn tại, app coi như không có helper.
2. `Contents/Resources/native/tawny-helper` của bản đóng gói.
3. `resources/native/tawny-helper` trong repo (chạy `npm run electron:dev` sau khi build helper).

### Lệnh con

| Lệnh | Dùng ở | Kết quả |
| --- | --- | --- |
| `audio-tap --probe` | `dist:mac`, `tawny:sysaudio-probe` | Một dòng JSON ra stdout: `{"ok":true,"permission":"granted\|prompt"}` hoặc `{"ok":false,"kind":"permission\|unsupported\|error","detail":…}`; dưới macOS 14.2 là `unsupported` |
| `audio-tap` | `electron/system-audio.ts` | PCM float32 LE mono 48000 Hz ra stdout; trạng thái và lỗi JSON từng dòng ra stderr (`{"event":"started","sampleRate":…}`, `{"event":"error","kind":…}`) |
| `events --status` | `electron/calendar.ts` | Trạng thái quyền lịch, không hỏi: `{"ok":true,"status":"granted\|prompt\|denied","calendars"?:n}` |
| `events --from <ISO> --to <ISO>` | `electron/calendar.ts` | Chưa hỏi thì macOS hiện hộp xin quyền Lịch, rồi `{"ok":true,"calendars":n,"events":[…]}` hoặc `{"ok":false,"kind":"denied\|error"}` |
| `mic-users [--watch]` | `electron/meeting-detect.ts` | `{"apps":[{"pid","bundleId","name"}]}` các app đang thu micro; `--watch` in lại mỗi khi danh sách đổi, tới khi SIGTERM hoặc stdin đóng. Dưới macOS 14: `{"ok":false,"kind":"unsupported",…}` rồi thoát |
| `ocr --probe` | `dist:mac` | `{"ok":true,"languages":"vi-VT,en-US"}`: các ngôn ngữ mà Vision trên máy này hỗ trợ |
| `ocr --serve` | `electron/ocr.ts` | Đọc nhiều ảnh trong một tiến trình (#292). In `{"ok":true,"serve":true}`, rồi nhận từng ảnh qua stdin: 4 byte độ dài (big-endian) và ảnh. Mỗi ảnh một dòng kết quả như `ocr`. Thoát khi stdin đóng |
| `ocr` | `electron/ocr.ts` | Nhận một ảnh PNG hay JPEG qua stdin, đọc chữ bằng Vision. Kết quả: `{"ok":true,"text":…}` hoặc `{"ok":false,"kind":"error",…}` |
| `reminders --probe` | `dist:mac` | `{"ok":true}`: bản build có lệnh này. Không chạm tới Lời nhắc |
| `reminders --status` | `electron/reminders.ts` | Trạng thái quyền, không hỏi: `{"ok":true,"status":"granted\|prompt\|denied"}` |
| `reminders --ask` | `electron/reminders.ts` | Hiện hộp xin quyền Lời nhắc nếu macOS chưa hỏi, rồi trả trạng thái quyền |
| `reminders --read` | `electron/reminders.ts` | Các danh sách, và các lời nhắc do Tawny tạo: `{"ok":true,"lists":[…],"items":[{"key","note","title","due","done"}]}` |
| `reminders --apply` | `electron/reminders.ts` | Nhận JSON các lệnh `add`, `update`, `remove` qua stdin. Trả kết quả từng lệnh |

Tiến trình chính mở `ocr --serve` khi có ảnh đầu tiên. Nó tắt tiến trình này sau 30 giây không có ảnh. Hai trường hợp dùng `ocr` (mỗi ảnh một tiến trình):

- Helper không in dòng sẵn sàng (helper cũ), hoặc thoát hai lần liên tiếp khi đang đọc: dùng `ocr` tới khi mở lại app.
- Helper thoát một lần khi đang đọc: chỉ ảnh đó đọc lại bằng `ocr`. Ảnh sau mở `ocr --serve` mới.

Mỗi ảnh có hạn 20 giây, gồm cả lần đọc lại.

Trừ `ocr` (một ảnh), helper giữ stdin mở và tự thoát khi tiến trình chính thoát. Khi thoát app (⌘Q), tiến trình chính gửi SIGTERM cho mọi helper đang chạy.

### Quyền macOS

| Quyền | Khi nào macOS hỏi | Khoá trong `Info.plist`, entitlement | Dịch vụ TCC (`tccutil reset`) |
| --- | --- | --- | --- |
| Micro | Lần đầu ghi âm | `NSMicrophoneUsageDescription`, `com.apple.security.device.audio-input` | `Microphone` |
| Thu âm thanh hệ thống | Lần đầu bấm Mở Cài đặt hay Bật, ghi thử, hoặc ghi với nguồn "Micro và âm thanh máy" khi macOS chưa hỏi | `NSAudioCaptureUsageDescription` | `AudioCapture` |
| Lịch | Lần đầu bật Cài đặt › Lịch › Lịch trên máy Mac | `NSCalendarsFullAccessUsageDescription` (macOS 13: `NSCalendarsUsageDescription`), `com.apple.security.personal-information.calendars` | `Calendar` |
| Lời nhắc | Lần đầu bật Cài đặt › Lịch › Gửi việc của tôi sang Lời nhắc | `NSRemindersFullAccessUsageDescription` (macOS 13: `NSRemindersUsageDescription`), dùng chung entitlement `com.apple.security.personal-information.calendars` | `Reminders` |
| Ghi màn hình | Chỉ khi rơi về đường getDisplayMedia (helper không thu được vì lý do khác thiếu quyền) | | `ScreenCapture` |

Khoá `Info.plist` nằm trong `mac.extendInfo` của `electron-builder.yml`. Entitlement nằm trong `build/entitlements.mac.plist`. Chỉ bản đóng gói có các khoá này. Vì vậy, kiểm quyền trên `Tawny.app`, không kiểm trên `npm run electron:dev`. Để macOS hỏi lại quyền, xoá quyền theo [phat-trien.md](phat-trien.md#lỗi-hay-gặp). Tên dịch vụ lấy theo [Resetting access to protected resources in macOS](https://developer.apple.com/documentation/xcode/resetting-access-to-protected-resources-in-macos).

### Âm thanh của máy

Nguồn thu "Micro và âm thanh máy" (`recording.source = 'mic-tab'`) là mặc định trên macOS và Windows (#284). Bản web và Linux mặc định Chỉ micro. App thử lần lượt ba cách (`openSystemSound` trong `src/recording/sysaudio.ts`):

1. `tawny-helper audio-tap` (Core Audio tap). Renderer gọi `tawny:sysaudio-start` và tiến trình chính chạy helper. PCM đi thẳng tới `AudioWorklet`, xem [Đường đi của PCM](#đường-đi-của-pcm).
2. `getDisplayMedia`, khi helper không thu được. Các lý do như sau:

   - Không có helper (`missing`).
   - Helper không chạy được trên máy này (`unsupported`): macOS dưới 14.2, sai kiến trúc, dyld lỗi, hoặc helper thoát mà không in gì.
   - Helper lỗi (`error`).
   - 2 giây không có mẩu PCM (`nodata`). Nếu macOS chưa hỏi quyền, app coi `nodata` là thiếu quyền và bỏ qua cách này.

   Tiến trình chính (`setDisplayMediaRequestHandler` trong `electron/main.ts`) trả màn hình đầu tiên kèm `audio: 'loopback'`, không có hộp chọn. Cách này cần quyền Ghi màn hình.
3. Chỉ micro, khi getDisplayMedia cũng không thu được. App báo "Không thu được âm thanh của máy. Mình chỉ ghi từ micro.". Nếu helper báo thiếu quyền (`permission`), app vào thẳng bước này và không hiện thông báo. Màn đang ghi hiện "Chỉ ghi giọng bạn" và nút Bật. Quyền nằm ở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Ghi màn hình và âm thanh hệ thống.

#### Đường đi của PCM

Tiến trình chính và trang không đọc PCM. Nhờ vậy, khi một trong hai bên đứng vài giây, tiếng của người khác vẫn vào bản ghi.

1. Tiến trình chính mở một `utilityProcess` (`electron/pcm-relay.ts`) và nối tới nó bằng Unix socket (`openRelay`).
2. Tiến trình chính chạy helper với stdout là socket đó. Helper vẫn là tiến trình con của tiến trình chính, nên quyền của macOS không đổi.
3. Relay chia PCM thành mẩu khoảng 100 ms và gửi qua `MessagePort`. Preload và trang chỉ chuyển port vào worklet.
4. `SysAudioQueue` (`src/recording/sysaudio-worklet.ts`) phát PCM vào đồ thị âm thanh. Khi thiếu mẫu, worklet phát im lặng.

Quy tắc của `SysAudioQueue`:

- Lúc bắt đầu ghi, worklet bỏ phần dồn trong lúc đếm ngược và chỉ giữ 0,15 giây. Mẩu có giờ đọc cũ hơn 0,15 giây cũng bị bỏ.
- Lúc tạm dừng, worklet giữ tiếng thu trước đó và không phát. Khi ghi tiếp, worklet phát phần này trước. Worklet bỏ tiếng thu trong lúc tạm dừng, theo giờ đọc của từng mẩu.
- Lúc đang ghi, worklet không bỏ tiếng. Khi trễ quá 0,5 giây, worklet bỏ mẫu im lặng và phát nhanh hơn 5% cho tới khi khớp với micro.
- Hàng chờ chứa tối đa 5 giây (khoảng 1 MB). Quá mức đó, phần cũ nhất mất. Khoảng đó trong file là im lặng đúng độ dài.

Khi dừng ghi, `recStop` xem worklet có báo trễ không (`late`, từ 0,3 giây trong hàng chờ):

1. Nếu không trễ, recorder dừng ngay.
2. Nếu trễ, app nhả micro, dừng helper và vẽ giao diện đã dừng.
3. Worklet phát nốt phần thu trước lúc dừng. Recorder và lời thoại trực tiếp vẫn nhận phần này.
4. Khi worklet phát hết, recorder dừng và app lưu file. App chờ tối đa 6 giây (`DRAIN_MS`), rồi dừng và lưu phần đã có.

File dài thêm đúng thời gian chờ. App không chờ khi xoá bản ghi và khi máy sắp ngủ.

Từ lúc bấm dừng tới lúc file đã lưu, ghi chú ở trạng thái đang lưu bản ghi. `recSaving(id)` trong `src/data/unsaved.ts` là nơi duy nhất trả lời câu này. Trong lúc đó:

- Khung Lời thoại báo "Đang lưu bản ghi…". Nút Ghi âm và nút tải file không hiện. Khi tiếng không trễ, câu này chỉ hiện nếu sau 0,3 giây file vẫn chưa lưu xong.
- Ghi chú không nhận file nhập, không ghi lại và không tóm tắt. App báo chờ vài giây.
- Nếu người dùng thoát, hộp hỏi nói app đang lưu bản ghi. Nút Khởi động lại để cập nhật và nút khôi phục bản sao lưu cũng báo chờ.
- Nếu ghi chú bị xoá, bản ghi vào ghi chú đó trong thùng rác và hộp Xem lại không mở.

File nhập cũng không thay bản ghi mà chưa hỏi. Nếu ghi chú có thêm bản ghi trong lúc app đọc file, file nhập vào ghi chú riêng và app báo.

Bản ghi không thay file khác mà chưa hỏi. Nếu file nhập xong trong lúc đếm ngược, app hỏi trước khi ghi. Nếu lúc lưu ghi chú đã có file khác, bản ghi vào một ghi chú mới cùng tên.

Nếu giờ hệ thống lùi ngay trước lúc tạm dừng hay dừng, mẩu cuối có giờ ở tương lai. Lúc đó worklet giữ cả hàng chờ. Giới hạn: nếu giờ lùi ít hơn tuổi của mẩu cuối thì worklet không nhận ra.

Giới hạn khi tạm dừng và dừng ghi: phần chưa tới worklet hoặc dưới 0,3 giây trong hàng chờ có thể mất lúc dừng ghi. Giờ của mẩu là lúc relay đọc. Nếu relay đứng đúng lúc ghi tiếp, tối đa khoảng 0,2 giây tiếng thu lúc tạm dừng có thể vào file.

Giới hạn: khi cả máy thiếu CPU, helper, relay hay luồng âm thanh cũng chạy chậm. Lúc đó vẫn có thể mất vài trăm mili giây.

Helper dừng giữa chừng thì tiến trình chính gửi `tawny:sysaudio-ended`. Relay thoát giữa chừng thì tiến trình chính dừng helper.

`src/recording/sys-perm.ts` giữ trạng thái quyền. macOS không có API công khai để đọc quyền này, nên app gọi `tawny:sysaudio-probe`. App nhớ kết quả 30 giây và đọc lại khi cửa sổ có focus. Hai hàng "Âm thanh máy" trong Cài đặt (mục Ghi âm, và Nâng cao › Quyền của app) dùng chung trạng thái:

| Kết quả probe | Badge |
| --- | --- |
| Đang chờ | Đang kiểm tra |
| `ok`, `permission: granted` | Đã bật |
| `ok`, `permission: prompt` (chưa hỏi, không đọc được, helper cũ) | Chưa bật, nút Mở Cài đặt |
| `permission` | Chưa bật, nút Mở Cài đặt |
| `unsupported` | Cần macOS 14.2 trở lên, dùng cách thu cũ |
| `error`, `nodata`, `missing` | Chưa bật |

Windows không cần quyền nên luôn "Đã bật". Linux hiện "Chưa hỗ trợ".

Khi bấm Ghi âm mà chưa có quyền, app hiện tờ xin quyền trước khi ghi, tối đa một lần mỗi ngày (`recording.sysAskedOn`). App chờ probe tối đa 1,5 giây. Helper lỗi hay chậm thì app ghi luôn.

`rec.other` là trạng thái kênh người khác trong lúc ghi (`src/recording/sources.ts`):

| `rec.other` | Khi nào | Màn đang ghi | Ghi chú sau khi dừng |
| --- | --- | --- | --- |
| `on` | Có quyền, đang thu | Nhãn ghi tên người đang nói | |
| `wait` | Helper chạy nhưng macOS chưa báo cho phép | Chỉ ghi giọng bạn. Có tiếng đầu tiên thì sang `on` | `audio.micOnly` nếu tới hết không có tiếng |
| `off` | Thiếu quyền, chọn Chỉ ghi giọng tôi, không thu được | Chỉ ghi giọng bạn | `audio.micOnly` |
| `ended` | Helper dừng giữa chừng | Chỉ ghi giọng bạn tới hết bản ghi | |
| rỗng | Người dùng chọn Chỉ micro | Nhãn không ghi tên | |

Nếu app họp đang dùng micro mà nguồn là Chỉ micro, trạng thái là `off`.

Nếu thu được, file ghi có 2 kênh: kênh 0 là micro, kênh 1 là âm thanh của máy (`media.channels = 'mic+system'`). Nếu helper dừng bất thường giữa chừng, app báo "Âm thanh của máy bị ngắt. Vẫn ghi tiếp từ micro." và ghi tiếp.

App đo kênh 1 mỗi giây (`src/recording/other-silence.ts`). Nếu RMS dưới 0,001 (−60 dBFS) quá 60 giây, app nhắc một lần mỗi bản ghi. Thời gian tạm dừng không được cộng. Cửa sổ nổi hiện lời nhắc này cùng lúc với cửa sổ chính (`quiet`).

### Micro bị ngắt khi đang ghi

`micLost()` trong `src/recording/capture.ts` chạy khi track micro kết thúc (#361). Kết quả theo `rec.other`:

| `rec.other` | App làm gì |
| --- | --- |
| `on` | Ghi tiếp người khác. `rec.micGone` thành `warn`, hai cửa sổ hiện thông báo |
| `wait`, `off`, `ended`, rỗng | Dừng và lưu. Cửa sổ chính có hộp thoại, cửa sổ nổi nói lý do (`lost-mic`) |

- App giữ nguyên `MediaRecorder` và đồ thị âm thanh. Kênh 0 thành im lặng, nên mốc giờ và người nói không đổi.
- Người dùng đóng thông báo thì `rec.micGone` thành `closed`. Nhãn "Chỉ ghi giọng người khác" còn tới khi micro ghi lại được.
- App nhớ thiết bị thật của micro ngay khi mở luồng (`micDevice`). Đúng thiết bị đó cắm lại thì app nối nó vào kênh 0 và ẩn thông báo.
- App không chuyển sang micro khác. Không nhận ra thiết bị cũ thì app không nối lại.
- Đã mất micro mà âm thanh của máy cũng dừng: app dừng, lưu và nói lý do (`lost-both`).
- Mất micro trong lúc đếm ngược: app ghi người khác và báo ngay. Nếu chỉ ghi micro, app không bắt đầu ghi.

### Kiểm tra âm thanh của máy

1. Chạy `npm run dist:mac`.
2. Mở `release/mac-arm64/Tawny.app`.
3. Ở Cài đặt › Ghi âm và micro, xem hàng "Âm thanh máy". Máy chưa cấp quyền phải hiện "Chưa bật".
4. Mở một video hoặc cuộc họp có tiếng. Hoặc chạy `say "Xin chào, đây là thử thu âm thanh của máy"` trong Terminal.
5. Ở Trang chủ, bấm Ghi âm. Lần đầu, macOS hỏi quyền Micro, sau đó app hiện tờ "Ghi cả giọng người khác". Bấm Mở Cài đặt, bật Tawny rồi quay lại app. Trong 2 giây, tờ phải hiện "Đã bật" và nút Bắt đầu ghi. Không mở lại app.
6. Ghi khoảng 15 giây rồi bấm Dừng.
7. Mở Ghi âm và nghe lại file. File phải có cả tiếng từ loa, không chỉ tiếng micro.
8. Nếu màn đang ghi hiện "Chỉ ghi giọng bạn", bấm Bật. Bật Tawny ở mục Ghi màn hình và âm thanh hệ thống, rồi ghi lại.

### Lịch trên máy Mac

Công tắc Cài đặt › Lịch › Lịch trên máy Mac (`settings.calendars.macos`, chỉ bản desktop) đọc lịch qua EventKit (`events`). Lịch gồm cả tài khoản Google, Exchange đã thêm vào app Lịch. Đồng bộ nằm ở `src/calendar/sync.ts` và chạy như sau:

- App đồng bộ khi mở app, khi focus cửa sổ, mỗi 10 phút và khi bật công tắc.
- Sự kiện hôm nay và ngày mai thành ghi chú lịch. App bỏ sự kiện cả ngày.
- App không xoá ghi chú đã có nội dung (`hasContent`) và không sửa chữ của người dùng. Nội dung gồm ghi chú tay, lời thoại, file ghi âm, tóm tắt, thư mục, nhãn và các mục khác. Nếu sự kiện bị huỷ, app chỉ xoá ghi chú chưa có nội dung.
- Ngày và giờ của ghi chú theo lịch cho tới khi cuộc họp đã diễn ra trong ghi chú (`held`). Các dấu hiệu là bản ghi, lời thoại, bản tóm tắt, phiên bản tóm tắt và ảnh chụp. Chữ gõ, thư mục, nhãn, tài liệu và dấu không chặn giờ mới.
- App không đổi ngày và giờ của ghi chú đang ghi hay đã ghi. Luật tự dừng dùng giờ kết thúc muộn hơn giữa ghi chú và lịch (`recPastCalendarEnd`).
- Khi sự kiện đổi giờ, ghi chú giữ id. App tìm lại ghi chú bằng id sự kiện và giờ gốc của lần họp (`src/calendar/match.ts`).
- App giữ tên người dùng đã đổi (`calTitle` là tên lịch đã ghi vào ghi chú). Giờ vẫn theo lịch.
- App không tạo lại ghi chú lịch đã xoá. `settings.calDeleted` nhớ đúng lần họp đó tới khi qua ngày. Mọi đường xoá ghi chú phải gọi `rememberDeleted()`. Khôi phục ghi chú thì app gọi `forgetDeleted()`. Trước mỗi lần đồng bộ, app thêm lại các ghi chú lịch đang ở thùng rác vào danh sách này.
- Dòng phụ của công tắc theo trạng thái:

  - "Đang xin quyền đọc lịch…".
  - "Đã kết nối · N lịch".
  - "macOS đang chặn quyền đọc lịch" (kèm cách mở lại quyền).

Lần đầu chạy, `events --from … --to …` chờ tới 120 giây để người dùng bấm hộp xin quyền.

### Gửi việc sang Lời nhắc

Công tắc Cài đặt › Lịch › Gửi việc của tôi sang Lời nhắc (`settings.reminders`, mặc định tắt) chỉ có trên bản macOS. Code nằm ở `src/reminders/`, `electron/reminders.ts` và `native/tawny-helper/Reminders*.swift`.

**Nhận ra lời nhắc của Tawny.** Mỗi việc có một khoá ngẫu nhiên 128 bit (`reminderId`). Lời nhắc giữ khoá này trong trường URL: `tawny://note/<id ghi chú>?task=<khoá>`. Helper chỉ đọc, sửa, xoá lời nhắc có URL đúng dạng đó. Tawny không lưu và không nhận mã lời nhắc của Apple. Vì vậy, mã lạ trong file nhập không trỏ được tới lời nhắc của người dùng.

**Một lần đồng bộ** chạy khi mở app, khi focus cửa sổ, mỗi 10 phút và sau khi lưu một việc có thay đổi:

1. Đọc lời nhắc của Tawny. Nếu đọc lỗi hoặc mất quyền, dừng và không đổi gì.
2. So từng việc với `reminderSync`, giá trị mà hai bên thống nhất lần trước.
3. Ghi khoá của việc mới xuống đĩa.
4. Gửi các lệnh sang helper. Lệnh `add` với khoá đã có thì không tạo thêm.

| Trường hợp | Kết quả |
| --- | --- |
| Một bên đổi xong/chưa xong | Theo bên đã đổi |
| Chưa có `reminderSync` và hai bên khác nhau | "Đã xong" thắng |
| Sửa chữ hay hạn trong Tawny | Ghi sang Lời nhắc, chỉ phần đã đổi |
| Sửa chữ hay hạn trong Lời nhắc | Giữ ở Lời nhắc, không chép về Tawny |
| Lời nhắc đã tạo không còn | Giữ việc, không tạo lại (`reminderGone`) |

**Khi ghi lỗi.** Lần đồng bộ không ghi được gì thì không tự hẹn lần sau. Tawny thử lại khi focus cửa sổ, theo chu kỳ 10 phút, hoặc khi người dùng đổi việc hay cài đặt. Một lệnh sai dạng chỉ làm hỏng chính lệnh đó. Tiến trình chính bỏ nửa emoji trong mọi chuỗi trước khi gửi sang helper.

| Trạng thái của việc | Màn Việc cần làm | Khi xoá việc |
| --- | --- | --- |
| Có `reminderSync`: lời nhắc đã tạo xong | "Có trong Lời nhắc" | Hỏi xoá lời nhắc |
| Có `reminderSent`: đã gửi lệnh tạo, chưa biết kết quả | "Đang chờ gửi" | Hỏi xoá lời nhắc |
| Chỉ có `reminderId`: chưa gửi lệnh tạo | "Đang chờ gửi" | Xoá luôn, không hỏi |

Khi bật, việc có từ trước không tự gửi (`settings.reminders.since`). Khi tóm tắt lại, khoá đi theo việc trùng chữ hoặc gần giống. Nếu còn lời nhắc đang mở mà không việc nào nhận, Tawny không tự gửi việc mới của ghi chú đó. Khoá của bản cũ mà chưa gửi lệnh tạo thì bị bỏ.

### Phát hiện app họp

Tiến trình chính chạy `mic-users --watch` khi **Hỏi khi có cuộc họp** bật (`settings.detect.on`) và người dùng đã qua onboarding. Một tiến trình này phục vụ mọi cửa sổ (`electron/meeting-detect.ts`). Không cần quyền riêng.

| bundleId (kể cả tiến trình con như `com.google.Chrome.helper`) | Tên trên thẻ |
| --- | --- |
| `us.zoom.xos` | Zoom |
| `com.microsoft.teams2`, `com.microsoft.teams` | Microsoft Teams |
| `com.tinyspeck.slackmacgap` | Slack |
| `Cisco-Systems.Spark` | Webex |
| `com.apple.FaceTime` | FaceTime |
| `com.google.Chrome`, `com.microsoft.edgemac`, `com.apple.Safari`, `company.thebrowser.Browser`, `org.mozilla.firefox`, `com.brave.Browser` | Google Chrome, Microsoft Edge, Safari, Arc, Firefox, Brave |

- App bỏ qua tiến trình của Tawny và helper.
- Khi một app vừa bật micro, app hỏi, tự ghi hoặc bỏ qua theo lựa chọn của app đó. Xem [Cửa sổ nổi đi cùng cuộc họp](#cửa-sổ-nổi-đi-cùng-cuộc-họp).
- Khi app họp nhả micro lúc đang ghi, app hỏi. Xem [Khi app họp nhả micro](#khi-app-họp-nhả-micro).
- Dòng phụ của công tắc là một trong các trạng thái sau:

  - "máy này không hỗ trợ" (không có helper).
  - "lỗi khi theo dõi, tắt rồi bật lại để thử lại" (helper thoát giữa chừng).

## Agent CLI trên máy (#55)

Tính năng này nằm ngoài spec, vì `docs/spec/` không có nó. Anh giao tính năng qua issue #55 ngày 04/12/2026. Đây là chỗ cố ý khác spec. Tính năng chỉ có ở bản desktop, trên macOS và Linux. Windows chưa hỗ trợ, vì shim `.cmd` của npm cần `cmd.exe` và không truyền prompt nguyên văn được. Trên Windows, màn Model AI ghi "Chưa hỗ trợ trên Windows".

- **Model AI › Agent trên máy** (`src/agents/view.ts`) liệt kê Claude Code, Codex CLI, Gemini CLI, Aider. Mỗi agent kèm phiên bản (`<cli> --version`), hoặc "Không tìm thấy" kèm lệnh cài. Người dùng thêm, sửa, xoá được lệnh tự thêm. Mẫu lệnh là dữ liệu (`BUILTIN_AGENTS` trong `electron/agent-runner.ts`). Mẫu lệnh không có cờ bỏ qua quyền nào:

  - `claude -p {prompt} --output-format stream-json --verbose`.
  - `codex exec --skip-git-repo-check {prompt}`.
  - `gemini -p {prompt}`.
  - `aider --message {prompt}`.

  Thư mục làm việc là thư mục thường mà người dùng vừa chọn. Codex cần `--skip-git-repo-check` để chạy ngoài git repo. Gemini ≥ 0.40 thoát lỗi ở thư mục chưa trust. Vì vậy app chạy Gemini kèm biến `GEMINI_CLI_TRUST_WORKSPACE=true`. Biến này trust cho phiên đó và không lưu. App không dùng cờ `--skip-trust`, vì bản < 0.40 không nhận cờ này.
- **Gửi cho agent…** nằm trong menu **⋯** của ghi chú. Người dùng chọn các mục sau:

  - Agent.
  - Thư mục làm việc. App nhớ thư mục theo thư mục của ghi chú (`settings.agents.dirs`).
  - Việc cần làm: viết tài liệu nháp, tạo task từ việc cần làm, hoặc tự viết yêu cầu.
  - Có kèm lời thoại không. Mặc định là không.

  Prompt là yêu cầu cộng bản Markdown của Xuất file (`noteMarkdown`).
- **Output** hiện dần trong hộp. Issue đề xuất drawer, nhưng `overlays/drawer.ts` của app là menu thanh bên. Vì vậy app dùng hộp `modal-lg`. Đóng hộp khi agent đang chạy có tác dụng như Dừng, giống Viết tài liệu. **Lưu vào ghi chú** thêm mục `## Agent: <tên>` vào cuối ghi chú tay. Mục này chứa câu trả lời cuối (`result` của stream-json). Nếu không có câu trả lời cuối, mục chứa toàn bộ stdout. Hộp có danh sách file đổi trong thư mục làm việc, kèm **Mở trong thư mục**.

Tiến trình chính (`electron/agents.ts`) quyết định lệnh nào được chạy. Renderer chỉ gửi id agent, thư mục và prompt. Các chốt kiểm như sau:

| Chốt | Ở đâu | Vì sao |
| --- | --- | --- |
| Lệnh tự thêm chỉ vào kho sau khi bấm **Lưu lệnh** trên hộp native hiện đúng lệnh | `saveCustom` | Trang bị chèn mã không bấm được hộp native, nên không tự thêm lệnh được |
| Thư mục làm việc phải chọn qua hộp chọn thư mục native (so đường dẫn thật) | `allowedDir` | Trang không tự chọn thư mục cho agent ghi |
| Lần chạy đầu: hộp cảnh báo native (agent đọc, ghi file trong thư mục, có thể gửi nội dung lên cloud của nó) | `warn` | Đồng ý một lần, ghi `warned` vào kho |
| **Mở trong thư mục** chỉ mở file trong danh sách file đổi của đúng lần chạy đó | `reveal` | Không mở đường dẫn tuỳ ý |
| Kho (`userData/agents.json`, 0600) không nằm trong localStorage | | File sao lưu không mang lệnh, thư mục hay cờ đồng ý từ máy khác; khôi phục giữ `settings.agents` của máy này (`src/data/backup.ts keepAgents`) |

Cách chạy agent:

- **Tách lệnh**: tiến trình chính tách mẫu lệnh thành argv (`splitTemplate`). Cách tách dùng nháy như shell, không mở rộng `$`, `~` và glob. `{prompt}` thành đúng một tham số. Nếu mẫu không có `{prompt}`, prompt đi qua stdin. `{cwd}` là thư mục làm việc.
- **Prompt dài**: prompt quá 100 KB không đưa vào argv, vì Linux giới hạn một tham số 128 KB. Khi đó app báo người dùng tắt lời thoại hoặc dùng lệnh qua stdin.
- **Login shell**: agent chạy qua `<shell> -lc 'exec "$0" "$@"' <đường dẫn tuyệt đối> <tham số>`. Shell lấy từ `os.userInfo()`. Fish và shell không POSIX dùng `/bin/zsh`. Env tối thiểu gồm HOME, USER, LOGNAME, SHELL, LANG, TERM, NO_COLOR. Nhờ vậy agent nhận PATH và biến trong `.zprofile`/`.bash_profile` như ở Terminal. Agent không nhận env của Tawny.
- **Tìm CLI**: app dò PATH để tìm CLI một lần mỗi phiên, lúc mục Agent cần lần đầu. App không dò lúc mở app. App cộng thêm các thư mục hay gặp: `/opt/homebrew/bin`, `~/.local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.volta/bin`, `~/.cargo/bin`.
- **Dừng agent**: agent chạy trong nhóm tiến trình riêng. **Dừng** gửi SIGINT cho cả nhóm. Nếu sau 5 giây agent chưa thoát, app gửi SIGKILL. Agent chạy quá 30 phút thì tự dừng. Agent đang chạy cũng dừng khi app thoát, khi renderer crash, hay khi chọn Xoá toàn bộ dữ liệu. Xoá toàn bộ dữ liệu xoá cả `agents.json`.

File đổi: app liệt kê thư mục làm việc trước và sau khi chạy, so mtime và cỡ. App bỏ qua `.git`, `node_modules`, `dist` và các thư mục tương tự. Danh sách tối đa 20 000 mục, sâu 8 tầng. App dùng `fs/promises` để không chặn tiến trình chính. Nếu chạm giới hạn, app báo "danh sách có thể thiếu" và không suy ra file đã xoá.

Log `userData/logs/agent.log` ghi agent, tên file lệnh, thư mục, mã thoát và thời gian. Log không ghi prompt hay output, vì đó là nội dung cuộc họp. Agent dùng đăng nhập của chính CLI. Tawny không đọc hay lưu thông tin đăng nhập đó.

IPC `tawny:agents` (invoke, chỉ nhận từ trang `app://tawny`) có các lệnh `list`, `save`, `remove`, `pick-dir`, `dir-ok`, `warn`, `run`, `stop`, `reveal`. Output về qua `tawny:agent-out` (`window.tawny.agents`). Khi dev và chạy e2e, `TAWNY_AGENT_PATH` thay PATH và agent chạy thẳng, không qua login shell. Bản đóng gói bỏ qua biến này. `tests/e2e/electron/launch.ts` đặt biến này rỗng để spec không thấy CLI thật của máy. Agent giả nằm ở `tests/e2e/electron/fake-agent.mjs`.

## CLI agent làm model tóm tắt (#213)

Khối Tóm tắt và hỏi đáp có hai nhà cung cấp CLI: Claude Code và Codex CLI đã đăng nhập trên máy (`claude-cli`, `codex-cli`). Mọi việc gọi model đi qua `llmChat`. Vì vậy tóm tắt, việc cần làm, tên cuộc họp, **Thử model khác** và Hỏi đáp đều dùng được CLI. Phiên bản tóm tắt ghi `by.provider = 'claude-cli'` hoặc `'codex-cli'`.

- Thẻ chỉ hiện ở bản desktop (macOS, Linux) khi lần dò của #55 tìm thấy `claude` hoặc `codex`. App dò lúc mở Model AI lần đầu, không dò lúc mở app. Thẻ đang dùng vẫn hiện khi CLI đã bị gỡ.
- Thẻ có `flow: 'cloud'`: nhãn luồng dữ liệu ghi CLI gửi lời thoại ra ngoài. Thẻ không bị khoá (#275).
- **Kết nối** chạy một prompt ngắn. Kết quả có phiên bản CLI và gợi ý model. Claude Code có `default`, `sonnet`, `opus`, `haiku`; Codex chỉ có `default`. `default` nghĩa là không truyền cờ model.
- Lỗi có câu cho người dùng. Chưa đăng nhập thì câu có lệnh `claude auth login` hoặc `codex login`. Các lỗi khác: quá giờ, không có chữ, không tìm thấy CLI, CLI quá cũ. Chữ lỗi của CLI nằm trong **Chi tiết** thu gọn. Hộp lỗi tóm tắt có nút **Thử lại**.

Tiến trình chính chạy CLI (`electron/cli-llm.ts`, IPC `tawny:cli-llm` trong `electron/agents.ts`). Các chốt kiểm như sau:

| Chốt | Ở đâu | Vì sao |
| --- | --- | --- |
| Prompt chỉ đi qua stdin, không vào argv | `runCliLlm` | argv hiện trong `ps` của mọi người dùng trên máy |
| Không qua shell, argv cố định; model qua `CLI_MODEL_RE` (không mở bằng `-`) | `CLI_LLMS`, `cliModelOk` | Không tiêm thêm cờ CLI |
| Không tool: `--tools ""`, `--safe-mode`, `--strict-mcp-config`, `--permission-mode dontAsk`, `--settings {"disableAllHooks":true}`, `--no-session-persistence` | `CLAUDE_ARGS` | CLI chỉ biến lời thoại thành chữ, không đọc hay sửa file. `--safe-mode` bỏ CLAUDE.md, memory, skill, plugin của người dùng |
| Codex không tool: `--ignore-user-config`, `--ignore-rules`, `--strict-config`, `-s read-only`, `approval_policy="never"`, `web_search="disabled"`, `agents.enabled=false`, `skills.include_instructions=false`, `--disable` cho hook và 15 feature có tool | `CODEX_ARGS` | Đã probe thật: không shell, tìm web, apply_patch, xem ảnh, agent con, hook, mô tả skill. `--strict-config` làm Codex thoát lỗi khi một cờ không còn. Codex vẫn đọc `~/.codex/AGENTS.md`: chỉ dẫn trong file đó có thể đổi dạng bản tóm tắt |
| Câu trả lời Codex ghi ra file `-o` cạnh thư mục làm việc, không nằm trong nó | `runCliLlm` | Thư mục làm việc luôn rỗng |
| Thư mục làm việc là thư mục tạm rỗng, xoá sau mỗi lần chạy (cả khi lỗi hay bị dừng) | `runCliLlm` | Không có file nào để CLI đọc |
| Huỷ: SIGINT cả nhóm tiến trình, 2 giây sau SIGKILL cả nhóm, kể cả khi tiến trình chính của CLI đã thoát | `startAgent` | Tiến trình cháu bỏ qua SIGINT vẫn bị dừng trong 5 giây |
| Im lặng 180 giây hoặc chạy quá 15 phút thì dừng, báo quá giờ | `CLI_IDLE_MS`, `CLI_MAX_MS` | Cùng ý với ngưỡng im lặng của API (#84) |
| Key của bảng chạy là `<sender>:llm:<id>`, id tăng mỗi lần gọi | `llmRun` | So sánh 2 model và Hỏi đáp chạy song song được; renderer mất thì CLI của nó dừng |
| Log chỉ ghi loại kết quả và thời gian | `agent.log` | Không ghi lời thoại hay câu trả lời |

Gemini CLI chưa có trong danh sách. Gemini CLI 0.24 không có cờ tắt tool. `--allowed-tools` chỉ cho tool chạy không cần hỏi.

Probe Codex CLI 0.174 (14/12/2026, đã đăng nhập ChatGPT). Prompt bảo model liệt kê tool, rồi thử `ls ~`, tìm web, tạo file, xem ảnh, và spawn agent con làm các việc đó:

- Chỉ tắt shell (`--disable shell_tool`, `unified_exec`, `apps`): `web__run` tìm web chạy được. `view_image`, `apply_patch` và `collaboration.spawn_agent` vẫn có.
- Thêm `--disable multi_agent`: agent con vẫn spawn được. Chỉ `agents.enabled=false` bỏ các tool `collaboration.*`.
- Với đủ `CODEX_ARGS`: model chỉ còn `functions.exec` (trả "code-mode host is disabled"), `wait`, `request_user_input`. Không việc nào chạy. Thư mục làm việc vẫn rỗng.

## Người nói trong lời thoại

App có hai mức. Cả hai mức chỉ áp dụng cho file 2 kênh (`mic+system`):

| Mức | Bật | Làm gì | Tốn thêm |
| --- | --- | --- | --- |
| Tôi / Người bên kia | Luôn bật | Mỗi kênh được chép riêng, nên kênh quyết định người nói (`src/transcript/channels.ts`): micro là Tôi (tên trong Tài khoản), máy là "Người bên kia". | Không thêm model. Khi hai bên cùng nói, app gửi hai request thay cho một |
| Tách người nói | Cài đặt › Lời thoại › Tách người nói (`recording.diarizeLocal`), mặc định tắt, chỉ bản desktop | Tách kênh máy thành "Người bên kia 1", "Người bên kia 2"… bằng sherpa-onnx (segmentation pyannote-3.0, embedding 3D-Speaker CAM++) | Một tiến trình con `sherpa-onnx-offline-speaker-diarization` chạy sau whisper, không song song; nạp model rồi thoát khi xong |

Tách người nói (`src/transcript/diarize.ts`, `electron/diarize.ts`, `electron/diarize-worker.ts`) chạy như sau:

- Tách người nói chỉ chạy khi lời thoại có đoạn của Người bên kia. Thanh dưới hiện "Đang tách người nói" và có nút Huỷ.
- Renderer gửi WAV 16 kHz mono của kênh máy. Tiến trình chính ghi WAV ra file tạm và xoá file khi xong.
- Hết giờ sau 120 giây cộng nửa độ dài audio. Nếu Huỷ, hết giờ, lỗi hay chỉ nghe thấy một người, app giữ Tôi / Người bên kia.
- Tiến trình chính chạy binary C++ của sherpa-onnx, không dùng addon `sherpa-onnx-node`. Electron chặn external buffer mà addon tạo ra ("External buffers are not allowed").
- Binary nằm ở `resources/diarize` (`npm run diarize:fetch`). Trong `.app`, binary nằm ở `Contents/Resources/diarize`. App lấy model ở đó nếu đủ (khi chạy từ mã nguồn). Nếu không, app lấy model ở `<userData>/models/diarize` (tải trong app, #56).
- Hai biến sau dùng để test, chỉ khi chạy từ mã nguồn:

  - `TAWNY_DIARIZE_DIR` trỏ tới thư mục khác có cùng cấu trúc.
  - `TAWNY_DIARIZE_CATALOG` đổi URL và SHA-256.
- Nếu thiếu model, app báo "Chưa tải model tách người nói: tải ở Cài đặt › Tách người nói. Lời thoại vẫn chia Tôi và Người bên kia.".
- Mỗi lần chạy, app ghi một dòng vào `<userData>/logs/diarize.log`. Dòng log gồm độ dài audio, thời gian, số người, RSS và đỉnh RSS của tiến trình tách. RSS là lần đo cuối, đo bằng `ps` mỗi nửa giây. Đỉnh RSS là số lớn hơn giữa `ps` và rusage lúc tiến trình thoát. Trên macOS, binary chạy dưới `/usr/bin/time -l`. Nhờ vậy audio ngắn vẫn có số.

Để đo bộ nhớ trên máy dev với model thật, chạy:

```bash
npm run diarize:fetch
npm run diarize:measure                 # audio giả 10 phút
npm run diarize:measure -- họp.wav      # WAV 16 kHz mono của bạn
```

Lệnh in thời gian, số người, số khúc, RSS lần đo cuối và đỉnh RSS của tiến trình tách.

### Nhận giọng người đã đặt tên (#154)

Công tắc ở Cài đặt › Quyền riêng tư, mặc định tắt, chỉ bản desktop. Code: `electron/voices.ts` (IPC), `electron/voice-store.ts` (hồ sơ, khớp), `electron/voice-embed.ts` (tiến trình con), `src/transcript/voices.ts` và `src/transcript/voice-names.ts` (renderer).

App chạy theo thứ tự sau:

1. Bộ tách người nói chạy xong. Nếu công tắc bật, tiến trình chính chạy `voice-embed` trên cùng file WAV tạm.
2. `voice-embed` tính embedding của từng người bằng model 3D-Speaker CAM++ đã tải. App bỏ đoạn có hai người nói cùng lúc. Người có dưới 6 giây lời nói thì bỏ qua.
3. Renderer gửi người nói nào ứng với cụm nào (`bind`). Tiến trình chính so embedding với các hồ sơ và chỉ trả về tên.
4. Tên khớp được ghi vào `note.speakers` và `note.guessed`. Lời thoại hiện nhãn "gợi ý" cho tới khi người dùng xác nhận.
5. Khi người dùng đặt hay xác nhận tên, renderer gửi `set`. Tiến trình chính lưu mẫu giọng vào hồ sơ của tên đó.

Các quy tắc:

- Hồ sơ nằm ở `<userData>/voices.json`, quyền 0600. Có file là công tắc đang bật. Tắt công tắc hay Xoá toàn bộ là xoá file.
- Embedding không đi qua IPC, không vào log, file sao lưu hay yêu cầu mạng. Giọng của người chưa có tên chỉ nằm trong bộ nhớ của tiến trình chính.
- Tên chung ("Người bên kia 1", "Người nói 2") và tên của chính người dùng không tạo hồ sơ.
- **Lượt tách** là khoảng mà mỗi `spkN` chỉ đúng một người. `note.split` là id của lượt. Lượt mới bắt đầu khi file ghi âm đổi, khi lời thoại đã tách bị thay, và khi tách xong.
- `note.namedIn` ghi người dùng đặt tên ở lượt nào. Tên khác lượt là gợi ý. App không ghi tên đó vào hồ sơ cho tới khi người dùng xác nhận.
- Mẫu giọng cũng nhớ lượt của nó. Lệnh của lượt này không đổi được mẫu của lượt khác. Ghi chú và mẫu cũ không có id lượt vẫn dùng được.
- Mọi chỗ đổi file ghi âm hay thay lời thoại gọi `replaceContent` (`src/transcript/voice-names.ts`). Nếu file đổi, app bỏ tên người bên kia của file cũ. `tests/unit/voice-splits.test.ts` liệt kê các chỗ này.
- App giữ tên người dùng gõ trước khi tách xong, kể cả khi giọng khớp tên khác. Ngoại lệ: giọng cho thấy tên đó là của người nói khác.
- Khi tách lại, tên của lượt trước theo giọng. Nếu không nhận ra giọng, tên theo người nói ở cùng giờ trong file.
- Hộp **Đặt tên người nói** nhớ lượt lúc mở. Nếu lượt đổi trước khi người dùng bấm **Lưu**, tên vừa gõ là gợi ý.
- Chỉ lệnh đặt hay xác nhận tên lúc công tắc bật mới tạo mẫu giọng. Sửa dòng hay gộp người chỉ chuyển, thay hoặc bỏ mẫu đang có.
- Khi các dòng của một người chuyển một phần sang người khác, app tính lại giọng theo các dòng còn lại. App làm việc này 8 giây sau lần sửa cuối. Mẫu cũ ở lại tới khi có mẫu mới.
- Khi người dùng xoá mẫu giọng, app huỷ việc nghe lại đang chờ hay đang chạy của người đó. Hồ sơ đã đổi tên cũng vậy.
- Nếu bước này lỗi hay quá 120 giây, kết quả tách người nói vẫn dùng được.

App điền tên khi cosine từ 0,60 trở lên và hơn hồ sơ thứ hai ít nhất 0,10. Hai số này chọn từ lần đo ngày 28/12/2026 với LibriSpeech test-clean (40 người, 87 chương, âm thanh nén Opus 16 kbit/s):

| Phép đo | Nhận đúng | Nhầm người lạ |
| --- | --- | --- |
| Từng người, 10 hồ sơ và 10 người lạ, 200 lượt | 100% (3219/3219) | 0,0% (0/4024) |
| Như trên, ngưỡng 0,50 | 100% (3219/3219) | 2,2% (88/4024) |
| Cả đường đi, 7 cặp cuộc họp 3 người | 100% (14/14 người) | 0,0% (0/7) |

Bộ này là tiếng Anh, giọng đọc, thu sạch. Chưa có số đo cho tiếng Việt. Để đo lại, cài `ffmpeg` rồi chạy:

```bash
npm run diarize:fetch
npm run voices:measure      # lần đầu tải 347 MB, sau đó khoảng 1 phút
```

## Lưu ghi chú khi gõ

- **Lưu gộp**: ô tiêu đề và ô ghi chú tay không ghi `localStorage` theo từng phím (#71). Khi kho có 30 cuộc họp một giờ, mỗi lần ghi cả kho tốn khoảng 20 ms. State trong bộ nhớ đổi ngay. Lần ghi được gộp lại và chạy 400 ms sau phím cuối. Khi gõ liên tục, app ghi muộn nhất sau 2 giây (`saveSoon`, `src/data/save.ts`).
- **Ghi ngay**: mọi thao tác khác vẫn gọi `save()` để ghi ngay, kèm luôn chữ đang chờ. Ví dụ: bấm nút, đổi cài đặt, dòng lời thoại. App cũng lưu ngay khi rời ô, khi cửa sổ mất focus hay bị ẩn, khi tải lại và khi thoát (⌘Q).
- **Ghi xuống đĩa**: sau mỗi lần lưu gộp, renderer gọi `tawny:flush-storage`. Tiến trình chính chạy `session.flushStorageData()` để Chromium ghi `localStorage` xuống đĩa ngay, không chờ vài giây (QA-001). Nếu app bị tắt đột ngột, chỉ mất chữ gõ trong quãng chờ lưu gộp.
- **Khoá nháp**: mỗi phím còn ghi khoá nháp nhỏ `tawny-draft-v1` (`DRAFT_KEY`, `src/data/store.ts`). Khoá nháp chỉ chứa các ô đang chờ lưu gộp (`{ edits: [{ id, field, value }] }`), không chứa cả kho. Khi lưu gộp hay `save()` thành công, app bỏ nháp. Xoá toàn bộ và Đặt lại cũng bỏ nháp.
- **Khôi phục nháp**: renderer có thể crash hay không phản hồi rồi tải lại trước lần lưu gộp (#87). Khi đó nháp vẫn còn, vì nháp đã nằm ở tiến trình storage của Chromium. Lúc mở, `load()` áp nháp vào ghi chú, ghi vào khoá chính rồi bỏ nháp. Nếu ghi chú của nháp không còn (đã xoá, dữ liệu đã đặt lại), app bỏ qua nháp.

## Khi chưa lưu được xuống đĩa (#405)

`src/data/unsaved.ts` giữ một trạng thái chung cho ghi chú, mẩu ghi âm và file ghi âm cuối. Màn ghi âm, ghi chú, cửa sổ nổi, thông báo và hộp hỏi lúc thoát đều đọc trạng thái này.

1. `checkSpace()` đọc dung lượng trống khi bắt đầu ghi, rồi mỗi 15 giây. Dưới 500 MB thì app cảnh báo.
2. Lần ghi nào hỏng thì app hiện cảnh báo "chưa lưu được". Cảnh báo ở lại tới khi lưu xong.
3. Nếu file cuối không lưu được, `holdFile()` giữ file trong bộ nhớ. App cũng mở hộp Lưu để người dùng cất file ở ổ khác.
4. App thử lưu lại mỗi 10 giây (`RETRY_MS`). `saveHeld()` chỉ ghi file khi ổ đĩa đủ chỗ cho file và 20 MB cho ghi chú.
5. Khi lưu được, app gắn file vào ghi chú rồi chép lời như bình thường.

- **Ghi lại cùng ghi chú**: `hasRecording()` tính cả file còn trong bộ nhớ. Thẻ hỏi ghi và Luôn ghi coi cuộc họp đó là đã ghi. Các đường ghi khác hỏi Ghi đè trước.
- **Chặn ở nơi lưu**: `saveHeld()` không gắn file vào ghi chú đang ghi hay đang lưu bản mới. `holdStopped()` không thay file đang giữ. Cả hai chuyển bản cũ sang ghi chú riêng.
- **Dòng báo trong ghi chú**: `#note-unsaved` nằm trên `.editor-grid`, nên cửa sổ hẹp thấy dòng này ở mọi tab.
- **Tự dừng**: nếu app tự dừng ghi và chưa lưu được, cửa sổ nổi nói cả hai (`why` trong nội dung `after`).
- **Cập nhật**: nút Khởi động lại để cập nhật không chạy khi còn thứ chưa lưu.
- **Renderer crash**: phần chỉ có trong bộ nhớ bị mất. Hộp khôi phục đọc các mẩu còn trên đĩa.

## Khôi phục bản ghi dở (#303)

Spec ghi thông tin bản ghi dở vào khoá localStorage `tawny-pending-rec`. App không còn ghi khoá này. Chromium ghi `localStorage` xuống đĩa trễ, nên khi cả app bị tắt đột ngột, khoá thiếu hoặc cũ.

- **Lưu**: mỗi 5 giây, `guardsOn()` ghi một mẩu `pending-<số>` và `pending-meta` vào IndexedDB `tawny-audio`. Hai khoá nằm trong một transaction. `pending-meta` gồm ghi chú, tên, định dạng, kênh và số giây tới hết mỗi mẩu.
- **Nhiều bản ghi (#405)**: mỗi bản ghi chưa lưu xong giữ một chỗ riêng (`slotPrefix`). Tên khoá là `pending-`, `pending1-`, `pending2-`. Bản ghi sau chỉ ghi và xoá mẩu ở chỗ của nó. Hộp khôi phục hỏi lần lượt từng bản.
- **Mở lại**: `checkRecovery()` đếm mẩu trong IndexedDB. Nếu các mẩu đã nằm trong file ghi âm của một ghi chú, app xoá chúng và không hỏi.
- **Ghi chú đã có file khác**: file tạo sau lần lưu mẩu cuối (`meta.at`) thì ở nguyên, bản khôi phục sang ghi chú riêng. File có từ trước lần ghi bị thay, vì người dùng đã đồng ý ghi đè.
- **Dữ liệu của 0.3.4**: không có `pending-meta`. App lấy tên và ghi chú từ `tawny-pending-rec` nếu còn. Thời lượng tính 5 giây cho mỗi mẩu.
- **Thiếu mẩu giữa**: app ghép tới trước chỗ thiếu và báo trong hộp khôi phục.
- **Lưu file hỏng**: app giữ các mẩu và hỏi lại lần sau.
- **Sau khi khôi phục**: app chép lời ngay nếu có model. Nếu chưa có, ghi chú vào hàng chờ chép lời (#358).

## Test tự động

`tests/e2e/electron/whisper.spec.ts` chạy app với whisper-server giả và Ollama giả. Server giả (`fake-whisper-server.mjs`) nhận cùng tham số và trả JSON như `/inference`. Spec kiểm các điểm sau:

- Ghi rồi dừng thì thấy "Đang tạo lời thoại" rồi "Đang tóm tắt" (GA-26).
- Server tự khởi động lại khi dừng bất thường.
- Thoát app thì không còn tiến trình nào.

Các test Electron khác chạy với `TAWNY_WHISPER_BIN=off`.

`diarize-native.spec.ts` chạy tách người nói thật trong Electron. App chạy binary và model ở `resources/diarize` trên WAV do `say` đọc bằng hai giọng, qua IPC `tawny:diarize`. Sau đó spec kiểm khúc người nói và `diarize.log`. Nếu chưa chạy `npm run diarize:fetch`, spec tự bỏ qua.

`system-audio.spec.ts`, `calendar.spec.ts`, `reminders.spec.ts`, `meeting-detect.spec.ts` và `speakers.spec.ts` trong `tests/e2e/electron/` chạy app với `TAWNY_HELPER` trỏ tới `fake-helper.mjs`. Helper giả nhận cùng lệnh con. `FAKE_HELPER_MODE` giả các tình huống sau: lỗi quyền, helper dừng bất thường, kênh máy im lặng, lịch bị chặn, Zoom bật micro.

`menubar-popup.spec.ts` dùng cùng helper giả (`FAKE_HELPER_MODE=mic-users`). Danh sách app giữ micro đọc từ `FAKE_MIC_FILE`. Spec kiểm các điểm sau:

- Khi đóng cửa sổ chính, renderer vẫn chạy và `activate` hiện lại cửa sổ đó.
- Khi cửa sổ ẩn mà Zoom bật micro, thẻ nổi hiện và không lấy focus.
- Khi Zoom nhả micro, cửa sổ nổi hỏi sau 3 giây và menubar vẫn báo đang ghi. Nếu Zoom bật lại trong 1 giây, app không hỏi.

`companion.spec.ts` kiểm lời thoại trong cửa sổ nổi, ba cỡ, kéo và nhớ góc, và khung nút ở mọi trạng thái.

`meeting-detect.spec.ts` kiểm thẻ hỏi ghi, câu hỏi kết thúc, lựa chọn theo app và thông báo macOS. Lịch giả đọc từ `FAKE_EVENTS_FILE`. Đặt `SHOTS_DIR` để lưu ảnh sáng và tối.

Playwright không chụp hay bấm được icon menubar. Vì vậy spec chỉ kiểm tin `tawny:rec-state`. Menu được kiểm bằng `tests/unit/tray-model.test.ts`.

## Kho ghi chú dạng file (#160)

- **Cách lưu**: bản desktop giữ mỗi ghi chú thành hai file trong `userData/notes/`. File `<id>.json` chứa ghi chú không có lời thoại. File `<id>.t.json` chứa lời thoại. `index.json` giữ thứ tự. `localStorage` `tawny-v1` chỉ còn cài đặt, mẫu, thư mục, kèm `notesStore: 'files'`. Spec viết cho Chrome giữ cả kho trong `tawny-v1`. Bản web vẫn giữ như vậy.
- **Cài đặt › Dữ liệu (#194)**: khi ghi chú nằm trong file, hàng Bộ nhớ ghi chú không có đồng hồ 5,2 triệu ký tự. Hàng này nói mỗi ghi chú là một file, không có hạn mức chung, và hiện số ghi chú. Bản web và bản desktop chưa chuyển dữ liệu vẫn có đồng hồ.
- **Lý do**: `localStorage` của trang chỉ chứa khoảng 5,2 triệu ký tự (50–60 giờ lời thoại). App không dùng IndexedDB vì hai lý do. Thứ nhất, LevelDB của IndexedDB giữ bản ghi đã xoá trong file `.ldb` tới lần compaction (đo trên Electron 44). Điều này vi phạm bảo đảm của #136. Thứ hai, `clearStorageData` xoá luôn file ghi âm.
- **Ghi**: mỗi lần lưu chỉ gửi ghi chú đã đổi (`src/data/notes-store.ts`). Tiến trình chính ghi journal, ghi từng file (tmp + fsync + rename), ghi index, rồi xoá journal. Lần lưu cuối lúc đóng trang ghi đồng bộ (`sendSync`).
- **Thùng rác (#316)**: ghi chú đã xoá nằm trong `userData/notes/trash/`, cùng dạng hai file và có thêm `deletedAt`. `index.json` không ghi các file này. Bản Tawny cũ không đọc và không xoá thư mục này.

  - Chuyển vào thùng rác và khôi phục đi trong một lô journal. App tắt giữa chừng thì ghi chú chỉ ở một nơi.
  - Mọi chỗ xoá ghi chú đi qua `src/events/trash.ts`. Danh sách nằm ở `src/data/trash.ts`, tách khỏi `state.notes`.
  - App xoá hẳn ghi chú quá 30 ngày lúc mở app và mỗi giờ. App tính theo `deletedAt`, nên đồng hồ lùi lại không làm ghi chú bị xoá sớm.
  - File ghi âm và ảnh vẫn nằm trong IndexedDB tới khi ghi chú bị xoá hẳn. **Tự xoá file ghi âm** áp dụng cho cả thùng rác.
  - Bản Tawny cũ có thể xoá ảnh của ghi chú trong thùng rác. Bản đó chỉ đếm ảnh của ghi chú trong danh sách chính.

- **Chuyển dữ liệu**: lần mở đầu tiên sau khi cập nhật, app chuyển ghi chú từ `tawny-v1` sang file. App ghi vào thư mục tạm và đếm lại, rồi mới đổi tên. Bản cũ giữ ở `tawny-v1-premigrate` và `notes-premigrate.json`. App giữ bản cũ tới lần mở thành công sau, hoặc tới khi xoá một ghi chú.
- **Bản chính**: dữ liệu trên đĩa là bản chính. Khi đã có `notes/index.json`, app luôn đọc từ file đó. `tawny-v1` dạng cũ (bản Tawny cũ ghi lại) được chép sang khoá `tawny-v1-legacy-<thời điểm>`. Trong hai trường hợp sau, app không lưu gì cho tới khi người dùng chọn Xoá toàn bộ dữ liệu:

  - Có `tawny-v1` rút gọn mà không có kho trên đĩa.
  - Kho trên đĩa đọc lỗi.
