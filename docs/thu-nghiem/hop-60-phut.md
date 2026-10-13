# Thử cuộc họp 60 phút trên CuNot.app

Trang này hướng dẫn chạy buổi thử ghi một cuộc họp 60 phút bằng micro và âm thanh của máy trên bản đóng gói `CuNot.app`, đo bộ nhớ renderer theo phút, kiểm menubar, popup và tự dừng khi rời họp, rồi ghi lại kết quả. Buổi thử đạt khi app không crash, có lời thoại, tóm tắt, việc cần làm, và RSS renderer ở phút 60 không vượt ngưỡng.

## Chuẩn bị

1. Build app: `npm run dist:mac`, rồi cài `release/Cu-Not-<version>-arm64.dmg` vào Ứng dụng ([desktop.md](../desktop.md#đóng-gói-và-chạy)).
2. Ollama đang chạy, đã kéo model tóm tắt và chọn **Ollama** và model đó ở màn **Model AI** ([hướng dẫn](../huong-dan-su-dung.md#chọn-và-kết-nối-model-ai)). Ghi tên model vào bảng.
3. Cấp quyền micro và âm thanh của máy ([hướng dẫn](../huong-dan-su-dung.md#cấp-quyền-micro-và-âm-thanh-của-máy)).
4. Ở **Cài đặt** › **Nâng cao** › **Hành vi ghi**: tắt hoặc nâng mức tự dừng khi im lặng (mặc định 15 phút; máy đang để 10 phút của bản cũ được chuyển sang 15 một lần khi cập nhật, các mức khác đã chọn giữ nguyên; hết mức thì app dừng thẳng, không hỏi); giới hạn 3 giờ giữ nguyên.
5. Ở **Cài đặt** › **Tự phát hiện**: bật **App họp dùng micro** và **Popup nổi khi vào họp**.
6. Chuẩn bị nguồn tiếng đủ 60 phút: cuộc họp online thật (Zoom, Google Meet…), hoặc phát một video họp dài qua loa máy và nói vào micro. Với cuộc họp thật, app tự dừng 3 giây sau khi app họp tắt micro: đừng rời phòng trước phút 60.

## Đo bộ nhớ renderer

Mở `CuNot.app` trước, rồi chạy trong Terminal ở thư mục repo:

```bash
node scripts/mem-sample.mjs --every 60 --out mem-60.csv
```

- Script đo RSS của tiến trình `CuNot Helper (Renderer)` ngay khi chạy và sau mỗi `--every` giây (mặc định 60).
- Mỗi lần đo in một dòng (giờ, phút, pid, MB) và ghi thêm vào CSV `phut,pid,rss_mb`. Có nhiều renderer thì mỗi pid một dòng; lấy pid của cửa sổ chính (pid có RSS lớn nhất, tăng theo thời gian ghi).
- Dừng bằng Ctrl+C. Xem tham số: `node scripts/mem-sample.mjs --help`.

## Các bước thử

1. Mở `CuNot.app`, chạy script đo (phút 0 tính từ lúc chạy script).
2. Bấm **Ghi âm ngay**. Ở **Thu tiếng từ đâu** chọn **Micro và âm thanh của máy**, bấm **Bắt đầu ghi**.
3. Để ghi liền 60 phút. Ghi số RSS ở phút 15, 30, 60 từ output của script.
4. Ở phút 60, bấm **Dừng ghi**. Đợi "Đang tạo lời thoại", rồi "Đang tóm tắt" xong.
5. Kiểm ghi chú: đồng hồ ghi ≥ 60 phút, tab lời thoại có nội dung, có tóm tắt, có việc cần làm.
6. Thoát app, mở lại, mở ghi chú vừa ghi: lời thoại, tóm tắt, việc cần làm còn nguyên.
7. Dừng script. App crash giữa chừng thì ghi lúc nào, bước nào, và crash report mới nhất trong `~/Library/Logs/DiagnosticReports`.

## Kiểm menubar, popup và tự dừng

Làm trong một buổi ngắn riêng, trước hoặc sau buổi 60 phút, với cuộc họp online thật (Zoom hoặc Google Meet trên Chrome).

1. Mở `CuNot.app`, bấm nút đỏ đóng cửa sổ. Icon con cú vẫn còn trên menubar.
2. Vào phòng họp. Trong vài giây popup "<tên app> đang dùng micro" hiện ở góc phải trên màn hình; con trỏ vẫn gõ được trong app họp. Bấm **Ghi âm** trên popup: cửa sổ Cú Nốt mở ra và bắt đầu ghi.
3. Nhìn menubar: cạnh con cú có đồng hồ `mm:ss` chạy theo đồng hồ trong app. Bấm vào icon: dòng đầu là "Đang ghi: <tiêu đề>".
4. Rời phòng họp (app họp tắt micro). Khoảng 3 giây sau app tự dừng, báo "Mình đã tự dừng ghi vì <tên app> đã tắt micro." rồi tạo lời thoại và tóm tắt. Đồng hồ trên menubar biến mất.
5. Ghi lại một lần nữa (Bắt đầu ghi trên menubar), rồi bấm icon menubar › **Dừng ghi**: app dừng như bấm Dừng ghi trong app.

## Bảng ghi chép

Ngưỡng mặc định: RSS renderer ở phút 60 ≤ 1 GB (1024 MB), cho tới khi anh chốt số khác.

| Mốc | RSS renderer (MB) | Ghi chú |
| --- | --- | --- |
| Phút 0 | | |
| Phút 15 | | |
| Phút 30 | | |
| Phút 60 | | |

| Mục | Kết quả |
| --- | --- |
| Ngày thử, máy, macOS | |
| Phiên bản app, model tóm tắt | |
| Ngưỡng RSS phút 60 đã chốt | ≤ 1024 MB |
| Thời lượng thực | |
| Số đoạn lời thoại | |
| Có tóm tắt | |
| Có việc cần làm | |
| Mở lại còn đủ dữ liệu | |
| Có crash không | |
| Popup hiện khi vào họp, không lấy focus app họp | |
| Đồng hồ menubar chạy, Dừng ghi trên menubar dừng được | |
| Rời họp: tự dừng sau khoảng 3 giây, có thông báo | |
| Ghi chú | |

## Kết quả

