# Dịch trực tiếp với model thật (28/12/2026)

Báo cáo này đo dịch trực tiếp tiếng Anh sang tiếng Việt (#287) trên một máy Mac. Độ trễ là thời gian từ lúc một câu nói xong tới lúc chữ hiện ra.

## Cách đo

- Lệnh: `TRANSLATE_MODEL=<file .gguf> npm run test:translate-latency` (`tests/wer/translate-latency.test.ts`).
- Máy: Apple M2, 16 GB. Máy đang chạy thêm các app khác.
- Model dịch: `Hy-MT3-1.8B-Q4_K_M.gguf`. Model chép lời: `ggml-small-q5_1.bin`.
- Âm thanh: 20 câu tiếng Anh, giọng máy Samantha của macOS, đưa vào kênh "Người khác".
- Test dùng `LiveSession`, `Translator` và `electron/translate.ts` của app, theo thời gian thực. Mỗi ca chạy 1 lượt.

## Kết quả

| Lời nói | Dịch | Chép: trung vị / 95 % (s) | Dịch: trung vị / 95 % / chậm nhất (s) | GPU trung bình (%) | Whisper mỗi đoạn (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| 20 câu, nghỉ 1,2 s | không | 1,6 / 1,9 | – | 47 | 830 |
| 20 câu, nghỉ 1,2 s | có | 1,7 / 1,8 | 2,1 / 2,4 / 2,6 | 57 | 836 |
| Nói liền 60 s | không | 4,1 / 7,4 | – | 41 | 947 |
| Nói liền 60 s | có | 4,3 / 7,4 | 5,2 / 8,5 / 11,0 | 61 | 1006 |

Mục tiêu là trung vị 3 giây và 95 % dưới 5 giây:

- **Có nghỉ: đạt.**
- **Nói liền: không đạt.** Riêng chép lời đã mất 4,3 giây (trung vị) và 7,4 giây (95 %). Model dịch thêm 0,7 giây (trung vị).

Bật dịch làm chép lời chậm thêm 0,1 đến 0,2 giây (trung vị). Mức 95 % không tăng.

RAM của `llama-server`: khoảng 1,5 GB (RSS). Trong đó khoảng 220 MB là phần riêng của tiến trình, phần còn lại chủ yếu là file model đang map. Lần nạp model đầu tiên mất 9,2 giây. Các lần sau mất 0,5 đến 1,1 giây.

## Chất lượng

- Có nghỉ: cả 20 câu đúng ý. Whisper cắt 3 câu thành hai dòng, nên mỗi dòng dịch riêng và đọc bị rời.
- Nói liền: whisper cắt giữa câu nhiều hơn. Trong 41 dòng, 3 dòng sai hoặc lệch nghĩa, và một số dòng khác đọc bị rời:

  - "The" thành "Bản gốc: The". App nay bỏ câu trả về kiểu này và giữ câu gốc.
  - "Michael will call the partner about the new" thành "… về việc mới này".
  - "asked for three more days to run every" thành "… để vận hành mỗi".
- Người viết báo cáo tự đọc và chấm, chưa có người thứ hai chấm lại.

## Giới hạn

- Giọng máy dễ chép hơn giọng người thật. Chưa đo với cuộc họp thật.
- Chưa đo trên M1, Windows và Linux.
- Đề bài dài nhất app gửi được vẫn vừa ngữ cảnh 2048 token. Với đề bài giả đó, model trả lại danh sách tên thay cho bản dịch.
