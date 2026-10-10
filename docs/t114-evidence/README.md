# Khung hình trước/sau T114: chuyển thư mục ở màn Ghi chú

Dãy khung hình liên tiếp quanh lúc bấm chuyển thư mục, lấy từ screencast của Chromium (đúng những gì compositor vẽ ra), cửa sổ 1280x900, giao diện sáng (`-sang`) và tối (`-toi`), dữ liệu mẫu (9 ghi chú, 4 thư mục). Mỗi ảnh có hai lần chuyển: **Tất cả → Khách hàng** và **Khách hàng → Tất cả**; mỗi lần 8 ô là khung đang hiện ở các mốc 0, +33, +67, +100, +133, +167, +200, +300 ms kể từ khung đầu tiên có thay đổi trong cột danh sách. Ô khác khung cuối cùng (danh sách đã ổn định) khoanh đỏ; bản sau khoanh xanh đúng các ô đó. Thư mục `before/` là mã trước T114, `after/` là sau khi sửa.

| Ảnh | Trước | Sau |
| --- | --- | --- |
| `chuyen-thu-muc-*.png`, Tất cả → Khách hàng | 6–7 ô đỏ: ba ghi chú không thuộc thư mục mờ dần trong 150 ms mà vẫn giữ chỗ, rồi danh sách co lại một nhịp. | Ô đầu tiên đã là danh sách cuối; các ô sau giống hệt. |
| `chuyen-thu-muc-*.png`, Khách hàng → Tất cả | 6 ô đỏ: thẻ "Hôm nay" và "Tuần này" hiện trống (nền trắng, hoặc nền tối ở giao diện tối) rồi từng ghi chú lần lượt hiện trong 200 ms. | Ô đầu tiên đã đủ 9 ghi chú; không ô nào trống. |

## Nguyên nhân

Chuyển thư mục hay bộ lọc vẽ lại cùng màn qua `morph` (`src/core/morph.ts`) với chuyển động dòng vốn dành cho thay đổi một dòng (tick một việc, xoá một dòng):

- Dòng rời đi mờ dần 150 ms mà vẫn chiếm chỗ (`is-row-leaving`), xong mới gỡ: danh sách giữ chiều cao cũ rồi giật xuống.
- Dòng mới vào bắt đầu từ trong suốt (`is-row-entering`): thẻ danh sách có viền và nền nhưng trống vài khung.
- Nhóm ngày thêm cả cụm chép nguyên `.stagger` của lúc đổi màn: mỗi dòng chờ 0–240 ms theo thứ tự rồi mới hiện.

## Cách sửa

- Màn Ghi chú và Việc cần làm ghi góc nhìn đang xem (thư mục, bộ lọc, từ khoá; trạng thái việc) vào `data-view` trên `.screen`. `morph` tắt chuyển động dòng khi `data-view` đổi: dòng cũ gỡ ngay, dòng mới hiện ngay, ghi chú có ở cả hai thư mục giữ nguyên node. Cùng góc nhìn mà dữ liệu đổi thì dòng vào/ra vẫn có chuyển động như trước.
- Sau lần vẽ lại đầu tiên, `.stagger` được gắn `is-settled` (`src/styles/motion.css`): dòng hay nhóm thêm sau đó không chờ nhịp so le; khi có chuyển động thì mờ vào ngay, không trễ.

## Kiểm thử

- `tests/unit/morph.test.ts`: đổi `data-view` thì không gắn lớp chuyển động, dòng chung giữ node, nhóm mới được `is-settled`; cùng `data-view` thì vẫn có.
- `tests/e2e/folders.spec.ts` (sáng và tối) và `tests/e2e/electron/folder-switch.spec.ts`: bấm qua lại 10–12 lần giữa Tất cả và các thư mục, đo mỗi khung hình (`tests/e2e/frames.ts`): không khung nào có dòng mờ, dòng đang rời hay chuyển động; danh sách chỉ có hai trạng thái trước và sau; dòng chung giữ node.
- `tests/e2e/render.spec.ts`: đổi bộ lọc Đang mở / Đã xong / Tất cả ở Việc cần làm cũng đổi ngay.

## Chụp lại

```sh
npm run test:e2e --t114_shot=before -- tests/e2e/evidence/t114-folder-switch.spec.ts   # ảnh trước, vào before/ (chỉ đúng trên mã trước T114)
npm run test:e2e --t114_shot=after -- tests/e2e/evidence/t114-folder-switch.spec.ts    # ảnh sau, vào after/; đọc before/slots-*.json để khoanh xanh cùng ô
```

Có thể dùng biến môi trường `T114_SHOT=before` hoặc `T114_SHOT=after` thay cho `--t114_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó.
