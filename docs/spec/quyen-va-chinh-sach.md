# Quyền và chính sách — Cú Nốt chạy trên máy

Ngày: 05/10/2026 · Phạm vi: app cá nhân, không có server · Sau này đóng gói desktop (Tauri hoặc Electron)

> Tài liệu tham khảo cho thiết kế, không phải tư vấn pháp lý. Nếu dùng cho công việc của tổ chức, nên hỏi luật sư.

---

## 1. Dữ liệu nằm ở đâu, khi nào rời khỏi máy

| Dữ liệu | Lưu ở đâu | Rời khỏi máy khi nào |
|---|---|---|
| File ghi âm | IndexedDB của trình duyệt (sau này là thư mục của app) | Không bao giờ, trừ khi người dùng tự tải về hoặc chia sẻ |
| Ghi chú, lời thoại, cài đặt | localStorage | Không bao giờ |
| Âm thanh dùng để nhận dạng giọng nói | — | **Chỉ khi** máy chưa có gói nhận dạng và người dùng cho phép nhận dạng qua Google |
| Lời thoại gửi tới model AI | — | Chỉ khi tắt **Chỉ trên máy** và chọn model trên mạng. Bản demo chưa gửi gì |
| API key | localStorage | Không. Sau này nên chuyển sang Keychain hoặc Credential Manager |

**Mặc định trong app:** bật **Chỉ trên máy**. Nhận dạng qua Google để ở chế độ **Hỏi mỗi lần**.

---

## 2. Quyền trình duyệt (giai đoạn prototype)

| Quyền | App dùng để | Cách xin | Lưu ý |
|---|---|---|---|
| Micro (`getUserMedia`) | Ghi âm | Trình duyệt hỏi. App giải thích trước khi trình duyệt hỏi | Chỉ chạy trên `file://`, `localhost` hoặc `https`. Mở bằng `file://` thì Chrome có thể hỏi lại mỗi lần mở |
| Chia sẻ tab và âm thanh (`getDisplayMedia`) | Thu tiếng Meet hoặc Zoom bản web | Hỏi mỗi lần ghi, không nhớ được | Chỉ Chrome và Edge có chia sẻ âm thanh tab. Người dùng phải bật "Chia sẻ âm thanh" |
| Nhận dạng giọng nói (`SpeechRecognition`) | Lời thoại trực tiếp | Dùng chung quyền micro | **Mặc định Chrome gửi âm thanh lên Google.** Nếu đặt `processLocally = true` thì nhận dạng chạy trên máy, nhưng phải tải gói ngôn ngữ trước (`SpeechRecognition.install`) |
| Giữ màn hình sáng (Wake Lock) | Không tắt màn hình khi họp lâu | Không cần hỏi | Tự mất khi chuyển tab. App tự bật lại khi người dùng quay lại tab |
| Giữ dữ liệu lâu dài (`storage.persist`) | Trình duyệt không tự xoá file khi máy đầy bộ nhớ | Xin một lần sau lần lưu file đầu tiên | Chrome tự quyết định đồng ý hay không, thường dựa vào mức độ dùng trang |

**Khi mở bằng `file://`**

- Bộ nhớ của trang có thể dùng chung với mọi file HTML khác mở từ máy.
- Quyền micro không được nhớ ổn định.

Hai điểm này chỉ ảnh hưởng ở giai đoạn thử nghiệm. Khi đóng gói desktop thì hết.

---

## 3. Quyền khi đóng gói desktop

### macOS

| Mục | Bắt buộc khi | Ghi chú |
|---|---|---|
| `NSMicrophoneUsageDescription` trong Info.plist | Luôn luôn | Thiếu mục này thì macOS không hỏi quyền, app không ghi âm được. Gợi ý nội dung: "Cú Nốt dùng micro để ghi âm cuộc họp của bạn. File chỉ lưu trên máy này." |
| Entitlement `com.apple.security.device.audio-input` | Bật Hardened Runtime (cần để notarize) | |
| `com.apple.security.app-sandbox` và `network.client` | Phát hành qua App Store | `network.client` cần cả khi gọi Ollama ở `localhost` |
| `files.user-selected.read-write` | App Store, để tải file lên và xuất file | |
| Thu âm thanh hệ thống | Muốn ghi tiếng Zoom hoặc Teams bản desktop | Từ macOS 14.2 có Core Audio tap, cần `NSAudioCaptureUsageDescription`. Cách khác là ScreenCaptureKit, cần quyền **Ghi màn hình** |
| Ký số và notarize | Phát hành | Nếu không ký, mỗi bản build mới có thể bị hỏi lại quyền |

### Windows

- Người dùng phải bật **Cài đặt › Quyền riêng tư › Micro › Cho phép ứng dụng desktop truy cập micro**. Nếu micro bị chặn, app nên hướng dẫn đúng đường dẫn này.
- Có thể thu âm thanh hệ thống bằng loopback. Không cần xin thêm quyền, nhưng nên báo rõ cho người dùng.

### Electron

