# Dịch lời thoại sau cuộc họp với model thật (28/12/2026)

Báo cáo này đo việc dịch cả lời thoại của ghi chú (#287, mục 3 và 4). Các số đo là câu sai, thời gian và RAM trên một máy Mac.

## Cách đo

- Lệnh: `TRANSLATE_MODEL=<file .gguf> npm run test:translate-note` (`tests/wer/translate-note.test.ts`).
- Máy: Apple M2, 16 GB. Máy đang chạy thêm các app khác.
- Model dịch: `Hy-MT3-1.8B-Q4_K_M.gguf`. Model chép lời: `ggml-small-q5_1.bin`.
- Âm thanh: 20 câu mỗi thứ tiếng, giọng máy của macOS (Samantha, Kyoko, Linh).
- Test chạy đúng việc nền của app (`src/transcript/translate-note.ts`) và `electron/translate.ts`.
- `TEXT=1` bỏ bước chép lời và đưa thẳng chữ gốc, để tách lỗi dịch khỏi lỗi chép lời.

## Câu sai

Số câu sai hoặc lệch nghĩa trên 20 câu:

| Chiều | Từ âm thanh | Từ chữ gốc |
| --- | ---: | ---: |
| Anh → Việt | 2 | 1 |
| Nhật → Việt | 3 | 1 |
| Việt → Anh | 12 | 2 |

- **Chiều Việt → Anh không đạt.** 10 trong 12 câu sai vì lời thoại đã chép sai. Ví dụ: "họp" thành "hộp", nên bản dịch là "I'll start the box".
- Với chữ gốc đúng, hai câu Việt → Anh còn lệch:
  - "Mai gặp nhau ở văn phòng" mất chữ "ngày mai".
  - "trang cài đặt" thành "the setup page".
- Anh → Việt: "Can you share your screen" thành "… xem màn hình của mình".
- Nhật → Việt: tên "ミンドゥック" thành "Minduck". App nay nhận ra tên hai chữ viết liền. Đo lại thì câu này ghi đúng "Minh Đức".
- Mọi tên trong danh sách mà câu gốc viết đúng đều còn nguyên trong bản dịch. Bản dịch mất tên thì app bỏ và hiện câu gốc.
- Model hay dịch "thứ 6" thành "Saturday". App gửi kèm "thứ sáu" là "Friday" và bỏ bản dịch không có đúng thứ đó. Sau khi sửa, 7 câu thử có thứ trong tuần đều đúng.
- Người viết báo cáo tự đọc và chấm, chưa có người thứ hai chấm lại.

## Thời gian và RAM

| Phép đo | Kết quả |
| --- | ---: |
| 20 câu, kể cả lúc nạp model | 7 đến 16 giây |
| Một giờ lời thoại (476 dòng, 9.011 chữ, trộn ba thứ tiếng) | 6,9 phút |
| Dòng không có bản dịch trong một giờ lời thoại | 0 |
| RAM của `llama-server` (RSS) | 1.569 MB |
| Trong đó phần riêng của tiến trình | 206 MB |
| Mở ghi chú 1.800 dòng: không có bản dịch / song song (trung vị) | 27 / 32 ms |

Dòng cuối đo bằng `tests/e2e/translate-view.spec.ts` trên Chromium.

## Giới hạn

- Lời thoại một giờ được ghép từ 60 câu mẫu lặp lại, không phải một cuộc họp thật.
- Giọng máy khác giọng người thật. Chưa đo trên M1.
- Model chép lời lớn hơn giảm lỗi chép lời. Báo cáo này chưa đo điều đó.
