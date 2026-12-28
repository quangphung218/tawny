# Độ trễ lời thoại trực tiếp khi cắt sớm (29/12/2026)

Báo cáo này đo lời thoại trực tiếp sau hai thay đổi của #330: cắt sớm và gửi kèm câu trước. Báo cáo dành cho người sửa phần chép lời. Độ trễ là thời gian từ lúc một câu nói xong tới lúc chữ của câu hiện ra.

## Cách đo

- Lệnh: `LIVE_RUNS=5 npm run test:live-latency` (`tests/wer/live-latency.test.ts`).
- Máy: Apple M2, 16 GB. Load trung bình lúc đo dưới 8, trừ bản ghi 30 phút.
- Model: `ggml-small-q5_1.bin`, whisper-server đóng gói, có VAD như app.
- Âm thanh: 17 câu mỗi tiếng, giọng máy của macOS. Khoảng nghỉ cố định.
- Code cũ là commit d5cbeab. Mỗi ca chạy 5 lượt trên mỗi bản.
- Đồng hồ là đồng hồ ảo. Mỗi request chiếm đúng thời gian đo được của whisper-server.

## Thời gian nằm ở đâu

Với tiếng Việt nghỉ 0,45 giây trên code cũ, một câu trễ trung bình như sau:

| Phần | Code cũ (s) | Code mới (s) |
| --- | ---: | ---: |
| Chờ cắt đoạn | 2,4 | 0,5 |
| Chờ trong hàng đợi | 0,0 | 0,0 |
| Whisper chép | 0,9 | 0,9 |

Phần lớn thời gian là chờ cắt đoạn. Vì vậy thay đổi nằm ở chỗ cắt, không nằm ở whisper.

## Kết quả với model small

| Lời nói | Trung vị cũ (s) | Trung vị mới (s) | 95 % cũ (s) | 95 % mới (s) | WER cũ (%) | WER mới (%) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tiếng Việt, nghỉ 1,2 s | 1,7 | 1,3 | 1,8 | 1,4 | 6,2 | 6,2 |
| Tiếng Việt, nghỉ 0,45 s | 3,7 | **1,4** | 4,2 | 1,5 | 6,0 | **4,2** |
| Tiếng Việt, nghỉ 0,2 s | 3,8 | 3,5 | 6,0 | 6,0 | 4,8 | 4,8 |
| Tiếng Việt, nghỉ 0 s | 5,1 | 5,1 | 7,0 | 7,0 | 6,8 | 6,8 |
| Tiếng Anh, nghỉ 1,2 s | 1,6 | 1,2 | 1,7 | 1,6 | 0,3 | 0,3 |
| Tiếng Anh, nghỉ 0,45 s | 3,5 | **1,3** | 4,8 | 1,7 | 0,0 | 0,3 |
| Tiếng Anh, nghỉ 0,2 s | 4,1 | 4,0 | 5,6 | 5,5 | 0,0 | 0,0 |
| Tiếng Anh, nghỉ 0 s | 3,9 | 4,0 | 6,5 | 6,5 | 2,4 | 2,4 |
| Tiếng Việt, dừng 0,45 s giữa câu | 1,7 | 1,3 | 1,7 | 1,7 | 9,6 | 9,9 |
| Tiếng Anh, dừng 0,45 s giữa câu | 1,6 | 1,2 | 1,7 | 1,3 | 1,3 | 1,3 |
| Hai track, nói lần lượt | 1,6 | 1,2 | 1,7 | 1,3 | 4,7 | 4,7 |
| Hai track, cùng nói | 3,5 | 1,3 | 4,9 | 1,9 | 4,5 | 3,0 |
| Hai track, tiếng lọt vào micro | 2,9 | 1,3 | 4,2 | 1,3 | 0,0 | 0,0 |

Trong các lượt này, app không phải gửi lại đoạn nào.

Hai mục tiêu còn thiếu của #330 đã đạt:

