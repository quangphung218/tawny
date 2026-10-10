# Ảnh trước/sau T111: hộp So sánh hai bản tóm tắt tràn cột khi tên model dài

Ảnh chụp cả cửa sổ ngay sau khi mở hộp "So sánh hai bản tóm tắt" của ghi chú "Standup nhóm sản phẩm" có hai phiên bản: Bản 1 là bản mẫu, Bản 2 do Google · `gemini-3.6-flash` tạo trong 5 giây và đang là bản dùng. Khung nét đứt khoanh chỗ cần nhìn. Thư mục `before/` là mã trước T111, `after/` là sau khi sửa.

| Ảnh | Trước | Sau |
| --- | --- | --- |
| `so-sanh-1280x800.png` (giao diện sáng) | Hai cột rộng 398px trong khi mỗi cột của hộp chỉ 346px: ô chọn cột phải thò ra ngoài mép hộp và bị cắt, ô chọn cột trái dài sát sang cột phải, đoạn Tổng quan hai cột đè lên nhau, chữ "5 giây" của cột trái bị ô chọn cột phải che chỉ còn "5". | Hai cột chia đều, nằm trong lề của hộp; nhãn dài rút gọn bằng "…" và có title đầy đủ; "5 giây" nằm trong cột trái. |
| `so-sanh-toi-1000x800.png` (giao diện tối, cửa sổ 1000px) | Như trên. | Như trên. |

## Nguyên nhân

Mỗi cột `.cmp-col` là một lưới (`display: grid`) với một cột ngầm định `auto`. Cột `auto` lấy bề rộng tối thiểu theo nội dung. Ô chọn tự vẽ (`src/core/select.ts`) chứa chữ của mọi lựa chọn không xuống dòng (`.sel-size`) để ô rộng bằng lựa chọn dài nhất, nên nhãn "Bản 2 · Google · gemini-3.6-flash (đang dùng)" kéo cột ngầm rộng hơn `.cmp-col`. Mọi hàng trong cột (ô chọn, hàng nút với "N giây", đoạn Tổng quan) theo đó rộng hơn cột và tràn sang cột bên, ra ngoài mép hộp. Lỗi chỉ hiện khi một nhãn dài hơn cột, tức khi bản của nhà cung cấp đám mây có tên model dài đang là bản dùng.

## Cách sửa

- `src/styles/states.css`: `.cmp-col { grid-template-columns: minmax(0, 1fr); }` giữ cột ngầm đúng bằng `.cmp-col`, chữ xuống dòng trong cột, ô chọn rút gọn nhãn bằng "…".
- `src/ai/versions.ts`: ô chọn có `title` là nhãn đầy đủ của bản đang chọn (ô chọn tự vẽ chép `title` từ `select`).

Năm file CSS tách từ prototype giữ nguyên văn (xem `tests/unit/prototype-source.test.ts`).

## Kiểm thử

`tests/e2e/ai/compare.spec.ts` (ca "hộp So sánh với tên model dài") mở hộp ở cửa sổ 1280px và 1000px, giao diện sáng và tối, rồi đo khung: hai cột nằm trong lề của hộp và không chồng nhau, ô chọn, hàng nút và đoạn Tổng quan không rộng hơn cột, "5 giây" không bị phần tử khác che, nhãn dài có `…` và `title` đầy đủ. Trên mã trước T111, cả bốn ca đều fail.

## Chụp lại

```sh
npm run test:e2e --t111_shot=before -- tests/e2e/evidence/t111-compare-modal.spec.ts   # ảnh trước, vào before/ (chỉ xanh trên mã trước T111)
npm run test:e2e --t111_shot=after -- tests/e2e/evidence/t111-compare-modal.spec.ts    # ảnh sau, vào after/
```

Có thể dùng biến môi trường `T111_SHOT=before` hoặc `T111_SHOT=after` thay cho `--t111_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó.
