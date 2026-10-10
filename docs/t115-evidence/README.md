# Khung hình trước/sau T115: bấm thư mục ở thanh bên từ Trang chủ

Dãy khung hình liên tiếp quanh lúc bấm một thư mục ở thanh bên trái khi đang ở Trang chủ, lấy từ screencast của Chromium (đúng những gì compositor vẽ ra), cửa sổ 1280x700 (thanh bên cao hơn cửa sổ, phải cuộn), giao diện sáng (`-sang`) và tối (`-toi`), dữ liệu mẫu. Nút thư mục được đặt cho chỉ hiện phần trên ở mép dưới thanh bên, như "Khách hàng" trong video của T115. Mỗi ảnh có hai lần vào: **Trang chủ → Sản phẩm** và **Trang chủ → Cá nhân**; mỗi lần 8 ô là khung đang hiện ở các mốc 0, +33, +67, +100, +133, +167, +200, +300 ms kể từ khung đầu tiên mà tiêu đề "Ghi chú" đã như khung cuối (màn đã mờ dần vào xong, chỉ còn danh sách bên dưới có thể khác). Ô khác khung cuối (danh sách đã ổn định) khoanh đỏ; bản sau khoanh xanh đúng các ô đó. Thư mục `before/` là mã trước T115, `after/` là sau khi sửa.

| Ảnh | Trước | Sau |
| --- | --- | --- |
| `thanh-ben-thu-muc-*.png`, Trang chủ → Sản phẩm (5 ghi chú, 2 nhóm ngày) | 6 ô đỏ (sáng), 3 ô (tối): thẻ "Hôm nay" và "Tuần này" đã có khung nhưng dòng bên trong mờ, hiện dần từng dòng một tới +167 ms sau khi màn đã vào xong. | Ô đầu tiên đã đủ 5 ghi chú; các ô sau giống hệt. |
| `thanh-ben-thu-muc-*.png`, Trang chủ → Cá nhân (1 ghi chú) | 2–3 ô đỏ: dòng duy nhất mờ rồi mới hiện. | Ô đầu tiên đã đủ. |

Thanh bên trong mọi ô giữ nguyên vị trí cuộn (spec kiểm `scrollTop` trước và sau cú bấm).

## Nguyên nhân

T114 chỉ tắt chuyển động dòng khi đổi thư mục **trong** màn Ghi chú (vẽ lại qua `morph`). Bấm thư mục ở thanh bên khi đang ở màn khác là **đổi màn**: `router/index.ts` thay cả nội dung `#view`, màn mờ dần vào (`screen-in`, 160 ms) và mỗi `.list.stagger` chạy nhịp so le của prototype: dòng thứ n chờ 40·(n−1) ms (tối đa 240 ms) rồi mới mờ vào trong 220 ms. Người dùng vừa bấm một thư mục nên nhìn thẳng vào danh sách: thẻ có khung mà trống, rồi từng dòng lần lượt hiện, là cái "chớp trắng rồi giật nhịp" trong video.

Hai điểm còn lại trong video không tái hiện được bằng code (xem `tests/e2e/sidebar-folders.ts`): thanh bên không tự cuộn khi bấm nút chỉ hiện một phần ở mép dưới (Chromium chỉ cuộn khi focus vào phần tử khuất hoàn toàn), và bấm thư mục nào (kể cả Sản phẩm, bấm nhanh liên tiếp) cũng chọn đúng thư mục đó, trên cả Chromium web và vỏ Electron.

## Cách sửa

- Bấm thư mục ở thanh bên khi đang ở màn khác đặt `ui.enterInstant` (`src/events/click.ts`); lần vẽ kế tiếp `router/index.ts` gắn `is-settled` cho mọi `.stagger` ngay khi vào màn (`src/styles/motion.css`): dòng hiện đủ ngay, màn vẫn mờ dần vào như mọi lần đổi màn. Cờ chỉ sống một lần vẽ. Vào Ghi chú qua mục Ghi chú ở thanh bên vẫn so le như prototype.

## Kiểm thử

- `tests/unit/folders.test.ts`: từ Trang chủ bấm thư mục thì `.stagger` có `is-settled` và cờ được xoá; vào Ghi chú bằng cách khác thì không.
- `tests/e2e/sidebar-folders.ts` (kịch bản dùng chung), chạy trong `tests/e2e/folders.spec.ts` (sáng và tối) và `tests/e2e/electron/folder-switch.spec.ts`: cửa sổ 1280x700, bấm từng thư mục ở thanh bên từ Trang chủ với nút bị cắt ở mép dưới, rồi qua lại giữa các thư mục, rồi bấm nhanh liên tiếp. Mỗi lần đo từng khung hình (`tests/e2e/frames.ts`): không khung nào có dòng mờ hay đang chuyển động; thư mục được chọn đúng; `scrollTop` thanh bên không đổi; không hiện vòng focus bàn phím.

## Chụp lại

```sh
npm run test:e2e --t115_shot=before -- tests/e2e/evidence/t115-sidebar-folder.spec.ts   # ảnh trước, vào before/ (chỉ đúng trên mã trước T115)
npm run test:e2e --t115_shot=after -- tests/e2e/evidence/t115-sidebar-folder.spec.ts    # ảnh sau, vào after/; đọc before/slots-*.json để khoanh xanh cùng ô
```

Có thể dùng biến môi trường `T115_SHOT=before` hoặc `T115_SHOT=after` thay cho `--t115_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó.
