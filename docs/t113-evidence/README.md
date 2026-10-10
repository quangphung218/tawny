# Ảnh trước/sau T113: thao tác thư mục bằng menu sổ, không mở hộp thoại

Ảnh chụp cả cửa sổ 1280x800, giao diện sáng (`-sang`) và tối (`-toi`), cùng một dữ liệu: đã xoá dữ liệu mẫu, có một ghi chú tự tạo "Họp kế hoạch tuần" nằm trong thư mục "Dự án Sao Mai". Khung nét đứt khoanh chỗ cần nhìn: đỏ là chỗ gây thừa thao tác, xanh là cách mới. Thư mục `before/` là mã T112, `after/` là sau khi sửa.

| Ảnh | Trước | Sau |
| --- | --- | --- |
| `1-menu-thu-muc-*.png` | Nút **…** của thư mục mở hộp thoại giữa màn, che cả app. | Menu sổ neo ngay cạnh nút **…**: **Đổi tên**, **Xoá thư mục**; sát đáy cửa sổ thì lật lên trên. |
| `2-doi-ten-*.png` | **Đổi tên** mở hộp thứ hai có ô nhập và nút **Lưu**. | Tên thư mục biến thành ô nhập ngay trên thanh bên, chữ chọn sẵn; Enter lưu, Esc huỷ, tên trống hoặc trùng báo lỗi nhỏ dưới ô. Nhấp đúp tên cũng vào chế độ này. |
| `3-xoa-hoan-tac-*.png` | **Xoá thư mục** hỏi xác nhận trong hộp thoại. | Xoá ngay, không hỏi; thông báo nêu số ghi chú về không thư mục và có **Hoàn tác** (trả lại đúng thư mục, vị trí, gán ghi chú). |
| `4-chuyen-thu-muc-*.png` | **Chuyển vào thư mục…** mở hộp thứ hai sau hộp Tuỳ chọn ghi chú. | Menu **…** của ghi chú là menu sổ; **Chuyển vào thư mục** là menu con: thư mục đang chọn có dấu tick, **Không thư mục**, dòng **Thư mục mới** gõ tên ngay trong menu. Chọn một lần là xong. |

## Thay đổi

- `src/overlays/menu.ts`, `src/styles/menu.css`: thành phần menu sổ dùng chung (role=menu/menuitem, mũi tên, Enter, Esc, Tab, bấm ra ngoài, menu con, tự lật khi sát mép, chỉ một menu mở tại một lúc, focus trả về nút mở).
- `src/screens/folders.ts`: menu **…** của thư mục, ô đổi tên / tạo mới tại chỗ ở thanh bên (`ui.folderEdit`), xoá ngay có Hoàn tác, menu con Chuyển vào thư mục. Các hộp thoại tạo / đổi tên / xoá / chuyển của T112 bỏ hẳn.
- `src/screens/editor.ts`: menu **…** của ghi chú chuyển từ hộp thoại sang menu sổ.
- `src/events/keys.ts`, `src/events/forms.ts`, `src/events/click.ts`: Enter/Esc/rời ô cho ô sửa tại chỗ, nhấp đúp để đổi tên.
- `src/core/morph.ts`: giữ `aria-expanded` của nút đang mở menu khi vẽ lại.

## Kiểm thử

- `tests/unit/folders.test.ts`: menu sổ (mở, phím, đóng, menu con), đổi tên / tạo tại chỗ, xoá có Hoàn tác, chuyển ghi chú.
- `tests/e2e/folders.spec.ts`: cùng các luồng trên trình duyệt thật, kèm bấm ra ngoài, không bị cắt mép ở khổ hẹp và khi sát đáy.

## Chụp lại

```sh
npm run test:e2e --t113_shot=before -- tests/e2e/evidence/t113-folder-menus.spec.ts   # ảnh trước, vào before/ (chỉ xanh trên mã T112)
npm run test:e2e --t113_shot=after -- tests/e2e/evidence/t113-folder-menus.spec.ts    # ảnh sau, vào after/
```

Có thể dùng biến môi trường `T113_SHOT=before` hoặc `T113_SHOT=after` thay cho `--t113_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó.