- Kiểm tra và xin quyền micro: `systemPreferences.getMediaAccessStatus('microphone')` và `askForMediaAccess('microphone')` (macOS).
- `session.setPermissionRequestHandler`: chỉ cho phép `media` và từ chối mọi quyền khác.
- Thu âm thanh hệ thống: `setDisplayMediaRequestHandler` với `audio: 'loopback'`.
- **Nhận dạng giọng nói của trình duyệt không chạy trong Electron.** Cần dùng whisper.cpp chạy trên máy.

### Tauri

- Webview khác nhau theo hệ điều hành: WKWebView trên macOS, WebView2 trên Windows, WebKitGTK trên Linux. Hỗ trợ ghi âm và nhận dạng giọng nói vì thế cũng khác nhau.
- Khai báo quyền micro trong Info.plist như phần macOS ở trên.
- CSP: cho phép `connect-src 'self' http://localhost:* http://127.0.0.1:*` (giống bản Electron, `electron/main.ts`) để gọi Ollama, LM Studio và whisper.cpp trên máy. API trên mạng gọi từ tiến trình chính, không qua CSP của renderer.
- Chỉ bật các capability plugin thật sự dùng (`fs`, `dialog`), và giới hạn thư mục được đọc ghi.

**Đề xuất cho bản desktop:**

- Chuyển lời thoại sang whisper.cpp chạy trên máy.
- Giữ nguyên công tắc **Chỉ trên máy**.

---

## 4. Quy định pháp lý cần lưu ý

- **Luật Bảo vệ dữ liệu cá nhân, số 91/2025/QH15**, có hiệu lực từ 1/1/2026. Luật xác lập quyền được biết, quyền đồng ý, quyền truy cập, chỉnh sửa và yêu cầu xoá dữ liệu.
- Giọng nói và lời nói của người khác trong cuộc họp có thể gắn với một người cụ thể, nên cần coi là dữ liệu cá nhân.
- App đã hỗ trợ:
  - Nhắc báo người dự họp, phải tích "đã báo" mới bắt đầu ghi được.
  - Câu thông báo mẫu để sao chép vào khung chat.
  - Xoá file ghi âm nhưng giữ lời thoại.
  - Tự xoá file sau 7, 30 hoặc 90 ngày.
  - Xuất toàn bộ dữ liệu.
- Nếu bật nhận dạng qua Google hoặc dùng model trên mạng, dữ liệu sẽ được xử lý ở nước ngoài. Với tổ chức, việc này có thể kéo theo nghĩa vụ chuyển dữ liệu ra nước ngoài. Với dùng cá nhân, nên giữ **Chỉ trên máy**.

---

## 5. Bản nháp chính sách quyền riêng tư

> **Cú Nốt và dữ liệu của bạn**
>
> - Cú Nốt chạy trên máy của bạn và không có máy chủ riêng.
> - File ghi âm, lời thoại và ghi chú chỉ lưu trên máy này.
> - Cú Nốt chỉ dùng micro khi bạn bấm Ghi âm. Khi đang ghi luôn có chấm đỏ và đồng hồ.
> - Khi máy chưa nhận dạng được giọng nói, Cú Nốt sẽ hỏi trước khi gửi âm thanh lên Google để chuyển thành chữ. Bạn có thể từ chối và dùng ghi chú tay.
> - Model AI trên mạng chỉ được dùng khi bạn tắt "Chỉ trên máy" và tự nhập API key. Lúc đó, lời thoại và ghi chú được gửi tới nhà cung cấp bạn chọn.
> - Hãy báo cho người dự họp trước khi ghi âm.
> - Bạn có thể xoá từng file, xoá tất cả, hoặc đặt lịch tự xoá trong Cài đặt › Quyền riêng tư.

---

## 6. Việc cần làm trước khi phát hành

| # | Việc |
|---|---|
| 1 | Thay nhận dạng của trình duyệt bằng whisper.cpp trong bản desktop |
| 2 | Chuyển API key sang Keychain hoặc Credential Manager |
| 3 | Khai báo Info.plist, entitlement, ký số và notarize cho macOS |
| 4 | Hướng dẫn mở quyền micro trên Windows ngay trong app |
| 5 | Đưa chính sách ở mục 5 vào màn Cài đặt › Quyền riêng tư |

---

## Nguồn

- [MDN — SpeechRecognition.processLocally](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/processLocally)
- [MDN — SpeechRecognition.available()](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/available_static)
- [Chromium — Intent to Ship: On-device Web Speech API](https://groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM/m/TQpe9shjCgAJ)
- [LuatVietnam — Luật Bảo vệ dữ liệu cá nhân 2025 có hiệu lực khi nào](https://luatvietnam.vn/dan-su/luat-bao-ve-du-lieu-ca-nhan-2025-co-hieu-luc-khi-nao-568-103652-article.html)
- [PwC Việt Nam — Luật Bảo vệ dữ liệu cá nhân mới](https://www.pwc.com/vn/vn/publications/legal-news-brief/250811-personal-data-protection-law.html)
