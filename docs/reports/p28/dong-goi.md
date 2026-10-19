# P28 · Phát hiện về đóng gói, ký app, quyền macOS

Review cách Cú Nốt 0.1 được đóng gói (`npm run dist:mac`), ký và xin quyền trên macOS. Nguồn đọc: `electron-builder.yml`, `build/entitlements.mac.plist`, `electron/`, `native/cunot-helper`, `scripts/` (whisper-bundle, build-native, fetch-diarize, check-packaged-launch), `package.json`. Kết luận về nền tảng dẫn nguồn chính thức ở mục [Nguồn](#nguồn).

Mức: P0 khi app không mở hoặc không ghi được trên máy anh (notarize chỉ P0 nếu phát rộng), P1 hỏng có đường vòng, P2 trau chuốt.

## Bảng phát hiện

| Mã | Mức | Mô tả | Nguồn |
|---|---|---|---|
| K1 | P1 | Model VAD không vào `.app`. `extraResources` của whisper chỉ lọc `bin/**/*` và `models/*.bin`, còn `whisper-bundle.mjs` đặt model VAD ở `vad/`. Hệ quả: `dist:mac` dừng ở bước `whisper-bundle.mjs --check-app` (thiếu model VAD, mã thoát 1) sau khi DMG đã sinh, nên `check-packaged-launch.mjs` không chạy. Ai dùng DMG đó thì whisper chạy không có `--vad` và không báo gì, dễ sinh lời thoại bịa ở đoạn im lặng. Commit thêm VAD (`c85b492`, 12/10) không sửa `electron-builder.yml`, và unit test không đọc file này. | `electron-builder.yml:17-22`, `scripts/whisper-bundle.mjs:99,182`, `electron/whisper.ts:37-39` |
| K2 | P1 | Quyền đã cấp (Micro, Âm thanh hệ thống, Lịch, Ghi màn hình) không theo sang bản build mới. Với chữ ký ad-hoc (`identity: '-'`), designated requirement chỉ dựa trên cdhash, mà cdhash đổi sau mỗi lần build. TCC vì thế coi bản mới là app khác: công tắc trong Cài đặt hệ thống vẫn bật nhưng app bị chặn, hoặc macOS hỏi lại. Hướng dẫn đã có đường vòng (tắt rồi bật lại công tắc). | `electron-builder.yml:44`; [A1], [A2], [A3] |
| K3 | P2 (P0 nếu phát rộng) | App chưa notarize (`notarize: false`, ký ad-hoc). Khi tải từ mạng về, file có cờ quarantine và Gatekeeper chặn. Người dùng phải vào Cài đặt hệ thống › Quyền riêng tư và bảo mật, bấm **Vẫn mở**. electron-builder ghi rõ chữ ký ad-hoc không dùng để phát hành. | `electron-builder.yml:44-49`; [A4], [A5], [E1] |
| K4 | P2 | `version` là `0.0.0`. DMG luôn tên `Cu-Not-0.0.0-arm64.dmg`, bản sau ghi đè bản trước. Info.plist cũng ghi phiên bản 0.0.0, và app không hiện phiên bản ở đâu (không có `app.getVersion()` trong `electron/`, `src/`), nên anh và người quen không biết mình đang chạy bản nào. | `package.json:4`, `electron-builder.yml:58` |
| K5 | P2 | Không có cơ chế cập nhật: không có `publish`, `electron-updater` hay target `zip`. Cập nhật là tải DMG mới và kéo đè. Tự cập nhật trên macOS cần app đã ký thật và target `zip`, nên chưa làm được khi còn ký ad-hoc. | `electron-builder.yml:36-39`, `package.json`; [E2] |
| K6 | P2 | Yêu cầu hệ thống chưa ghi đủ. Electron 44 cần macOS 13 trở lên, DMG chỉ có arm64. Hướng dẫn và README ghi "chip Apple" và "14.2 cho âm thanh của máy", nhưng không ghi macOS 13. Máy macOS 13 đến 14.1 vẫn xử lý đúng: helper trả `unsupported`, app thử `getDisplayMedia` (cần quyền Ghi màn hình), không được thì chỉ ghi micro và báo. | `README.md:24`, `docs/huong-dan-su-dung.md:27,68`, `scripts/build-native.mjs:22-25`, `electron/system-audio.ts`; [E3], [E4], [A9] |
| K7 | P2 | Cổng kiểm chữ ký chưa đều. `--check-app` kiểm chữ ký helper và sherpa-onnx, nhưng với `whisper-server` chỉ kiểm có file, model và thư viện, không kiểm chữ ký hay cờ hardened runtime. Khi chuyển sang notarize, mọi Mach-O trong `.app` phải có hardened runtime và secure timestamp, thiếu một file là bị từ chối. | `scripts/whisper-bundle.mjs:189-197`, `scripts/fetch-diarize.mjs:99-121`, `scripts/build-native.mjs`; [A6] |

Đã soát và không thấy lỗi:

- Khoá `Info.plist` đủ cho các quyền app dùng: `NSMicrophoneUsageDescription`, `NSAudioCaptureUsageDescription` (Electron 39 trở lên bắt buộc khoá này để thu âm thanh hệ thống trên macOS 14.2+; thiếu thì luồng câm không báo lỗi), `NSCalendarsFullAccessUsageDescription`, `NSCalendarsUsageDescription` ([E1], [E3], [A7]).
- Entitlement: có `device.audio-input` (bắt buộc với hardened runtime để dùng micro) và `personal-information.calendars`. `disable-library-validation` là bắt buộc khi ký ad-hoc với entitlements tự khai ([A8], [E1]).
- Quyền micro: `askForMediaAccess` chỉ hỏi khi trạng thái là `not-determined`; bị từ chối thì người dùng phải đổi trong Cài đặt hệ thống rồi mở lại app, đúng như hướng dẫn ([E5]).
- Vị trí tài nguyên: `whisper-server` và model ở `Contents/Resources/whisper`, `cunot-helper` ở `Contents/Resources/native`, sherpa-onnx ở `Contents/Resources/diarize`. Code app đọc đúng các đường dẫn đó qua `process.resourcesPath`.
- `productName: CuNot` và `appId: app.cunot.desktop` giữ nguyên (tên có dấu làm app chết lúc mở, xem `docs/audit-real-pipeline-packaging.md`).

## Phương án sửa

| Mã | Phương án | Công sức | Rủi ro | Anh cần làm |
|---|---|---|---|---|
| K1 | Thêm `vad/*.bin` vào `filter` của whisper trong `electron-builder.yml`, và thêm unit test so filter với các thư mục mà `whisper-bundle.mjs` tạo ra. | 30 phút | Thấp | Chạy `npm run dist:mac` trên máy anh để xác nhận cổng xanh |
| K2 | **A (khuyên dùng khi có tài khoản):** ký bằng chứng chỉ Developer ID. Designated requirement khi đó dựa trên Team ID và bundle id, nên quyền theo sang bản mới. **B (cho 0.1 dùng trên máy anh):** giữ ad-hoc. Thêm vào mục Xử lý sự cố lệnh `tccutil reset Microphone app.cunot.desktop` (và `AudioCapture`, `Calendar`, `ScreenCapture`) để dùng sau mỗi lần cài bản mới. | A: nửa ngày, cùng K3. B: 30 phút | A: cần chạy lại toàn bộ chuỗi ký. B: mỗi lần cập nhật phải cấp lại quyền | A: tham gia Apple Developer Program (99 USD/năm), tạo chứng chỉ Developer ID Application |
| K3 | **A:** đặt `mac.identity` là Developer ID và bật `notarize: true`. Thông tin Apple truyền qua biến môi trường lúc build (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, hoặc `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`), không ghi vào repo. Sau đó thử bỏ `disable-library-validation`. **B:** giữ ad-hoc, chỉ dùng trên máy build; gửi người quen thì kèm hướng dẫn **Vẫn mở**. | A: nửa ngày đến 1 ngày, chưa kể thời gian Apple duyệt tài khoản. B: 30 phút | A: Apple từ chối nếu còn binary thiếu hardened runtime (xem K7). B: macOS mới có thể đổi cách cho phép mở | A: như K2, và tạo App Store Connect API key hoặc mật khẩu dành riêng cho ứng dụng |
| K4 | Đặt `version` thành `0.1.0` khi phát hành. Hiện phiên bản ở Cài đặt › Nâng cao qua `app.getVersion()`. | 1 giờ | Thấp | Chọn số phiên bản |
| K5 | 0.1: giữ cập nhật thủ công, ghi cách cập nhật trong hướng dẫn. Sau khi có Developer ID: thêm target `zip`, `publish` và `electron-updater`. | 0.1: 15 phút. Sau: 1 đến 2 ngày | Tự cập nhật cần nơi chứa bản phát hành và manifest có ký | Chọn nơi phát hành (GitHub Releases hay máy chủ riêng) |
| K6 | Ghi "macOS 13 trở lên, chip Apple" ở README và mục Cài app của hướng dẫn. | 15 phút | Không | Không |
| K7 | Thêm `codesign --verify --strict` và kiểm cờ `runtime` (`codesign -dv`) cho mọi Mach-O trong `Contents/Resources` vào `--check-app`. | 2 giờ | Thấp | Không |

## Checklist anh tự chạy trên máy thật

Sandbox của phiên review không build được `.app`, không chạy được TCC hay Gatekeeper. Các bước dưới xác nhận K1, K2, K3, K7.

1. `npm run dist:mac`. Kỳ vọng hiện tại: dừng ở `whisper-bundle.mjs --check-app` với dòng "thiếu model VAD" (K1).
2. `ls release/mac-arm64/CuNot.app/Contents/Resources/whisper`. Kỳ vọng hiện tại: có `bin`, `models`, không có `vad` (K1).
3. `codesign -dv --verbose=2 release/mac-arm64/CuNot.app/Contents/Resources/whisper/bin/whisper-server`, lặp lại với `native/cunot-helper` và `diarize/bin/sherpa-onnx-offline-speaker-diarization`. Ghi lại dòng `flags` có `runtime` hay không (K7).
4. `codesign -d -r- release/mac-arm64/CuNot.app`. Kỳ vọng: requirement dạng `cdhash H"…"` (K2).
5. Cài app, cấp quyền Micro, ghi thử. Build lại, cài đè, ghi thử lần nữa. Ghi lại: macOS hỏi lại, im lặng chặn, hay vẫn ghi được (K2).
6. Gửi DMG sang máy Mac khác qua AirDrop hoặc tải từ mạng, mở. Ghi lại thông báo của macOS và việc bấm **Vẫn mở** trong Quyền riêng tư và bảo mật có mở được app không (K3).

## Nguồn

- [A1] Apple Developer Forums (Apple DTS), How to handle TCC permissions: https://developer.apple.com/forums/thread/730043
- [A2] Apple Developer Forums (Apple DTS), sign to run locally does not work: https://developer.apple.com/forums/thread/723669
- [A3] Apple, Resetting access to protected resources in macOS: https://developer.apple.com/documentation/xcode/resetting-access-to-protected-resources-in-macos
- [A4] Apple Support, Safely open apps on your Mac: https://support.apple.com/en-us/102445
- [A5] Apple, Notarizing macOS software before distribution: https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution
- [A6] Apple, All About Notarization (WWDC19): https://developer.apple.com/videos/play/wwdc2019/703/
- [A7] Apple, NSAudioCaptureUsageDescription: https://developer.apple.com/documentation/bundleresources/information-property-list/nsaudiocaptureusagedescription
- [A8] Apple, Audio Input Entitlement: https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.device.audio-input
- [A9] Apple Support, Control access to screen and system audio recording on Mac: https://support.apple.com/guide/mac-help/control-access-screen-system-audio-recording-mchld6aa7d23/mac
- [E1] electron-builder, Code Signing for macOS: https://www.electron.build/docs/features/code-signing/code-signing-mac/ và macOS Notarization: https://www.electron.build/docs/features/code-signing/notarization/
- [E2] electron-builder, Auto Update: https://www.electron.build/docs/features/auto-update/
- [E3] Electron, Breaking Changes (39: `NSAudioCaptureUsageDescription`; 44: bỏ macOS 12): https://www.electronjs.org/docs/latest/breaking-changes
- [E4] Electron 44: https://www.electronjs.org/blog/electron-44-0
- [E5] Electron, systemPreferences: https://www.electronjs.org/docs/latest/api/system-preferences
