# Ảnh trước/sau P5: màn Model AI (bản web)

Ảnh chụp màn Model AI (`#/ai`) của bản web ở độ rộng 1280px, chế độ sáng. Mỗi ảnh chỉ gồm khối liên quan, khung đỏ khoanh đúng chỗ sai. Thư mục `before/` là hiện trạng trước khi sửa P5, `after/` là sau khi sửa.

| Cảnh | Trước (`before/`) | Chỗ sai trong ảnh trước | Sau (`after/`) |
| --- | --- | --- | --- |
| 1. Tóm tắt chọn Google (tắt Chỉ trên máy), dán key giả `test-key`, bấm Thử kết nối | [`1-google-mo-phong.png`](before/1-google-mo-phong.png) | **badge Mô phỏng** ở góc khối và **toast "Google: đã lưu key, kết nối là mô phỏng."**: không gọi API nào, chỉ kiểm tra có key. Khối còn ghi "Bản này chưa gọi thật Google" và ô model điền sẵn `gemini-2.5-pro` dù chưa kết nối. | |
| 2. Tóm tắt với Ollama, chưa bấm Thử kết nối (badge "Chưa thử") | [`2-ollama-model-mac-dinh.png`](before/2-ollama-model-mac-dinh.png) | **model mặc định qwen2.5:7b** đã nằm sẵn trong ô Model khi chưa kết nối, chưa biết máy có model nào. | |
| 3. Chuyển giọng nói chọn whisper.cpp | [`3-whisper-cong-8080.png`](before/3-whisper-cong-8080.png) | **cổng 8080** trong ô Địa chỉ máy chủ (`http://localhost:8080`) và trong lệnh hướng dẫn `--port 8080`: cổng dễ trùng với app khác. | |

## Chụp lại

```sh
npx playwright test tests/e2e/evidence/p5-model-ai.spec.ts                 # ảnh trước, vào before/
P5_SHOT=after npx playwright test tests/e2e/evidence/p5-model-ai.spec.ts   # ảnh sau, vào after/
```

Spec `tests/e2e/evidence/p5-model-ai.spec.ts` qua onboarding với dữ liệu trống rồi mở `#/ai`. Mọi request ra ngoài bản preview bị chặn bằng `page.route`, nên không gọi mạng thật và không dùng key thật. Với `P5_SHOT=before` (mặc định), spec còn kiểm đúng các chỗ sai ở bảng trên, nên sẽ đỏ khi chạy trên mã đã sửa.