- Trung vị với khoảng nghỉ 0,45 giây là 1,4 và 1,3 giây. Mục tiêu là 3 giây.
- WER tiếng Việt với khoảng nghỉ 0,45 giây là 4,2 %. Mốc trước #340 là 3,5 % khi có VAD, 5 lượt. Chênh 0,7 điểm, mục tiêu là 2 điểm.

Khi tắt VAD, tiếng Việt nghỉ 0,45 giây có trung vị 1,3 giây và WER 5,4 %. Mốc trước #340 khi tắt VAD là 4,2 %, chênh 1,2 điểm.

Một số ca không đổi vì không có khoảng nghỉ 400 ms: nghỉ 0,2 giây và không nghỉ. Tiếng Việt không nghỉ vẫn là 5,1 giây, hơn mục tiêu 5 giây như trước.

## Khoảng nghỉ ở giữa câu và giữa con số

Người nói có thể dừng 0,45 giây ở giữa câu hay giữa một con số. Nếu phần trước chỗ dừng đã dài 2 giây, app cắt ở đó. Whisper nghe riêng phần trước thì đặt dấu chấm ở cuối, và viết "100." khi người nói chưa đọc hết "120 triệu".

Request của phần sau nghe liền cả hai phần. App dùng lần nghe đó để sửa cuối dòng trước. App không sửa dòng mà người dùng đã sửa hay đang dùng.

Mỗi ca chạy 5 lượt trên code cũ và 5 lượt trên code mới. Cột "Số đúng" đếm con số đúng trong lời thoại sau khi dừng.

| Lời nói | Trung vị cũ → mới (s) | WER cũ → mới (%) | Dấu kết câu cũ → mới | Số đúng cũ → mới |
| --- | ---: | ---: | ---: | ---: |
| Tiếng Việt, nghỉ giữa hai câu | 3,7 → 1,4 | 5,9 → 4,2 | 14,4 → 17,0 trong 17 | |
| Tiếng Anh, nghỉ giữa hai câu | 3,5 → 1,3 | 0,0 → 0,3 | 17,0 → 17,0 trong 17 | |
| Tiếng Việt, dừng giữa câu | 1,7 → 1,3 | 9,6 → 9,9 | 17,0 → 17,6 trong 17 | |
| Tiếng Anh, dừng giữa câu | 1,6 → 1,2 | 1,3 → 1,3 | 17,0 → 17,0 trong 17 | |
| Tiếng Việt, nghỉ giữa con số | 1,7 → 1,3 | 1,1 → 1,1 | 5,0 → 5,0 trong 5 | 21/25 → 21/25 |
| Tiếng Anh, nghỉ giữa con số | 1,6 → 1,2 | 2,4 → 2,4 | 5,0 → 5,0 trong 5 | 17/25 → 17/25 |

- **Dấu phẩy.** Khi nghe liền, whisper hay đặt dấu phẩy giữa hai câu tiếng Việt đã hết. Bỏ dấu chấm theo dấu phẩy thì ca nghỉ giữa hai câu chỉ còn 5,6 trong 17 dấu kết câu. Vì vậy app chỉ bỏ dấu chấm khi lần nghe liền không có dấu câu ở chỗ cắt. Ngoại lệ là dấu phẩy giữa con số và đơn vị.
- **Còn sót.** Một câu tiếng Việt vẫn có thể thừa dấu chấm ("… nhưng không. lùi ngày …"), vì lần nghe liền có dấu phẩy ở đó. Trung bình 0,6 dấu mỗi lượt 17 câu.

## Model lớn thật

Lệnh: `LIVE_MODEL=ggml-large-v3-turbo-q5_0.bin LIVE_FAST_MODEL=ggml-small-q5_1.bin npm run test:live-latency`. Mỗi ca chạy 1 lượt. Hai whisper-server chạy trên một GPU như trong app.

App bắt đầu bằng model lớn. Khi model lớn không theo kịp, app chuyển sang model nhỏ tới hết bản ghi. Sau khi dừng, app chép lại cả file bằng model lớn.

