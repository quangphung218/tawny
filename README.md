# hootnote

## Chạy dev với whisper.cpp

Cú Nốt tạo lời thoại bằng `whisper-server` của whisper.cpp. Lúc dev trên Mac, whisper.cpp chạy thẳng trên máy để dùng được micro và GPU (Metal), không qua Docker.

1. Chuẩn bị whisper.cpp và model (lần đầu tải model khoảng 190 MB, có thể build whisper.cpp vài phút):

   ```bash
   npm run whisper:dev
   ```

   Lệnh báo `Backend: Metal (…)` và `Sẵn sàng` là xong. Chạy lại không tải hay build lại.

2. Chạy app:

   ```bash
   npm run electron:dev
   ```

   Dòng đầu tiên cho biết app đang dùng whisper nào, ví dụ `whisper.cpp: …/whisper-server · model ggml-small-q5_1.bin · Metal (Apple M2) (npm run whisper:dev)`. App chạy whisper-server ở `http://127.0.0.1:17821`; cổng bận thì tự lấy cổng trống khác. Địa chỉ cũ `http://localhost:8080` lưu từ bản trước vẫn được coi là địa chỉ mặc định.

Chọn model khác qua biến môi trường, ví dụ `WHISPER_MODEL=ggml-large-v3-turbo-q5_0.bin npm run whisper:dev` (khoảng 550 MB). Thiếu công cụ build thì lệnh in cách cài (`xcode-select --install`, `brew install cmake`), không tự cài. Kiểm tra lời thoại thật: `npx playwright test tests/e2e/electron/whisper-dev.spec.ts`.

Chi tiết, biến môi trường và cách đóng gói bản .app: [docs/desktop.md](docs/desktop.md).
