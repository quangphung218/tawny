# Lỗi đã biết

Ca kiểm thử (docs/spec/ca-kiem-thu.csv) mà sản phẩm chưa đạt. Test tương ứng được đánh dấu `it.fails` hoặc `it.todo`;
khi sửa xong lỗi, bỏ đánh dấu để test chạy bình thường.

## Unit

### TT-11: quá 10 phiên bản thì xoá nhầm bản 1

- Test: `tests/unit/summary.test.ts` › `TT-11 quá 10 bản khi bản đang dùng là bản 1: …` (`it.fails`).
- Mong đợi (CSV): ghi chú có 10 bản, bản đang dùng là bản 1, bấm Tóm tắt lại thì vẫn 10 bản; bản cũ nhất không phải bản đang dùng bị xoá, bản 1 vẫn còn.
- Thực tế: `pushVersion` (`src/ai/versions.ts`) đặt `vActive` sang bản mới rồi mới cắt bớt, nên `findIndex(v => v.id !== n.vActive)` trỏ vào bản 1 và xoá nó; bản 2 còn lại.
- Prototype (`docs/spec/index.html`) có cùng lỗi, không phải lỗi do tách module.
- Hướng sửa gợi ý: khi cắt bớt, giữ cả bản vừa thay ra (bản đang dùng trước đó), giống cách `addVersion` giữ `id` mới.

## E2E AI

Test Playwright trong `tests/e2e/ai/` đánh dấu `test.fixme`.

### TT-03: bản tóm tắt không ghi "Tạo bởi Ollama · tên model"

- Test: `tests/e2e/ai/summary.spec.ts` › `TT-03 bản tóm tắt ghi "Tạo bởi Ollama · tên model"` (`test.fixme`). Phần còn lại của TT-03 (gọi một lần, số ký tự, nút Huỷ, không có dãy Phần) nằm ở test TT-03 chính và đang xanh.
- Mong đợi (CSV): tóm tắt Ollama xong thì bản tóm tắt ghi "Tạo bởi Ollama · tên model".
- Thực tế: không có chữ "Tạo bởi" ở đâu; thanh phiên bản chỉ ghi "Ollama · qwen2.5:7b · 13:45 2/10" (`verMeta` trong `src/ai/versions.ts`).
- Prototype (`docs/spec/index.html`) cũng không có chữ "Tạo bởi": CSV và prototype lệch nhau, cần chốt bên nào đúng. Nếu giữ như prototype thì sửa CSV và bỏ test này.

### OB-01: Đặt lại dữ liệu demo không đưa về onboarding

- Test: `tests/e2e/ai/onboarding.spec.ts` › `OB-01 sau Cài đặt › Dữ liệu › Đặt lại dữ liệu demo, …` (`test.fixme`). Nhánh mở app lần đầu với dữ liệu trống nằm ở test OB-01 chính và đang xanh.
- Mong đợi (CSV): Cài đặt › Dữ liệu › Đặt lại dữ liệu demo, tải lại trang thì hiện "Bước 1 / 2", focus ở ô tên.
- Thực tế: thao tác `reset-data` (`src/events/click.ts`) đặt `state.settings.onboarded = true` ngay sau khi đặt lại, nên tải lại vào thẳng Trang chủ.
- Prototype có cùng dòng `state.settings.onboarded = true`, không phải lỗi do tách module.
- Hướng sửa gợi ý: bỏ `onboarded = true` khi đặt lại (hoặc đổi CSV nếu muốn giữ hành vi hiện tại).
