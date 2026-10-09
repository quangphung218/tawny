# Lỗi đã biết

Ca kiểm thử (docs/spec/ca-kiem-thu.csv) mà sản phẩm chưa đạt. Test tương ứng được đánh dấu `it.fails` hoặc `it.todo`;
khi sửa xong lỗi, bỏ đánh dấu để test chạy bình thường.

## E2E AI

Test Playwright trong `tests/e2e/ai/` đánh dấu `test.fixme`.

### TT-03: bản tóm tắt không ghi "Tạo bởi Ollama · tên model"

- Test: `tests/e2e/ai/summary.spec.ts` › `TT-03 bản tóm tắt ghi "Tạo bởi Ollama · tên model"` (`test.fixme`). Phần còn lại của TT-03 (gọi một lần, số ký tự, nút Huỷ, không có dãy Phần) nằm ở test TT-03 chính và đang xanh.
- Mong đợi (CSV): tóm tắt Ollama xong thì bản tóm tắt ghi "Tạo bởi Ollama · tên model".
- Thực tế: không có chữ "Tạo bởi" ở đâu; thanh phiên bản chỉ ghi "Ollama · qwen2.5:7b · 13:45 2/10" (`verMeta` trong `src/ai/versions.ts`).
- Prototype (`docs/spec/index.html`) cũng không có chữ "Tạo bởi": CSV và prototype lệch nhau, cần chốt bên nào đúng. Nếu giữ như prototype thì sửa CSV và bỏ test này.
- **Cần anh quyết**: thêm chữ "Tạo bởi" là đổi chữ trên giao diện so với prototype (test:parity), nên chưa sửa.

## Lỗi tìm được khi rà E2E (T104)

Test trong `tests/e2e/audit/` đánh dấu `test.fail`. Bước tái hiện, mức nghiêm trọng và đề xuất sửa ở `docs/e2e-gap-audit.md`.

- NOTES-390: màn Ghi chú cuộn ngang dưới 768px (`app-shell.spec.ts`).
- ST-01: Cài đặt › Tên hiển thị trống, lần bấm "Lưu tên" đầu bị mất (`app-shell.spec.ts`).
- AI-14: ở 1100px nhãn "Trên máy hoặc Google" tràn khỏi thẻ Trình duyệt (`ai-onboarding.spec.ts`).
- TT-01: ⌘/Ctrl+Enter trên ghi chú trống không báo gì (`summary-chat.spec.ts`).
- TT-14-B: mốc thời gian sớm hơn dòng lời thoại đầu tiên thì bấm không có phản ứng (`summary-chat.spec.ts`).
- **Cần anh quyết** (CSV lệch prototype): SS-01 nút "Thử model khác" luôn hiện (`summary-chat.spec.ts`); PH-19 bảng ⌘K ẩn lệnh chạy thử khi đang ghi (`detect.spec.ts`).

## Mục nghi là lỗi trong docs/NOTES-refactor.md

Đã sửa: 1 (thời lượng cộng dồn khi ghi đè), 4 (mất dòng cuối của stream), 8 (phím C trên màn hẹp), 12 (hẹn giờ phím G). Mục 5 đã xong ở w5 (đồng hồ thật). Các mục 6, 9, 10, 11, 13 là code thừa hoặc tài liệu, không đổi hành vi nên chưa đụng. Còn lại, chưa có test đánh dấu:

### Mục 2: micro bị ngắt thì bản ghi whisper.cpp không tự tạo lời thoại

- **Cần anh quyết**: GA-20 chỉ yêu cầu hộp "Micro vừa bị ngắt" kèm thời lượng và file được lưu; test GA-20 hiện kiểm tra là không chạy nền đè lên hộp này. Muốn tự tạo lời thoại thì phải chọn: chạy thanh xử lý ngay dưới hộp, hay chờ bấm "Đã hiểu" rồi mới chạy.

### Mục 3: lưu bản ghi dở ghi lại cả file mỗi 5 giây

- **Cần anh quyết**: sửa cần đổi cách lưu tạm (ghi từng đoạn vào IndexedDB, khôi phục thì ghép lại), đụng tới GA-23. Nên làm cùng hạng mục Electron, khi có thể ghi thẳng ra đĩa.

### Mục 7: `chunkCache` tích luỹ theo từng model

- **Cần anh quyết**: chỉ giữ khoá của lần chạy hiện tại thì khi chạy 2 model song song (SS) hai bên xoá bộ đệm của nhau, và mất phần đã xong của model trước khi đổi qua lại. Cần chốt giới hạn (ví dụ giữ tối đa N khoá gần nhất) trước khi sửa.