| Lời nói | Trung vị (s) | 95 % (s) | WER trực tiếp (%) | WER sau khi chép lại (%) |
| --- | ---: | ---: | ---: | ---: |
| Tiếng Việt, nghỉ 1,2 s | 1,5 | 4,4 | 4,9 | 1,2 |
| Tiếng Việt, nghỉ 0,45 s | 1,6 | 5,5 | 2,5 | 1,2 |
| Tiếng Việt, nghỉ 0,2 s | 4,1 | 8,0 | 3,7 | 1,9 |
| Tiếng Việt, nghỉ 0 s | 6,1 | 8,4 | 3,7 | 1,9 |
| Tiếng Anh, nghỉ 1,2 s | 1,2 | 3,9 | 0,0 | 0,0 |
| Tiếng Anh, nghỉ 0,45 s | 1,3 | 4,6 | 0,7 | 0,0 |
| Tiếng Anh, nghỉ 0,2 s | 4,4 | 7,8 | 0,0 | 0,0 |
| Tiếng Anh, nghỉ 0 s | 4,9 | 9,4 | 1,3 | 0,0 |

- Cả 8 ca đều chuyển sang model nhỏ. Chép lại một bản ghi khoảng một phút mất 8 đến 14 giây.
- Không nghỉ: mức 95 % là 8,4 và 9,4 giây, hơn mục tiêu 8 giây. Các câu chậm nằm ở đầu bản ghi, lúc app còn dùng model lớn.

## Bản ghi 30 phút

Lệnh: `LIVE_MINUTES=30 LIVE_ONLY=vi npm run test:live-latency`. Bản ghi tiếng Việt có 550 câu, các khoảng nghỉ xen nhau. Đồng hồ là đồng hồ ảo, nên bài đo không kiểm bộ nhớ của app sau 30 phút.

| Số đo | Kết quả |
| --- | ---: |
| Số request | 405 |
| Tiếng nói không được gửi | 0,00 s |
| Hàng đợi trống sau khi dừng | 0,0 s |
| Trung vị | 1,7 s |
| Mức 95 % | 5,6 s |
| Chậm nhất | 6,7 s |
| WER | 5,5 % |

Load 1 phút lúc đo xong là 24,6, load 15 phút là 6,7. Không rõ tiến trình nào gây ra.

## CPU của màn đang ghi (#329)

Bài đo so app trước màn đang ghi mới (commit 868d3ec) với bản này. App Electron thật chạy ở cửa sổ 1280 × 820, model small. Mỗi bản chạy 3 lượt xen kẽ trên cùng một file, mỗi lượt 178 giây. Load trung bình dưới 4.

| Lượt | CPU cũ (s) | CPU mới (s) | Trung vị cũ (s) | Trung vị mới (s) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 68,9 | 64,8 | 1,92 | 1,53 |
| 2 | 77,0 | 63,2 | 1,92 | 1,55 |
| 3 | 76,2 | 62,8 | 1,93 | 1,55 |

- CPU là thời gian CPU của renderer cộng tiến trình GPU. Bản mới không cao hơn bản cũ ở lượt nào.
- Trung vị là độ trễ câu tới chữ trong app thật. Bài đo tìm được 29 đến 36 trong 49 câu, vì whisper viết khác hai chữ cuối của các câu còn lại.
- Issue đặt file 5 phút. Bài đo dùng 3 phút đầu của file 5 phút.
- Khi im lặng và khi tạm dừng, sóng vẽ 0 khung (`live-screen.spec.ts`, check 13). Chưa đo khi cửa sổ bị ẩn.

## Đã thử và không dùng

- `beam_size` 5 và gửi chữ của câu trước làm `prompt`: WER không giảm.
- Gửi kèm tới 12 hay 20 giây: chậm hơn, WER không giảm.
- Chờ đoạn đủ 2,5 giây mới cắt sớm: WER 3,6 %, nhưng mức 95 % lên 4,7 giây.

## Giới hạn

- Giọng máy đọc đều và rõ hơn người thật. Phòng họp thật có tiếng ồn.
- Tiếng lọt vào micro là tiếng giả, chưa đo với loa thật.
- Chưa đo dịch trực tiếp với bản này. Máy đo không có model dịch.
