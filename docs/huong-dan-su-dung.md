# Hướng dẫn sử dụng Tawny

Tawny ghi âm cuộc họp, chuyển lời nói thành chữ và tóm tắt thành ý chính, quyết định, việc cần làm. Trang này hướng dẫn cài app trên Mac, cấp quyền, chọn model AI và dùng từng màn hình.

## Mục lục

- [Cài app](#cài-app)
- [Mở lần đầu](#mở-lần-đầu)
- [Cấp quyền micro và âm thanh của máy](#cấp-quyền-micro-và-âm-thanh-của-máy)
- [Chọn và kết nối model AI](#chọn-và-kết-nối-model-ai)
- [Ghi âm cuộc họp](#ghi-âm-cuộc-họp)
- [Lịch và nhắc ghi âm](#lịch-và-nhắc-ghi-âm)
- [Tải file ghi âm có sẵn lên](#tải-file-ghi-âm-có-sẵn-lên)
- [Lời thoại](#lời-thoại)
- [Bản tóm tắt](#bản-tóm-tắt)
- [Việc cần làm](#việc-cần-làm)
- [Hỏi về cuộc họp](#hỏi-về-cuộc-họp)
- [Viết tài liệu](#viết-tài-liệu)
- [Gửi ghi chú cho agent trên máy](#gửi-ghi-chú-cho-agent-trên-máy)
- [Ảnh và sơ đồ trong ghi chú](#ảnh-và-sơ-đồ-trong-ghi-chú)
- [Thư mục, nhãn và mẫu ghi chú](#thư-mục-nhãn-và-mẫu-ghi-chú)
- [Tìm kiếm và Tìm nhanh (⌘K)](#tìm-kiếm-và-tìm-nhanh-k)
- [Phím tắt](#phím-tắt)
- [Xuất và xoá dữ liệu](#xuất-và-xoá-dữ-liệu)
- [Cài đặt](#cài-đặt)
- [Xử lý sự cố](#xử-lý-sự-cố)

## Cài app

Tawny hiện là bản thử nghiệm cho Mac chip Apple (M1 trở lên). Bản này chưa được Apple xác nhận, nên chỉ mở được trên chính máy đã tạo ra file cài. Chép file cài sang máy khác thì macOS sẽ chặn.

1. Mở file `Tawny-<phiên bản>-mac-arm64.dmg`. Một cửa sổ hiện ra có biểu tượng app.
2. Kéo biểu tượng `Tawny` vào thư mục Ứng dụng (Applications).

Trong thư mục Ứng dụng, app có tên `Tawny`. Khi mở, cửa sổ và các thông báo đều hiện tên Tawny.

## Mở lần đầu

![Trang chủ: cuộc họp hôm nay, ghi chú gần đây và việc cần làm](media/vi-home.png)

Mở `Tawny` trong thư mục Ứng dụng. Lần đầu có bốn bước:

1. **Bước 1 / 4**: "Xin chào, mình là Tawny!". Gõ tên vào ô "Mình nên gọi bạn là gì?" (không bắt buộc), bấm **Tiếp tục**.
2. **Bước 2 / 4**: "Dữ liệu của bạn ở đâu". Đọc 7 điều về quyền riêng tư, tích ô **Tôi đã đọc và đồng ý**, rồi bấm **Đồng ý và tiếp tục**.
3. **Bước 3 / 4**: thử micro. Bấm **Thử micro** rồi nói vài câu. Micro bị chặn thì app chỉ chỗ bật quyền. Bấm **Để sau** để bỏ qua.
4. **Bước 4 / 4**: AI tóm tắt. App tìm Ollama hoặc LM Studio trên máy; bấm một model để dùng. Bấm **Bắt đầu dùng Tawny**, hoặc **Để sau, bắt đầu dùng Tawny** nếu muốn chọn model sau.

Bước nào bỏ qua thì thẻ "Bắt đầu với Tawny" ở Trang chủ ghi lại cho tới khi bạn làm xong.

Sau đó app mở Trang chủ với vài ghi chú mẫu để bạn xem thử. Dải "Đang xem dữ liệu mẫu" ở đầu trang có nút **Xoá dữ liệu mẫu**. Ghi chú bạn tự tạo không bị xoá.

Thẻ "Bắt đầu với Tawny" dẫn bạn qua 3 bước: ghi âm thử, tóm tắt ghi chú vừa ghi, xem việc cần làm. Bấm **Ẩn hướng dẫn** nếu không cần.

Chưa chọn model AI thì ghi xong Tawny tự làm **tóm tắt nhanh** ngay trên máy: chọn câu chính, quyết định và việc cần làm từ lời thoại, có nhãn "Tóm tắt nhanh trên máy, chưa dùng AI". Muốn tóm tắt tốt hơn thì chọn model AI ([Chọn và kết nối model AI](#chọn-và-kết-nối-model-ai)) rồi bấm **Tóm tắt lại bằng AI**.

## Cấp quyền micro và âm thanh của máy

### Micro

Lần đầu bạn ghi âm, macOS hỏi Tawny có được dùng micro không. Chọn **Cho phép**.

Hộp này do macOS vẽ, script chụp ảnh không chụp được. Trên máy để tiếng Anh, hộp trông như sau (máy để tiếng Việt thì nút là **Không cho phép** và **Cho phép**):

> **"Tawny" would like to access the microphone.**
> Tawny uses the microphone to record your meetings. Recordings stay on this Mac.
> [ Don't Allow ]  [ Allow ]

Hộp xin quyền âm thanh của máy và lịch có cùng bố cục, chỉ khác câu giải thích: Tawny thu âm thanh của máy khi bạn ghi với nguồn "Micro và âm thanh của máy"; Tawny đọc lịch trên máy để nhắc ghi âm và đặt tên ghi chú.

Lỡ bấm từ chối thì:

1. Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Micro.
2. Bật Tawny.
3. Thoát hẳn Tawny bằng ⌘Q rồi mở lại.

### Âm thanh của máy (Zoom, Meet, Teams…)

Mặc định Tawny chỉ ghi từ micro. Với cuộc họp online, bạn có thể thu thêm tiếng của người khác phát ra từ loa:

1. Vào **Cài đặt** › **Micro và ghi âm** › **Nguồn thu**, chọn **Micro và âm thanh của máy**. Bạn cũng chọn được ngay trong hộp "Kiểm tra trước khi ghi".
2. Lần đầu ghi với nguồn này, macOS hỏi Tawny có được thu âm thanh hệ thống không. Chọn **Cho phép**.
3. Khi ghi đúng, app báo "Đã bắt đầu ghi micro và âm thanh của máy.".

Cần macOS 14.2 trở lên. App báo "Không thu được âm thanh của máy. Mình chỉ ghi từ micro." thì:

1. Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Ghi màn hình và âm thanh hệ thống.
2. Bật Tawny. Kiểm tra Tawny cũng đang bật ở mục Micro.
3. Thoát hẳn app (⌘Q) rồi mở lại.

Đang ghi mà âm thanh của máy bị ngắt thì app báo "Âm thanh của máy bị ngắt. Vẫn ghi tiếp từ micro." và vẫn ghi tiếp.

Xem trạng thái quyền trong app: **Cài đặt** › **Nâng cao** › **Quyền của app**.

### Lịch

Lần đầu bật **Cài đặt** › **Lịch** › **Lịch trên máy Mac**, macOS hỏi Tawny có được truy cập lịch không. Chọn **Cho phép**. Lỡ bấm từ chối thì dòng dưới công tắc ghi "macOS đang chặn quyền đọc lịch": mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Lịch, bật Tawny rồi quay lại app. Cách dùng: [Lịch và nhắc ghi âm](#lịch-và-nhắc-ghi-âm).

## Chọn và kết nối model AI

![Màn Model AI khi đã kết nối Ollama](media/vi-ai-models.png)

Mở **Model AI** ở thanh bên. Màn này có hai khối:

- **Bước 1 · Chuyển giọng nói thành chữ**: dùng whisper.cpp chạy ngay trên máy. Bản cài không kèm model chép lời: tải một model trong danh sách một lần (nên dùng **small-q5_1**, khoảng 190 MB; thẻ Bắt đầu ở Trang chủ cũng có nút tải). Model tải đầu tiên được dùng ngay. Tải được tạm dừng và tiếp tục; đang tải mà tắt app thì mở lại app tải tiếp. Muốn chép lời chính xác hơn hay nhanh hơn thì tải model khác, rồi bấm **Dùng model này**.
  - Chưa tải model vẫn ghi âm được: ghi chú chờ ("Chờ model chép lời") và tự có lời thoại khi tải xong.
  - Model nằm ở `~/Library/Application Support/Tawny/models/whisper` (cỡ: tiny 75 MB, base 60 MB, small 190 MB, medium 540 MB, large-v3-turbo-q5_0 550 MB, large-v3-turbo 1,6 GB). Xoá bằng nút **Xoá** trong danh sách; model đang dùng thì chọn model khác trước.
  - **Máy không có mạng?** Tải file model ở máy khác từ [trang model của whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp/tree/main) (ví dụ `ggml-small-q5_1.bin`), chép sang (USB, thư mục chia sẻ), rồi bấm **Nhập file model…** dưới danh sách. Tawny so file với danh sách (SHA-256) rồi chép vào thư mục model; file hỏng hay khác phiên bản bị từ chối và không chép gì. File bị đổi tên khi chép vẫn được nhận ra theo nội dung. Chưa dùng model nào thì model vừa nhập được dùng ngay. Model `ggml-*.bin` không có trong danh sách vẫn được chép, và chỉ được dùng khi chưa chọn model nào khác.
- **Bước 2 · Tóm tắt và hỏi đáp**: bạn phải tự chọn. App không chọn sẵn model nào.

<img src="media/vi-whisper-models.png" width="390" alt="Bản desktop, Bước 1 › Model: các model whisper kèm dung lượng, chất lượng, tốc độ và nút Tải về">

Tawny hỗ trợ các nhà cung cấp sau cho tóm tắt và hỏi đáp:

| Nhà cung cấp | Chạy ở đâu | Cần gì |
| --- | --- | --- |
| Ollama | Trên máy bạn | Cài app Ollama và tải một model |
| LM Studio | Trên máy bạn | Cài LM Studio, tải model, bật máy chủ |
| Google (Gemini), OpenAI, Anthropic | Trên mạng | API key (mã truy cập) lấy ở trang của nhà cung cấp |

### Riêng tư: trên máy hay trên mạng

- **Model trên máy** (Ollama, LM Studio): ghi chú và lời thoại không rời khỏi máy. Chạy được cả khi mất mạng. Máy cần đủ mạnh để chạy model.
- **Model trên mạng** (Gemini, OpenAI, Anthropic): mỗi lần tóm tắt hoặc hỏi đáp, ghi chú tay và lời thoại của cuộc họp được gửi lên máy chủ của nhà cung cấp bạn chọn. Nhà cung cấp tính phí theo lượng chữ gửi và nhận, trừ vào tài khoản gắn với API key của bạn. Chỉ dùng khi bạn chấp nhận điều đó, nhất là với cuộc họp có thông tin nhạy cảm.

Công tắc **Chỉ trên máy** ở đầu màn Model AI bật sẵn. Khi bật, các model trên mạng bị khoá (nhãn "Đang khoá").

### Dùng Ollama (khuyên dùng)

1. Tải và cài Ollama tại [ollama.com/download](https://ollama.com/download).
2. Tải một model. Mở ứng dụng Terminal, gõ lệnh sau rồi nhấn Enter (thay `qwen2.5:7b` bằng model bạn muốn):

   ```bash
   ollama pull qwen2.5:7b
   ```

3. Mở app Ollama và để nó chạy.
4. Trong Tawny, vào **Model AI**, ở khối Tóm tắt và hỏi đáp chọn **Ollama**.
5. Bấm **Kết nối**. Thành công thì nhãn đổi thành "Đã kết nối · N model".
6. Mở ô **Model**, chọn một model.
7. Bấm **Lưu** (hoặc **Lưu và dùng Ollama** nếu trước đó bạn dùng nhà cung cấp khác).

LM Studio làm tương tự. Địa chỉ mặc định là `http://localhost:1234/v1`, đổi ở ô **Địa chỉ máy chủ** nếu cần.

### Dùng Google Gemini hoặc dịch vụ mây khác

1. Tạo API key ở trang của nhà cung cấp.
2. Trong **Model AI**, tắt **Chỉ trên máy**.
3. Chọn **Google** (hoặc OpenAI, Anthropic).
4. Dán key vào ô **API key**, bấm **Kết nối**.
5. Chọn model trong ô **Model**, bấm **Lưu và dùng Google**.

Key được lưu trong Keychain của máy. Ô key luôn để trống; key đã lưu hiện dạng "Đã lưu key ••••1234". Bấm **Xoá key** để xoá.

Từ đó, Tóm tắt và Hỏi đáp gọi thẳng model bạn chọn. Cuộc họp dài được chia phần, tóm tắt từng phần rồi gộp, như với Ollama. Bản web (chạy trong trình duyệt) không gọi được các dịch vụ này.

### Tuỳ chỉnh thêm

Mở **Nâng cao** trong khối Tóm tắt và hỏi đáp:

- **Dùng model khác cho Hỏi đáp**: model lớn cho tóm tắt, model nhỏ cho hỏi đáp nhanh.
- **Độ sáng tạo**: thấp thì bám sát lời thoại, cao thì diễn đạt tự do hơn.
- **Câu lệnh tóm tắt**: lời dặn gửi cho model. Bấm **Điền lại câu lệnh gốc** để quay về mặc định.

## Ghi âm cuộc họp

### Bắt đầu ghi

Có nhiều cách:

- Trang chủ: bấm **Ghi âm ngay**. App tạo một ghi chú mới và ghi vào đó.
- Trong một ghi chú: bấm **Ghi âm** trên thanh công cụ, hoặc nhấn phím R.
- Thẻ cuộc họp sắp diễn ra ở Trang chủ: bấm **Ghi âm**.
- Thẻ hay popup "<tên app> đang dùng micro" khi vào họp: bấm **Ghi âm**, xem [Thẻ app họp đang dùng micro](#thẻ-app-họp-đang-dùng-micro).
- Icon Tawny trên menubar: chọn **Bắt đầu ghi**, xem [Icon trên menubar](#icon-trên-menubar).

Lần đầu (hoặc khi đổi micro), hộp **Kiểm tra trước khi ghi** hiện ra:

1. Chọn micro và nói thử một câu. Dòng dưới thanh mức âm báo "Mức âm tốt." là được.
2. Ở **Thu tiếng từ đâu**, chọn **Chỉ micro** (họp trực tiếp) hoặc **Micro và âm thanh của máy** (họp online).
3. Báo cho người dự họp. Bấm **Sao chép câu này** để dán câu thông báo vào khung chat cuộc họp, rồi tích **Mình đã báo và mọi người đồng ý**.
4. Bấm **Bắt đầu ghi**. App đếm ngược 3 giây rồi ghi.

Tích **Lần sau bỏ qua bước này** nếu không muốn thấy hộp này nữa.

### Trong lúc ghi

![Ghi chú đang ghi: đồng hồ, Tạm dừng, Đánh dấu, Chụp màn hình và lời thoại trực tiếp](media/vi-recording.png)

- Chấm đỏ và đồng hồ cho biết app đang ghi.
- **Tạm dừng** / **Tiếp tục**: ngừng ghi một lúc.
- **Đánh dấu** (phím M): đánh dấu khoảnh khắc quan trọng để nghe lại sau.
- Gõ ý chính vào ô ghi chú ("Gõ vài ý chính trong lúc họp…").
- Bản desktop: lời thoại hiện dần trong lúc họp, vài giây sau mỗi câu. Dòng chữ xám cuối khung là câu đang nói, được thay bằng chữ chính thức khi người nói ngừng.
- Rời sang màn khác vẫn ghi tiếp. Thanh "Đang ghi" ở dưới có nút **Quay lại** và **Dừng**.
- Bấm đóng cửa sổ (nút đỏ hoặc ⌘W) chỉ ẩn cửa sổ, app vẫn ghi. Mở lại bằng icon trên Dock hoặc menubar. Thoát hẳn bằng ⌘Q; đang ghi thì app hỏi **Ở lại** hay **Vẫn đóng**.

### Icon trên menubar

Trên Mac, Tawny có icon con cú trên menubar (góc phải trên màn hình), kể cả khi cửa sổ đã đóng.

| Lúc | Icon | Menu khi bấm vào icon |
| --- | --- | --- |
| Không ghi | Con cú | **Bắt đầu ghi**, **Mở Tawny**, **Thoát Tawny** |
| Đang ghi | Con cú có chấm tròn, cạnh đó là đồng hồ `mm:ss` | Dòng "Đang ghi: <tiêu đề>", **Tạm dừng**, **Dừng ghi**, **Mở Tawny**, **Thoát Tawny** |
| Tạm dừng | Như đang ghi, đồng hồ có thêm `⏸` | Dòng "Tạm dừng: <tiêu đề>", **Ghi tiếp**, **Dừng ghi**, … |

Tiêu đề dài được rút còn khoảng 40 ký tự, cắt ở chỗ hết một từ và thêm "…".

Menu này là menu gốc của macOS, script chụp ảnh không chụp được. Khi đang ghi, menu trông như sau:

```text
🦉● 12:34
  Đang ghi: Standup nhóm sản phẩm
  Tạm dừng
  Dừng ghi
  Mở Tawny
  ─────────────
  Thoát Tawny
```

- **Bắt đầu ghi**: mở cửa sổ và ghi vào cuộc họp trong lịch đang diễn ra; không có thì tạo ghi chú "Ghi nhanh <giờ>".
- **Dừng ghi**: như bấm **Dừng ghi** trong app.

### App tự dừng ghi khi nào

App tự dừng, lưu file và báo lý do bằng một dòng thông báo ở góc dưới, không hỏi lại:

| Khi | Thông báo |
| --- | --- |
| App họp tắt micro (bạn rời cuộc họp): dừng sau 3 giây. Cần bật **App họp dùng micro**, xem [Khi app họp tắt micro](#khi-app-họp-tắt-micro). | "Mình đã tự dừng ghi vì <tên app> đã tắt micro." |
| Quá số phút im lặng đã đặt (mặc định 15 phút) | "Mình đã tự dừng vì <số phút> phút không có tiếng." |
| Máy chuyển sang chế độ ngủ (bản desktop) | "Mình đã dừng và lưu vì máy chuyển sang chế độ ngủ." |
| Ghi chú gắn lịch đã quá giờ kết thúc 5 phút và 2 phút gần nhất không có tiếng | "Mình đã tự dừng vì đã quá giờ kết thúc trong lịch và không còn tiếng." |
| Ghi đủ 3 giờ | "Đã ghi đủ 3 giờ theo giới hạn trong Cài đặt. Mình dừng và lưu file." |

Mức im lặng mặc định là 15 phút. Máy đang để 10 phút (mặc định của bản cũ) được chuyển sang 15 phút một lần khi cập nhật; các mức khác bạn đã chọn giữ nguyên. Hết mức im lặng, app dừng thẳng, không hỏi trước.

Đổi hay tắt mức im lặng và giới hạn 3 giờ ở **Cài đặt** › **Nâng cao** › **Hành vi ghi**. Lúc nào cũng dừng tay được bằng **Dừng ghi** trong app hoặc trên menubar.

Micro gửi im lặng tuyệt đối trong lúc ghi (cấp quyền micro nhầm app, giao diện âm thanh bị tắt tiếng, micro USB rớt mà không ngắt) thì trong 3 giây app hiện cảnh báo "Micro đang gửi im lặng tuyệt đối" ở đầu khung lời thoại, hoặc ngay trên thanh ghi nếu bạn đang ở màn khác. Trên macOS và Windows, nút **Quyền micro** và **Cài đặt âm thanh** mở đúng mục của hệ thống; **Đổi micro** mở **Cài đặt** › **Micro và ghi âm**. Micro gần như không có tiếng hơn một phút thì app nhắc nhẹ. App vẫn ghi tiếp, có tiếng lại thì cảnh báo tự ẩn.

![Cảnh báo micro im lặng ở đầu khung lời thoại khi đang ghi](media/vi-mic-warning.png)

### Sau khi dừng

Bấm **Dừng ghi**. Mặc định app tự xử lý: thanh dưới hiện "Đang tạo lời thoại", rồi "Đang tóm tắt". Trên bản desktop, lời thoại đã chép trong lúc họp nên app chỉ chép nốt đoạn cuối ("Đang chép đoạn cuối…"); muốn chép lại cả file thì bấm **Tạo lại lời thoại**. Bạn có thể làm việc khác trong lúc chờ, hoặc bấm **Huỷ**.

Chưa chọn model tóm tắt thì app hiện hộp "Chưa chọn model tóm tắt" với nút **Mở Model AI**. Lời thoại vẫn được tạo.

Muốn xem lại trước khi xử lý, tắt **Tự xử lý sau khi ghi** ở **Cài đặt** › **Ghi chú**. Khi đó, dừng ghi xong sẽ hiện hộp **Xem lại bản ghi**:

- **Ai đã nói?**: đặt tên cho từng người nói.
- **Giữ file ghi âm?**: **Giữ file** để nghe lại, hoặc **Chỉ giữ lời thoại** để xoá file cho đỡ tốn bộ nhớ.
- Bấm **Lưu**, hoặc **Lưu và tóm tắt**.

## Lịch và nhắc ghi âm

### Lịch trên máy Mac

Tawny đọc lịch trong app Lịch của Mac, gồm cả tài khoản Google hay Outlook bạn đã thêm vào app Lịch. Lịch không rời khỏi máy.

1. Vào **Cài đặt** › **Lịch**, bật **Lịch trên máy Mac**.
2. Cho phép khi macOS hỏi quyền lịch. Dòng dưới công tắc đổi thành "Đã kết nối · N lịch".
3. Cuộc họp hôm nay và ngày mai hiện thành ghi chú ở Trang chủ và màn Ghi chú. Sự kiện cả ngày không được đưa vào.

App đọc lại lịch khi mở app, khi quay lại cửa sổ app và mỗi 10 phút. Ghi chú bạn đã viết, ghi âm hay tóm tắt không bị sửa hay xoá khi sự kiện đổi giờ hay bị huỷ.

Muốn được nhắc trước giờ họp: bật **Cài đặt** › **Tự phát hiện** › **Cuộc họp trong lịch**, chọn **Nhắc trước** 1, 5 hay 15 phút. Thẻ "Sắp họp: …" hiện ở góc màn hình kèm nút **Ghi âm**.

### Thẻ app họp đang dùng micro

Bật **Cài đặt** › **Tự phát hiện** › **App họp dùng micro**. Dòng dưới công tắc ghi "đang theo dõi" là được.

Khi Zoom, Microsoft Teams, Slack (huddle), Webex, FaceTime hay trình duyệt (Chrome, Edge, Safari, Arc, Firefox, Brave, thường là Google Meet) bắt đầu dùng micro, thẻ "<tên app> đang dùng micro" hiện ở góc màn hình:

- **Ghi âm**: bắt đầu ghi. Đang có cuộc họp trong lịch thì ghi vào ghi chú của cuộc họp đó, không thì tạo ghi chú "Họp <tên app> <giờ>".
- **Bỏ qua**: đóng thẻ. Lần sau app đó bật micro, thẻ lại hiện.
- **Không hỏi với <tên app>** (tên ngắn, ví dụ **Không hỏi với Chrome**): không nhắc với app này nữa, kể cả lúc cuộc họp kết thúc. Mở lại ở **Cài đặt** › **Tự phát hiện** › **Không hỏi với** › **Hỏi lại**.

Thẻ không hiện khi bạn đang ghi. App khác dùng micro (ghi âm, đọc chính tả…) không làm hiện thẻ.

### Popup nổi khi vào họp

<img src="media/vi-meeting-popup.png" width="370" alt="Popup nổi: Zoom đang dùng micro, có nút Ghi âm, Bỏ qua và Không hỏi với Zoom">

Trên Mac, khi cửa sổ Tawny đang đóng hoặc nằm sau app khác (bạn đang ở Zoom), thẻ "<tên app> đang dùng micro" hay "Sắp họp: …" còn hiện thành popup nhỏ ở góc phải trên màn hình, nổi trên cả app họp toàn màn hình:

- Nút giống thẻ trong app: **Ghi âm**, **Bỏ qua**, và **Không hỏi với <tên app>** cho app họp. **Ghi âm** mở cửa sổ Tawny rồi bắt đầu ghi.
- Popup không lấy bàn phím của app họp. Muốn dùng phím, bấm vào popup rồi nhấn Enter (Ghi âm) hoặc Esc (Bỏ qua).
- Popup tự ẩn sau 15 giây; rê chuột vào thì giữ nguyên.

Tắt popup: **Cài đặt** › **Tự phát hiện** › **Popup nổi khi vào họp**. Thẻ trong cửa sổ app vẫn hiện.

### Khi app họp tắt micro

Đang ghi mà app họp tắt micro (bạn rời phòng) và không còn app họp nào khác dùng micro thì sau 3 giây app tự dừng ghi, xử lý như bấm **Dừng ghi** và báo "Mình đã tự dừng ghi vì <tên app> đã tắt micro." Không có thẻ hỏi lại.

- App họp bật lại micro trong 3 giây đó (rớt mạng, vào lại phòng): app vẫn ghi.
- Đang tạm dừng ghi thì vẫn tự dừng hẳn.
- App trong **Không hỏi với** không làm app tự dừng.

## Tải file ghi âm có sẵn lên

1. Vào màn **Ghi âm** ở thanh bên, bấm **Tải file lên**.
2. Chọn file `.mp3`, `.m4a`, `.wav`, `.webm`, `.ogg` hoặc `.aac`, tối đa 500 MB (video và file lời thoại: xem dưới).
3. App tạo ghi chú mới mang tên file và tự tạo lời thoại bằng whisper.cpp.

Trong một ghi chú chưa có lời thoại, khung Lời thoại cũng có nút **Tải file lên**. Ghi chú đã có file ghi âm thì app hỏi "Thay bằng file tải lên?"; bấm **Thay file** để thay cả file và lời thoại cũ.

**Video cuộc họp** của Zoom, Teams hay Meet (`.mp4`, `.mov`, tối đa 1 GB) nhập như file ghi âm. Tawny chỉ giữ phần tiếng (file WAV, khoảng 115 MB mỗi giờ) rồi tạo lời thoại. Video không có tiếng thì app báo và không tạo ghi chú.

**Lời thoại có sẵn**: tải lên hay thả file `.vtt` (Zoom, Teams, Meet), `.srt` hoặc `.txt`. Mỗi đoạn phụ đề thành một dòng lời thoại kèm mốc bắt đầu và kết thúc. Tên người nói lấy từ thẻ giọng của Teams (`<v Tên>`) hoặc tiền tố `Tên: câu` (Zoom, và file `.srt` do Tawny xuất). File `.txt` thì mỗi dòng chữ là một dòng lời thoại, không có mốc. Sau đó app tự tóm tắt như sau khi ghi.

Cũng có thể kéo file từ Finder thả vào cửa sổ Tawny. Ở Trang chủ, Ghi âm hay danh sách ghi chú: mỗi file thành một ghi chú mới. Đang mở một ghi chú: file gắn vào ghi chú đó. Trên Mac, thả file ghi âm lên icon Tawny ở Dock hay chọn **Mở bằng › Tawny** cũng được.

Màn **Ghi âm** liệt kê mọi file: nghe lại, **Tạo lời thoại** (hoặc **Tạo lại lời thoại**), **Tải file**, **Xoá file**. Xoá file không xoá lời thoại và ghi chú.

## Lời thoại

![Ghi chú có lời thoại bên phải, mỗi dòng một người nói](media/vi-transcript.png)

Mở một ghi chú. Khung **Lời thoại** nằm bên phải (trên màn hẹp, bấm nút **Lời thoại** ở trên để chuyển khung).

- Mỗi đoạn có tên người nói và mốc thời gian. Có file ghi âm thì bấm mốc thời gian để nghe lại từ đó.
- Dùng phím mũi tên lên, xuống để đi từng đoạn, Enter để nghe đoạn đang chọn.
- Dòng "Nguồn" cho biết lời thoại tạo bằng gì, ví dụ "whisper.cpp trên máy" kèm nhãn "Trên máy".
- **Tạo lại lời thoại**: chạy whisper.cpp lại trên file ghi âm.
- Dưới dòng "Nguồn" là ngôn ngữ whisper.cpp đã dùng. Chọn **Ngôn ngữ cuộc họp: Tự nhận diện** thì app nghe 30 giây đầu có tiếng một lần, chọn tiếng Việt trừ khi tiếng Anh rõ ràng hơn hẳn, rồi giữ ngôn ngữ đó cho cả cuộc họp (cả khi tạo lại lời thoại). Nhận sai thì bấm **Chép lại bằng English** hoặc **Chép lại bằng tiếng Việt**.
- Câu whisper hay tự bịa khi nghe tiếng ồn hay im lặng bị bỏ: câu kết video YouTube ("Hãy đăng ký kênh", "Thanks for watching"), nhãn âm thanh như "[Music]", dòng chỉ có dấu câu.
- **Tải file ghi âm**: lưu file về máy.
- Nút sao chép cạnh tiêu đề khung: sao chép toàn bộ lời thoại.

Đổi tên người nói: bấm nút ba chấm (Tuỳ chọn khác của ghi chú) › **Đặt tên người nói**. Cũng trong menu đó có **Xoá lời thoại**.

### Ai nói câu nào

Ghi với nguồn **Micro và âm thanh của máy** thì lời thoại tự chia người nói:

- Tiếng từ micro mang tên bạn (tên ở **Cài đặt** › **Tài khoản**, để trống thì là "Tôi").
- Tiếng từ loa (người trong Zoom, Meet, Teams) là "Người bên kia".

Cuộc họp online có nhiều người bên kia thì bật **Cài đặt** › **Lời thoại** › **Tách người nói** (mặc định tắt). Sau khi tạo lời thoại, thanh dưới hiện "Đang tách người nói", rồi lời thoại chia thành "Người bên kia 1", "Người bên kia 2"… Việc này chạy trên máy, tốn thêm vài phút với cuộc họp dài; bấm **Huỷ** trên thanh dưới để bỏ. Huỷ, lỗi hay chỉ nghe thấy một người thì lời thoại giữ Tôi và Người bên kia.

Ghi chỉ bằng micro (họp trực tiếp) thì không chia được người nói theo cách này.

## Bản tóm tắt

![Tab Tóm tắt: tổng quan, điểm chính, quyết định, việc cần làm và câu hỏi còn mở](media/vi-summary.png)

Trong ghi chú, bấm **Tóm tắt cuộc họp** (hoặc ⌘ Enter). Nút chỉ bấm được khi đã có ghi chú tay hoặc lời thoại, và không đang ghi.

Kết quả hiện ở tab **Bản tóm tắt**, gồm: Tổng quan, Điểm chính, Quyết định, Việc cần làm, Câu hỏi còn mở.

- Bấm vào chữ để sửa.
- Bấm mốc thời gian cạnh một ý để nghe lại hoặc xem đoạn lời thoại gốc.
- Bản tóm tắt ghi "Kết quả mẫu, chưa dùng model thật." là bản có sẵn trong dữ liệu mẫu, không phải do model của bạn viết. Bấm **Tóm tắt cuộc họp** để model đang chọn viết bản thật.

Mỗi lần tóm tắt lại tạo một phiên bản mới. Thanh phiên bản ở đầu tab cho phép:

- Mũi tên trái, phải: xem phiên bản trước, sau. Bản cũ chỉ xem, không sửa.
- **Dùng bản này**: chọn phiên bản đang xem làm bản chính.
- **So sánh**: đặt hai phiên bản cạnh nhau.
- **Thử model khác**: chọn 1 model để chạy lại, hoặc 2 model để chạy song song rồi so sánh (**Chạy 2 model và so sánh**). Bản đang dùng giữ nguyên.

Hai tab khác trong ghi chú:

- **Ghi chú của tôi**: ghi chú tay bạn gõ.
- **Phân tích**: số đoạn, số từ, tốc độ nói, ai nói nhiều nhất, từ khoá. Tính ngay trên máy, không gửi tới model nào.

Trang chủ và màn Việc cần làm có nút **Tóm tắt N cuộc họp còn dở** khi còn ghi chú chưa tóm tắt.

## Việc cần làm

![Màn Việc cần làm, nhóm theo cuộc họp](media/vi-tasks.png)

Mỗi bản tóm tắt rút ra việc cần làm. Tất cả gom về màn **Việc cần làm**, nhóm theo cuộc họp.

- Tích ô để đánh dấu xong.
- Lọc **Đang mở**, **Đã xong**, **Tất cả**.
- Bấm thùng rác để xoá một việc. Lỡ xoá thì bấm **Hoàn tác** trên thông báo vừa hiện, hoặc nhấn ⌘Z.
- Thêm việc trong tab Bản tóm tắt: bấm **Thêm việc**.

Trang chủ hiện các việc còn mở ở cột bên phải.

## Hỏi về cuộc họp

Trong ghi chú, bấm **Hỏi về cuộc họp** (hoặc phím C). Khung bên phải chuyển thành khung hỏi đáp.

- Bấm một câu gợi ý, ví dụ "Có việc gì cần làm?", hoặc gõ câu hỏi vào ô "Hỏi về nội dung cuộc họp…".
- App trả lời dựa trên ghi chú và lời thoại của cuộc họp đó.
- Cần chọn model tóm tắt trước, giống như khi tóm tắt.
- Bấm dấu X ở khung để đóng, quay lại Lời thoại.

Hỏi nhiều cuộc họp một lúc: ở Trang chủ có khung **Hỏi nhiều cuộc họp**, tìm trong mọi ghi chú. Ở màn Ghi chú, khi chọn một thư mục hay một nhãn, khung này chỉ tìm trong các ghi chú đang hiện. Câu trả lời ghi tên và ngày của cuộc họp nguồn, bấm vào để mở ghi chú. Nhiều cuộc họp quá không vừa model thì câu trả lời ghi đã tìm bao nhiêu cuộc họp.

![Hỏi nhiều cuộc họp ở Trang chủ: câu trả lời có link tới cuộc họp nguồn](media/vi-ask.png)

## Viết tài liệu

Biến một cuộc họp thành tài liệu theo mẫu: biên bản họp, spec/PRD ngắn, decision record (ADR), báo cáo tuần hay ghi chú phỏng vấn. Mẫu ghi chú tự tạo cũng dùng được.

1. Trong ghi chú, mở **⋯** › **Viết tài liệu…** rồi chọn mẫu. Cần có ghi chú tay hoặc lời thoại, và đã chọn model tóm tắt (**Model AI**).
2. Model viết từng mục riêng, từ ghi chú tay, lời thoại và bản tóm tắt. Mục nào cuộc họp không nói tới thì ghi "Chưa có thông tin trong cuộc họp.", không bịa.
3. Kết quả nằm ở tab **Tài liệu**. Bấm vào một mục để sửa. Nút **Viết lại** cạnh mục chỉ viết lại mục đó, các mục khác giữ nguyên, kể cả chỗ đã sửa tay.
4. **Xuất .md** tải file Markdown có khối front-matter (tiêu đề, ngày, người dự, mẫu, trạng thái, model). **In / PDF** mở hộp in, chọn lưu PDF ở đó. **Viết lại từ đầu…** chọn mẫu và viết lại cả tài liệu; nút thùng rác xoá tài liệu.

Muốn dặn AI cách viết thì sửa mẫu ở **Mẫu ghi chú**: trong ô **Các mục**, thêm `|` và lời dặn sau tên mục, ví dụ `Quyết định | mỗi quyết định một dòng, ai chốt, vì sao`. Ô **Văn phong khi viết tài liệu** đặt giọng văn cho cả tài liệu. Từ trong **Model AI › Nâng cao › Từ điển riêng** được viết đúng như đã nhập.

## Gửi ghi chú cho agent trên máy

Bản desktop trên macOS và Linux. Máy đã cài agent lập trình như Claude Code, Codex CLI, Gemini CLI hay Aider thì Tawny gửi được ghi chú cuộc họp cho agent đó, ví dụ để chuyển việc cần làm thành task trong thư mục dự án. Agent chạy trên máy bằng đăng nhập của chính nó; Tawny không đọc.

<img src="media/vi-agents.png" width="460" alt="Model AI › Agent trên máy: tìm thấy Claude Code kèm phiên bản, các agent khác chưa cài kèm lệnh cài">

1. **Model AI** › **Agent trên máy** liệt kê agent tìm thấy kèm phiên bản. Agent chưa cài hiện **Không tìm thấy** kèm lệnh cài. Cài xong thì bấm **Dò lại**. **Thêm lệnh** thêm lệnh riêng, ví dụ `claude --model sonnet -p {prompt}`: `{prompt}` là yêu cầu cộng ghi chú, `{cwd}` là thư mục làm việc; không có `{prompt}` thì ghi chú đi qua standard input. Tawny hiện đúng lệnh và hỏi xác nhận trước khi lưu.
2. Trong ghi chú, mở **⋯** › **Gửi cho agent…**. Chọn agent, **Chọn thư mục…** làm thư mục làm việc (app nhớ theo thư mục của ghi chú), và việc cần làm: viết tài liệu nháp, tạo task hoặc issue từ việc cần làm, hay tự viết yêu cầu. **Gửi kèm lời thoại** mặc định tắt; bản tóm tắt, việc cần làm và ghi chú tay luôn được gửi.
3. Lần đầu, Tawny cảnh báo agent đọc, sửa được file trong thư mục đó, chạy lệnh ở đó và có thể gửi nội dung lên dịch vụ đám mây của nó. Agent chạy ở chế độ mặc định an toàn nhất; Tawny không thêm cờ bỏ qua bước xin quyền của agent.
4. Output của agent hiện dần trong lúc chạy. **Dừng** ngắt agent, giữ output tới lúc đó. Xong thì hộp hiện các file agent đã đổi trong thư mục (**Mở trong thư mục**) và nút **Lưu vào ghi chú**, thêm câu trả lời vào cuối ghi chú tay dưới tiêu đề "Agent: <tên>".

Khi bật **Chỉ trên máy**, agent không chạy vì có thể gửi ghi chú ra ngoài. Windows chưa có tính năng này.

## Ảnh và sơ đồ trong ghi chú

![Ghi chú có ảnh bảng trắng dán vào và sơ đồ mermaid vẽ bên dưới](media/vi-media.png)

- **Dán** (⌘V) hoặc **kéo thả** ảnh PNG, JPEG vào ô **Ghi chú của tôi**, hoặc dùng **⋯** › **Chèn ảnh…**. Ảnh lưu trên máy, ghi chú có thêm dòng dạng `![bảng trắng](media:m-…)`. Ảnh lớn hơn 2560 px được thu nhỏ.
- Nút **Chụp màn hình** trên thanh công cụ khi đang ghi chụp một màn hình hay cửa sổ (trình duyệt hỏi chọn cái nào; app desktop mở hộp chọn màn hình hay cửa sổ, phím ⌘⌥⇧S chụp lại đúng chỗ đó cho tới khi dừng ghi) và gắn vào mốc thời gian đang ghi. Bấm mốc dưới ảnh để nghe lại từ đó.
- Khối bắt đầu bằng ` ```mermaid ` được vẽ thành sơ đồ, ví dụ:

  ````text
  ```mermaid
  graph TD
    Ý tưởng --> Kế hoạch --> Phát hành
  ```
  ````

- Ảnh, ảnh chụp và sơ đồ hiện ngay dưới ô ghi chú. **Xuất file** › **Markdown kèm ảnh (.zip)** tải `note.md` cùng thư mục `assets/`.
- Ảnh bị xoá khi không còn ghi chú nào dùng (ghi chú nhân bản dùng chung ảnh với bản gốc). **Cài đặt › Dữ liệu › Ảnh trong ghi chú** cho biết số ảnh, dung lượng và xoá hết được. Bản sao lưu (**Cài đặt › Dữ liệu › Sao lưu**) chưa kèm ảnh.

## Thư mục, nhãn và mẫu ghi chú

![Màn Mẫu ghi chú](media/vi-templates.png)

**Thư mục.** Bạn tự tạo thư mục ở mục **Thư mục** trên thanh bên. Lúc đầu mục này trống; ghi chú mới không thuộc thư mục nào.

- **Tạo**: bấm **Thư mục mới**, gõ tên ngay trong ô hiện ra (tối đa 30 ký tự, không trùng tên đã có), nhấn Enter. Esc để bỏ.
- **Đổi tên**: bấm nút **…** cạnh tên thư mục rồi **Đổi tên**, hoặc nhấp đúp vào tên. Sửa tại chỗ, nhấn Enter để lưu, Esc để bỏ. Tên trống hoặc trùng thì có báo lỗi ngay dưới ô.
- **Xoá**: bấm **…** rồi **Xoá thư mục**. Thư mục bị xoá ngay, ghi chú bên trong không mất, chỉ về trạng thái không thư mục; bấm **Hoàn tác** trên thông báo nếu lỡ tay.
- **Chuyển ghi chú vào thư mục**: trong ghi chú, bấm nút **…** trên thanh công cụ, trỏ vào **Chuyển vào thư mục** rồi chọn thư mục hoặc **Không thư mục**. Dòng **Thư mục mới** trong đó tạo thư mục và chuyển ghi chú vào luôn. Ô chọn ở đầu ghi chú, ngay dưới tiêu đề, cũng đổi được thư mục.
- Menu **…** đóng khi bấm ra ngoài hoặc nhấn Esc; đi bằng mũi tên lên/xuống, mũi tên phải mở menu con, Enter chọn.
- Bấm tên thư mục ở thanh bên để xem các ghi chú trong đó. Số bên cạnh là số ghi chú.

**Gợi ý thư mục từ AI.** Khi model tóm tắt một ghi chú chưa thuộc thư mục nào, nó gợi ý luôn một thư mục. Dải "AI gợi ý: …" hiện ngay cạnh ô chọn thư mục ở đầu ghi chú.

- **Nhận**: chuyển ghi chú vào thư mục đó. Gợi ý là "Thư mục mới “…”" thì app tạo thư mục rồi chuyển ghi chú vào. Bấm **Hoàn tác** trên thông báo để trả lại như cũ.
- **Bỏ**: dải biến mất, ghi chú giữ nguyên.
- Tự chọn thư mục khác cho ghi chú thì gợi ý cũng mất.
- Rê chuột lên dải để xem model nào đã gợi ý. Tóm tắt chạy nền sau khi ghi thì thông báo xong có thêm câu "Có gợi ý thư mục.".

Dữ liệu mẫu có bốn thư mục riêng (Sản phẩm, Tuyển dụng, Khách hàng, Cá nhân). Khi bạn xoá dữ liệu mẫu, thư mục mẫu không còn ghi chú nào cũng được bỏ; thư mục bạn tự tạo giữ nguyên.

**Nhãn.** Nhãn viết thường, tối đa 20 ký tự, mỗi ghi chú không trùng nhãn.

- **Thêm**: trong ghi chú, bấm **Thêm nhãn**, gõ tên ngay trong ô hiện ra, nhấn Enter. Ô vẫn mở để thêm nhãn tiếp; Esc để đóng. Rời ô khi còn chữ thì nhãn đó vẫn được thêm.
- **Chọn nhãn đã dùng**: khi gõ, menu bên dưới ô gợi ý nhãn có sẵn ở các ghi chú khác. Bấm vào nhãn, hoặc nhấn mũi tên xuống rồi Enter.
- Tên trống hoặc trùng nhãn ghi chú đã có thì có báo lỗi ngay dưới ô.
- **Bỏ**: bấm dấu X trên nhãn; bấm **Hoàn tác** trên thông báo nếu lỡ tay.
- **Lọc theo nhãn**: ở màn **Ghi chú**, mục **Nhãn** trong cột trái liệt kê mọi nhãn đang dùng kèm số ghi chú. Bấm một nhãn để chỉ xem ghi chú có nhãn đó, bấm lại để bỏ lọc. Lọc nhãn kết hợp được với thư mục, trạng thái và ô tìm.

**Mẫu ghi chú.** Mẫu là bộ mục có sẵn để gõ nhanh khi họp, ví dụ "Standup hằng ngày".

- Màn **Mẫu ghi chú**: **Tạo mẫu**, **Sửa**, **Xoá** (với mẫu tự tạo), **Đặt mặc định**.
- Trong ghi chú, bấm **Mẫu** để chèn các mục của một mẫu vào ghi chú.

Ghi chú mới chọn mẫu theo thứ tự:

1. Mẫu có từ trong ô **Tự áp dụng khi tiêu đề chứa** xuất hiện trong tiêu đề (không phân biệt dấu và hoa thường: "phong van" khớp "Phỏng vấn"), hoặc mẫu gắn với thư mục của ghi chú. Ghi chú còn trống chuyển vào thư mục đó cũng đổi sang mẫu của thư mục.
2. Mẫu đã chọn lần trước cho cuộc họp cùng tiêu đề. Đổi mẫu ở cuộc họp lặp thì app hỏi có dùng mẫu này cho các lần sau không.
3. Mẫu mặc định.

Nút **Mẫu** trong ghi chú hiện mẫu và lý do chọn, ví dụ "Mẫu: Họp 1:1 · theo tiêu đề". Bấm vào để đổi.

## Tìm kiếm và Tìm nhanh (⌘K)

**Màn Ghi chú.** Gõ vào ô "Tìm theo tiêu đề, nội dung, người tham dự…". Lọc thêm bằng **Tất cả**, **Chưa tóm tắt**, **Đã tóm tắt**, **Có việc mở**, hoặc theo thư mục và nhãn bên trái. Ô tìm cũng khớp theo tên nhãn. Bấm **Xoá bộ lọc** để xem lại tất cả.

**Tìm nhanh.** Nhấn ⌘K (hoặc bấm **Tìm nhanh** ở thanh bên) ở bất cứ đâu. Gõ để tìm ghi chú, việc cần làm hoặc lệnh, ví dụ "tạo" để thấy lệnh Tạo ghi chú mới. Dùng mũi tên lên, xuống để chọn, Enter để mở, Esc để đóng.

## Phím tắt

Nhấn `?` để xem bảng phím tắt bất cứ lúc nào.

| Việc | Phím |
| --- | --- |
| Tạo ghi chú mới | N |
| Tìm nhanh và bảng lệnh | ⌘ K |
| Bắt đầu / dừng ghi âm | R |
| Đánh dấu khoảnh khắc khi ghi | M |
| Tóm tắt cuộc họp | ⌘ Enter |
| Mở hỏi đáp | C |
| Nhảy giữa ô ghi chú và Lời thoại | ⌘ J |
| Hoàn tác lần xoá gần nhất | ⌘ Z |
| Về trang chủ | G rồi H |
| Danh sách ghi chú | G rồi N |
| Việc cần làm | G rồi T |
| Ghi âm | G rồi R |
| Model AI | G rồi A |
| Xem phím tắt | ? |
| Đóng hộp thoại | Esc |

## Xuất và xoá dữ liệu

Mọi ghi chú, lời thoại và file ghi âm chỉ lưu trên máy này.

**Xuất một ghi chú.** Trong ghi chú, bấm **Xuất file** rồi chọn trong menu:

- **Sao chép để dán Slack**: bản tóm tắt có định dạng, dán thẳng vào Slack, email hay Docs
- **Sao chép Markdown**: bản tóm tắt dạng Markdown
- **Tải bản tóm tắt (.md)**
- **Ghi chú đầy đủ (.md)**: thư mục, nhãn, bản tóm tắt (việc cần làm kèm người làm), ghi chú tay và lời thoại có mốc thời gian
- **Lời thoại (.txt)**, có mốc thời gian
- **Phụ đề (.srt)**: mỗi đoạn hiện từ lúc bắt đầu tới lúc kết thúc câu nói, chính xác tới mili giây
- **File ghi âm**

Mục chưa dùng được thì mờ đi, kèm lý do: **Chưa tóm tắt**, **Chưa có lời thoại** hay **Chưa có file ghi âm**.

**Sao lưu và khôi phục.** **Cài đặt** › **Dữ liệu** › **Sao lưu** tải một file `.json` gồm ghi chú, thư mục, nhãn, mẫu và cài đặt. File không gồm file ghi âm và API key.
Để khôi phục, bấm **Khôi phục…** và chọn file đó. Tawny hỏi lại trước khi thay dữ liệu hiện có. File hỏng hay làm từ bản Tawny mới hơn thì Tawny báo lỗi và giữ nguyên dữ liệu.

**Xuất tất cả.** **Cài đặt** › **Dữ liệu** › **Xuất Markdown**: một file để đọc, không khôi phục được.

**Bản Markdown trong thư mục (bản desktop).** **Cài đặt** › **Dữ liệu** › **Bản Markdown trong thư mục** › **Chọn thư mục…**: mỗi ghi chú có một file `.md` trong thư mục bạn chọn, ví dụ vault Obsidian.

- Đầu file là front matter (tiêu đề, ngày, người dự, nhãn, thư mục, nguồn), tiếp theo là bản tóm tắt, ghi chú tay và lời thoại.
- Tawny ghi khoảng 5 giây sau khi ghi chú thay đổi. Đổi tên ghi chú thì file đổi tên theo. Xoá ghi chú thì file chuyển vào `.trash/` trong thư mục đó.
- Tawny ghi đè các file này, nên hãy sửa ghi chú trong Tawny. Ghi chú mẫu không được ghi.
- Nhiều ghi chú biến mất cùng lúc (ví dụ sau khi khôi phục bản sao lưu cũ) thì Tawny hỏi trước khi chuyển file của chúng vào `.trash/`.
- Thư mục do iCloud Drive, Dropbox, Google Drive hay OneDrive đồng bộ thì Tawny báo bản sao sẽ rời khỏi máy. **Tắt** dừng ghi, các file đã có vẫn giữ.

**Xoá.**

- Một ghi chú: nút ba chấm › **Xoá ghi chú**, rồi xác nhận. Ghi chú bị xoá cùng lời thoại, file ghi âm và bản tóm tắt, không hoàn tác được.
- Mọi file ghi âm: **Cài đặt** › **Dữ liệu** › **Xoá hết**. Lời thoại và ghi chú vẫn giữ.
- Toàn bộ dữ liệu: **Cài đặt** › **Dữ liệu** › **Xoá toàn bộ**. Muốn giữ ghi chú thì bấm **Sao lưu** trước. Đánh dấu **Xoá cả các bản Markdown Tawny đã ghi** thì các file Tawny đã ghi trong thư mục Markdown cũng bị xoá; file khác của bạn trong thư mục đó vẫn giữ.
- Tự xoá file ghi âm sau 7, 30 hoặc 90 ngày: **Cài đặt** › **Quyền riêng tư** › **Tự xoá file ghi âm**.

## Cài đặt

Mở **Cài đặt** ở thanh bên. Các mục:

| Mục | Có gì |
| --- | --- |
| Tài khoản | Tên hiển thị |
| Giao diện | Sáng, tối hoặc theo hệ thống. Nút **Giao diện tối** / **Giao diện sáng** ở cuối thanh bên đổi nhanh. |
| Micro và ghi âm | Chọn micro, **Thử mic**, nguồn thu, chất lượng |
| Tự phát hiện | Nhắc ghi âm trước giờ họp trong lịch, nhắc khi app họp bật micro, **Popup nổi khi vào họp** (bản desktop), tự đổi sang micro mới cắm |
| Lời thoại | Ngôn ngữ cuộc họp (Tiếng Việt, English, Tự nhận diện), model nhận dạng, **Tách người nói** |
| Quyền riêng tư | **Chỉ trên máy**, nhắc báo người dự họp, câu thông báo, tự xoá file ghi âm, chính sách quyền riêng tư |
| Lịch | **Lịch trên máy Mac** |
| Ghi chú | Mẫu mặc định, model tóm tắt, **Tự xử lý sau khi ghi** |
| Phím tắt | Bảng phím tắt |
| Dữ liệu | Xuất, xoá file ghi âm, xoá toàn bộ |
| Nâng cao | Quyền của app, lọc tiếng ồn, khử tiếng vọng, tự cân âm lượng, kiểm tra trước khi ghi, đếm ngược, tự dừng khi im lặng, giới hạn mỗi lần ghi, phân biệt người nói, bộ nhớ |

Giao diện tối:

| | |
| --- | --- |
| [<img src="media/vi-home-dark.png" width="360" alt="Trang chủ, giao diện tối">](media/vi-home-dark.png) | [<img src="media/vi-summary-dark.png" width="360" alt="Bản tóm tắt, giao diện tối">](media/vi-summary-dark.png) |

## Xử lý sự cố

**macOS báo không mở được app.** Bản hiện tại chỉ chạy trên máy đã tạo ra file cài. Nếu đó đúng là máy tạo file cài, kiểm tra bạn đã xoá app bản cũ và đang mở `Tawny`.

**Micro bị chặn.** Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Micro, bật Tawny rồi mở lại app. Sau khi cài bản mới, macOS có thể quên quyền đã cấp; khi đó tắt rồi bật lại Tawny trong mục Micro.

**Micro đang được app khác dùng.** Đóng app đang giữ micro (ví dụ app họp khác) rồi thử lại.

**Chỉ ghi được tiếng mình, không có tiếng người khác trong cuộc họp online.** Chọn nguồn **Micro và âm thanh của máy** và cấp quyền như ở mục [Âm thanh của máy](#âm-thanh-của-máy-zoom-meet-teams).

**Lịch báo "macOS đang chặn quyền đọc lịch".** Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Lịch, bật Tawny rồi quay lại app.

**Sau khi cài bản mới, app không thu được âm thanh của máy hay không đọc được lịch nữa.** macOS có thể quên quyền đã cấp. Trong Cài đặt hệ thống › Quyền riêng tư và bảo mật, tắt rồi bật lại Tawny ở mục tương ứng (Ghi màn hình và âm thanh hệ thống, Lịch), rồi thoát hẳn app (⌘Q) và mở lại.

**Không thấy thẻ "… đang dùng micro" khi vào họp.** Kiểm tra **Cài đặt** › **Tự phát hiện** › **App họp dùng micro** đang bật và ghi "đang theo dõi", và app họp không nằm trong **Không hỏi với**. Dòng ghi "lỗi khi theo dõi" thì tắt rồi bật lại công tắc.

**Không thấy popup nổi khi vào họp.** Popup chỉ hiện khi cửa sổ Tawny đang đóng hoặc nằm sau app khác, và khi chưa ghi. Kiểm tra **Cài đặt** › **Tự phát hiện** › **Popup nổi khi vào họp** đang bật.

**Đóng cửa sổ rồi mà app vẫn chạy.** Nút đỏ và ⌘W chỉ ẩn cửa sổ để app nhắc và ghi được. Thoát hẳn bằng ⌘Q hoặc **Thoát Tawny** trên menubar.

**Tách người nói báo "Chưa tải model tách người nói".** Bật **Tách người nói** trong Cài đặt thì app tải model một lần (khoảng 36 MB, nằm ở `~/Library/Application Support/Tawny/models/diarize`). Đã bật từ bản cũ thì bấm **Tải về** dưới công tắc. Trong lúc chưa có model, lời thoại vẫn chia Tôi và Người bên kia.

**Tách người nói trên máy không có mạng.** Tải hai file model ở máy khác: [pyannote segmentation 3.0](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx) và [3D-Speaker CAM++](https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx). Chép sang, rồi bấm **Nhập file…** dưới công tắc **Tách người nói** và chọn cả hai. Tawny nhận ra từng file theo nội dung (SHA-256), tên gì cũng được, và từ chối file khác.

**Không có lời thoại, app báo "whisper.cpp đi kèm app chưa chạy."** Thoát hẳn Tawny bằng ⌘Q rồi mở lại. Ghi âm đã lưu thì vào màn **Ghi âm**, bấm **Tạo lời thoại**.

**Bấm Tóm tắt thì hiện "Chưa chọn model tóm tắt".** Làm theo [Chọn và kết nối model AI](#chọn-và-kết-nối-model-ai).

**Tóm tắt báo không gọi được `http://localhost:11434`.** Ollama chưa chạy. Mở app Ollama rồi thử lại. Báo chưa có model thì tải model bằng lệnh `ollama pull <tên model>`.

**Tóm tắt báo model trả về sai định dạng.** Bản tóm tắt cũ vẫn giữ nguyên. Thử model lớn hơn, hoặc giảm **Độ sáng tạo** trong Model AI › Nâng cao.

**Kết nối dịch vụ mây báo "Key không hợp lệ hoặc đã bị thu hồi."** Tạo key mới ở trang của nhà cung cấp, dán lại, bấm **Kết nối lại**.

**Kết nối báo "Hết hạn mức hoặc gọi quá nhanh."** Đợi một lúc, hoặc kiểm tra hạn mức của tài khoản.

**Kết nối báo "Chưa kết nối được … Thoát hẳn Tawny (⌘Q) rồi mở lại."** Làm đúng như vậy.

**Tóm tắt hoặc hỏi đáp qua Gemini, OpenAI hay Anthropic báo "Key không hợp lệ", "Hết hạn mức" hay "Không tới được …".** Vào Model AI: dán key đúng rồi bấm **Kết nối lại**; hết hạn mức thì nạp thêm hoặc đợi; mất mạng thì kiểm tra mạng rồi bấm **Thử lại**. Bản tóm tắt cũ vẫn giữ nguyên.

**Tóm tắt qua dịch vụ mây báo "Nội dung gửi … dài quá giới hạn của model".** Rút gọn Ghi chú tay của cuộc họp rồi tóm tắt lại. Lời thoại dài không gây lỗi này vì đã được chia phần.

**Tóm tắt qua dịch vụ mây báo "Máy chủ … đang quá tải".** App đã tự gọi lại vài lần (hộp tiến trình ghi "Đang thử lại…") mà máy chủ vẫn bận. Đợi vài phút rồi bấm **Thử lại**, hoặc vào Model AI chọn model nhẹ hơn (ví dụ bản Flash của Gemini).
