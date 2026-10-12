# Thử Cú Nốt 0.2 trên máy thật

Trang này là checklist thử tay các tính năng 0.2 trên bản đóng gói `CuNot.app`: âm thanh của máy trong Zoom/Meet, quyền macOS sau khi build lại, dán Slack, lịch Mac, thẻ app họp, bộ nhớ và CPU khi họp 60 phút có bật tách người nói. Mỗi mục ghi cách làm, kết quả mong đợi và ô Đạt/Không đạt; điền xong thì chép bảng tổng hợp ở cuối vào báo cáo.

## Mục lục

- [Chuẩn bị](#chuẩn-bị)
- [1. Âm thanh của máy trong Zoom hoặc Meet](#1-âm-thanh-của-máy-trong-zoom-hoặc-meet)
- [2. Quyền sau khi mở lại và build lại](#2-quyền-sau-khi-mở-lại-và-build-lại)
- [3. Dán bản tóm tắt vào Slack](#3-dán-bản-tóm-tắt-vào-slack)
- [4. Lịch có tài khoản Google](#4-lịch-có-tài-khoản-google)
- [5. Thẻ app họp đang dùng micro](#5-thẻ-app-họp-đang-dùng-micro)
- [6. Bộ nhớ và CPU khi họp 60 phút có tách người nói](#6-bộ-nhớ-và-cpu-khi-họp-60-phút-có-tách-người-nói)
- [Bảng tổng hợp](#bảng-tổng-hợp)

## Chuẩn bị

1. Máy Mac chip Apple, macOS 14.2 trở lên. Ghi phiên bản macOS: `sw_vers`.
2. Build và cài app: `npm install`, rồi `npm run dist:mac` ([desktop.md](../desktop.md#đóng-gói-và-chạy)). Lệnh in `✓ … có cunot-helper ở Contents/Resources/native/cunot-helper` và `✓ … có model tách người nói (SHA-256 khớp) và bin/sherpa-onnx-offline-speaker-diarization đã ký`. Cài `release/Cu-Not-<version>-arm64.dmg` vào Ứng dụng, xoá bản cũ nếu có.
3. Để macOS hỏi quyền từ đầu, xoá quyền cũ của app trước khi mở lần đầu:

   ```bash
   tccutil reset All app.cunot.desktop
   ```

4. Mở `CuNot`, qua 2 bước chào. Chọn model tóm tắt ở **Model AI** ([hướng dẫn](../huong-dan-su-dung.md#chọn-và-kết-nối-model-ai)).
5. Chuẩn bị: một tài khoản Zoom hoặc Google Meet và một người (hoặc máy thứ hai) nói ở đầu bên kia; Slack có kênh để dán thử; app Lịch của Mac đã thêm tài khoản Google có sự kiện trong hôm nay.

## 1. Âm thanh của máy trong Zoom hoặc Meet

Cách làm:

1. **Cài đặt** › **Micro và ghi âm** › **Nguồn thu**: chọn **Micro và âm thanh của máy**.
2. Vào cuộc họp Zoom (app) hoặc Meet (Chrome) có người bên kia nói. Đeo tai nghe hoặc để loa, cả hai đều được.
3. Trong Cú Nốt: **Ghi âm ngay**, qua hộp Kiểm tra trước khi ghi, bấm **Bắt đầu ghi**.
4. Ghi khoảng 2 phút, hai bên thay nhau nói. Bấm **Dừng ghi**, đợi lời thoại xong.
5. Mở màn **Ghi âm**, nghe lại file.

Mong đợi:

- Lần ghi đầu, macOS hiện hộp hỏi quyền thu âm thanh hệ thống cho Cú Nốt (không phải Terminal, không hỏi quyền Ghi màn hình). Ghi lại đúng chữ trên hộp.
- Thông báo "Đã bắt đầu ghi micro và âm thanh của máy.", không có "Không thu được âm thanh của máy…".
- File nghe được cả giọng mình và giọng người bên kia, kể cả khi đeo tai nghe.
- Lời thoại có đoạn mang tên mình (hoặc "Tôi") và đoạn "Người bên kia", đúng người nói ở phần lớn các đoạn.
- Cài đặt hệ thống › Quyền riêng tư và bảo mật › Ghi màn hình và âm thanh hệ thống có Cú Nốt đang bật.

Kết quả:

| Mục | Đạt | Không đạt | Ghi chú |
| --- | --- | --- | --- |
| Hộp hỏi quyền hiện, ghi tên app trên hộp | ☐ | ☐ | |
| Thông báo bắt đầu ghi kèm âm thanh của máy | ☐ | ☐ | |
| File có giọng người bên kia (loa) | ☐ | ☐ | |
| File có giọng người bên kia (tai nghe) | ☐ | ☐ | |
| Lời thoại chia Tôi / Người bên kia đúng | ☐ | ☐ | |

Không đạt thì chạy thêm phép đo tự động rồi gửi `docs/p4-evidence/results.json`:

```bash
P4_MACHINE=1 npx playwright test tests/e2e/evidence/p4-machine.spec.ts
```

Bước (a) của spec ghi kết quả `audio-tap --probe` và mức âm của helper khi phát `say`.

## 2. Quyền sau khi mở lại và build lại

Bản đóng gói ký ad-hoc: mỗi lần build, chữ ký đổi, macOS có thể không nhận quyền đã cấp.

Cách làm:

1. Sau mục 1 (đã cấp micro, âm thanh hệ thống) và mục 4 (đã cấp Lịch): thoát app bằng ⌘Q, mở lại, ghi 15 giây với nguồn **Micro và âm thanh của máy** trong lúc phát video có tiếng.
2. Chạy lại `npm run dist:mac` (không đổi code), cài đè vào Ứng dụng, mở app, ghi 15 giây như bước 1.
3. Sau bước 2, xem **Cài đặt** › **Lịch**: dòng dưới **Lịch trên máy Mac**.

Mong đợi:

- Bước 1: không có hộp hỏi quyền nào, file có tiếng từ loa.
- Bước 2: ghi lại macOS có hỏi lại quyền micro, âm thanh hệ thống, lịch hay không. Không hỏi mà file không có tiếng loa, hoặc lịch báo "macOS đang chặn quyền đọc lịch", là Không đạt.
- Không đạt ở bước 2: chạy `tccutil reset AudioCapture app.cunot.desktop` và `tccutil reset Calendar app.cunot.desktop`, mở lại app; macOS phải hỏi lại và cấp xong thì chạy được.

Kết quả:

| Mục | Đạt | Không đạt | Ghi chú (có hỏi lại quyền nào) |
| --- | --- | --- | --- |
| Thoát, mở lại: còn quyền | ☐ | ☐ | |
| Build lại: còn quyền âm thanh hệ thống | ☐ | ☐ | |
| Build lại: còn quyền Lịch | ☐ | ☐ | |
| Build lại: còn quyền micro | ☐ | ☐ | |
| Sau `tccutil reset`: hỏi lại và chạy được | ☐ | ☐ | |

## 3. Dán bản tóm tắt vào Slack

Cách làm:

1. Mở ghi chú của mục 1, bấm **Tóm tắt cuộc họp**, đợi xong.
2. Bấm **Xuất file** › **Sao chép để dán Slack**. App báo "Đã sao chép, dán vào Slack là xong.".
3. Dán vào ô soạn tin của một kênh Slack (app Slack trên Mac và Slack trên Chrome), chưa gửi, chụp màn hình.
4. Bấm **Xuất file** › **Sao chép Markdown**, dán vào một ghi chú hay file `.md` để so.

Mong đợi:

- Slack giữ định dạng: tên cuộc họp và tên các mục (Tổng quan, Điểm chính, Quyết định, Việc cần làm, Câu hỏi còn mở) in đậm, điểm chính là danh sách gạch đầu dòng, việc cần làm có ☐ hoặc ☑ và tên người phụ trách.
- Chữ tiếng Việt có dấu không lỗi, không lộ thẻ HTML hay dấu `*` thừa.

Kết quả:

| Mục | Đạt | Không đạt | Ghi chú |
| --- | --- | --- | --- |
| Dán vào app Slack đúng định dạng | ☐ | ☐ | |
| Dán vào Slack trên Chrome đúng định dạng | ☐ | ☐ | |
| Sao chép Markdown đúng | ☐ | ☐ | |

## 4. Lịch có tài khoản Google

Cách làm:

1. Trong app Lịch của Mac, kiểm tra tài khoản Google đã hiện sự kiện hôm nay. Tạo thêm một sự kiện bắt đầu sau khoảng 10 phút, có người tham dự.
2. Trong Cú Nốt: **Cài đặt** › **Lịch**, bật **Lịch trên máy Mac**. Chọn **Cho phép** khi macOS hỏi.
3. Xem Trang chủ và màn **Ghi chú**.
4. **Cài đặt** › **Tự phát hiện**: bật **Cuộc họp trong lịch**, **Nhắc trước** chọn 15 phút.
5. Đổi giờ sự kiện trong app Lịch, rồi quay lại cửa sổ Cú Nốt.

Mong đợi:

- Hộp hỏi quyền lịch của macOS hiện cho Cú Nốt. Sau khi cho phép, dòng dưới công tắc ghi "Đã kết nối · N lịch", N gồm cả lịch Google.
- Sự kiện hôm nay và ngày mai (trừ sự kiện cả ngày) thành ghi chú, đúng tên và giờ.
- Trước giờ họp tối đa 15 phút, thẻ "Sắp họp: …" hiện ở góc màn hình; bấm **Ghi âm** thì ghi vào đúng ghi chú đó.
- Đổi giờ sự kiện thì ghi chú chưa có nội dung cập nhật giờ mới khi quay lại cửa sổ.

Kết quả:

| Mục | Đạt | Không đạt | Ghi chú |
| --- | --- | --- | --- |
| Hộp hỏi quyền lịch hiện, cấp được | ☐ | ☐ | |
| Có sự kiện của tài khoản Google | ☐ | ☐ | |
| Thẻ "Sắp họp" và nút Ghi âm | ☐ | ☐ | |
| Đổi giờ sự kiện thì ghi chú cập nhật | ☐ | ☐ | |

## 5. Thẻ app họp đang dùng micro

Cách làm:

1. **Cài đặt** › **Tự phát hiện**: bật **App họp dùng micro**. Dòng dưới công tắc ghi "đang theo dõi".
2. Để Cú Nốt mở, không ghi. Lần lượt cho từng app bật micro rồi tắt hẳn: Zoom (vào phòng thử, bật mic), Microsoft Teams (cuộc gọi thử), Chrome (vào Google Meet, bật mic).
3. Với Zoom: bấm **Không hỏi với Zoom**, rồi cho Zoom bật micro lần nữa.
4. Đang ghi bằng Cú Nốt thì cho Chrome bật micro.
5. Vẫn đang ghi, rời phòng Google Meet (Chrome tắt micro). Lần đầu bấm **Ghi tiếp**; vào lại phòng rồi rời lần nữa và không bấm gì.

Mong đợi:

- Mỗi app bật micro thì trong vài giây thẻ hiện: "Zoom đang dùng micro", "Microsoft Teams đang dùng micro", "Google Chrome (có thể là Google Meet) đang dùng micro". Nút ghi **Không hỏi với Zoom**, **Không hỏi với Chrome**, nằm gọn trong thẻ.
- Bản thân Cú Nốt ghi âm không làm hiện thẻ.
- Sau **Không hỏi với Zoom**, Zoom bật micro không hiện thẻ; **Cài đặt** › **Tự phát hiện** có dòng **Không hỏi với** Zoom.
- Đang ghi thì không hiện thẻ.
- Rời phòng Meet khi đang ghi: thẻ "Cuộc họp có vẻ đã kết thúc" đếm ngược 30 giây. **Ghi tiếp** thì vẫn ghi; lần sau không bấm thì hết 30 giây tự dừng, có thông báo lý do, rồi tạo lời thoại và tóm tắt như bấm **Dừng ghi**.

Kết quả:

| Mục | Đạt | Không đạt | Ghi chú (mất bao lâu thẻ mới hiện) |
| --- | --- | --- | --- |
| Zoom | ☐ | ☐ | |
| Microsoft Teams | ☐ | ☐ | |
| Chrome / Google Meet | ☐ | ☐ | |
| Không hỏi với Zoom có tác dụng | ☐ | ☐ | |
| Không hiện khi đang ghi | ☐ | ☐ | |
| Rời Meet khi đang ghi: Ghi tiếp, rồi tự dừng sau 30 giây | ☐ | ☐ | |

## 6. Bộ nhớ và CPU khi họp 60 phút có tách người nói

Làm như [hop-60-phut.md](hop-60-phut.md), thêm tách người nói và đo cả tiến trình tách.

Cách làm:

1. **Cài đặt** › **Lời thoại**: bật **Tách người nói**. Nguồn thu là **Micro và âm thanh của máy**.
2. Mở `CuNot.app`, chạy đo bộ nhớ renderer trong Terminal ở thư mục repo:

   ```bash
   node scripts/mem-sample.mjs --every 60 --out mem-v02.csv
   ```

3. Ghi một cuộc họp online thật 60 phút có từ 3 người nói trở lên (ít nhất 2 người bên kia). Ghi RSS renderer ở phút 0, 15, 30, 60.
4. Bấm **Dừng ghi**. Trong lúc "Đang tạo lời thoại" rồi "Đang tách người nói", mở Terminal thứ hai và đo mỗi 10 giây mọi tiến trình của app (RSS tính bằng KB, `%cpu` cộng dồn các nhân). Tiến trình tách là dòng `sherpa-onnx-offline-speaker-diarization`:

   ```bash
   while true; do date +%T; ps -axo pid=,rss=,%cpu=,command= | grep -E 'CuNot|whisper-server|sherpa-onnx-offline-speaker-diarization' | grep -v grep; sleep 10; done
   ```

5. Xong thì dừng hai lệnh đo (Ctrl+C), mở `~/Library/Application Support/hootnote/logs/diarize.log`, chép dòng cuối.

Mong đợi:

- App không crash; thanh dưới lần lượt hiện "Đang tạo lời thoại", "Đang tách người nói", "Đang tóm tắt".
- Lời thoại có "Người bên kia 1", "Người bên kia 2"…, gần đúng số người thật.
- Tách người nói không chạy cùng lúc với whisper-server đang xử lý: CPU của tiến trình tách chỉ tăng sau khi whisper-server hạ CPU.
- RSS renderer ở phút 60 ≤ 1024 MB như buổi thử 60 phút.

Bảng ghi:

| Mốc | RSS renderer (MB) | Ghi chú |
| --- | --- | --- |
| Phút 0 | | |
| Phút 15 | | |
| Phút 30 | | |
| Phút 60 | | |

| Mục | Kết quả |
| --- | --- |
| Ngày thử, máy, macOS, RAM máy | |
| Số người thật / số người app tách được | |
| Thời gian tạo lời thoại | |
| Thời gian tách người nói | |
| Dòng cuối `diarize.log` (thời gian, số người, RSS, đỉnh RSS) | |
| RSS lớn nhất của tiến trình tách (từ `ps`) | |
| CPU lớn nhất của tiến trình tách và của whisper-server | |
| Máy có nóng, quạt, giật khi đang tách không | |

| Mục | Đạt | Không đạt | Ghi chú |
| --- | --- | --- | --- |
| Không crash, có lời thoại và tóm tắt | ☐ | ☐ | |
| Tách đúng số người bên kia (±1) | ☐ | ☐ | |
| Tách chạy sau whisper, không song song | ☐ | ☐ | |
| RSS renderer phút 60 ≤ 1024 MB | ☐ | ☐ | |

## Bảng tổng hợp

| Mục | Đạt | Không đạt | Ghi chú |
| --- | --- | --- | --- |
| 1. Âm thanh của máy trong Zoom/Meet | ☐ | ☐ | |
| 2. Quyền sau khi mở lại và build lại | ☐ | ☐ | |
| 3. Dán Slack | ☐ | ☐ | |
| 4. Lịch có tài khoản Google | ☐ | ☐ | |
| 5. Thẻ app họp | ☐ | ☐ | |
| 6. RAM/CPU họp 60 phút có tách người nói | ☐ | ☐ | |

| Thông tin | Giá trị |
| --- | --- |
| Ngày thử | |
| Máy, chip, RAM | |
| macOS | |
| Phiên bản app (`version` trong `package.json`), commit | |
| Model tóm tắt | |
