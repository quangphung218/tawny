# Ảnh trước/sau P9: nhãn ghi chú và AI gợi ý thư mục

Ba cảnh chụp cả cửa sổ 1280x800, giao diện sáng, dữ liệu mẫu đã qua onboarding. Mỗi ảnh ghép `*-truoc-sau.png` có dòng chú thích ở trên nói đã đổi gì; bên trái là bản trước, khung đỏ quanh vùng sẽ đổi; bên phải là bản sau, khung xanh quanh vùng mới. Ảnh gốc từng bản nằm trong `before/` và `after/`.

| Ảnh | Cảnh | Đổi gì |
| --- | --- | --- |
| `nhan-them-truoc-sau.png` | Trình soạn "Standup nhóm sản phẩm", bấm **Thêm nhãn** (bản sau gõ thêm "s") | Trước: modal "Thêm nhãn" che trình soạn. Sau: ô nhập ngay tại chỗ trong hàng meta, menu sổ gợi ý nhãn đã dùng. |
| `goi-y-thu-muc-truoc-sau.png` | Trình soạn "1:1 với Minh" chưa thuộc thư mục nào, bấm **Tóm tắt lại** (model giả) | Trước: tóm tắt xong không có gợi ý thư mục. Sau: dải "AI gợi ý: Sản phẩm" có **Nhận** và **Bỏ** ngay cạnh ô Thư mục. |
| `ghi-chu-cot-trai-truoc-sau.png` | Màn Ghi chú, cột trái | Trước: cột trái chỉ có Thư mục. Sau: thêm mục Nhãn có số đếm, đang lọc nhãn "ý tưởng" (danh sách còn 2 ghi chú). |

## Chụp lại

```sh
npm run test:e2e --p9_shot=before -- tests/e2e/evidence/p9-tags-suggest.spec.ts   # ảnh trước vào before/, ghi vùng khoanh vào before/regions.json (chỉ đúng trên mã trước P9)
npm run test:e2e --p9_shot=after -- tests/e2e/evidence/p9-tags-suggest.spec.ts    # ảnh sau vào after/, ghép ba ảnh *-truoc-sau.png
```

Có thể dùng biến môi trường `P9_SHOT=before` hoặc `P9_SHOT=after` thay cho `--p9_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó. Bản sau cần `before/` và `before/regions.json` đã có.
