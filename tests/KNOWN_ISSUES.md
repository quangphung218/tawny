# Lỗi đã biết

Ca kiểm thử (docs/spec/ca-kiem-thu.csv) mà sản phẩm chưa đạt. Test tương ứng được đánh dấu `it.fails` hoặc `it.todo`;
khi sửa xong lỗi, bỏ đánh dấu để test chạy bình thường.

## Lỗi tìm được khi rà E2E (T104)

Đã sửa hết ở T105 và T106, không còn test `test.fail` hay `test.fixme` trong `tests/e2e/audit/` và `tests/e2e/ai/`.

## Mục nghi là lỗi ghi lại khi tách module từ prototype

Đã sửa: 1 (thời lượng cộng dồn khi ghi đè), 4 (mất dòng cuối của stream), 8 (phím C trên màn hẹp), 12 (hẹn giờ phím G). Mục 5 đã xong ở w5 (đồng hồ thật). Các mục 6, 9, 10, 11, 13 là code thừa hoặc tài liệu, không đổi hành vi nên chưa đụng. Còn lại, chưa có test đánh dấu:

### Mục 2: micro bị ngắt thì bản ghi whisper.cpp không tự tạo lời thoại

- Từ #361, bản ghi chỉ dừng khi không còn nguồn nào: chỉ ghi micro mà mất micro, hoặc mất cả micro lẫn âm thanh của máy. Đang thu người khác thì ghi tiếp.
- **Cần anh quyết**: GA-20 chỉ yêu cầu hộp "Micro vừa bị ngắt" kèm thời lượng và file được lưu; test GA-20 hiện kiểm tra là không chạy nền đè lên hộp này. Muốn tự tạo lời thoại thì phải chọn: chạy thanh xử lý ngay dưới hộp, hay chờ bấm "Đã hiểu" rồi mới chạy.

### Mục 3: lưu bản ghi dở ghi lại cả file mỗi 5 giây

- **Cần anh quyết**: sửa cần đổi cách lưu tạm (ghi từng đoạn vào IndexedDB, khôi phục thì ghép lại), đụng tới GA-23. Nên làm cùng hạng mục Electron, khi có thể ghi thẳng ra đĩa.

### Mục 7: `chunkCache` tích luỹ theo từng model

- **Cần anh quyết**: chỉ giữ khoá của lần chạy hiện tại thì khi chạy 2 model song song (SS) hai bên xoá bộ đệm của nhau, và mất phần đã xong của model trước khi đổi qua lại. Cần chốt giới hạn (ví dụ giữ tối đa N khoá gần nhất) trước khi sửa.
