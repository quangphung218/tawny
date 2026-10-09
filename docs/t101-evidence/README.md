# Ảnh trước/sau T101: Lưu cấu hình Gemini làm vỡ khung app

Ảnh chụp cả cửa sổ 1280x800 ngay sau khi bấm Lưu ở khối Tóm tắt và hỏi đáp của màn Model AI. Luồng chụp: chọn Google, dán key giả, bấm Kết nối (API liệt kê model của Gemini là endpoint giả qua `page.route`), bấm nhãn "Model", chọn `gemini-2.5-flash`, bấm Lưu. Khung nét đứt khoanh chỗ cần nhìn. Thư mục `before/` là mã trước T101, `after/` là sau khi sửa.

| Ảnh | Trước | Sau |
| --- | --- | --- |
| `gemini-luu-1280x800.png` | Cả khung app bị cuộn lên 464px: thanh bên cắt ngang ở 336px, phía dưới là mảng trống không cuộn về được (giống ảnh lỗi từ bản đóng gói `CuNot.app`). | Thanh bên và vùng nội dung kéo tới đáy cửa sổ, trang không bị cuộn. |

## Nguyên nhân

Ở độ rộng từ 1024px, khung app khoá trang (`html, body { overflow: hidden }`), chỉ `.main` và `.sidebar` tự cuộn. Ô chọn tự vẽ (`src/core/select.ts`) giữ `<select>` gốc ẩn bằng `position: absolute`. `.main` không phải phần tử định vị nên select ẩn lấy khung là cả trang: nó thoát khỏi vùng cuộn của `.main` và làm trang cao hơn cửa sổ (ở màn Model AI là 1264px so với cửa sổ 800px).

`overflow: hidden` chỉ chặn người dùng cuộn. Khi select ẩn nhận focus, trình duyệt vẫn cuộn trang để đưa nó vào tầm nhìn. Select ẩn nhận focus khi người dùng bấm nhãn "Model" (nhãn `for=` trỏ vào select), trước khi `core/select.ts` chuyển focus sang combobox. Trang cuộn tới hết phần thừa (464px) và ở yên đó sau khi Lưu.

Đã tái hiện trên cả Chromium (Playwright, bản web với cầu nối desktop giả) và Electron (`electron/main.ts`, handler `cu-not:ai-connect` giả). Lỗi xảy ra với mọi nhà cung cấp có ô Model: Google, OpenAI, Anthropic, Ollama, LM Studio. Bấm Lưu bằng chuột hay bàn phím mà không bấm nhãn "Model" không làm trang cuộn trong các lần chạy thử, nhưng trang vẫn thừa 464px để cuộn tới.

## Cách sửa

`src/styles/states.css`, chỉ ở độ rộng từ 1024px:

- `.main, .sidebar { position: relative; }`: phần tử `position: absolute` bên trong nằm lại trong vùng cuộn của chúng.
- `body > .sr-only { top: 0; }`: vùng đọc màn hình `#sr-live` nằm sau khung app (cao đúng `100vh`) nên cũng thò ra 1px.

Năm file CSS tách từ prototype giữ nguyên văn (xem `tests/unit/prototype-source.test.ts`).

## Kiểm thử

`tests/e2e/ai/save-layout.spec.ts` chạy luồng trên với năm nhà cung cấp, rồi kiểm trang không cuộn, không còn phần thừa để cuộn tới, thanh bên và vùng nội dung phủ từ đỉnh tới đáy cửa sổ. Trên mã trước T101, cả năm ca đều fail.

## Chụp lại

```sh
npm run test:e2e --t101_shot=before -- tests/e2e/evidence/t101-save-layout.spec.ts   # ảnh trước, vào before/ (chỉ xanh trên mã trước T101)
npm run test:e2e --t101_shot=after -- tests/e2e/evidence/t101-save-layout.spec.ts    # ảnh sau, vào after/
```

Có thể dùng biến môi trường `T101_SHOT=before` hoặc `T101_SHOT=after` thay cho `--t101_shot`. Không đặt thì spec bị skip, nên `npm run test:e2e` không chạy nó.
