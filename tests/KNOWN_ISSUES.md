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
