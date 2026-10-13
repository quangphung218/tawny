# Ảnh bằng chứng P13: menubar, popup nổi và tự dừng ghi

Ảnh chụp từ vỏ Electron (`CU_NOT_HELPER` trỏ tới helper giả, Zoom giả bật/tắt micro, micro giả, giờ đóng băng 09:15), cửa sổ chính 1280x820. Khung nét đứt đỏ là chỗ đã đổi; khung xanh là phần mới trong ảnh trước/sau.

| Ảnh | Đã sửa gì |
| --- | --- |
| *(không có ảnh trước)* | Thẻ "Cuộc họp có vẻ đã kết thúc" đếm ngược 30 giây kèm Ghi tiếp / Dừng ghi chưa từng được chụp trong `docs/*-evidence/`, nên không có ảnh trước cho cảnh này. |
| `tu-dung-3-giay.png` | Đang ghi, Zoom tắt micro: 3 giây sau app tự dừng ghi, không còn thẻ đếm ngược 30 giây và nút Ghi tiếp; chỉ còn toast "Mình đã tự dừng ghi vì Zoom đã tắt micro." (khoanh đỏ). Hộp "Xem lại bản ghi" phía sau hiện vì spec tắt Tự xử lý sau khi ghi. |
| `popup-sang.png` | Cửa sổ chính đã đóng, Zoom bật micro: popup nổi mới ở góc phải trên màn hình (giao diện sáng, phóng 2 lần, đặt trên nền giả màn hình), khoanh đỏ hai nút Ghi âm và Bỏ qua. |
| `popup-toi.png` | Như trên, giao diện tối: popup theo giao diện của cửa sổ chính. |
| `cai-dat-popup-truoc-sau.png` | Cài đặt › Tự phát hiện: trái là trước, vạch đỏ chỗ chưa có gì; phải là sau, khoanh xanh dòng mới "Popup nổi khi vào họp" (mặc định bật) ngay dưới App họp dùng micro. |

Ảnh trước của Cài đặt dựng lại từ cùng màn sau khi gỡ dòng "Popup nổi khi vào họp" khỏi trang: ngoài dòng đó, mục Tự phát hiện không đổi.

Icon menubar (Tray) và menu của nó nằm ngoài trang web nên Playwright không chụp được. Kiểm trên máy thật theo [thu-nghiem/hop-60-phut.md](../thu-nghiem/hop-60-phut.md#kiểm-menubar-popup-và-tự-dừng): đồng hồ cạnh icon khi đang ghi, menu Dừng ghi, popup không lấy focus của Zoom.

## Chụp lại

```sh
npm run test:e2e --p13_shot=1 -- tests/e2e/evidence/p13-menubar-popup.spec.ts
```

Có thể dùng biến môi trường `P13_SHOT=1` thay cho `--p13_shot=1`. Không đặt thì spec bị skip, nên `npm run test:e2e` không ghi đè ảnh.
