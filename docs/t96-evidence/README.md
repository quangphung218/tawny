# Ảnh trước/sau T96: trạng thái tương tác (viền, vòng focus)

Mỗi ảnh chụp đúng lúc control đang ở trạng thái lỗi: focus bằng bàn phím (Tab), bấm chuột, hoặc ô đang báo lỗi. Khung đỏ nét đứt khoanh control cần nhìn, đặt cách control 10px để không che vòng focus. Mỗi cảnh có ảnh sáng (`-light`) và tối (`-dark`). Thư mục `before/` là mã trước T96, `after/` là sau khi sửa.

Bản sửa nằm trong `src/styles/states.css`, nạp sau cùng trong `src/main.ts`. Năm file CSS tách từ prototype (`layout.css` → `overrides.css`) giữ nguyên văn, vì `tests/unit/prototype-source.test.ts` so chúng với `docs/spec/index.html`.

| Cảnh | Ảnh (tên giống nhau ở `before/` và `after/`) | Lỗi | Cách sửa |
| --- | --- | --- | --- |
| 1. Ghi chú › hàng đầu danh sách, Tab | `1-list-row-focus-*.png` | Khung `.list` bo góc bằng `overflow: hidden` cắt vòng focus ở trái, phải và trên; chỉ còn một vạch dưới. | Hàng trong `.list` vẽ vòng vào trong (`outline-offset` âm bằng `--ring-reach`); hàng đầu và cuối bo theo góc trong của khung. |
| 2. Cài đặt › Chế độ màu, Tab | `2-sel-box-focus-*.png` | Ô chọn tự vẽ chỉ đổi viền từ màu mực sang màu focus, gần như không khác (ở chế độ tối gần trùng màu). | Focus bằng bàn phím có vòng chung `--ring` như nút; bấm chuột vẫn chỉ đổi viền. |
| 3. Trình soạn › Tóm tắt cuộc họp đang khoá, Tab | `3-disabled-btn-focus-*.png` | Control khoá (`aria-disabled`) có `opacity` 0,5 làm mờ luôn vòng focus. Cùng lỗi ở mục Xuất file đang khoá, nút Xoá hết, ô Model đang khoá. | Lúc focus bằng bàn phím bỏ `opacity`, phủ lớp nền nửa trong suốt lên control để vẫn trông như đang khoá; vòng focus rõ nét. |
| 4. Kiểm tra trước khi ghi › thẻ nguồn thu, bấm chuột | `4-src-card-click-*.png`, chỉ ở `after/`: `4b-src-card-keyboard-*.png` | `.src-card:focus-within` hiện vòng focus cả khi bấm chuột. | Chỉ hiện khi radio bên trong khớp `:focus-visible`; ảnh `4b` cho thấy dùng bàn phím vẫn có vòng. |
| 5. Cài đặt › Tên hiển thị để trống rồi Lưu, focus lại ô | `5-error-input-focus-*.png` | Ô đang lỗi trông y hệt lúc focus và lúc không focus; ở chế độ tối quầng đỏ gần như không thấy. | Token mới `--danger-ring` (sáng và tối) cho quầng lúc focus, đậm hơn `--danger-soft` lúc nghỉ. |
| 6. Trình soạn › Hỏi về cuộc họp › gợi ý đầu tiên, Tab | `6-suggest-chip-focus-*.png` | Hàng gợi ý cuộn ngang cắt vòng focus ở trái và trên. | Hàng đệm thêm đủ `--ring-reach` và kéo lề âm đúng phần đệm thêm, chip giữ nguyên vị trí. |
| 7. Màn 390px › chip lọc ở Ghi chú, mục lục Cài đặt, Tab | `7a-filters-chip-focus-*.png`, `7b-settings-nav-focus-*.png` | Hàng cuộn ngang cắt mép trên của vòng focus (3px ở chip lọc, 5px ở mục lục). | Như cảnh 6, chỉ ở mép trên; màn Việc cần làm có `margin:0` inline nên cần `!important` để bù. |

## Đã rà, không có lỗi

Rà ở 1280px và 390px, sáng và tối: Trang chủ, Ghi chú, Ghi âm, Việc cần làm, Mẫu ghi chú, Model AI, Cài đặt, trình soạn (đang ghi, tạm dừng, đã dừng), onboarding hai bước, hộp thoại (xin quyền micro, Tuỳ chọn ghi chú, Xuất file, Thêm nhãn, Chèn mẫu, Chưa chọn model), bảng lệnh Ctrl + K.

- Nút các loại, nút icon, chip, tab, mục điều hướng, thư mục, thẻ chọn, `summary`, khung chính sách cuộn được: vòng focus đủ, không bị cắt, theo đúng bo góc, chỉ hiện khi dùng bàn phím.
- Ô nhập, ô nhiều dòng, tiêu đề ghi chú, vùng ghi chú: viền đổi màu và quầng mờ, không có viền đôi, độ dày viền không đổi nên bố cục không nhảy.
- Checkbox, công tắc: vòng nằm trên ô vẽ (`.box`, `.track`).
- Mục trong bảng lệnh: focus nằm ở ô tìm, mục đang chọn nền vàng; khung danh sách đủ đệm cho vòng.
- Hover, bấm, đang chọn chồng nhau (nút, chip, thẻ chọn, điều hướng) đã được loại trừ đúng trong `overrides.css`.
- Vẽ lại bằng idiomorph lúc đang ghi (đồng hồ chạy, lời thoại mới) và khi bấm Tạm dừng bằng bàn phím: focus và vòng focus vẫn giữ.

## Chụp lại

```sh
npm run test:e2e --t96_shot=before -- tests/e2e/evidence/t96-interactive-states.spec.ts   # ảnh trước, vào before/ (chỉ xanh trên mã trước T96)
npm run test:e2e --t96_shot=after -- tests/e2e/evidence/t96-interactive-states.spec.ts    # ảnh sau, vào after/
```

Có thể dùng biến môi trường `T96_SHOT=before` hoặc `T96_SHOT=after` thay cho `--t96_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó. Spec kiểm đúng lỗi ở chế độ `before` và kiểm đã hết lỗi ở chế độ `after`.
