# Ảnh trước/sau T112: thư mục do người dùng tự quản

Ảnh chụp cả cửa sổ 1280x800, giao diện sáng (`-sang`) và tối (`-toi`), cùng một dữ liệu: đã xoá dữ liệu mẫu, có một ghi chú tự tạo "Họp kế hoạch tuần" chưa thuộc thư mục nào. Khung nét đứt khoanh chỗ cần nhìn. Thư mục `before/` là mã trước T112, `after/` là sau khi sửa.

| Ảnh | Trước | Sau |
| --- | --- | --- |
| `1-thu-muc-trong-*.png` | Thanh bên luôn hiện bốn thư mục cố định Sản phẩm, Tuyển dụng, Khách hàng, Cá nhân với 0 ghi chú; không có cách tạo, đổi tên hay xoá. | Mục Thư mục trống: gợi ý "Gom ghi chú theo dự án, khách hàng hay chủ đề." và nút **Thư mục mới**. |
| `2-menu-thu-muc-*.png` | Không có. | Thư mục vừa tạo "Dự án Sao Mai" có số ghi chú và nút **…**; menu **…** gồm **Đổi tên** và **Xoá thư mục**. |
| `3a-menu-ghi-chu-*.png` | Không có. | Menu **…** của ghi chú có **Chuyển vào thư mục…**. |
| `3b-chuyen-ghi-chu-*.png` | Không có. | Hộp **Chuyển vào thư mục**: lựa chọn **Không thư mục** và từng thư mục kèm số ghi chú, mục đang chọn tô vàng, nút **Thư mục mới** tạo rồi chuyển vào luôn. |
| `4-xoa-xac-nhan-*.png` | Không có. | Hộp **Xoá thư mục?** nêu số ghi chú bên trong và nói rõ ghi chú không bị xoá, chỉ về không thư mục; focus ở **Huỷ**. |

## Thay đổi

- Thư mục lưu ở `state.folders` cùng localStorage với ghi chú (`src/data/folders.ts`), id ổn định, thứ tự theo lúc tạo. `note.folder` trỏ tới id, rỗng là không thư mục.
- Migration v4 (`src/data/migrate.ts`) chỉ tạo lại thư mục cố định cũ có ghi chú đang dùng, giữ nguyên gán; id lạ về không thư mục.
- Dữ liệu mẫu giữ bốn thư mục của nó; **Xoá dữ liệu mẫu** bỏ luôn thư mục mẫu không còn ghi chú nào.
- Giao diện: `src/screens/folders.ts` (mục thanh bên, hộp tạo/đổi tên, menu …, hộp Chuyển vào thư mục), `src/styles/folders.css`. Năm file CSS tách từ prototype giữ nguyên văn.
- Parity (`tests/e2e/parity.spec.ts`): ba vùng cố ý khác prototype được bỏ ở cả hai trang trước khi so: mục Thư mục ở thanh bên, cột Thư mục ở màn Ghi chú, ô chọn thư mục ở đầu ghi chú.

## Kiểm thử

- `tests/unit/folders.test.ts`: dữ liệu, migration, dọn thư mục mẫu, tạo/đổi tên/xoá ở thanh bên, chuyển ghi chú.
- `tests/e2e/folders.spec.ts`: người dùng mới, còn sau khi tải lại, xoá khi đang lọc, dữ liệu mẫu, dữ liệu cũ v3.

## Chụp lại

```sh
npm run test:e2e --t112_shot=before -- tests/e2e/evidence/t112-folders.spec.ts   # ảnh trước, vào before/ (chỉ xanh trên mã trước T112)
npm run test:e2e --t112_shot=after -- tests/e2e/evidence/t112-folders.spec.ts    # ảnh sau, vào after/
```

Có thể dùng biến môi trường `T112_SHOT=before` hoặc `T112_SHOT=after` thay cho `--t112_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó.
