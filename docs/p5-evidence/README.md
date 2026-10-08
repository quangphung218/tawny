# Ảnh trước/sau P5: màn Model AI

Ảnh chụp màn Model AI (`#/ai`) ở độ rộng 1280px, chế độ sáng. Mỗi ảnh chỉ gồm khối liên quan, khung đỏ khoanh đúng chỗ cần nhìn. Thư mục `before/` là hiện trạng trước khi sửa P5 (bản web), `after/` là sau khi sửa.

Ảnh sau của Google (cảnh 1, 2, 5) chụp bản desktop, vì bản web không kết nối nhà cung cấp trên mạng (xem [docs/desktop.md](../desktop.md#model-ai-trên-mạng-openai-anthropic-google-deepgram)). API Gemini là bản giả trong test, trả 6 model; không gọi mạng thật, không dùng key thật. Ảnh trước của cả ba cảnh Google là cùng một ảnh: bản cũ không gọi API nào nên key nào cũng "kết nối" được.

| Cảnh | Trước (`before/`) | Sau (`after/`) | Đã sửa gì |
| --- | --- | --- | --- |
| 1. Tóm tắt chọn Google, dán key đúng, bấm Kết nối | [`1-google-mo-phong.png`](before/1-google-mo-phong.png) | [`1-google-da-ket-noi.png`](after/1-google-da-ket-noi.png) | Bỏ badge "Mô phỏng" và toast "kết nối là mô phỏng" → kết nối thật từ tiến trình chính: badge "Đã kết nối · 6 model", danh sách 6 model lấy từ API, ô Model chưa chọn sẵn model nào, ô key trống và ghi "Đã lưu key ••••0000". |
| 2. Google chưa kết nối | [`1-google-mo-phong.png`](before/1-google-mo-phong.png) | [`2-google-chua-ket-noi.png`](after/2-google-chua-ket-noi.png) | Bỏ model điền sẵn `gemini-2.5-pro` → ô Model khoá, ghi lý do "Bấm Kết nối để lấy danh sách model"; badge "Chưa kết nối". |
| 3. Tóm tắt với Ollama, chưa kết nối | [`2-ollama-model-mac-dinh.png`](before/2-ollama-model-mac-dinh.png) | [`3-ollama-chua-ket-noi.png`](after/3-ollama-chua-ket-noi.png) | Bỏ model mặc định `qwen2.5:7b` → ô Model trống và khoá, ghi "Bấm Kết nối để lấy danh sách model"; badge "Chưa thử" thành "Chưa kết nối". |
| 4. Chuyển giọng nói chọn whisper.cpp | [`3-whisper-cong-8080.png`](before/3-whisper-cong-8080.png) | [`4-whisper-cong-17821.png`](after/4-whisper-cong-17821.png) | Cổng 8080 → `http://127.0.0.1:17821` trong ô Địa chỉ máy chủ và lệnh hướng dẫn `--host 127.0.0.1 --port 17821`: chỉ nghe trên máy, cổng ít trùng. |
| 5. Google với key sai | [`1-google-mo-phong.png`](before/1-google-mo-phong.png) | [`5-google-key-sai.png`](after/5-google-key-sai.png) | Trước: key nào cũng báo "đã lưu key". Sau: API trả lỗi key → badge "Lỗi", thông báo "Key không hợp lệ hoặc đã bị thu hồi." dưới ô key và trong toast, key sai không được lưu, ô Model vẫn khoá. |

## Chụp lại

```sh
npx playwright test tests/e2e/evidence/p5-model-ai.spec.ts                 # ảnh trước, vào before/
P5_SHOT=after npx playwright test tests/e2e/evidence/p5-model-ai.spec.ts   # ảnh sau, vào after/
```

Spec `tests/e2e/evidence/p5-model-ai.spec.ts`:

- Cảnh bản web qua onboarding với dữ liệu trống rồi mở `#/ai`. Mọi request ra ngoài bản preview bị chặn bằng `page.route`.
- Cảnh Google ở ảnh sau mở bản desktop (`tests/e2e/electron/launch.ts`, Keychain giả của Chromium) và thay `net.fetch` của tiến trình chính bằng API Gemini giả: key `test-key-0000` trả danh sách model, key khác trả 400 `API_KEY_INVALID` như Gemini thật.
- Với `P5_SHOT=before` (mặc định), spec kiểm đúng các chỗ sai ở ảnh trước, nên chỉ xanh trên mã trước P5. Với `P5_SHOT=after`, spec kiểm đúng hành vi mới ở bảng trên.
