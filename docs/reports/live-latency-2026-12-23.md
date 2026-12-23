# Độ trễ lời thoại trực tiếp (23/12/2026)

Báo cáo này đo độ trễ của lời thoại trực tiếp trước và sau #330. Độ trễ là thời gian từ lúc một câu nói xong tới lúc chữ của câu hiện ra.

## Cách đo

- Lệnh: `LIVE_RUNS=5 npm run test:live-latency` (`tests/wer/live-latency.test.ts`).
- Máy: Apple M2, 16 GB. Issue đặt mục tiêu cho M1, máy đó chưa được đo.
- Model: `ggml-small-q5_1.bin`, whisper-server đóng gói, có VAD.
- Âm thanh: 17 câu mỗi tiếng, giọng máy của macOS (Linh, Samantha), khoảng 45 đến 65 giây mỗi lượt. Khoảng nghỉ giữa hai câu cố định.
- Test dùng `LiveSession` thật của app và một đồng hồ ảo. Mỗi request chiếm đúng thời gian đo được của whisper-server.

## Kết quả với model small

Mỗi ca chạy 5 lượt trên code cũ và 5 lượt trên code mới. Hai ca có dấu * chạy 1 lượt.

| Lời nói | Trung vị cũ (s) | Trung vị mới (s) | 95 % cũ (s) | 95 % mới (s) | WER cũ (%) | WER mới (%) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tiếng Việt, nghỉ 1,2 s * | 1,9 | 1,8 | 2,4 | 2,4 | 7,4 | 7,4 |
| Tiếng Việt, nghỉ 0,45 s | 12,2 | 4,1 | 26,1 | 5,1 | 4,2 | 6,0 |
| Tiếng Việt, nghỉ 0,2 s | 13,7 | 3,8 | 25,0 | 6,0 | 6,0 | 4,8 |
| Tiếng Việt, nghỉ 0 s | 14,7 | 5,1 | 25,6 | 7,0 | 6,0 | 6,8 |
| Tiếng Anh, nghỉ 1,2 s * | 1,7 | 1,7 | 2,3 | 2,3 | 0,0 | 0,0 |
| Tiếng Anh, nghỉ 0,45 s | 13,8 | 3,6 | 24,8 | 4,8 | 5,6 | 0,0 |
| Tiếng Anh, nghỉ 0,2 s | 13,4 | 4,2 | 24,0 | 5,6 | 1,3 | 0,0 |
| Tiếng Anh, nghỉ 0 s | 11,6 | 4,0 | 24,1 | 6,5 | 0,0 | 2,4 |

Nhận xét:

- Nói liền mạch (nghỉ 0,45 giây trở xuống): trung vị giảm từ 11,6–14,7 giây còn 3,6–5,1 giây. Mức 95 % giảm từ khoảng 25 giây còn nhiều nhất 7,0 giây.
- Nghỉ 1,2 giây: mọi dòng giống hệt code cũ, cả chữ và mốc thời gian (22 dòng tiếng Việt, 20 dòng tiếng Anh).
- Hàng đợi rỗng trong vòng 0,5 giây sau khi dừng.

Hai mục tiêu của #330 chưa đạt trọn:

- **Trung vị.** Tiếng Việt không nghỉ là 5,1 giây (mục tiêu 5 giây). Nghỉ 0,45 giây là 4,1 và 3,6 giây (mục tiêu 3 giây cho lời nói có nghỉ). App chỉ tìm chỗ cắt khi đoạn dài từ 6 giây. Cắt sớm hơn thì câu có khoảng nghỉ ngắn bên trong bị chia khác hôm nay.
- **WER.** Tiếng Anh không nghỉ tăng 2,4 điểm (mục tiêu 2 điểm). Whisper tự thêm chữ khi câu bị cắt dở ("asked for more" thay cho "asked for"). Các ca khác tăng nhiều nhất 1,8 điểm hoặc giảm.

Đã thử lặp lại 1 giây âm thanh cả khi cắt ở khoảng nghỉ dưới 300 ms. Tiếng Anh không nghỉ giảm 0,3 điểm, nhưng tiếng Việt nghỉ 0,2 giây tăng 1,6 điểm. Vì vậy app không dùng cách này.

## Kết quả khi model đang chọn chậm

Máy đo không có model lớn. Test giả model lớn: mỗi request tới model đang chọn tốn thêm 5 giây (`LIVE_SLOW_MS=5000`). App chuyển sang model nhỏ theo đúng luật của `LiveModel`. Mỗi ca chạy 1 lượt.

| Lời nói | Trung vị (s) | 95 % (s) | WER (%) |
| --- | ---: | ---: | ---: |
| Tiếng Việt, nghỉ 0,45 s | 4,1 | 5,3 | 6,2 |
| Tiếng Việt, nghỉ 0 s | 5,5 | 7,0 | 4,3 |
| Tiếng Anh, nghỉ 0,45 s | 3,7 | 5,4 | 0,0 |
| Tiếng Anh, nghỉ 0 s | 4,8 | 6,9 | 1,3 |

Tiếng Việt không nghỉ có trung vị 5,5 giây, hơn mục tiêu 5 giây. Tiếng Anh không nghỉ là 4,8 giây.

## Kết quả với hai track (#287)

Bản ghi hai kênh có hai track, "Bạn" nói tiếng Việt và "Người khác" nói tiếng Anh. Mỗi track 10 câu, khoảng nghỉ 0,45 giây. Hai track dùng chung một whisper-server. Mỗi ca chạy 1 lượt với model small.

| Lời nói | Trung vị (s) | 95 % (s) | WER Bạn (%) | WER người khác (%) |
| --- | ---: | ---: | ---: | ---: |
| Nói lần lượt | 1,9 | 2,3 | 10,2 | 0,0 |
| Cùng nói | 3,6 | 5,0 | 8,2 | 0,0 |
| Chỉ người khác nói, tiếng lọt vào micro | 3,3 | 4,7 | không có dòng nào | 0,0 |

Bản ghi chỉ có micro không đổi: ca nghỉ 1,2 giây ra cùng chữ và cùng mốc thời gian với code trước #287. Tiếng lọt vào là tiếng giả (trễ 90 và 130 mili giây), chưa đo với loa thật.

## Giới hạn

- Chưa đo với `large-v3-turbo-q5_0` thật. Hai server chạy cùng lúc trên một GPU có thể chậm hơn số ở trên.
- Giọng máy đọc đều và rõ hơn người thật. Phòng họp thật có tiếng ồn và nhiều người nói cùng lúc.
