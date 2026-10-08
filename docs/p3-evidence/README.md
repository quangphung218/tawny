# Ảnh hiện trạng trước P3 (bản desktop)

Ảnh chụp bản Electron **trước khi sửa P3**, mỗi ảnh có khung đỏ quanh đúng phần tử lỗi. Mã khoảng trống (U1, U2, F1, F3) theo bản khảo sát P3; ca kiểm thử theo `docs/spec/ca-kiem-thu.csv`.

| Ảnh | Lỗi | Mã | Ca CSV |
| --- | --- | --- | --- |
| [`u1-home-thieu-ghi-chu-hom-nay.png`](u1-home-thieu-ghi-chu-hom-nay.png) | Xoá dữ liệu mẫu, bấm Ghi âm ngay rồi Dừng, về Trang chủ: mục "Hôm nay" báo lịch trống và "Gần đây" báo chưa có ghi chú, dù thẻ thống kê ở trên đếm 1 ghi chú. Ghi chú vừa ghi không hiện ở đâu trên Trang chủ. | U1 | — |
| [`f1-ten-tuan-anh.png`](f1-ten-tuan-anh.png) | Onboarding nhập tên "Quang", nhưng mọi đoạn lời thoại từ whisper.cpp đều ghi người nói là "Tuấn Anh" (tên mẫu). Người tạo ghi chú và chữ viết tắt TA cũng là tên mẫu. | F1 | OB-02 |
| [`f3-the-sap-hop-gia.png`](f3-the-sap-hop-gia.png) | Ngay sau onboarding, lúc 13:50 hiện thẻ "Sắp họp: Phỏng vấn Frontend – Lan Anh" lấy từ ghi chú mẫu, dù người dùng chưa kết nối lịch. | F3 | OB-07 |
| [`u2-loi-ollama-sai-huong-dan.png`](u2-loi-ollama-sai-huong-dan.png) | Không có Ollama, bấm Tóm tắt: hộp lỗi bảo chạy `OLLAMA_ORIGINS="*" ollama serve` "để trình duyệt gọi được", trong khi đây là bản desktop. | U2 | — |
| [`u2-chu-trinh-duyet.png`](u2-chu-trinh-duyet.png) | Màn Ghi âm của bản desktop ghi "Lưu trong trình duyệt trên máy này". | U2 | — |

## Chụp lại

```sh
P3_EVIDENCE=1 npx playwright test tests/e2e/evidence/p3-before.spec.ts
```

Spec `tests/e2e/evidence/p3-before.spec.ts` lấy mã nguồn ở commit trước P3 (biến `P3_BEFORE_REF`) bằng `git archive`, build vào thư mục tạm rồi mở Electron từ đó, nên vẫn chụp được hiện trạng cũ khi nhánh đã có bản sửa. Lời thoại lấy từ whisper-server giả `tests/e2e/electron/fake-whisper-server.mjs`. Ollama trỏ tới một cổng không có gì lắng nghe. Không đặt `P3_EVIDENCE` thì spec bị bỏ qua, nên `npm run test:e2e` không bị ảnh hưởng.
