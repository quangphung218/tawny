# Hướng dẫn sử dụng Tawny

Tawny ghi âm cuộc họp, chuyển lời nói thành chữ và tóm tắt thành ý chính, quyết định, việc cần làm. Trang này dành cho người dùng Tawny trên Mac. Trang hướng dẫn cài app, cấp quyền, chọn model AI và dùng từng màn hình.

## Mục lục

- [Cài app](#cài-app)
- [Mở lần đầu](#mở-lần-đầu)
- [Cấp quyền micro và âm thanh của máy](#cấp-quyền-micro-và-âm-thanh-của-máy)
- [Chọn và kết nối model AI](#chọn-và-kết-nối-model-ai)
- [Màn Trang chủ](#màn-trang-chủ)
- [Ghi âm cuộc họp](#ghi-âm-cuộc-họp)
- [Lịch và nhắc ghi âm](#lịch-và-nhắc-ghi-âm)
- [Tải file ghi âm có sẵn lên](#tải-file-ghi-âm-có-sẵn-lên)
- [Dải cuộc họp](#dải-cuộc-họp)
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

Tawny chạy trên Mac chip Apple (M1 trở lên) với macOS 13 trở lên. Trang [Cài Tawny trên Mac](install.md) hướng dẫn chi tiết từng bước và ghi đúng chữ macOS hiện. Tóm tắt:

1. Tải [Tawny-mac-arm64.dmg](https://github.com/quangphung218/tawny/releases/latest/download/Tawny-mac-arm64.dmg).
2. Mở file, rồi kéo Tawny vào thư mục **Ứng dụng** (Applications).
3. Mở Tawny trong thư mục **Ứng dụng**. macOS hiện hộp "“Tawny” chưa được mở". Bấm **Xong**, không bấm **Chuyển vào Thùng rác**. Trên macOS 13 và 14, chữ trong hộp khác một chút: đóng hộp, rồi làm bước 4.
4. Mở **Cài đặt hệ thống** › **Quyền riêng tư & Bảo mật**, cuộn xuống phần **Bảo mật**. Bấm **Vẫn mở**. Trong hộp tiếp theo, bấm **Vẫn mở** lần nữa. Nhập mật khẩu.

Apple chưa xác nhận Tawny, nên macOS chặn lần mở đầu. Nếu bạn cài lại từ file `.dmg`, làm lại bước 3 và bước 4.

## Mở lần đầu

![Trang chủ: cuộc họp kế tiếp, đường chấm của ngày, kết quả mới nhất và việc còn mở](media/vi-home.png)

Mở `Tawny` trong thư mục Ứng dụng. Lần đầu, app theo ngôn ngữ của máy Mac. Nếu máy dùng tiếng Việt, giao diện và ngôn ngữ cuộc họp là tiếng Việt. Nếu máy dùng ngôn ngữ khác, cả hai là tiếng Anh. Để đổi sau này, xem [Cài đặt](#cài-đặt).

App hiện một màn chào:

1. Gõ tên vào ô **Tên của bạn** (không bắt buộc).
2. Đọc ba ý chính về quyền riêng tư. Để đọc đủ, bấm **Đọc chính sách đầy đủ**.
3. Ở câu **Bạn thường họp bằng tiếng gì?**, chọn ngôn ngữ cuộc họp.
4. Xem hai thẻ trạng thái: chép lời và AI tóm tắt. App tự dò, không cần bấm gì. Nếu chưa có model chép lời, app tự tải model nên dùng (khoảng 190 MB).
5. Bấm **Bắt đầu dùng Tawny**. Bấm nút này là đồng ý với chính sách quyền riêng tư. Không cần chờ tải xong.

Thử micro ở màn Kiểm tra trước khi ghi. Chọn model AI ở Model AI, hoặc ở hộp "Chưa có AI" khi tóm tắt lần đầu.

Sau đó app mở Trang chủ với vài ghi chú mẫu để bạn xem thử. Dải "Đang xem … ghi chú mẫu" ở đầu trang có nút **Xoá dữ liệu mẫu**. Ghi chú bạn tự tạo không bị xoá.

Nếu chưa chọn model AI, Tawny tự làm **tóm tắt nhanh** trên máy sau khi ghi xong. Tóm tắt nhanh chép câu chính, việc cần làm và các câu có thể là quyết định từ lời thoại. Bản này ghi "Chưa có AI viết biên bản". Để tóm tắt tốt hơn, chọn model AI ([Chọn và kết nối model AI](#chọn-và-kết-nối-model-ai)). Sau đó bấm **Tóm tắt lại bằng AI**.

## Cấp quyền micro và âm thanh của máy

### Micro

Lần đầu bạn ghi âm, macOS hỏi Tawny có được dùng micro không. Chọn **Cho phép**.

Hộp này do macOS vẽ, nên script chụp ảnh không chụp được. Trên máy để tiếng Việt, hai nút là **Không cho phép** và **Cho phép**. Trên máy để tiếng Anh, hộp trông như sau:

> **"Tawny" would like to access the microphone.**
> Tawny uses the microphone to record your meetings. Recordings stay on this Mac.
> [ Don't Allow ]  [ Allow ]

Hộp xin quyền âm thanh của máy và hộp xin quyền lịch có cùng bố cục. Chỉ câu giải thích khác nhau:

- Âm thanh của máy: Tawny thu âm thanh của máy khi bạn ghi với nguồn "Micro và âm thanh máy".
- Lịch: Tawny đọc lịch trên máy để nhắc ghi âm và đặt tên ghi chú.

Nếu lỡ bấm từ chối:

1. Mở Cài đặt hệ thống › Quyền riêng tư & Bảo mật › Micro.
2. Bật Tawny.
3. Thoát hẳn Tawny bằng ⌘Q rồi mở lại.

### Âm thanh của máy (Zoom, Meet, Teams…)

Trên máy Mac, Tawny ghi micro của bạn và giọng người khác trong cuộc họp. Để ghi giọng người khác, Tawny cần quyền âm thanh hệ thống và macOS 14.2 trở lên.

Lần đầu bạn ghi âm, Tawny hiện hộp **Ghi cả giọng người khác**. Làm như sau:

1. Bấm **Mở Cài đặt**. macOS mở mục Ghi màn hình và âm thanh hệ thống.
2. Bật Tawny. Nếu macOS hiện hộp xin quyền, chọn **Cho phép**.
3. Quay lại Tawny. Khi **Âm thanh máy** hiện **Đã bật**, bấm **Bắt đầu ghi**.

Bạn không phải mở lại app. Để ghi mà không có người khác, bấm **Chỉ ghi giọng tôi**. Tawny hỏi tối đa một lần mỗi ngày.

Để thử tiếng trước cuộc họp, vào **Cài đặt** › **Ghi âm và micro**. Bấm **Ghi thử 10 giây**. Nói một câu, rồi mở một video có tiếng. Cả hai thanh mức âm phải chạy. Tawny không giữ lại âm thanh thử.

Khi họp trực tiếp, vào **Cài đặt** › **Nâng cao** › **Xử lý âm thanh**. Đổi **Nguồn thu** sang **Chỉ micro**.

Để xem trạng thái quyền trong app, vào **Cài đặt** › **Nâng cao** › **Quyền của app**.

### Lịch

Bật **Cài đặt** › **Lịch và tự phát hiện** › **Lịch trên máy Mac**. Lần đầu, macOS hỏi Tawny có được truy cập lịch không. Chọn **Cho phép**.

Nếu lỡ bấm từ chối, dòng dưới công tắc ghi "macOS đang chặn quyền đọc lịch". Khi đó:

1. Mở Cài đặt hệ thống › Quyền riêng tư & Bảo mật › Lịch.
2. Bật Tawny.
3. Quay lại app.

Cách dùng lịch: xem [Lịch và nhắc ghi âm](#lịch-và-nhắc-ghi-âm).

## Chọn và kết nối model AI

![Cài đặt › Model AI khi đã kết nối Ollama](media/vi-ai-models.png)

Mở **Cài đặt** › **Model AI**. Mục này có hai dòng, mỗi dòng một trạng thái:

- **Chép lời**: model chuyển giọng nói thành chữ (whisper.cpp chạy ngay trên máy) và ngôn ngữ cuộc họp. Xem [Tải model chép lời](#tải-model-chép-lời).
- **Tóm tắt và hỏi đáp**: bạn phải tự chọn model. App không chọn sẵn model nào.

Để chọn nhà cung cấp, nhập địa chỉ hay API key, bấm **Đổi nhà cung cấp**. Trang **Model AI** mở ra với hai khối: **Chuyển giọng nói thành chữ** và **Tóm tắt và hỏi đáp**. Link **Cài đặt** ở đầu trang đưa bạn về.

### Tải model chép lời

Bản cài không kèm model chép lời. Màn chào tự tải model nên dùng là **small-q5_1** (khoảng 190 MB). Chỉ cần tải một lần.

- Có thể tải model khác trong danh sách.
- Model tải đầu tiên được dùng ngay.
- Có thể tạm dừng rồi tiếp tục tải. Nếu tắt app khi đang tải, app tải tiếp khi mở lại.
- Để chép lời chính xác hơn hay nhanh hơn, tải model khác. Sau đó bấm **Dùng model này**.
- Chưa tải xong model vẫn ghi âm được. Ghi chú có nhãn **Chờ lời thoại** và báo tiến độ tải. Khi tải xong, ghi chú tự có lời thoại.
- Nếu 15 giây không nhận được dữ liệu, ghi chú báo lượt tải bị dừng. Khi có mạng lại, app tự tải tiếp từ chỗ dừng. Để thử ngay, bấm **Thử lại**.
- Nếu ổ đĩa đầy, xoá bớt file. Sau đó bấm **Thử lại**.
- Nếu Tawny không ghi được vào thư mục model, sửa quyền của thư mục. Sau đó bấm **Thử lại**.
- Model nằm ở `~/Library/Application Support/Tawny/models/whisper`. Cỡ model: tiny 75 MB, base 60 MB, small 190 MB, medium 540 MB, large-v3-turbo-q5_0 550 MB, large-v3-turbo 1,6 GB.
- Để xoá model, bấm **Xoá** trong danh sách. Nếu model đó đang dùng, chọn model khác trước.

<img src="media/vi-whisper-models.png" width="390" alt="Bản desktop, Bước 1 › Model: các model whisper kèm dung lượng, chất lượng, tốc độ và nút Tải về">

**Máy không có mạng?** Làm như sau:

1. Ở máy khác, tải file model từ [trang model của whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp/tree/main), ví dụ `ggml-small-q5_1.bin`.
2. Chép file sang máy này, ví dụ qua USB hay thư mục chia sẻ.
3. Bấm **Nhập file model…** dưới danh sách.

Tawny so file với danh sách (SHA-256) rồi chép vào thư mục model. File hỏng hay khác phiên bản bị từ chối, và Tawny không chép gì. Nếu file bị đổi tên khi chép, Tawny vẫn nhận ra file theo nội dung. Nếu chưa dùng model nào, model vừa nhập được dùng ngay. Model `ggml-*.bin` không có trong danh sách vẫn được chép. Model đó chỉ được dùng khi chưa chọn model nào khác.

### Nhà cung cấp cho tóm tắt và hỏi đáp

Tawny hỗ trợ các nhà cung cấp sau cho tóm tắt và hỏi đáp:

| Nhà cung cấp | Chạy ở đâu | Cần gì |
| --- | --- | --- |
| Ollama | Trên máy bạn | Cài app Ollama và tải một model |
| LM Studio | Trên máy bạn | Cài LM Studio, tải model, bật máy chủ |
| Google (Gemini), OpenAI, Anthropic | Trên mạng | API key (mã truy cập) lấy ở trang của nhà cung cấp |
| Claude Code (CLI) | Trên mạng (Anthropic) | Bản desktop cho macOS hoặc Linux, và Claude Code đã đăng nhập trên máy |
| Codex (CLI) | Trên mạng (OpenAI) | Bản desktop cho macOS hoặc Linux, và Codex CLI đã đăng nhập trên máy |

### Riêng tư: trên máy hay trên mạng

- **Model trên máy** (Ollama, LM Studio): ghi chú và lời thoại không rời khỏi máy. Chạy được cả khi mất mạng. Máy cần đủ mạnh để chạy model.
- **Model trên mạng** (Gemini, OpenAI, Anthropic): dữ liệu rời khỏi máy. Mỗi lần tóm tắt hoặc hỏi đáp, app gửi nội dung cuộc họp lên máy chủ của nhà cung cấp bạn chọn. Nội dung gồm ghi chú tay, lời thoại và chữ trong ảnh chụp. Nhà cung cấp tính phí theo lượng chữ gửi và nhận. Phí trừ vào tài khoản gắn với API key của bạn. Chỉ dùng model trên mạng khi bạn chấp nhận điều đó. Cẩn thận nhất với cuộc họp có thông tin nhạy cảm.

Model bạn chọn quyết định dữ liệu đi đâu. Tawny không khoá model trên mạng.

### Dùng Ollama (khuyên dùng)

1. Tải và cài Ollama tại [ollama.com/download](https://ollama.com/download).
2. Tải một model. Mở app Terminal và chạy lệnh sau. Thay `qwen2.5:7b` bằng model bạn muốn:

   ```bash
   ollama pull qwen2.5:7b
   ```

3. Mở app Ollama và để app chạy.
4. Trong Tawny, vào **Cài đặt** › **Model AI** › **Đổi nhà cung cấp**. Ở khối Tóm tắt và hỏi đáp, chọn **Ollama**.
5. Bấm **Kết nối**. Nếu kết nối thành công, nhãn đổi thành "Đã kết nối · N model".
6. Mở ô **Model**, chọn một model.
7. Bấm **Lưu**. Nếu trước đó bạn dùng nhà cung cấp khác, nút này là **Lưu và dùng Ollama**.

LM Studio làm tương tự. Địa chỉ mặc định là `http://localhost:1234/v1`. Nếu cần, đổi địa chỉ ở ô **Địa chỉ máy chủ**.

### Dùng Google Gemini hoặc model trên mạng khác

1. Tạo API key ở trang của nhà cung cấp.
2. Trong **Cài đặt** › **Model AI** › **Đổi nhà cung cấp**, chọn **Google** (hoặc OpenAI, Anthropic).
3. Dán key vào ô **API key**. Bấm **Kết nối**.
4. Chọn model trong ô **Model**. Bấm **Lưu và dùng Google**.

Tawny lưu key trong Keychain của máy. Ô key luôn để trống. Key đã lưu hiện dạng "Đã lưu key ••••1234". Để xoá key, bấm **Xoá key**.

Từ đó, Tóm tắt và Hỏi đáp gọi thẳng model bạn chọn. Với cuộc họp dài, app chia cuộc họp thành nhiều phần, tóm tắt từng phần rồi gộp lại, như với Ollama. Bản web (chạy trong trình duyệt) không gọi được các model trên mạng.

### Dùng Claude Code thay cho API key

Nếu máy đã cài và đăng nhập Claude Code, Tawny dùng được nó mà không cần API key. Claude Code chạy tóm tắt, việc cần làm, tên cuộc họp, **Thử model khác** và Hỏi đáp. Tính năng này chỉ có trên bản desktop cho macOS và Linux.

Claude Code gửi lời thoại lên máy chủ của Anthropic.

1. Vào **Cài đặt** › **Model AI** › **Đổi nhà cung cấp**. Ở khối Tóm tắt và hỏi đáp, chọn **Claude Code**. Thẻ này chỉ hiện khi Tawny tìm thấy lệnh `claude` trên máy.
2. Bấm **Kết nối**. Tawny gửi một câu hỏi thử ngắn. Nếu chạy được, màn hình hiện phiên bản Claude Code.
3. Chọn model, hoặc chọn **Mặc định của CLI** để dùng model mặc định của Claude Code. Bấm **Lưu**.

Nếu Claude Code chưa đăng nhập, hộp lỗi hiện lệnh cần chạy: `claude auth login`. Chạy lệnh đó trong Terminal, rồi bấm **Thử lại**.

Tawny chạy Claude Code không có tool nào, trong một thư mục tạm rỗng và xoá thư mục đó sau mỗi lần chạy. Claude Code không đọc hay sửa được file của bạn. Lời thoại đi vào Claude Code qua đầu vào chuẩn (stdin), không nằm trên dòng lệnh. Nút **Huỷ** dừng Claude Code và các tiến trình con của nó trong vòng 5 giây.

Codex CLI dùng giống hệt. Chọn thẻ **Codex**. Thẻ này chỉ hiện khi Tawny tìm thấy lệnh `codex` trên máy. Codex gửi lời thoại lên máy chủ của OpenAI. Nếu Codex chưa đăng nhập, chạy `codex login` trong Terminal, rồi bấm **Thử lại**. Tawny chạy Codex không có shell, tìm web, sửa file, xem ảnh hay agent con. Codex vẫn đọc file `~/.codex/AGENTS.md` của anh chị. Nếu file đó dặn Codex trả lời theo cách nào, bản tóm tắt cũng theo cách đó.

### Tuỳ chỉnh thêm

Mở **Nâng cao** trong khối Tóm tắt và hỏi đáp:

- **Dùng model khác cho Hỏi đáp**: model lớn cho tóm tắt, model nhỏ cho hỏi đáp nhanh.
- **Độ sáng tạo**: thấp thì bám sát lời thoại, cao thì diễn đạt tự do hơn.
- **Câu lệnh tóm tắt**: lời dặn gửi cho model. Bấm **Điền lại câu lệnh gốc** để quay về mặc định.

## Màn Trang chủ

Trang chủ hiện cuộc họp kế tiếp trước tiên. Màu của vùng trên cùng cho biết trạng thái:

| Màu | Trạng thái |
| --- | --- |
| Vàng (tím mận ở giao diện tối) | Còn 20 phút trở xuống là tới giờ họp, hoặc cuộc họp đang diễn ra |
| Xanh | Tawny đang ghi |
| Tím nhạt (tím mận ở giao diện tối) | Cuộc họp kế tiếp còn lâu, hoặc không có cuộc họp |

Đường chấm bên dưới là ngày hôm nay:

- Sóng nhỏ là cuộc họp đã xong. Khung có chấm là cuộc họp đã xong mà lời thoại không có mốc giờ.
- Khung trống là cuộc họp chưa xong.
- Con cú đứng ở giờ hiện tại. Khi mọi cuộc họp hôm nay đã xong, cú ngủ.
- Bấm vào sóng hoặc khung để mở ghi chú. Rê chuột lên để xem tên cuộc họp.

**Vừa họp xong** hiện quyết định đầu tiên của mỗi cuộc họp đã xong. Cuộc họp chỉ có tóm tắt nhanh thì hiện một câu không thuộc **Các câu có thể là quyết định**. Nếu mọi câu đều có thể là quyết định, Trang chủ hiện **Chưa có biên bản**. Nếu quyết định dài, rê chuột lên để đọc đủ. Cuộc họp có ghi âm, lời thoại hoặc ghi chú mà chưa tóm tắt thì hiện **Chưa có biên bản**. Cuộc họp không có nội dung chỉ hiện trên đường chấm.

## Ghi âm cuộc họp

### Bắt đầu ghi

Có nhiều cách:

- Trang chủ: bấm **Ghi âm**. Nếu lịch còn cuộc họp hôm nay, app ghi vào ghi chú của cuộc họp kế tiếp. Nếu không, app tạo ghi chú mới.
- Trang chủ: bấm **Ghi cuộc họp khác**. App tạo ghi chú mới và ghi vào đó.
- Trong một ghi chú: bấm **Ghi âm** trên thanh công cụ, hoặc nhấn phím R.
- Thẻ nổi khi vào họp (bản desktop trên Mac): bấm **Ghi lại**. Xem [Thẻ nổi khi vào họp](#thẻ-nổi-khi-vào-họp).
- Icon Tawny trên menubar: chọn **Bắt đầu ghi**. Xem [Icon trên menubar](#icon-trên-menubar).

Lần đầu (hoặc khi đổi micro), hộp **Kiểm tra trước khi ghi** hiện ra:

1. Chọn micro và nói thử một câu. Nếu dòng dưới thanh mức âm báo "Mức âm tốt." thì micro dùng được.
2. Ở **Thu tiếng từ đâu**, chọn **Chỉ micro** (họp trực tiếp) hoặc **Micro và âm thanh máy** (họp online).
3. Báo cho người dự họp. Bấm **Sao chép câu này** rồi dán câu thông báo vào khung chat cuộc họp. Tích **Mình đã báo và mọi người đồng ý**.
4. Bấm **Bắt đầu ghi**. App đếm ngược 3 giây rồi ghi.

Nếu không muốn thấy hộp này nữa, tích **Lần sau bỏ qua bước này**.

Dòng dưới câu thông báo ghi chất lượng, bộ nhớ, bộ chép lời và tự dừng đang dùng. Để đổi, bấm **Đổi**. App mở **Cài đặt** › **Micro và ghi âm**.

### Trong lúc ghi

![Màn đang ghi: các câu trước, hàng chấm có con cú, câu mới nhất cỡ lớn và Ghi chú của tôi](media/vi-recording.png)

Màn đang ghi có các phần sau:

- Hàng chấm là tiếng nói. Nhãn trên hàng chấm cho biết ai đang nói: **Bạn đang nói** hoặc **Người khác đang nói**. Nhãn đổi trước khi có chữ.
- Chữ lớn là câu mới nhất. Các câu trước nằm trên hàng chấm.
- Khi app ghi cả hai bên, nền và tên của câu cho biết ai đã nói câu đó: tím là **Bạn**, xanh là **Người khác**. Màu và tên chỉ đổi khi có câu mới.
- Dưới câu lớn, mỗi hàng chấm nhỏ là một lượt nói mà app đang chép. Hàng có tên và giờ. Khi chữ tới, hàng biến mất. Nếu có nhiều hơn 2 lượt, app ghi số lượt còn lại, ví dụ **+1 lượt đang chép**.
- Khi app chỉ ghi giọng bạn, câu có màu xám và không có tên.
- **Ghi chú của tôi** nằm bên phải. Gõ ý chính vào đó trong lúc nghe. Để đổi độ rộng, kéo mép trái. App nhớ độ rộng này.
- Cửa sổ hẹp có hai tab **Lời thoại** và **Ghi chú của tôi**.

Để đọc lại cả lời thoại, cuộn lên, hoặc nhấn Page Up hay ↑. Khi có câu mới, chỗ bạn đang đọc không dời. Để quay về, bấm **Về câu đang nói**, nhấn Esc, hoặc cuộn tới cuối. Trỏ vào một câu để đánh dấu hoặc sao chép câu đó.

Để điều khiển bản ghi:

- Chấm đỏ và đồng hồ cho biết app đang ghi.
- **Dừng ghi** là nút đỏ ở đầu phải thanh ghi âm.
- Khi ghi cả hai bên, app tự nhận ngôn ngữ của người khác. Nếu họ đổi sang thứ tiếng khác giữa cuộc họp, mỗi phần giữ ngôn ngữ của nó. Giọng bạn theo ngôn ngữ cuộc họp. Nếu bạn đã tự chọn ngôn ngữ cuộc họp, app dùng ngôn ngữ đó cho cả hai bên.
- Để đổi ngôn ngữ trong lúc ghi, bấm **+** rồi mở **Ngôn ngữ của bạn** hoặc **Ngôn ngữ của người khác**. Chọn **Tiếng Việt**, **Tiếng Anh** hoặc **Tiếng Nhật**. Thay đổi có tác dụng từ câu đang nói. Hai mục này chỉ có khi app ghi cả hai bên.
- Để dịch lời người khác, bấm **Dịch**. Xem [Dịch trực tiếp](#dịch-trực-tiếp).
- Nếu bên kia không có tiếng trong 1 phút, app nhắc một lần. Khi đó, kiểm tra loa hoặc app họp.
- **Chỉ ghi giọng bạn**: app không thu được giọng người khác. Nếu có nút **Bật**, bấm nút đó. App đổi nguồn thu và mở mục quyền nếu cần. Thay đổi có tác dụng từ bản ghi sau.
- Nếu âm thanh máy bị ngắt giữa chừng, app vẫn ghi tiếp từ micro.
- Nút tạm dừng: ngừng ghi một lúc, bấm lần nữa để ghi tiếp.
- Nút ngôi sao (phím M): đánh dấu khoảnh khắc quan trọng để nghe lại sau. Dấu hiện trên ô ghi chú, ví dụ "Đánh dấu lúc 00:03".
- Nút **+**: chụp màn hình hoặc quay màn hình.
- Khi đã có lời thoại, nút **+** có thêm **Tìm và thay trong lời thoại** và **Sao chép lời thoại**.
- Lúc đang ghi, app ẩn **Hỏi về cuộc họp**, **Gửi biên bản** (hay **Xuất file**), **Mẫu** và **Tóm tắt cuộc họp**. Dừng ghi là các nút này hiện lại.
- Bản desktop: lời thoại hiện dần trong lúc họp, vài giây sau mỗi câu. Nếu người nói liền không nghỉ, app chép từng phần, khoảng 6–8 giây một lần.
- Rời sang màn khác vẫn ghi tiếp. Thanh "Đang ghi" ở dưới có nút **Quay lại** và **Dừng**.
- Nút đóng cửa sổ (nút đỏ hoặc ⌘W) chỉ ẩn cửa sổ, app vẫn ghi. Để mở lại, bấm icon trên Dock hoặc menubar. Để thoát hẳn, nhấn ⌘Q. Nếu đang ghi hay đang lưu bản ghi, app hỏi **Ở lại** hay **Vẫn đóng**.

### Icon trên menubar

Trên Mac, Tawny có icon con cú trên menubar (góc phải trên màn hình), kể cả khi cửa sổ đã đóng.

| Lúc | Icon | Menu khi bấm vào icon |
| --- | --- | --- |
| Không ghi | Con cú | **Bắt đầu ghi**, **Mở Tawny**, **Thoát Tawny** |
| Đang ghi | Con cú có chấm tròn, cạnh đó là đồng hồ `mm:ss` | Dòng "Đang ghi: <tiêu đề>", **Tạm dừng**, **Đánh dấu khoảnh khắc**, **Dừng ghi**, **Ẩn cửa sổ lời thoại**, **Mở Tawny**, **Thoát Tawny** |
| Tạm dừng | Như đang ghi, đồng hồ có thêm `⏸` | Dòng "Tạm dừng: <tiêu đề>", **Ghi tiếp**, **Dừng ghi**, … |

Tiêu đề dài được rút còn khoảng 40 ký tự, cắt ở chỗ hết một từ và thêm "…".

Menu này là menu gốc của macOS, nên script chụp ảnh không chụp được. Khi đang ghi, menu trông như sau:

```text
🦉● 12:34
  Đang ghi: Standup nhóm sản phẩm
  Tạm dừng
  Đánh dấu khoảnh khắc
  Dừng ghi
  Ẩn cửa sổ lời thoại
  Mở Tawny
  ─────────────
  Thoát Tawny
```

- **Bắt đầu ghi**: mở cửa sổ và ghi vào cuộc họp đang diễn ra trong lịch. Nếu không có cuộc họp nào, app tạo ghi chú "Ghi nhanh <giờ>".
- **Ẩn cửa sổ lời thoại**: ẩn [cửa sổ lời thoại trực tiếp](#cửa-sổ-lời-thoại-trực-tiếp) tới hết bản ghi. Bấm **Hiện cửa sổ lời thoại** để mở lại.
- Khi thẻ hỏi ghi đang hiện, menu có thêm các nút của thẻ, ví dụ **Ghi lại cuộc họp này**.
- **Dừng ghi**: như bấm **Dừng ghi** trong app.

### App tự dừng ghi khi nào

App tự dừng ghi, lưu file và báo lý do bằng một dòng thông báo ở góc dưới. App không hỏi lại. Khi app họp tắt micro, app hỏi chứ không tự dừng. Xem [Khi app họp tắt micro](#khi-app-họp-tắt-micro).

| Khi | Thông báo |
| --- | --- |
| Quá số phút im lặng đã đặt (mặc định 15 phút) | "Mình đã tự dừng vì <số phút> phút không có tiếng." |
| Máy chuyển sang chế độ ngủ (bản desktop) | "Mình đã dừng ghi vì máy chuyển sang chế độ ngủ." |
| Ghi chú gắn lịch đã quá giờ kết thúc 5 phút và 2 phút gần nhất không có tiếng | "Mình đã tự dừng vì đã quá giờ kết thúc trong lịch và không còn tiếng." |
| Ghi đủ 3 giờ | "Đã ghi đủ 3 giờ theo giới hạn trong Cài đặt. Mình đã dừng ghi." |

Nếu bạn đang ở app khác khi bản ghi tự dừng, cửa sổ nổi hiện lý do. Lý do ở lại tới khi bạn bấm **Mở ghi chú** hoặc **Để sau**. Nếu sau đó chép lời hoặc viết biên bản bị lỗi, cửa sổ hiện lỗi và nút **Thử lại**. Riêng khi mất micro, lý do vẫn ở lại.

Mức im lặng mặc định là 15 phút. Nếu máy đang để 10 phút (mặc định của bản cũ), app chuyển sang 15 phút một lần khi cập nhật. Các mức khác bạn đã chọn giữ nguyên. Hết mức im lặng, app dừng ngay, không hỏi trước.

Mức im lặng và giới hạn 3 giờ đều đổi hay tắt được. Vào **Cài đặt** › **Nâng cao** › **Hành vi ghi**. Bạn luôn dừng ghi được bằng **Dừng ghi** trong app hoặc trên menubar.

Micro có thể gửi im lặng tuyệt đối trong lúc ghi. Ví dụ: cấp quyền micro nhầm app, giao diện âm thanh bị tắt tiếng, micro USB rớt mà không ngắt. Khi đó, trong 3 giây app hiện cảnh báo "Micro đang gửi im lặng tuyệt đối". Cảnh báo hiện dưới tên ghi chú. Nếu bạn đang ở màn khác, cảnh báo hiện ngay trên thanh ghi.

Các nút trên cảnh báo:

- **Quyền micro** và **Cài đặt âm thanh**: trên macOS và Windows, mở đúng mục của hệ thống.
- **Đổi micro**: mở **Cài đặt** › **Ghi âm và micro**.

Nếu micro gần như không có tiếng hơn một phút, app nhắc nhẹ. App vẫn ghi tiếp. Khi có tiếng lại, cảnh báo tự ẩn.

![Cảnh báo micro im lặng dưới tên ghi chú khi đang ghi](media/vi-mic-warning.png)

### Khi micro bị ngắt

Nếu Tawny đang ghi cả người khác, bản ghi đi tiếp với giọng của họ. Cửa sổ chính và cửa sổ nổi báo micro vừa bị ngắt.

- Để ghi tiếp giọng của bạn, cắm lại đúng micro đó. Thông báo tự ẩn. Tawny không chuyển sang micro khác.
- Để ẩn thông báo, bấm **Đóng**. Bản ghi vẫn đi tiếp.
- Nếu âm thanh của máy cũng dừng, Tawny dừng ghi, lưu file và nói lý do.

Nếu Tawny chỉ ghi micro, app dừng ghi và lưu file. Cửa sổ nổi hiện lý do tới khi bạn đóng.

### Khôi phục bản ghi khi app bị tắt đột ngột

Trong lúc ghi, Tawny lưu âm thanh mỗi 5 giây. Nếu app hay máy tắt đột ngột, hãy mở lại Tawny. App hiện hộp **Khôi phục bản ghi dang dở?** kèm độ dài phần đã lưu.

- Để giữ phần đã lưu, bấm **Khôi phục**. Bản ghi vẫn tách giọng bạn và người bên kia.
- Nếu bạn đã thêm file âm thanh khác vào ghi chú đó sau khi app tắt, Tawny đặt bản khôi phục vào ghi chú riêng.
- Để xoá phần đã lưu, bấm **Bỏ bản ghi**.

Bạn có thể mất tối đa khoảng 5 giây cuối trước khi app tắt.

Sau khi khôi phục, app tự tạo lời thoại rồi tóm tắt.

### Khi ổ đĩa đầy

Khi ổ đĩa còn dưới 500 MB, màn ghi âm và cửa sổ nổi báo **Ổ đĩa sắp đầy**. Nếu Tawny không lưu được, hai chỗ này hiện cảnh báo tới khi lưu xong.

1. Không thoát Tawny. App đang giữ phần chưa lưu trong bộ nhớ.
2. Giải phóng dung lượng ổ đĩa.
3. Chờ cảnh báo mất. Tawny tự thử lưu lại mỗi 10 giây.

Nếu bạn thoát trước lúc đó, app hỏi lại. Nếu bạn vẫn đóng, phần chưa lưu sẽ mất.

### Sau khi dừng

Bấm **Dừng ghi**. Mặc định app tự xử lý: thanh dưới hiện "Đang tạo lời thoại", rồi "Đang tóm tắt". Trên bản desktop, app đã chép lời trong lúc họp. Vì vậy app chỉ chép nốt đoạn cuối ("Đang chép đoạn cuối…"). Nếu model bạn chọn chậm hơn lời nói trên máy này, app chép lại cả file sau khi dừng để lời thoại đúng hơn. Các dòng bạn đã sửa vẫn giữ nguyên. Để chép lại cả file, bấm **Tạo lại lời thoại**. Trong lúc chờ, bạn có thể làm việc khác hoặc bấm **Huỷ**.

Nếu chưa chọn model tóm tắt, app hiện hộp "Chưa chọn model tóm tắt" với nút **Mở Model AI**. App vẫn tạo lời thoại.

Nếu bạn thoát Tawny trước khi có đủ lời thoại, app chép tiếp khi bạn mở lại. Nếu bạn bấm **Huỷ**, app không tự chép tiếp. Để có lời thoại, mở ghi chú rồi bấm **Tạo lời thoại**.

Để xem lại trước khi xử lý, tắt **Tự xử lý sau khi ghi** ở **Cài đặt** › **Ghi chú**. Khi đó, sau khi dừng ghi, hộp **Xem lại bản ghi** hiện ra:

- **Ai đã nói?**: đặt tên cho từng người nói. App gợi ý tên từ lịch và từ ghi chú khác.
- **Giữ file ghi âm?**: chọn **Giữ file** để nghe lại. Chọn **Chỉ giữ lời thoại** để xoá file cho đỡ tốn bộ nhớ.
- Bấm **Lưu**, hoặc **Lưu và tóm tắt**.

## Lịch và nhắc ghi âm

### Lịch trên máy Mac

Tawny đọc lịch trong app Lịch của Mac, gồm cả tài khoản Google hay Outlook bạn đã thêm vào app Lịch. Lịch không rời khỏi máy.

1. Vào **Cài đặt** › **Lịch và tự phát hiện**, bật **Lịch trên máy Mac**.
2. Cho phép khi macOS hỏi quyền lịch. Dòng dưới công tắc đổi thành "Đã kết nối · N lịch".
3. Cuộc họp hôm nay và ngày mai hiện thành ghi chú ở Trang chủ và màn Ghi chú. Sự kiện cả ngày không được đưa vào.

App đọc lại lịch khi mở app, khi quay lại cửa sổ app và mỗi 10 phút. Ngày và giờ của ghi chú theo sự kiện:

- **Sự kiện đổi giờ trong hôm nay hoặc sang ngày mai**: ghi chú nhận ngày và giờ mới. Ghi chú đã có chữ, thư mục hay nhãn cũng vậy. Chữ bạn gõ giữ nguyên.
- **Sự kiện dời sang ngày xa hơn**: ghi chú đã có chữ hoặc đã đổi tên ở lại ngày cũ.
- **Bạn đã ghi âm hay tóm tắt cuộc họp**: ghi chú giữ ngày và giờ cũ.
- **Sự kiện bị huỷ**: app chỉ xoá ghi chú còn trống và chưa đổi tên.

Nếu lịch dời giờ kết thúc ra sau, bản ghi không tự dừng theo giờ kết thúc cũ.

App cũng giữ các thay đổi sau:

- **Tên bạn đã đổi**: app giữ tên bạn gõ cho ghi chú lịch. Giờ họp vẫn theo lịch.
- **Ghi chú bạn đã xoá**: ghi chú lịch đã xoá không quay lại. Các buổi khác của cuộc họp lặp vẫn còn.

Khi một cuộc họp trong lịch bắt đầu, Tawny hỏi bạn có muốn ghi không. Xem [Thẻ nổi khi vào họp](#thẻ-nổi-khi-vào-họp).

### Thẻ nổi khi vào họp

<img src="media/vi-meeting-popup.png" width="364" alt="Cửa sổ nổi: Ghi lại cuộc họp này? Zoom, có nút Ghi lại, Bỏ qua và Luôn ghi">

Thẻ nổi hiện khi một app họp bật micro, hoặc khi một cuộc họp trong lịch bắt đầu. Mỗi cuộc họp chỉ có một thẻ. Nếu bạn chưa bấm thẻ theo lịch, Tawny hỏi thêm một lần khi app họp bật micro.

Thẻ nằm bên phải màn hình, nổi trên cả app họp toàn màn hình. Thẻ không lấy bàn phím của app họp. Để dời thẻ, kéo thẻ tới chỗ khác.

- **Ghi lại**: bắt đầu ghi ngay. Tawny chỉ mở cửa sổ chính khi cần bạn cấp quyền hay kiểm tra micro.
- **Bỏ qua**: đóng thẻ. Tawny không hỏi lại cho cuộc họp đó. Một cuộc gọi khác trong cùng khung giờ vẫn được hỏi.
- **Luôn ghi**: ghi cuộc họp này. Từ đó, Tawny tự ghi mỗi khi app đó bật micro.

Khi thẻ đang hiện, bạn cũng dùng được bàn phím:

- ⌘⌥⇧R (phím ghi trong **Cài đặt** › **Phím tắt**): **Ghi lại**.
- ⌘⌥⇧X: **Bỏ qua**.

Thẻ tự ẩn sau 10 giây. Nếu rê chuột vào thẻ, thẻ ở lại.

App họp gồm Zoom, Microsoft Teams, Slack (huddle), Webex, FaceTime và trình duyệt. Tawny không biết tab nào của trình duyệt đang dùng micro. Vì vậy, thẻ chỉ ghi "Google Meet" khi cuộc họp trong lịch có link Google Meet. Nếu không, thẻ ghi tên trình duyệt và không có nút **Luôn ghi**.

### Dịch trực tiếp

Tawny dịch được câu tiếng Anh và tiếng Nhật của người khác sang tiếng Việt trong lúc ghi. Phần dịch chạy ngay trên máy của bạn. Tawny không gửi lời thoại ra ngoài.

1. Bắt đầu ghi cả micro và giọng người khác.
2. Bấm **Dịch** trên thanh ghi âm. Khi cửa sổ hẹp, bấm **+** rồi chọn **Dịch sang tiếng Việt**.
3. Lần đầu, app hỏi tải model dịch (khoảng 1,3 GB). Bấm **Tải và bật dịch**. Nút hiện phần trăm đã tải.

Câu gốc hiện trước. Khi có bản dịch, bản dịch vào chỗ câu đó, còn câu gốc lên trên với cỡ chữ nhỏ. Nếu bản dịch tới muộn hơn 8 giây, app chỉ giữ câu gốc.

- Để tắt, bấm **Dịch** lần nữa. Nếu bấm lúc đang tải, app tạm dừng tải. Bấm lại để tải tiếp.
- App chỉ dịch các câu tới sau khi bật.
- Sau cuộc họp, app dịch lại cả lời thoại. Xem [Dịch lời thoại](#dịch-lời-thoại).
- Để huỷ tải hoặc xoá model, vào **Cài đặt** › **Model AI** › **Dịch lời thoại**.
- Nút không hiện khi app chỉ ghi micro, hoặc khi chưa có model chép lời.

### Dịch lời thoại

Tawny dịch được cả lời thoại của ghi chú sau cuộc họp. Tiếng Anh và tiếng Nhật được dịch sang tiếng Việt. Tiếng Việt được dịch sang tiếng Anh. Phần dịch chạy ngay trên máy của bạn.

- Nếu bạn bật **Dịch** trong lúc ghi, app tự dịch khi lời thoại đã xong.
- Nếu không, mở menu **⋯** của khung Lời thoại rồi chọn **Dịch lời thoại**.

Khi dịch xong, chọn cách xem ở phía trên lời thoại: **Bản gốc**, **Bản dịch** hoặc **Song song**. Sao chép và xuất file theo cách xem đang chọn. Khi xem **Bản dịch** hoặc **Song song**, **Tìm và thay trong lời thoại** tìm cả chữ của bản dịch. **Thay** chỉ đổi chữ của bản gốc.

- Dòng có ghi **Đã sửa so với phụ đề** là dòng có bản dịch khác với phụ đề bạn đã thấy trong cuộc họp. Khi xem **Bản dịch** hoặc **Song song**, app hiện số dòng này.
- Nếu mất mạng khi đang tải model dịch, khung Lời thoại hiện **Mất mạng**. Có mạng lại thì app tự tải tiếp.
- Khi bạn sửa một dòng, app chỉ dịch lại dòng đó.
- Dòng nào không dịch được thì hiện câu gốc.
- App không dịch trong lúc đang ghi. Nếu bạn thoát app, lần mở sau app dịch tiếp.
- Bản tóm tắt vẫn dùng lời thoại gốc, vì bản dịch có thể sai.

### Tên và thuật ngữ

Tawny giữ nguyên các từ trong danh sách này khi dịch. App lấy tên từ lịch, tiêu đề và ghi chú của bạn.

1. Trong lúc ghi, bấm **+** rồi chọn **Tên và thuật ngữ**. Sau cuộc họp, mở menu **⋯** của khung Lời thoại.
2. Để thêm một từ, gõ từ đó rồi bấm **Thêm**. Để bỏ một từ, bấm **×**.

Nếu bạn đổi danh sách sau cuộc họp, app dịch lại các dòng có từ đó.

Danh sách dùng được cả với tên viết bằng chữ Nhật. Nếu danh sách có "Lan", bản dịch của "ランさん" ghi "Lan".

### Cửa sổ lời thoại trực tiếp

Khi đang ghi mà bạn chuyển sang app khác, một cửa sổ nhỏ hiện lời thoại trực tiếp. Khi bạn quay lại Tawny, cửa sổ tự ẩn. Cửa sổ có đồng hồ, tên người đang nói và câu mới nhất.

Tên ở hàng đầu là người đang nói. Màu nền và tên trên câu là của người đã nói câu đó. Hai tên này có thể khác nhau trong vài giây, vì chữ tới sau tiếng.

- Để dời cửa sổ, kéo cửa sổ đi. Cửa sổ vào góc màn hình gần nhất và Tawny nhớ góc đó.
- Để đọc các câu trước, bấm tay nắm ở mép dưới. Bấm lại để đóng.
- Để đánh dấu một đoạn, bấm ngôi sao.
- Để ẩn cửa sổ tới hết bản ghi này, rê chuột vào cửa sổ rồi bấm nút đóng.

Nếu không ai nói trong 12 giây, cửa sổ thu nhỏ. Khi có câu mới, cửa sổ mở lại. Nếu micro gửi im lặng, cửa sổ hiện cảnh báo. Kiểm tra micro có bị tắt tiếng không.

Sau khi bạn dừng ghi từ cửa sổ này, cửa sổ báo khi biên bản đã sẵn sàng. Nếu Tawny chưa viết được biên bản, bấm **Thử lại**.

Cửa sổ không lấy bàn phím. Mọi nút của cửa sổ cũng có trong menu của biểu tượng Tawny trên thanh menu.

### Chọn cách hỏi cho từng app

1. Vào **Cài đặt** › **Lịch và tự phát hiện**.
2. Bật **Hỏi khi có cuộc họp**.
3. Chọn cho từng app họp:
   - **Hỏi**: hiện thẻ nổi.
   - **Luôn ghi**: tự ghi, không hiện thẻ.
   - **Không ghi**: không hiện gì.

**Luôn ghi** ở dòng **Cuộc họp trong lịch** chỉ tự ghi khi có app họp bật micro. Nếu chưa có app nào, Tawny vẫn hỏi.

Để nhận thông báo macOS thay cho thẻ nổi, chọn **Hiện bằng** › **Thông báo macOS**.

### Khi app họp tắt micro

Khi bạn rời phòng họp, app họp tắt micro. Sau 3 giây, cửa sổ nổi hỏi "Cuộc họp đã kết thúc?". Bản ghi vẫn chạy trong lúc hỏi.

- **Dừng ghi**: dừng bản ghi.
- **Ghi tiếp**: ẩn câu hỏi, ghi tiếp. Nếu sau đó bạn vào một cuộc họp khác, Tawny hỏi lại.

Nếu một cuộc họp khác trong lịch bắt đầu và bạn vào họp, câu hỏi có tên cuộc họp đó:

- **Dừng và ghi**: dừng bản ghi này, ghi cuộc họp mới vào ghi chú riêng.
- **Ghi tiếp**: ẩn câu hỏi tới khi bản ghi này kết thúc.

Nếu bạn không trả lời, ghi chú có mốc giờ mà cuộc họp mới có thể bắt đầu.

Nếu app họp bật lại micro trong 2 phút, câu hỏi tự mất. Nếu bạn vào một cuộc họp khác, câu hỏi ở lại. Bấm **Dừng ghi** để cuộc họp mới có ghi chú riêng. Nếu bạn không trả lời, bản ghi tự dừng khi đủ số phút im lặng trong Cài đặt. App đặt **Không ghi** không làm hiện câu hỏi.

## Tải file ghi âm có sẵn lên

1. Vào màn **Ghi chú**, bấm **Tải file lên** ở đầu màn.
2. Chọn file `.mp3`, `.m4a`, `.wav`, `.webm`, `.ogg` hoặc `.aac`. Bản desktop trên Mac nhận tới 2 GB (`.webm`, `.ogg`: 500 MB). Bản web nhận tới 500 MB. Video và file lời thoại: xem bên dưới.
3. App tạo ghi chú mới mang tên file. App tự tạo lời thoại bằng whisper.cpp.

Khi tạo lời thoại, hộp tiến trình hiện phần đang chép và thời gian còn lại, ví dụ "Phần 37/141 · còn khoảng 4 phút":

- Bấm **Chạy nền**, nhấn Esc hoặc bấm × để ẩn hộp. Việc chép vẫn chạy, tiến độ hiện ở thanh dưới màn hình. Trong lúc chờ, bạn mở được ghi chú khác hoặc ghi âm.
- Khung Lời thoại của ghi chú hiện "Đang tạo lời thoại… 37/141".
- Để dừng hẳn, bấm **Huỷ** trong hộp, trên thanh dưới, hoặc trong khung Lời thoại của ghi chú.
- Nếu thanh dưới đang hiện việc khác, app báo việc này đang chờ. Thanh hiện việc này khi việc kia xong.

Trong ghi chú chưa có lời thoại, khung Lời thoại cũng có nút **Tải file lên**. Nếu ghi chú đã có file ghi âm, app hỏi "Thay bằng file tải lên?". Bấm **Thay file** để thay cả file và lời thoại cũ.

Tawny kiểm file trước. Nếu file rỗng hoặc chưa đủ, app báo và không tạo ghi chú. File ghi âm và lời thoại đang có giữ nguyên. Hãy chép lại file từ điện thoại rồi tải lên.

Một số file cần đọc lâu hơn. Nếu lúc đó bạn đang gõ hoặc sang màn khác, Tawny giữ nguyên màn đó. Tawny tạo ghi chú và lời thoại ở chế độ nền.

**Video cuộc họp** của Zoom, Teams hay Meet (`.mp4`, `.mov`) nhập giống file ghi âm. Bản desktop nhận video tới 4 GB, bản web tới 1 GB. Tawny chỉ giữ phần tiếng (file WAV, khoảng 115 MB mỗi giờ) rồi tạo lời thoại. Nếu video không có tiếng, app báo và không tạo ghi chú.

**Lời thoại có sẵn**: tải lên hay thả file `.vtt` (Zoom, Teams, Meet), `.srt` hoặc `.txt`. Mỗi đoạn phụ đề thành một dòng lời thoại kèm mốc bắt đầu và kết thúc. Tên người nói lấy từ thẻ giọng của Teams (`<v Tên>`) hoặc tiền tố `Tên: câu` (Zoom, và file `.srt` do Tawny xuất). Với file `.txt`, mỗi dòng chữ là một dòng lời thoại, không có mốc. Sau đó app tự tóm tắt như sau khi ghi.

Bạn cũng có thể kéo file từ Finder thả vào cửa sổ Tawny:

- Ở Trang chủ hay danh sách ghi chú: mỗi file thành một ghi chú mới.
- Khi đang mở một ghi chú: file gắn vào ghi chú đó.

Trên Mac, bạn cũng có thể thả file ghi âm lên icon Tawny ở Dock. Hoặc chọn **Mở bằng › Tawny**.

### Nhập file ghi âm từ điện thoại

Bản desktop theo dõi được một thư mục và tự nhập file ghi âm bạn lưu vào đó. Tính năng này tắt cho tới khi bạn chọn thư mục.

1. Mở **Cài đặt** › **Ghi âm và micro**.
2. Ở **Thư mục nhập tự động**, bấm **Dùng iCloud Drive**. Tawny tạo thư mục `Tawny Inbox` trong iCloud Drive. Để dùng thư mục khác, bấm **Chọn thư mục…**.
3. Trên iPhone, mở bản ghi trong app Ghi âm. Chọn **Chia sẻ** › **Lưu vào Tệp**, rồi chọn `Tawny Inbox`.

Khi file đã đủ, Tawny tạo ghi chú mang đúng ngày giờ ghi. Sau đó lời thoại và bản tóm tắt chạy nền. Tawny chuyển file vào thư mục con `Imported`, không xoá file.

- Tawny nhập file ghi âm và video, không đọc thư mục con.
- Nếu Tawny đang đóng, file được nhập ở lần mở sau.
- Nếu bạn đang ghi âm, Tawny chờ ghi xong rồi mới nhập.
- Nếu bản ghi đã được nhập trước đó, Tawny chỉ chuyển file, không tạo ghi chú thứ hai.
- Nếu không nhập được, file ở lại thư mục. **Cài đặt** hiện lý do.
- Để dừng, bấm **Tắt**. Các file của bạn vẫn ở chỗ cũ.

Nút **Dùng iCloud Drive** chỉ có trên máy Mac có iCloud Drive. Trên Windows và Linux, chọn một thư mục mà điện thoại đồng bộ được.

Để xem mọi ghi chú có file ghi âm, ở màn **Ghi chú** bấm bộ lọc **Có ghi âm**. Trong một ghi chú, nghe lại bằng [dải cuộc họp](#dải-cuộc-họp). Menu ⋯ có **Tạo lời thoại** (hoặc **Tạo lại lời thoại**), **Tải file ghi âm** và **Xoá ghi âm**. Xoá ghi âm không xoá lời thoại và ghi chú.

## Dải cuộc họp

Dải cuộc họp là sóng âm của cả cuộc họp, nằm ngay dưới tên ghi chú. Mỗi người có một màu.

Khi bạn bấm **Dừng ghi**, sóng của màn đang ghi dời lên và thành dải này. Trong lúc đó bạn vẫn bấm và gõ được. Nếu máy bật **Giảm chuyển động**, dải hiện ngay tại chỗ.

- **Cột** càng cao thì đoạn đó nói càng nhiều. Hàng chấm là lúc im lặng.
- **Vùng màu** dưới sóng cho biết ai nói lâu nhất ở đoạn đó. Vùng **Trao đổi** là lúc nhiều người nói xen nhau.
- **Lá cờ có số** là một quyết định. Cờ nằm ở câu gốc của quyết định đó. Số trên cờ giống số trong biên bản. Quyết định chưa tìm thấy câu gốc thì không có cờ.
- **Ngôi sao** là chỗ bạn đã đánh dấu. **Ảnh nhỏ** là ảnh chụp màn hình trong lúc họp.

Để dùng dải:

1. Bấm vào dải, lá cờ, ngôi sao hay ảnh để nghe từ chỗ đó.
2. Bấm nút tròn ở đầu dải để phát hoặc tạm dừng.
3. Trỏ chuột vào dải để xem ai nói câu gì lúc đó.
4. Bấm tên một người để chỉ xem các đoạn của người đó. Bấm lại để xem đủ mọi người.

Khi bạn cuộn xuống, dải thu lại thành một thanh mỏng ở đầu cửa sổ. Thanh này vẫn phát và tua được.

Nếu ghi chú không có file ghi âm, dải không có nút phát. Khi đó, bấm vào dải để mở tab **Lời thoại** ở đúng câu. File chữ không có mốc thời gian chỉ có hàng chấm.

## Lời thoại

![Tab Lời thoại, mỗi dòng một người nói](media/vi-transcript.png)

Mở một ghi chú, rồi bấm tab **Lời thoại** cạnh tab **Biên bản**. Câu gốc của một quyết định có số của quyết định đó.

- Mỗi đoạn có tên người nói và mốc thời gian. Nếu có file ghi âm, bấm mốc thời gian để nghe lại từ đó.
- Dùng phím mũi tên lên, xuống để đi từng đoạn. Nhấn Enter để nghe đoạn đang chọn.
- Dòng trên lời thoại cho biết lời thoại tạo bằng gì. Khi whisper.cpp chép xong file ghi âm, dòng này ghi "Đã chép lời".
- Để chạy whisper.cpp lại trên file ghi âm, bấm ⋯ › **Tạo lại lời thoại**.
- Dưới dòng này là ngôn ngữ whisper.cpp đã dùng. Nếu bạn và người khác nói hai thứ tiếng, dòng này ghi cả hai.
- Nếu bạn chưa tự chọn ngôn ngữ cuộc họp, app chỉ tự nhận ngôn ngữ của người khác. Khi họ nói quá ít hoặc nói một thứ tiếng khác, app dùng ngôn ngữ cuộc họp.
- Nếu chọn **Ngôn ngữ cuộc họp: Tự nhận diện**, app nghe 30 giây đầu có tiếng một lần. App chọn tiếng Việt, trừ khi tiếng Anh hoặc tiếng Nhật rõ ràng hơn hẳn. Nếu app ghi cả hai bên, app chọn riêng ngôn ngữ của bạn và của người khác. App giữ ngôn ngữ đó cho tới khi người nói đổi sang thứ tiếng khác. Khi bạn tạo lại lời thoại, app dùng lại các ngôn ngữ đã nhận. Nếu app nhận sai ngôn ngữ, bấm ⋯ rồi chọn mục **Chép lại bằng** thứ tiếng đúng.
- Khi app ghi cả hai bên, các nút này dùng một ngôn ngữ cho cả hai bên. Để quay lại, bấm **Tự nhận lại ngôn ngữ**.
- Khi app ghi cả hai bên, một dòng kết thúc khi người đó ngừng và người kia nói. Nếu máy bận và mất vài giây âm thanh, app để im lặng ở chỗ đó. Vì vậy mốc giờ của các câu sau vẫn đúng.
- App bỏ các câu whisper tự sinh ra khi chỉ nghe tiếng ồn hay im lặng. Ví dụ: câu kết video YouTube ("Hãy đăng ký kênh", "Thanks for watching"), nhãn âm thanh như "[Music]", dòng chỉ có dấu câu.
- **Tốc độ phát**: chọn 1×, 1,25×, 1,5× hoặc 2×.
- **Tải file ghi âm**: lưu file về máy.
- Nút sao chép cạnh tiêu đề khung: sao chép toàn bộ lời thoại.

Để đổi tên người nói, bấm nút ba chấm (Tuỳ chọn khác của ghi chú) › **Đặt tên người nói**. Menu đó cũng có **Xoá lời thoại**.

Ô tên gợi ý người dự họp trong lịch trước, rồi tới tên bạn đã đặt ở ghi chú khác. Bấm phím mũi tên xuống để mở danh sách, hoặc gõ để lọc. Bạn vẫn gõ được tên mới.

### Ai nói câu nào

Nếu ghi với nguồn **Micro và âm thanh máy**, lời thoại tự chia người nói:

- Tiếng từ micro mang tên bạn. Tên lấy ở **Cài đặt** › **Chung**. Nếu tên để trống, app dùng "Tôi".
- Tiếng từ loa (người trong Zoom, Meet, Teams) là "Người bên kia". Nếu lịch đã có danh sách người dự, nhãn này không tính là một người dự.

Nếu cuộc họp online có nhiều người bên kia, bật **Cài đặt** › **Model AI** › **Tách người nói**. Tính năng này mặc định tắt. Khi bật:

1. Sau khi tạo lời thoại, thanh dưới hiện "Đang tách người nói".
2. Lời thoại chia thành "Người bên kia 1", "Người bên kia 2"…

Tách người nói chạy trên máy và tốn thêm vài phút với cuộc họp dài. Để bỏ, bấm **Huỷ** trên thanh dưới. Nếu bạn huỷ, bị lỗi hay app chỉ nghe thấy một người, lời thoại giữ Tôi và Người bên kia.

Nếu ghi chỉ bằng micro (họp trực tiếp), app không chia được người nói theo cách này.

### Gợi ý tên người đã gặp

App có thể nhận ra giọng của người bạn đã đặt tên và gợi ý tên ở cuộc họp sau. Tính năng này chỉ có ở bản desktop và mặc định tắt.

1. Bật **Cài đặt** › **Model AI** › **Tách người nói**.
2. Bật **Cài đặt** › **Quyền riêng tư** › **Nhận giọng người đã đặt tên**.
3. Sau cuộc họp, đặt tên người nói. App lưu mẫu giọng của người đó.
4. Ở cuộc họp sau, tên app nhận ra có nhãn "gợi ý". Bấm vào tên, rồi chọn **Đúng là …** hoặc **Không phải …**. Bấm **Lưu** trong hộp **Đặt tên người nói** cũng là xác nhận mọi tên gợi ý.

- Nếu bạn gõ tên trước khi app tách xong người nói, tên đó là gợi ý. Xác nhận tên để app lưu mẫu giọng.
- Nếu bạn ghi đè bản ghi, app bỏ tên người bên kia của bản ghi cũ.
- App chỉ gợi ý khi giọng khớp rõ và người đó nói ít nhất 6 giây. Nếu không chắc, app giữ "Người bên kia".
- Mẫu giọng là dữ liệu sinh trắc. App chỉ lưu trên máy này, không gửi đi và không đưa vào bản sao lưu. Hãy báo cho người dự họp trước khi bật.
- Để xoá mẫu giọng của một người hay của mọi người, dùng danh sách dưới công tắc. Khi bạn tắt công tắc, app xoá hết mẫu giọng. Tên trong ghi chú vẫn giữ.

## Bản tóm tắt

![Tab Tóm tắt: tổng quan, điểm chính, quyết định, việc cần làm và câu hỏi còn mở](media/vi-summary.png)

Trong ghi chú, bấm **Tóm tắt cuộc họp** (hoặc ⌘ Enter). Nút chỉ bấm được khi có ghi chú tay hoặc lời thoại, và app không đang ghi.

Kết quả hiện ở tab **Biên bản**, theo thứ tự: quyết định, việc cần làm, tóm tắt, điểm chính, câu hỏi còn mở. Việc cần làm xếp theo từng người. Nếu cuộc họp không có quyết định, tóm tắt lên đầu.

Trong lúc model viết, ghi chú hiện **Đang viết biên bản…** và nút **Huỷ**. Bạn vẫn gõ ghi chú được. Nếu viết lỗi, bấm **Thử lại**, hoặc **Tóm tắt nhanh** để lấy các câu chính từ lời thoại.

- Bấm vào chữ để sửa.
- Để bỏ một quyết định, xoá hết chữ của nó. Bấm **Hoàn tác** trong thông báo để lấy lại.
- Bấm mốc thời gian cạnh một ý để nghe lại hoặc xem đoạn lời thoại gốc.
- Để nghe lại, đổi người làm hay xoá một việc, trỏ vào việc rồi bấm **⋯** sau hạn. Để bỏ người làm, chọn **Chưa giao**. Bấm hạn để sửa hạn. Xoá hết chữ thì việc không có hạn.
- Bản tóm tắt ghi "Kết quả mẫu, chưa dùng model thật." là bản có sẵn trong dữ liệu mẫu. Model của bạn không viết bản này. Bấm **Tóm tắt cuộc họp** để model đang chọn viết bản thật.

**Câu gốc của quyết định.** Cạnh mỗi quyết định là câu trong lời thoại mà app tìm được, kèm tên người nói và giờ.

- Để nghe câu đó, bấm nút phát hoặc số của quyết định.
- Để xem câu đó trong lời thoại, bấm vào câu.
- Nếu app không chắc, app ghi **Chưa tìm thấy câu gốc**. Bấm **Tìm trong lời thoại** để tự tìm.
- Số có nền vàng là số mà câu gốc không có. App có thể nghe sai, hoặc AI có thể viết sai. Nghe lại câu gốc, rồi bấm **Sửa** hoặc **Đúng rồi**.
- Khi bạn sửa quyết định, câu gốc giữ nguyên.

**Khi chưa có AI.** Nếu chưa chọn model AI, tab **Biên bản** hiện các câu có thể là quyết định. App chép nguyên các câu này từ lời thoại hoặc ghi chú. Bấm **Chọn AI để viết** để có biên bản thật.

Mỗi lần tóm tắt, app tạo một phiên bản mới. Bấm ⋯ › **Phiên bản tóm tắt** để:

- Mở một phiên bản cũ. Bản cũ chỉ xem, không sửa.
- **Dùng bản này**: chọn phiên bản đang xem làm bản chính.
- **So sánh**: đặt hai phiên bản cạnh nhau.
- **Thử model khác** (trong ⋯): chọn 1 model để chạy lại. Hoặc chọn 2 model để chạy song song rồi so sánh (**Chạy 2 model và so sánh**). Bản đang dùng giữ nguyên.

Tab **Ghi chú của tôi** có ghi chú tay bạn gõ. Bấm ⋯ › **Phân tích** để xem số đoạn, số từ, tốc độ nói, ai nói nhiều nhất và từ khoá. App tính ngay trên máy, không gửi tới model nào.

Nếu còn ghi chú chưa tóm tắt, màn Việc cần làm có nút **Tóm tắt N cuộc họp còn dở**.

## Việc cần làm

![Màn Việc cần làm, nhóm theo cuộc họp](media/vi-tasks.png)

Mỗi bản tóm tắt rút ra việc cần làm. Màn **Việc cần làm** gom tất cả, nhóm theo cuộc họp.

- Tích ô để đánh dấu xong.
- Lọc **Đang mở**, **Đã xong**, **Tất cả**.
- Bấm biểu tượng thùng rác để xoá một việc. Nếu lỡ xoá, bấm **Hoàn tác** trên thông báo vừa hiện, hoặc nhấn ⌘Z.
- Để thêm việc, bấm **Thêm việc** trong tab **Biên bản**.

Trang chủ hiện tối đa 5 việc còn mở, kèm tên người làm.

### Trang của một người

Mỗi người trong các cuộc họp của bạn có một trang. Trang này hiện việc còn mở của người đó, quyết định trong các cuộc họp chung và danh sách cuộc họp chung. Mục mới nhất ở trên cùng.

Để mở trang, làm một trong hai cách:

- Trong lời thoại, bấm tên người nói. Sau đó bấm **Mở trang của …**.
- Nhấn ⌘K rồi gõ tên. Chọn tên ở nhóm **Người**.

Trên trang, tích ô để đánh dấu xong một việc. Ghi chú gốc cũng đổi theo. Để mở cuộc họp, bấm dòng của cuộc họp đó.

Tawny nhận ra một người theo tên, không phân biệt chữ hoa và khoảng trắng thừa. Tên khác dấu là hai người khác nhau: "Thúy" và "Thùy". Tên viết không dấu, ví dụ "Pham Lan", tính cho "Phạm Lan" khi chỉ có một người khớp. "Lan" và "Phạm Lan" là hai người khác nhau. Vì vậy, đặt cùng một tên đầy đủ ở mọi cuộc họp. Nhãn chung như "Người bên kia 1" không có trang. Để người nói có trang, đặt tên cho người đó trước.

### Việc còn mở từ lần trước

Cuộc họp có thể lặp lại, ví dụ họp tuần. Tawny tìm ghi chú đã tóm tắt gần nhất của cùng cuộc họp. Ghi chú khớp khi cùng sự kiện trong lịch, hoặc cùng tiêu đề và phần lớn người dự trùng nhau.

- Trước giờ họp, Trang chủ hiện thẻ **Còn mở từ lần trước** với tối đa 3 việc. Bấm tên thẻ để mở ghi chú cũ.
- Tích một việc ở Trang chủ để đánh dấu xong việc đó trong ghi chú cũ.
- Khi bắt đầu ghi cuộc họp này, Tawny thêm các việc còn mở vào ghi chú mới, dưới mục **Từ lần trước**. Việc của người khác kèm tên người đó. Tawny chỉ thêm một lần.

Nếu không có ghi chú khớp, hoặc ghi chú cũ không còn việc mở, Trang chủ không hiện thẻ này.

### Gửi việc sang Lời nhắc của Apple

Tính năng này có trên bản Mac và mặc định tắt. Tawny chỉ gửi việc giao cho bạn.

1. Vào **Cài đặt** › **Lịch và tự phát hiện**.
2. Bật **Gửi việc của tôi sang Lời nhắc**. Chọn **Cho phép** khi macOS hỏi quyền.
3. Nếu muốn dùng danh sách khác, chọn ở **Danh sách lời nhắc**.

- **Việc mới:** Tawny tự gửi việc của các bản tóm tắt mới. Với việc có từ trước, bấm **Gửi sang Lời nhắc** cạnh việc đó ở màn **Việc cần làm**. Với việc bạn làm chung với người khác, cũng gửi theo cách này.
- **Tóm tắt lại cùng cuộc họp:** nếu một việc cũ không còn trong bản mới, Tawny không tự gửi các việc mới, để tránh trùng. Gửi từng việc ở màn **Việc cần làm**.
- **Đánh dấu xong:** tích việc ở Tawny hay ở Lời nhắc thì bên kia cũng xong.
- **Chữ và hạn:** sửa trong Tawny thì Lời nhắc đổi theo. Sửa trong Lời nhắc thì chỉ Lời nhắc đổi.
- **Hạn:** nếu hạn không rõ, ví dụ "cuối tháng", lời nhắc không có ngày.

Nếu bạn xoá lời nhắc, việc vẫn còn trong Tawny và Tawny không tạo lại lời nhắc. Khi bạn xoá việc hay ghi chú trong Tawny, app hỏi có xoá cả lời nhắc không. Tawny không sửa hay xoá lời nhắc không do Tawny tạo.

Biểu tượng đồng hồ cạnh một việc nghĩa là việc đang chờ gửi. Nếu Tawny không gửi được, màn **Việc cần làm** ghi lý do và có nút mở Cài đặt.

Nếu macOS chặn quyền, bật Tawny trong Cài đặt hệ thống › Quyền riêng tư & Bảo mật › Lời nhắc, rồi quay lại app.

## Hỏi về cuộc họp

Trong ghi chú, bấm **Hỏi về cuộc họp** (hoặc phím C). Khung hỏi đáp mở trong tab **Lời thoại**.

- Bấm một câu gợi ý, ví dụ "Có việc gì cần làm?". Hoặc gõ câu hỏi vào ô "Hỏi về nội dung cuộc họp…".
- App trả lời dựa trên ghi chú và lời thoại của cuộc họp đó.
- Chọn model tóm tắt trước, giống như khi tóm tắt.
- Bấm dấu X ở khung để đóng và quay lại Lời thoại.

**Hỏi nhiều cuộc họp một lúc.** Nhấn ⌘K rồi gõ câu hỏi. Chọn hàng **Hỏi Tawny: …** để mở màn Hỏi Tawny, tìm trong mọi ghi chú. Có thể gõ câu hỏi không dấu: `bao gia` cũng tìm ra `báo giá`. Ở màn Ghi chú, khi chọn một thư mục hay một nhãn, khung này chỉ tìm trong các ghi chú đang hiện. Câu trả lời ghi tên và ngày của cuộc họp nguồn. Bấm vào tên để mở ghi chú. Nếu các cuộc họp quá dài so với giới hạn của model, Tawny chỉ tìm trong các cuộc họp liên quan nhất. Câu trả lời ghi số cuộc họp đã tìm.

![Màn Hỏi Tawny: câu trả lời có link tới cuộc họp nguồn](media/vi-ask.png)

## Viết tài liệu

Tawny viết tài liệu theo mẫu từ nội dung một cuộc họp. Mẫu có sẵn: biên bản họp, spec/PRD ngắn, decision record (ADR), báo cáo tuần và ghi chú phỏng vấn. Mẫu ghi chú tự tạo cũng dùng được.

Trước khi bắt đầu, ghi chú cần có ghi chú tay hoặc lời thoại. Bạn cũng cần chọn model tóm tắt ở **Cài đặt** › **Model AI**.

1. Trong ghi chú, mở **⋯** › **Viết tài liệu…**. Chọn mẫu.
2. Model viết từng mục riêng, từ ghi chú tay, lời thoại và bản tóm tắt. Nếu cuộc họp không nói tới một mục, model ghi "Chưa có thông tin trong cuộc họp." và không tự thêm nội dung.
3. Kết quả nằm ở tab **Tài liệu**. Bấm vào một mục để sửa. Nút **Viết lại** cạnh mục chỉ viết lại mục đó. Các mục khác giữ nguyên, kể cả chỗ đã sửa tay.
4. Xuất hoặc xoá tài liệu bằng các nút sau:

   - **Xuất .md**: tải file Markdown có khối front-matter (tiêu đề, ngày, người dự, mẫu, trạng thái, model).
   - **In / PDF**: mở hộp in. Chọn lưu PDF trong hộp đó.
   - **Viết lại từ đầu…**: chọn mẫu và viết lại cả tài liệu.
   - Nút thùng rác: xoá tài liệu.

Để dặn AI cách viết, sửa mẫu ở **Cài đặt** › **Mẫu ghi chú**. Trong ô **Các mục**, thêm `|` và lời dặn sau tên mục. Ví dụ: `Quyết định | mỗi quyết định một dòng, ai chốt, vì sao`. Ô **Văn phong khi viết tài liệu** đặt giọng văn cho cả tài liệu. Từ trong **Model AI › Nâng cao › Từ điển riêng** được viết đúng như đã nhập.

## Gửi ghi chú cho agent trên máy

Tính năng này có trên bản desktop cho macOS và Linux. Nếu máy đã cài agent lập trình như Claude Code, Codex CLI, Gemini CLI hay Aider, Tawny gửi được ghi chú cho agent đó. Ví dụ, agent chuyển việc cần làm thành task trong thư mục dự án. Agent chạy trên máy bằng đăng nhập của chính nó. Tawny không đọc thông tin đăng nhập này.

<img src="media/vi-agents.png" width="460" alt="Model AI › Agent trên máy: tìm thấy Claude Code kèm phiên bản, các agent khác chưa cài kèm lệnh cài">

1. Vào **Cài đặt** › **Model AI** › **Agent trên máy**, bấm **Quản lý**. Màn này liệt kê agent tìm thấy kèm phiên bản. Agent chưa cài hiện **Không tìm thấy** kèm lệnh cài. Sau khi cài agent, bấm **Dò lại**.
2. Không bắt buộc: bấm **Thêm lệnh** để thêm lệnh riêng, ví dụ `claude --model sonnet -p {prompt}`. Tawny hiện đúng lệnh và hỏi xác nhận trước khi lưu. Trong lệnh:

   - `{prompt}` là yêu cầu cộng ghi chú.
   - `{cwd}` là thư mục làm việc.
   - Nếu lệnh không có `{prompt}`, ghi chú đi qua standard input.
3. Trong ghi chú, mở **⋯** › **Gửi cho agent…**. Chọn agent.
4. Bấm **Chọn thư mục…** để chọn thư mục làm việc. App nhớ thư mục này theo thư mục của ghi chú.
5. Chọn việc cho agent. Có ba loại: viết tài liệu nháp, tạo task hoặc issue từ việc cần làm, hay tự viết yêu cầu.
6. Nếu muốn gửi cả lời thoại, bật **Gửi kèm lời thoại**. Tuỳ chọn này mặc định tắt. Bản tóm tắt, việc cần làm và ghi chú tay luôn được gửi.
7. Lần đầu, Tawny cảnh báo về quyền của agent. Agent đọc, sửa được file trong thư mục đó và chạy lệnh ở đó. Agent cũng có thể gửi nội dung lên dịch vụ đám mây của nó.
8. Output của agent hiện dần trong lúc chạy. Để ngắt agent, bấm **Dừng**. Output tới lúc đó vẫn được giữ.
9. Khi agent chạy xong, hộp hiện các file agent đã đổi trong thư mục (**Mở trong thư mục**). Bấm **Lưu vào ghi chú** để thêm câu trả lời vào cuối ghi chú tay. Câu trả lời nằm dưới tiêu đề "Agent: <tên>".

Agent chạy ở chế độ mặc định an toàn nhất. Tawny không thêm cờ bỏ qua bước xin quyền của agent.

Agent có thể gửi ghi chú lên dịch vụ đám mây của nó. Windows chưa có tính năng này.

## Ảnh và sơ đồ trong ghi chú

![Ghi chú có ảnh bảng trắng dán vào và sơ đồ mermaid vẽ bên dưới](media/vi-media.png)

- Để chèn ảnh PNG, JPEG vào ô **Ghi chú của tôi**, **dán** (⌘V) hoặc **kéo thả** ảnh. Cũng có thể dùng **⋯** › **Chèn ảnh…**. Ảnh lưu trên máy. Ghi chú có thêm dòng dạng `![bảng trắng](media:m-…)`. Ảnh lớn hơn 2560 px được thu nhỏ.
- Khi đang ghi, bấm **+** › **Chụp màn hình** trên thanh ghi âm để chụp một màn hình hay cửa sổ. Ảnh gắn vào mốc thời gian đang ghi. Bấm mốc dưới ảnh để nghe lại từ đó.
  - Trình duyệt hỏi chọn màn hình hay cửa sổ nào.
  - Bản desktop mở hộp chọn màn hình hay cửa sổ. Cho tới khi dừng ghi, phím ⌘⌥⇧S chụp lại đúng chỗ đó.
  - Trên Mac, bản desktop đọc chữ tiếng Việt và tiếng Anh trong ảnh chụp, ngay trên máy.
    - Tóm tắt, Hỏi đáp và tìm kiếm dùng chữ này. Nhờ vậy, số liệu chỉ có trên slide cũng vào được bản tóm tắt.
    - Tawny không gửi ảnh đi. Nếu dùng nhà cung cấp trên mạng, Tawny gửi chữ đó cùng lời thoại.
    - Tóm tắt nhanh không dùng chữ này. Tawny không đọc chữ trong clip quay màn hình.
    - Khi xoá ảnh chụp hoặc xoá ghi chú, chữ đọc được cũng bị xoá.
  - Để xoá một ảnh chụp, bấm nút thùng rác dưới ảnh.
- Để app tự chụp slide, bấm **+** › **Tự chụp slide…** khi đang ghi (bản desktop). Sau đó chọn cửa sổ cuộc họp.
  - Báo mọi người trước khi chụp nội dung họ chia sẻ.
  - Tawny giữ một ảnh khi slide đổi và đứng yên khoảng 4 giây. Nếu slide hiện từng dòng, app chỉ giữ bản đủ dòng nhất.
  - App chỉ chụp cửa sổ đã chọn. Nếu cửa sổ đóng, app dừng chụp và vẫn ghi âm. Khi cửa sổ thu nhỏ, app chờ.
  - Thanh ghi âm hiện trạng thái và số ảnh. Để dừng chụp, bấm nút đó.
  - App bỏ qua vùng luôn động, ví dụ khung hình người nói. Khi không ai chia sẻ màn hình, app chỉ giữ vài ảnh.
  - Khi nút ghi **Đang bỏ qua hình camera**, cửa sổ giống video và không có slide. App chụp tiếp khi có slide.
  - Sau khi bạn đổi cỡ cửa sổ cuộc họp, app có thể giữ một slide hai lần. Xoá ảnh thừa.
  - Nếu slide chỉ đổi một con số nhỏ, app có thể bỏ sót. Bấm **+** › **Chụp màn hình** để giữ lại.
  - Mỗi bản ghi giữ tối đa 100 ảnh hoặc 80 MB.
  - Để xoá mọi ảnh tự chụp của ghi chú, bấm **Xoá hết** phía trên các ảnh. Ảnh bạn tự bấm chụp vẫn giữ.
  - Để app hỏi cửa sổ mỗi khi bắt đầu ghi, bật **Cài đặt › Ghi âm và micro › Tự chụp slide**. Mục này mặc định tắt.
- App vẽ khối bắt đầu bằng ` ```mermaid ` thành sơ đồ. Ví dụ:

  ````text
  ```mermaid
  graph TD
    Ý tưởng --> Kế hoạch --> Phát hành
  ```
  ````

- Ảnh, ảnh chụp và sơ đồ hiện ngay dưới ô ghi chú. **Gửi biên bản** › **File khác** › **Markdown kèm ảnh (.zip)** tải `note.md` cùng thư mục `assets/`.
- Khi không còn ghi chú nào dùng một ảnh, app xoá ảnh đó. Ghi chú trong thùng rác vẫn giữ ảnh. Ghi chú nhân bản dùng chung ảnh với bản gốc. **Cài đặt › Dữ liệu và sao lưu › Ảnh trong ghi chú** cho biết số ảnh và dung lượng. Mục này cũng xoá hết ảnh được. Bản sao lưu (**Cài đặt › Dữ liệu và sao lưu › Sao lưu**) chưa kèm ảnh.

## Thư mục, nhãn và mẫu ghi chú

![Cài đặt › Mẫu ghi chú](media/vi-templates.png)

**Thư mục.** Tạo thư mục ở mục **Thư mục** trên thanh bên. Lúc đầu mục này trống. Ghi chú mới không thuộc thư mục nào.

- **Tạo**: bấm **Thư mục mới**. Gõ tên trong ô hiện ra, tối đa 30 ký tự, không trùng tên đã có. Nhấn Enter để lưu, Esc để bỏ.
- **Đổi tên**: bấm nút **…** cạnh tên thư mục rồi bấm **Đổi tên**. Hoặc nhấp đúp vào tên. Sửa tên tại chỗ. Nhấn Enter để lưu, Esc để bỏ. Nếu tên trống hoặc trùng, app báo lỗi ngay dưới ô.
- **Xoá**: bấm **…** rồi bấm **Xoá thư mục**. App xoá thư mục ngay. Ghi chú bên trong không mất, chỉ chuyển về trạng thái không thư mục. Nếu lỡ tay, bấm **Hoàn tác** trên thông báo.
- **Chuyển ghi chú vào thư mục**: trong ghi chú, bấm nút **…** trên thanh công cụ. Trỏ vào **Chuyển vào thư mục**. Chọn một thư mục hoặc **Không thư mục**. Dòng **Thư mục mới** trong menu này tạo thư mục và chuyển ghi chú vào luôn. Ô chọn ở đầu ghi chú, ngay dưới tiêu đề, cũng đổi được thư mục.
- Menu **…** đóng khi bấm ra ngoài hoặc nhấn Esc. Trong menu, dùng mũi tên lên, xuống để đi. Mũi tên phải mở menu con. Enter chọn mục.
- Bấm tên thư mục ở thanh bên để xem các ghi chú trong đó. Số bên cạnh là số ghi chú.
- Khi đang lọc theo thư mục, màn **Ghi chú** hiện một chip mang tên thư mục dưới dải lọc. Bấm chip này để xem lại mọi ghi chú.

**Gợi ý thư mục từ AI.** Khi model tóm tắt ghi chú chưa thuộc thư mục nào, model gợi ý luôn một thư mục. Dải "AI gợi ý: …" hiện ngay cạnh ô chọn thư mục ở đầu ghi chú.

- **Nhận**: chuyển ghi chú vào thư mục đó. Nếu gợi ý là "Thư mục mới “…”", app tạo thư mục rồi chuyển ghi chú vào. Để trả lại như cũ, bấm **Hoàn tác** trên thông báo.
- **Bỏ**: dải ẩn đi, ghi chú giữ nguyên.
- Nếu bạn tự chọn thư mục khác cho ghi chú, gợi ý cũng ẩn đi.
- Rê chuột lên dải để xem model nào đã gợi ý. Nếu tóm tắt chạy nền sau khi ghi, thông báo xong có thêm câu "Có gợi ý thư mục.".

Dữ liệu mẫu có bốn thư mục riêng (Sản phẩm, Tuyển dụng, Khách hàng, Cá nhân). Khi bạn xoá dữ liệu mẫu, app bỏ các thư mục mẫu không còn ghi chú nào. Thư mục bạn tự tạo giữ nguyên.

**Nhãn.** Nhãn viết thường, tối đa 20 ký tự. Một ghi chú không có hai nhãn trùng nhau.

- **Thêm**: trong ghi chú, bấm **Thêm nhãn**. Gõ tên trong ô hiện ra, rồi nhấn Enter. Ô vẫn mở để thêm nhãn tiếp. Nhấn Esc để đóng. Nếu rời ô khi còn chữ, nhãn đó vẫn được thêm.
- **Chọn nhãn đã dùng**: khi gõ, menu dưới ô gợi ý nhãn có sẵn ở các ghi chú khác. Bấm vào nhãn, hoặc nhấn mũi tên xuống rồi Enter.
- Nếu tên trống hoặc trùng nhãn ghi chú đã có, app báo lỗi ngay dưới ô.
- **Bỏ**: bấm dấu X trên nhãn. Nếu lỡ tay, bấm **Hoàn tác** trên thông báo.
- **Lọc theo nhãn**: ở màn **Ghi chú**, dải chip **Nhãn** dưới dải lọc liệt kê mọi nhãn đang dùng. Mỗi nhãn kèm số ghi chú. Bấm một nhãn để chỉ xem ghi chú có nhãn đó. Bấm lại để bỏ lọc. Lọc nhãn kết hợp được với thư mục, trạng thái và ô tìm.

**Mẫu ghi chú.** Mẫu là bộ mục có sẵn để gõ nhanh khi họp, ví dụ "Standup hằng ngày".

- **Cài đặt** › **Mẫu ghi chú** có các nút: **Tạo mẫu**, **Sửa**, **Xoá** (với mẫu tự tạo), **Đặt mặc định**.
- Trong ghi chú, bấm **Mẫu** để chèn các mục của một mẫu vào ghi chú. Nếu ghi chú đã có lời thoại hay biên bản, bấm ⋯ › **Mẫu**.

Khi tạo ghi chú mới, app chọn mẫu theo thứ tự sau:

1. Mẫu khớp với ghi chú theo một trong hai cách:

   - Tiêu đề chứa một từ trong ô **Tự áp dụng khi tiêu đề chứa** của mẫu. App không phân biệt dấu và hoa thường: "phong van" khớp "Phỏng vấn".
   - Mẫu gắn với thư mục của ghi chú. Nếu ghi chú còn trống được chuyển vào thư mục đó, ghi chú cũng đổi sang mẫu của thư mục.
2. Mẫu đã chọn lần trước cho cuộc họp cùng tiêu đề. Nếu bạn đổi mẫu ở cuộc họp lặp lại, app hỏi có dùng mẫu này cho các lần sau không.
3. Mẫu mặc định.

Nút **Mẫu** trong ghi chú hiện mẫu và lý do chọn, ví dụ "Mẫu: Họp 1:1 · theo tiêu đề". Bấm vào để đổi.

## Tìm kiếm và Tìm nhanh (⌘K)

**Màn Ghi chú.** Gõ vào ô "Tìm theo tiêu đề, nội dung, người tham dự…". Để lọc thêm, chọn **Tất cả**, **Chưa tóm tắt**, **Đã tóm tắt** hoặc **Có việc mở**. Cũng có thể lọc theo thư mục ở thanh bên và theo nhãn ở dải chip dưới dải lọc. Ô tìm cũng khớp theo tên nhãn. Ghi chú đã xoá không có trong kết quả. Để tìm chúng, bấm bộ lọc **Thùng rác** trước. Bấm **Xoá bộ lọc** để xem lại tất cả.

**Tìm nhanh.** Ở bất cứ đâu, nhấn ⌘K hoặc bấm **Tìm nhanh** ở thanh bên. Gõ để tìm ghi chú, người, việc cần làm hoặc lệnh. Ví dụ, gõ "tạo" để thấy lệnh Tạo ghi chú mới. Dùng mũi tên lên, xuống để chọn. Nhấn Enter để mở, Esc để đóng.

- Tìm nhanh hiện tối đa sáu ghi chú, mỗi hàng có ngày. Ghi chú khớp ở tiêu đề đứng đầu, rồi tới người, ghi chú và biên bản, cuối cùng là lời thoại.
- Nếu còn ghi chú khác, bấm **Tất cả N kết quả**. Màn Ghi chú mở ra với cùng từ khoá.
- Khi mở một kết quả, Tawny tới đúng chỗ có chữ đó trong **Ghi chú của tôi**, **Biên bản** hoặc lời thoại.
- Hai cách đặt dấu thanh cho cùng kết quả, ví dụ "Thuỳ" và "Thùy". Dấu nháy thẳng và dấu nháy cong cũng vậy.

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
| Trên dải cuộc họp: lùi, tới 5 giây | ← → |
| Trên dải cuộc họp: tới quyết định trước, sau | Shift ← → |
| Trên dải cuộc họp: phát, tạm dừng | Space |
| Hoàn tác lần xoá gần nhất | ⌘ Z |
| Về trang chủ | G rồi H |
| Danh sách ghi chú | G rồi N |
| Việc cần làm | G rồi T |
| Ghi chú có ghi âm | G rồi R |
| Cài đặt › Model AI | G rồi A |
| Xem phím tắt | ? |
| Đóng hộp thoại | Esc |

## Xuất và xoá dữ liệu

Mọi ghi chú, lời thoại và file ghi âm lưu trên máy này.

**Gửi biên bản.** Khi ghi chú đã có bản tóm tắt, bấm **Gửi biên bản**. Phần sẽ gửi giữ sáng, phần còn lại của cửa sổ mờ đi. Lúc đầu chỉ gửi tên cuộc họp, ngày giờ, người dự và bản tóm tắt. Chọn một mục trong menu:

- **PDF**: tải file PDF ngay. Chỉ có ở bản desktop.
- **Trang web**: tải ngay một file `.html` mở được bằng trình duyệt.
- **Sao chép để dán**: chép bản tóm tắt. Dán vào Slack, email hay Docs thì có định dạng. Dán vào ô chỉ nhận chữ thì ra Markdown.
- **Chọn phần đưa vào…**: bật tắt từng phần trước khi gửi, xem bên dưới.
- **File khác**: các file còn lại của ghi chú:
  - **Tải bản tóm tắt (.md)**.
  - **Ghi chú đầy đủ (.md)**: thư mục, nhãn, bản tóm tắt, ghi chú tay và lời thoại có mốc thời gian. Việc cần làm kèm người làm.
  - **Markdown kèm ảnh (.zip)**.
  - **Lời thoại (.txt)**: lời thoại có mốc thời gian.
  - **Phụ đề (.srt)**: mỗi đoạn hiện từ lúc bắt đầu tới lúc kết thúc câu nói, chính xác tới mili giây.
  - **File ghi âm**.

Để đóng menu và trở lại chỗ đang xem, bấm Esc. Khi ghi chú chưa có bản tóm tắt, nút này là **Xuất file** và có sẵn các file trên.

Mục chưa dùng được thì mờ đi và ghi lý do. Lý do là **Chưa tóm tắt**, **Chưa có lời thoại** hay **Chưa có file ghi âm**.

Mỗi việc trong bản tóm tắt kèm tên người làm. AI có thể giao việc cho nhiều người, hoặc cho người không có trong danh sách người dự. Khi đó file ghi đúng các tên mà AI trả về. Nếu AI không nêu tên ai, file ghi **Chưa giao**. Việc đó vẫn nằm trong **Việc cần làm** của bạn. Để giao việc, bấm **Chưa giao** dưới việc đó trong tab **Biên bản** rồi chọn một người.

**Chọn phần gửi đi.**

1. Bấm **Gửi biên bản** › **Chọn phần đưa vào…**. Bảng công tắc hiện cạnh ghi chú.
2. Bật phần muốn gửi. Có bản tóm tắt, câu gốc của quyết định, lời thoại, Ghi chú của tôi, ảnh, file ghi âm, thư mục và nhãn. Câu gốc luôn tắt lúc đầu. Vùng sáng đổi theo ngay. Tawny không nhớ lựa chọn này cho lần sau.
3. Nếu cần ẩn tên, bật **Ẩn tên**. Người nói, người dự và người làm thành "Người 1", "Người 2", cả trong tiêu đề, bản tóm tắt, ghi chú và lời thoại. Nhãn và chú thích ảnh được bỏ đi. Trong câu chữ, tên một từ chỉ được thay khi viết hoa chữ đầu. Trong tiêu đề và tên thư mục, tên một từ cũng được thay khi viết đúng như bạn đã gõ. Tên đầy đủ viết liền trong link, email hay tên tài khoản cũng được thay, ví dụ "carlosvega". Tên của người khác, tên viết tắt hay viết sai có thể vẫn còn. Tên tài khoản rút gọn như "cvega", hay có thêm chữ sau tên như "trandungit", cũng có thể còn. Đọc lại file trước khi gửi.
4. Bấm **Lưu trang** hoặc **Lưu PDF**.

Đầu trang có hình sóng của cuộc họp: cột cao là nhiều chữ, chấm là im lặng. Mỗi quyết định có mốc giờ là một lá cờ trên sóng. Bên dưới là các quyết định, việc của từng người kèm hạn, tóm tắt, chi tiết và câu hỏi còn để ngỏ. Nếu không có quyết định nào thì tóm tắt nằm ở đầu trang. Nhãn và ngày theo ngôn ngữ của bản tóm tắt (Việt, Anh hay Nhật), không theo ngôn ngữ của app. Cuối mỗi trang PDF có tên cuộc họp, ngày và số trang.

Trang là một file duy nhất. Người nhận mở bằng trình duyệt, không cần Tawny, không cần mạng. Người nhận tìm được trong lời thoại. Nếu có file ghi âm, bấm mốc giờ để nghe từ chỗ đó.

- Bảng hiện cỡ trang web. Một giờ ghi âm ở mức Chuẩn khoảng 37 MB.
- Safari không phát được một số file ghi âm, ví dụ bản ghi dài hơn khoảng 100 phút. Khi đó trang hiện câu báo. Mở file bằng Chrome hoặc Firefox để nghe.
- PDF không có file ghi âm.

**Gửi biên bản tới Slack hoặc Notion (bản desktop).** Tawny chỉ gửi khi bạn bấm nút gửi.

Nối Slack:

1. Trong Slack, tạo app và bật **Incoming Webhooks**. Chọn kênh rồi sao chép webhook URL.
2. Trong Tawny, mở **Cài đặt** › **Tích hợp** rồi bấm **Nối Slack**.
3. Nhập tên kênh, dán URL rồi bấm **Nối Slack**. Mỗi webhook gửi tới một kênh.

Nối Notion:

1. Trong Notion, tạo kết nối nội bộ có quyền đọc, thêm và sửa nội dung. Sao chép token.
2. Trong Notion, mở trang hoặc database sẽ nhận biên bản. Chọn **••• › Connections** rồi thêm kết nối vừa tạo.
3. Trong Tawny, mở **Cài đặt** › **Tích hợp** rồi bấm **Nối Notion**. Dán token, sau đó chọn trang hoặc database.

Để kiểm tra kết nối, bấm **Gửi thử**. Với Slack, một tin ngắn hiện trong kênh. Với Notion, Tawny tạo một trang thử rồi chuyển trang đó vào thùng rác.

Gửi biên bản:

1. Bấm **Gửi biên bản** › **Chọn phần đưa vào…** rồi bật các phần muốn gửi.
2. Bấm **Gửi tới Slack** hoặc **Gửi tới Notion**. Lần đầu, Tawny cho biết sẽ gửi gì và ai xem được. Để tiếp tục, bấm **Gửi**.

- Tawny không gửi ảnh và file ghi âm tới Slack hay Notion.
- Trên Notion, mỗi việc cần làm là một ô đánh dấu kèm tên người làm.
- Khi gửi lại cùng ghi chú tới Notion, Tawny cập nhật đúng trang cũ. Chữ bạn viết thêm và việc đã đánh dấu vẫn giữ. Nếu bạn đổi chữ của một việc đã đánh dấu trong Tawny, việc cũ còn trên trang và việc mới chưa được đánh dấu.
- Chữ, màu, cột và tên trang mà bạn đã sửa trên Notion cũng được giữ. Khi đó Tawny báo số phần đã giữ.
- Nếu bật **Ẩn tên** sau lần gửi đầu, hãy đọc lại trang. Phần bạn đã sửa hay dời chỗ có thể còn tên người. Lịch sử trang Notion và danh sách lựa chọn của cột người dự cũng còn tên cũ.
- Trên Slack, mỗi lần gửi thêm tin mới.
- Nếu lần gửi dừng giữa chừng, hãy gửi lại. Tawny chỉ gửi phần còn thiếu. Với Slack, Tawny quên phần đã gửi khi bạn thoát app.
- Để xoá webhook hoặc token khỏi máy, bấm **Ngắt kết nối**. Biên bản đã gửi vẫn còn trên Slack và Notion.

**Sao lưu và khôi phục.** Vào **Cài đặt** › **Dữ liệu và sao lưu** › **Sao lưu** để tải một file `.json`. File gồm ghi chú, ghi chú trong thùng rác, thư mục, nhãn, mẫu và cài đặt. File không gồm file ghi âm, API key, webhook và token.
Để khôi phục, bấm **Khôi phục…** và chọn file đó. Tawny hỏi lại trước khi thay dữ liệu hiện có. Nếu file hỏng hay làm từ bản Tawny mới hơn, Tawny báo lỗi và giữ nguyên dữ liệu.

**Xuất tất cả.** Vào **Cài đặt** › **Dữ liệu và sao lưu** › **Xuất Markdown**. Kết quả là một file để đọc. Không khôi phục được dữ liệu từ file này.

**Bản Markdown trong thư mục (bản desktop).** Vào **Cài đặt** › **Dữ liệu và sao lưu** › **Bản Markdown trong thư mục** › **Chọn thư mục…**. Chọn một thư mục, ví dụ vault Obsidian. Mỗi ghi chú có một file `.md` trong thư mục đó.

- Đầu file là front matter: tiêu đề, ngày, người dự, nhãn, thư mục, nguồn. Tiếp theo là bản tóm tắt, ghi chú tay và lời thoại.
- Tawny ghi khoảng 5 giây sau khi ghi chú thay đổi. Đổi tên ghi chú thì file đổi tên theo. Xoá ghi chú thì file chuyển vào `.trash/` trong thư mục đó. Khôi phục ghi chú thì Tawny ghi lại file.
- Có thể đổi tên file hay chuyển file vào thư mục con của thư mục đó. Tawny giữ tên và chỗ mới, rồi cập nhật tiếp file đó.
- Sửa ghi chú trong Tawny, không sửa các file này. Tawny ghi đè các file này. Ghi chú mẫu không được ghi ra file.
- Nếu nhiều ghi chú mất cùng lúc, Tawny hỏi trước khi chuyển file của chúng vào `.trash/`. Ví dụ, ghi chú mất sau khi khôi phục bản sao lưu cũ.
- Bấm **Tắt** để dừng ghi. Các file đã có vẫn giữ.

**Xoá.**

- Một ghi chú: bấm nút ba chấm › **Xoá ghi chú**. Ghi chú vào thùng rác cùng lời thoại, bản tóm tắt, ảnh và file ghi âm. Nếu lỡ tay, bấm **Hoàn tác** trên thông báo, hoặc nhấn ⌘Z.
- Ghi chú đã xoá: ở màn **Ghi chú**, bấm bộ lọc **Thùng rác**. Bộ lọc này chỉ hiện khi thùng rác có ghi chú.
  - Bấm vào tên để đọc ghi chú, sao chép lời thoại hay nghe lại file ghi âm.
  - Để đưa ghi chú về thư mục cũ, bấm **Khôi phục**.
  - Để xoá hẳn một ghi chú, bấm **Xoá ngay**. Để xoá hẳn tất cả, bấm **Dọn thùng rác**. Không hoàn tác được.
  - Sau 30 ngày trong thùng rác, ghi chú bị xoá hẳn.
- Mọi file ghi âm: **Cài đặt** › **Dữ liệu và sao lưu** › **Xoá hết**. Lời thoại và ghi chú vẫn giữ.
- Toàn bộ dữ liệu: **Cài đặt** › **Dữ liệu và sao lưu** › **Xoá toàn bộ**. Để giữ ghi chú, bấm **Sao lưu** trước. Có thể đánh dấu **Xoá cả các bản Markdown Tawny đã ghi**. Khi đó, app xoá thêm các file này trong thư mục Markdown. Các file khác của bạn trong thư mục đó vẫn giữ.
- Mẫu giọng: **Cài đặt** › **Quyền riêng tư** › **Nhận giọng người đã đặt tên**. Khi bạn xoá ghi chú, mẫu giọng lấy từ ghi chú đó vẫn giữ.
- Tự xoá file ghi âm sau 7, 30 hoặc 90 ngày: vào **Cài đặt** › **Quyền riêng tư**. Chọn mức ở **Tự xoá file ghi âm**. Tawny giữ lại file chưa có lời thoại, trừ khi app đã nghe và không thấy tiếng nói.

## Cài đặt

Mở **Cài đặt** ở thanh bên. Các mục:

| Mục | Có gì |
| --- | --- |
| Chung | Tên hiển thị, ngôn ngữ giao diện, chế độ màu (sáng, tối hoặc theo hệ thống). Khi đổi ngôn ngữ giao diện, ngôn ngữ cuộc họp đổi theo. Nếu bạn đã tự chọn ngôn ngữ cuộc họp, app giữ lựa chọn đó. Ghi chú đang chờ chép lời giữ ngôn ngữ lúc ghi. Để đổi, mở ghi chú rồi bấm **Đổi sang tiếng Việt** hoặc **Đổi sang tiếng Anh**. Trên Mac, menu **Xem** › **Đổi giao diện sáng/tối** đổi nhanh. |
| Ghi âm và micro | Chọn micro, quyền âm thanh máy, **Ghi thử 10 giây**, chất lượng, **Thư mục nhập tự động** (bản desktop) |
| Model AI | Model chép lời và ngôn ngữ cuộc họp (Tiếng Việt, English, Tiếng Nhật, Tự nhận diện), model tóm tắt và hỏi đáp, **Tách người nói**, **Agent trên máy**, **Đổi nhà cung cấp** |
| Mẫu ghi chú | Các mẫu, mẫu mặc định, **Tự xử lý sau khi ghi** |
| Lịch và tự phát hiện | **Lịch trên máy Mac**, **Hỏi khi có cuộc họp** và lựa chọn cho từng app họp, tự đổi sang micro mới cắm |
| Tích hợp | Bản desktop: nối, gửi thử và ngắt Slack, Notion |
| Quyền riêng tư | Nhắc báo người dự họp, câu thông báo, tự xoá file ghi âm, **Nhận giọng người đã đặt tên** (bản desktop), chính sách quyền riêng tư |
| Dữ liệu và sao lưu | Sao lưu, khôi phục, xuất, xoá file ghi âm, xoá toàn bộ |

Nhóm **Khác**:

| Mục | Có gì |
| --- | --- |
| Phím tắt | Bảng phím tắt |
| Cập nhật | Bản desktop: tự kiểm và cài bản mới |
| Nâng cao | Quyền của app, lọc tiếng ồn, khử tiếng vọng, tự cân âm lượng, kiểm tra trước khi ghi, đếm ngược, tự dừng khi im lặng, giới hạn mỗi lần ghi, phân biệt người nói, bộ nhớ |

Giao diện tối:

| | |
| --- | --- |
| [<img src="media/vi-home-dark.png" width="360" alt="Trang chủ, giao diện tối">](media/vi-home-dark.png) | [<img src="media/vi-summary-dark.png" width="360" alt="Bản tóm tắt, giao diện tối">](media/vi-summary-dark.png) |

## Xử lý sự cố

**macOS báo không mở được app.** Làm bước 3 và bước 4 ở mục [Cài app](#cài-app). Nếu vẫn chưa được, xem [Nếu Tawny chưa mở được](install.md#nếu-tawny-chưa-mở-được). Xoá các bản Tawny cũ trên máy.

**Micro bị chặn.** Mở Cài đặt hệ thống › Quyền riêng tư & Bảo mật › Micro. Bật Tawny rồi mở lại app. Sau khi cài bản mới, macOS có thể quên quyền đã cấp. Khi đó, tắt rồi bật lại Tawny trong mục Micro.

**Micro đang được app khác dùng.** Đóng app đang giữ micro (ví dụ app họp khác) rồi thử lại.

**Chỉ ghi được tiếng mình, không có tiếng người khác trong cuộc họp online.** Ở **Cài đặt** › **Nâng cao** › **Xử lý âm thanh**, đặt **Nguồn thu** là **Micro và âm thanh máy**. Cấp quyền như ở mục [Âm thanh của máy](#âm-thanh-của-máy-zoom-meet-teams).

**Lịch báo "macOS đang chặn quyền đọc lịch".** Mở Cài đặt hệ thống › Quyền riêng tư & Bảo mật › Lịch. Bật Tawny rồi quay lại app.

**Sau khi cài bản mới, app không thu được âm thanh của máy hay không đọc được lịch nữa.** macOS có thể quên quyền đã cấp. Làm như sau:

1. Mở Cài đặt hệ thống › Quyền riêng tư & Bảo mật.
2. Tắt rồi bật lại Tawny ở mục tương ứng: Ghi màn hình và âm thanh hệ thống, hoặc Lịch.
3. Thoát hẳn app (⌘Q) và mở lại.

**Không thấy thẻ nổi khi vào họp.** Thẻ chỉ hiện khi bạn chưa ghi. Trong **Cài đặt** › **Lịch và tự phát hiện**, kiểm tra các điều sau:

- **Hỏi khi có cuộc họp** đang bật.
- App họp đó đặt là **Hỏi**.
- **Hiện bằng** đặt là **Thẻ nổi**.

Nếu dòng dưới công tắc ghi "lỗi khi theo dõi", tắt rồi bật lại công tắc.

**Đóng cửa sổ rồi mà app vẫn chạy.** Nút đỏ và ⌘W chỉ ẩn cửa sổ, để app vẫn nhắc và ghi được. Để thoát hẳn, nhấn ⌘Q hoặc chọn **Thoát Tawny** trên menubar.

**Tách người nói báo "Chưa tải model tách người nói".** Khi bạn bật **Tách người nói** trong Cài đặt, app tải model một lần. Model khoảng 36 MB, nằm ở `~/Library/Application Support/Tawny/models/diarize`. Nếu đã bật từ bản cũ, bấm **Tải về** dưới công tắc. Khi chưa có model, lời thoại vẫn chia Tôi và Người bên kia.

**Tách người nói trên máy không có mạng.** Làm như sau:

1. Ở máy khác, tải hai file model: [pyannote segmentation 3.0](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx) và [3D-Speaker CAM++](https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx).
2. Chép hai file sang máy này.
3. Bấm **Nhập file…** dưới công tắc **Tách người nói**. Chọn cả hai file.

Tawny nhận ra từng file theo nội dung (SHA-256), nên tên file không quan trọng. Tawny từ chối file khác.

**Không có lời thoại, app báo "whisper.cpp đi kèm app chưa chạy."** Thoát hẳn Tawny bằng ⌘Q rồi mở lại. Nếu ghi âm đã lưu, mở ghi chú đó và bấm **Tạo lời thoại** ở dải ghi âm.

**Bấm Tóm tắt thì hiện "Chưa chọn model tóm tắt".** Làm theo [Chọn và kết nối model AI](#chọn-và-kết-nối-model-ai).

**Tóm tắt báo không gọi được `http://localhost:11434`.** Ollama chưa chạy. Mở app Ollama rồi thử lại. Nếu app báo chưa có model, tải model bằng lệnh `ollama pull <tên model>`.

**Tóm tắt báo model trả về sai định dạng.** Bản tóm tắt cũ vẫn giữ nguyên. Thử model lớn hơn, hoặc giảm **Độ sáng tạo** trong Cài đặt › Model AI › Đổi nhà cung cấp › Nâng cao.

**Kết nối model trên mạng báo "Key không hợp lệ hoặc đã bị thu hồi."** Tạo key mới. Key tạo ở trang của nhà cung cấp. Dán key mới vào ô **API key**, rồi bấm **Kết nối lại**.

**Kết nối báo "Hết hạn mức hoặc gọi quá nhanh."** Đợi một lúc. Hoặc kiểm tra hạn mức của tài khoản.

**Kết nối báo "Chưa kết nối được … Thoát hẳn Tawny (⌘Q) rồi mở lại."** Làm đúng như vậy.

**Tóm tắt hoặc hỏi đáp qua Gemini, OpenAI hay Anthropic báo lỗi.** Lỗi có thể là "Key không hợp lệ", "Hết hạn mức" hay "Không tới được …". Vào **Cài đặt** › **Model AI** › **Đổi nhà cung cấp** và xử lý theo lỗi:

- Key không hợp lệ: dán key đúng rồi bấm **Kết nối lại**.
- Hết hạn mức: nạp thêm hoặc đợi.
- Mất mạng: kiểm tra mạng rồi bấm **Thử lại**.

Bản tóm tắt cũ vẫn giữ nguyên.

**Tóm tắt qua model trên mạng báo "Nội dung gửi … dài quá giới hạn của model".** Rút gọn Ghi chú tay của cuộc họp rồi tóm tắt lại. Lời thoại dài không gây lỗi này, vì app đã chia lời thoại thành nhiều phần.

**Tóm tắt qua model trên mạng báo "Máy chủ … đang quá tải".** App đã tự gọi lại vài lần (hộp tiến trình ghi "Đang thử lại…") mà máy chủ vẫn bận. Đợi vài phút rồi bấm **Thử lại**. Hoặc vào Model AI và chọn model nhẹ hơn, ví dụ bản Flash của Gemini.
