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
