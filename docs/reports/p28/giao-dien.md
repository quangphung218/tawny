# P28 · Review giao diện và trải nghiệm Cú Nốt 0.1

Phát hiện UI/UX theo từng luồng (người mới, ghi cuộc họp, làm việc với ghi chú, cài đặt, popup menubar), các chỗ đang mở hộp thoại (modal), và danh sách ảnh cần chụp cho hạng mục probe. Tỉ lệ tương phản và kích thước là ước lượng từ token CSS; hạng mục verify đo lại trên ảnh chụp.

Mức: **P0** chặn bản 0.1 (mất dữ liệu, không ghi được, không ra lời thoại/tóm tắt). **P1** chặn hoặc làm hỏng luồng chính nhưng có đường vòng. **P2** giao diện, chữ, độ trau chuốt. Công sức: **S** dưới nửa ngày, **M** 1–2 ngày, **L** trên 2 ngày. Cột "Parity" cho biết sửa có làm đổi ảnh của `npm run test:parity` (10 màn: home, notes, note/n-standup-0210, tasks, recordings, templates, ai, settings, onboarding, palette) hay không.

## Mục lục

- [Bảng phát hiện](#bảng-phát-hiện)
- [Kết luận theo trạng thái](#kết-luận-theo-trạng-thái)
- [Các chỗ gọi modal](#các-chỗ-gọi-modal)
- [Danh sách ảnh cần chụp](#danh-sách-ảnh-cần-chụp)

## Bảng phát hiện

| Mã | Màn | Mô tả | Vì sao người dùng khó chịu | Mức | Phương án sửa · công sức · rủi ro · parity |
| --- | --- | --- | --- | --- | --- |
| U1 | Thiết lập lần đầu → Trang chủ → Ghi chú | Hai bước thiết lập (`src/screens/onboarding.ts`) không nhắc tới model AI. Thẻ "Bắt đầu với Cú Nốt" chỉ hiện gợi ý "Mở Model AI" khi lần Kết nối trước đã lỗi (`src/screens/first-run.ts:129`, `pstatus…ok === false`); chưa Kết nối lần nào thì không có gợi ý. Người mới ghi thử xong, app tự xử lý rồi bật hộp "Chưa chọn model tóm tắt" (`src/ai/summary.ts:26`). | Bước 2 của hướng dẫn (tóm tắt) thất bại ngay lần đầu, người dùng chỉ biết lý do sau khi đã ghi xong. | P1 | Bước 2 của thẻ Bắt đầu kiểm `aiCfg().llm.model` rỗng: hiện dòng "Cần chọn model tóm tắt trước" kèm nút **Mở Model AI** ngay từ đầu. Thay hộp `needLLMModel` bằng dải báo tại chỗ trên tab Bản tóm tắt và trên thanh xử lý. · S–M · thấp · không (fixture parity không có `firstRun`). |
| U2 | Model AI | Nhiều thuật ngữ kỹ thuật lộ ra ngoài: "whisper.cpp", "tham số `-m`", `ollama serve`, `ollama pull`, "Địa chỉ máy chủ", "server". Hướng dẫn cài Ollama (`ollamaSetupHtml`) chỉ hiện sau khi bấm Kết nối và lỗi. Câu gợi ý ghi "rồi bấm Thử lại" (`src/ai/providers.ts:28,65`) nhưng nút tên **Kết nối** / **Kết nối lại**. | Người không rành kỹ thuật không biết phải cài gì, gõ lệnh ở đâu, nút "Thử lại" là nút nào. | P1 | Khi chọn Ollama mà chưa có kết quả Kết nối: hiện sẵn 3 bước cài (tải Ollama, tải model, bấm Kết nối) với nút sao chép lệnh. Chuyển ô "Địa chỉ máy chủ" và khối whisper.cpp vào **Nâng cao**. Đổi "Thử lại" thành "Kết nối lại". · M · thấp · có (màn ai). |
| U3 | Ghi cuộc họp, Cài đặt › Micro và ghi âm, popup | Nguồn thu mặc định là "Chỉ micro" (`src/config/defaults.ts:8`, `source: 'mic'`). Hộp "Kiểm tra trước khi ghi" chỉ hiện lần đầu hoặc khi đổi micro, nên bấm **Ghi âm** từ thẻ/popup "Zoom đang dùng micro" vẫn chỉ thu micro. Khi đang ghi, thanh ghi không cho biết đang thu nguồn nào. | Họp online đeo tai nghe thì lời thoại và tóm tắt chỉ có giọng mình, mất toàn bộ phía bên kia, và chỉ phát hiện sau cuộc họp. | P1 | Khi bắt đầu ghi từ thẻ app họp (bản desktop, helper dùng được) mà nguồn là "Chỉ micro": thẻ và popup có thêm công tắc tại chỗ "Thu cả tiếng người khác" (nhớ lựa chọn). Thanh ghi và thanh công cụ hiện nhãn nguồn ("Micro" / "Micro + máy"). · M · trung bình (quyền Ghi màn hình và âm thanh hệ thống của macOS, xem phần B của báo cáo tổng hợp) · không. |
| U4 | Nhiều màn | Thao tác nhỏ đang mở modal: chèn mẫu, xoá lời thoại, xoá file ghi âm, xoá key, thay lời thoại, thông báo micro bị ngắt, tiến trình tóm tắt/tạo lời thoại… Danh sách đủ 32 chỗ ở [Các chỗ gọi modal](#các-chỗ-gọi-modal). Xoá ghi chú mẫu vừa hỏi xác nhận vừa có Hoàn tác (thừa một bước); xoá ghi chú thì hỏi và ghi "Không thể hoàn tác", trong khi xoá việc và xoá mẫu đã dùng toast Hoàn tác. | Mỗi việc nhỏ bị chặn bởi một hộp che cả màn; cách xoá không nhất quán giữa các màn. | P2 | Theo cột "Đề xuất" của bảng modal: xoá được hoàn tác thì làm ngay + toast Hoàn tác (mẫu sẵn có: `remove-action`, `tpl-delete`, `dropSampleAudio`); chọn một trong vài thứ thì dùng menu sổ (`src/overlays/menu.ts`); báo lỗi/tiến trình thì hiện tại chỗ. · M (làm theo từng nhóm) · trung bình với xoá ghi chú (phải hoãn xoá file ghi âm tới khi hết thời gian hoàn tác) · không (parity không chụp modal). |
| U5 | Ghi chú (trình soạn), Trang chủ, Việc cần làm | Bấm **Ghi chú mới** (hoặc phím N) tạo và lưu ngay ghi chú "Ghi chú mới" có sẵn các mục của mẫu (`src/screens/editor.ts:33`). Rời đi không gõ gì thì ghi chú vẫn ở lại. Vì `raw` đã có chữ của mẫu, ghi chú rỗng này được tính vào "Tóm tắt N cuộc họp còn dở", bộ lọc "Chưa tóm tắt", và nút Tóm tắt cuộc họp sáng lên. | Bấm nhầm một lần là có ghi chú rác và lời mời tóm tắt một cuộc họp không tồn tại. | P2 | Ghi chú `fresh` mà `raw` vẫn đúng bằng khung mẫu, không có lời thoại/file: coi là rỗng khi đếm "còn dở" và khi bật nút Tóm tắt; rời màn thì tự bỏ kèm toast Hoàn tác. · M · thấp–trung bình (đụng điều kiện đếm dùng ở 4 nơi) · không. |
| U6 | Mọi màn ở bản desktop | Vùng chạm dưới 44 px với chuột: `.btn-sm` và `.btn-icon.btn-sm` 36 px, `.chip` 40, `.segmented button` 40, mục menu sổ 40, `.sel-opt` 40, nút đóng toast 36, `.tag-remove` 26, `.folder-suggest .btn-sm` 32 (cả màn cảm ứng, vì đè luật `pointer: coarse`), nút "Không hỏi với …" ở popup 32. Luật nâng lên 44 px chỉ áp cho `@media (pointer: coarse)` (`src/styles/components.css:110`), Electron trên Mac không bao giờ khớp. | Nút nhỏ, sát nhau ở thanh công cụ trình soạn và thanh phiên bản, dễ bấm trượt. | P2 | Mở rộng vùng bấm bằng `::before` trong suốt (giữ kích thước nhìn thấy) cho `.btn-sm`, `.btn-icon.btn-sm`, `.tag-remove`, `.popup-mute`; bỏ luật 32 px của `.folder-suggest .btn-sm`. · S · thấp · không nếu dùng `::before`; có nếu đổi `min-height`. |
| U7 | Mọi form (Cài đặt, Model AI, Mẫu) | Viền ô nhập `.input` dùng `--line-strong`: sáng `#C9C0D6` trên `#FFFFFF` khoảng 1,6:1, tối `#4F4760` trên `#211D28` khoảng 1,9:1, dưới 3:1 cho viền control. Ô tìm kiếm thì dùng `--outline` nên rõ. | Ô nhập trông như chữ thường trên nền trắng, nhất là khi màn hình sáng hoặc ngoài trời. | P2 | Đổi viền `.input` sang màu đạt 3:1 (ví dụ một bậc giữa `--ink-3` và `--line-strong`) ở cả hai chế độ. · S · thấp · có (settings, ai, notes, templates). |
| U8 | Model AI | Nút hiện/ẩn API key dùng icon kính lúp (`search`) và dấu X (`x`) (`src/screens/ai.ts:73`). | Kính lúp nghĩa là tìm, X nghĩa là xoá; người dùng sợ bấm X làm mất key. | P2 | Thêm icon mắt/mắt gạch vào sprite, dùng cho nút này. · S · thấp · không (màn ai mặc định không chọn nhà cung cấp có key). |
| U9 | Trình soạn, Ghi âm | Icon và chữ lệch nghĩa: mục "Xoá lời thoại" trong menu … dùng icon làm mới (`refresh`) và không tô đỏ (`src/screens/editor.ts:152`); "Tải file lên" ở khung Lời thoại dùng icon tải về (`download`, `src/screens/editor.ts:96`) còn ở màn Ghi âm dùng `upload`; nút xuất file cũng là `download`. | Hai nút cùng icon mũi tên xuống làm hai việc ngược nhau; mục xoá trông như mục làm mới. | P2 | "Xoá lời thoại": icon thùng rác, `danger: true`. "Tải file lên" ở trình soạn: icon `upload`. · S · thấp · không (menu và khung trống không có trong parity). |
| U10 | Chữ toàn app | Lệch giọng và lệch tên: Cú Nốt tự xưng "mình" ở mọi câu, nhưng ô tích của người dùng ở hộp kiểm tra trước khi ghi lại là "**Mình** đã báo và mọi người đồng ý" (`src/recording/precheck.ts:62`), còn ở thiết lập là "**Tôi** đã đọc và đồng ý". Cùng một việc có nhiều tên: "Ghi âm ngay" / "Ghi âm mới" / "Ghi âm thử"; "Tải file lên" / "Tải lên"; "Lưu" / "Lưu tên" / "Lưu từ điển"; "Thử lại" / "Kết nối lại" (U2). Bỏ trống tên ở thiết lập thì app lưu tên là "bạn" (`src/events/click.ts:165`), thẻ người dùng ở thanh bên và ô Tên hiển thị hiện chữ "bạn". | Người đọc không rõ "mình" là ai; tên nút đổi giữa các màn làm khó làm theo hướng dẫn sử dụng. | P2 | Ô tích của người dùng dùng "Tôi". Chốt một tên cho mỗi việc ("Ghi âm ngay", "Tải file lên", "Kết nối lại"). Tên bỏ trống thì lưu rỗng và chỉ hiển thị "bạn" ở câu chào. · S · thấp (đổi chữ phải sửa e2e đang bám chữ) · có (home, recordings). |
| U11 | Mọi màn (hiệu năng vẽ) | Mỗi `render()` morph lại cả thanh bên (kể cả mục Thư mục), menu kéo nếu đang mở, thanh dưới, thanh ghi, thẻ phát hiện họp (`src/router/index.ts:33-34`); `renderDetect` đọc `offsetHeight` mỗi lần, ép tính lại layout. Gõ ô tìm ghi chú thì cứ 220 ms vẽ lại cả màn và tắt hiệu ứng của `.screen` (`src/events/forms.ts:68`). `morph` gắn khoá cho mọi dòng danh sách trước khi so. | Tick một việc hay gõ tìm cũng làm cả khung app chạy lại; với vài trăm ghi chú có thể thấy khựng khi gõ. | P2 (lên P1 nếu probe đo thấy khung hình trên 50 ms) | Nhớ chuỗi HTML lần trước của thanh bên/thanh dưới, giống thì bỏ qua morph; `renderDetect` chỉ đặt `--detect-h` khi thẻ đổi; tìm kiếm chỉ morph vùng danh sách. · S–M · thấp · không. |
| U12 | Khổ dưới 1024 px (390, 768) | Thanh dưới có 5 mục (Trang chủ, Ghi chú, Ghi âm, Việc, Cài đặt); **Model AI** và **Mẫu ghi chú** chỉ vào được qua menu kéo. Cửa sổ desktop kéo hẹp dưới 1024 px cũng rơi vào khổ này. | Người mới cần Model AI (U1) mà không thấy lối vào. | P2 | Thẻ Bắt đầu và dải báo của U1 dẫn thẳng tới Model AI; cân nhắc đổi mục "Ghi âm" ở thanh dưới thành "Model AI" khi chưa có model. · S · thấp · có (khổ 390/768 nếu đổi thanh dưới). |
| U13 | Popup menubar, thẻ phát hiện họp trong app | Hai nơi xếp nút khác nhau: thẻ trong app là Bỏ qua · Không hỏi với X · **Ghi âm**; popup là Không hỏi với X (bên trái) · Bỏ qua · **Ghi âm** (`src/detect/index.ts:189`, `src/popup/main.ts:38`). Popup không đặt focus vào nút nào; Enter ở bất kỳ đâu là bắt đầu ghi. | Cùng một lời mời mà vị trí nút đổi, dễ bấm nhầm "Không hỏi với Zoom" (tắt hẳn nhắc). | P2 | Thống nhất thứ tự theo popup (lệnh tắt hẳn đứng riêng bên trái), giữ "Ghi âm" ở cuối. · S · thấp · không. |
| U14 | Bản tóm tắt | Chữ sửa tại chỗ (`contenteditable`) chỉ có viền khi đã focus (`src/styles/screens.css:86-87`), không có dấu hiệu khi rê chuột; gợi ý duy nhất là dòng nhỏ "Bấm vào chữ để sửa." | Người dùng không biết đoạn nào sửa được, hoặc sửa nhầm khi chỉ định bôi đen để chép. | P2 | Thêm nền `--hover-bg` khi rê chuột và con trỏ chữ cho `[contenteditable="true"]`. · S · thấp · không (parity chụp tab Ghi chú của tôi). |
| U15 | Ghi âm (chế độ tối) | Ô màu của file ghi âm không thuộc thư mục dùng màu cứng `#EAE5F1` (`src/screens/recordings.ts:19`), không theo token, nên ở chế độ tối là ô sáng chói giữa thẻ tối. | Lệch tông, trông như lỗi vẽ. | P2 | Dùng `var(--surface-3)` làm màu mặc định. · S · thấp · có (recordings, tối). |
| U17 | Ghi âm | Micro im lặng (tắt tiếng phần cứng, hỏng, chọn nhầm thiết bị): lúc bắt đầu, `ensureLiveMic` chỉ đổi micro khi tìm được micro khác có tiếng (`src/recording/devices.ts:63`), không thì ghi tiếp mà không báo. Trong lúc ghi chỉ có vạch mức âm nằm im; `recWatch` chờ đủ `silenceMin` (mặc định 15 phút) rồi tự dừng (`src/recording/capture.ts:194`). | Họp xong mới biết file ghi không có tiếng, không có lời thoại và tóm tắt. | P1 | Sau 20 giây không có tiếng (`media.lastVoice`), thanh ghi hiện dải tại chỗ "Chưa nghe thấy tiếng nào" kèm menu sổ chọn micro; có tiếng lại thì ẩn. · S · thấp (dùng ngưỡng tiếng của `hearTick`) · không. |
| U18 | Việc cần làm | Tick một việc ở màn Việc cần làm (bộ lọc mặc định "Đang mở") thì sau 450 ms việc rời danh sách; thông báo "Đã đánh dấu xong." chỉ hiện 1,5 giây, không có Hoàn tác (`src/events/forms.ts:41`). | Tick nhầm thì phải đổi sang bộ lọc "Đã xong", tìm lại việc để bỏ tick. | P2 | Truyền hàm hoàn tác vào `toast()` như `remove-action` (`src/events/click.ts:229`): bỏ tick rồi vẽ lại. · S · thấp · không. |

## Kết luận theo trạng thái

Các trạng thái trong flow đã duyệt chưa có ảnh ở bảng trên. Ảnh mã `S…` là ca đạt (khung xanh), ảnh mã `U…` là ca lỗi (khung đỏ); cả hai nằm trong `evidence/` và do `tests/e2e/review/p28-shots.spec.ts` chụp. Trạng thái cần model dùng Ollama giả bằng `page.route`.

| Màn | Trạng thái | Kết luận | Căn cứ | Ảnh |
| --- | --- | --- | --- | --- |
| Trang chủ | Rỗng (xoá dữ liệu mẫu) | ĐẠT | Đúng mục 6 của `design/first-run.md`: "Hôm nay lịch trống", "Chưa có ghi chú nào", "Chưa có việc nào", ẩn nút Tất cả (`src/screens/home.ts:48,56,66`). Hero vẫn ghi "Hôm nay có 0 cuộc họp trong lịch." (design để tuỳ chọn). | [S1](evidence/S1-1280-sang.png) |
| Thiết lập lần đầu | Lỗi bỏ trống | ĐẠT | Bấm "Đồng ý và bắt đầu" khi chưa tích: dòng lỗi "Tích vào ô này để bắt đầu dùng Cú Nốt.", focus về ô tích (`src/events/click.ts:72`). Tên không bắt buộc; bỏ trống thì lưu thành "bạn" (U10). | [S2a](evidence/S2a-1280-sang.png) |
| Thiết lập lần đầu | Đang lưu | ĐẠT | `ob-finish` lưu đồng bộ rồi vào thẳng Trang chủ kèm thông báo chào (`src/events/click.ts:165`), không có khoảng chờ cần trạng thái riêng. Lưu lỗi vì bộ nhớ đầy chỉ có thông báo của `save()` (D3). | [S2b](evidence/S2b-1280-sang.png) |
| Trình soạn | Chưa tóm tắt | ĐẠT | Tab Bản tóm tắt khoá; nút "Tóm tắt cuộc họp" sáng khi có ghi chú tay hoặc lời thoại, khoá thì có lý do trong `title` (`src/screens/editor.ts:71,81`). Ghi chú mới chưa gõ gì vẫn bật nút (U5). | [S3a](evidence/S3a-1280-sang.png) |
| Trình soạn | Đang tóm tắt | LỖI (U4, chỗ #15) | Bấm Tóm tắt mở hộp "Đang tóm tắt cuộc họp" che cả màn (`src/ai/summary.ts:142`); chỉ lần tự xử lý sau khi ghi mới dùng thanh xử lý. | [U4d](evidence/U4d-1280-sang.png) |
| Trình soạn | Lỗi model | LỖI (U4 chỗ #16, U2) | Hộp "Chưa tóm tắt được" (`src/ai/summary.ts:159`); với Ollama, nội dung lộ `OLLAMA_ORIGINS="*" ollama serve` (`src/ai/providers.ts:126`). Bản tóm tắt cũ giữ nguyên, có Thử lại và Mở Model AI. | [U4e](evidence/U4e-1280-sang.png) |
| Trình soạn | Có nhiều phiên bản | ĐẠT | Thanh "Phiên bản i/n · đang dùng" có trước/sau, Dùng bản này, So sánh, Thử model khác; bản cũ chỉ xem (`src/screens/editor.ts:248`). Nút 36 px (U6). | [S3d](evidence/S3d-1280-sang.png) |
| Model AI | Đang kết nối | ĐẠT | Nhãn "Đang kiểm tra", nút "Đang kiểm tra…" có `aria-busy`, ô model khoá kèm lý do, lỗi lần trước ẩn (`src/screens/ai.ts:29,58,65`). | [S4a](evidence/S4a-1280-sang.png) |
| Model AI | Đã kết nối | ĐẠT | Nhãn "Đã kết nối · N model", ô model mở và không tự chọn, thông báo "…tìm thấy N model. Chọn một model để dùng." (`src/screens/ai.ts:32,169`). | [S4b](evidence/S4b-1280-sang.png) |
| Ghi âm | Đếm ngược | ĐẠT | Lớp phủ 3‑2‑1 "Sắp bắt đầu ghi", focus vào Huỷ, Esc huỷ, số đọc qua `aria-live` (`src/recording/capture.ts:50`). | [S5a](evidence/S5a-1280-sang.png) |
| Ghi âm | Im lặng | LỖI (U17) | Micro không có tiếng thì không có cảnh báo nào cho tới khi tự dừng sau 15 phút. Bản web chèn lời thoại mẫu trong lúc ghi, nên ảnh vẫn có lời thoại dù micro im lặng. | [U17](evidence/U17-1280-sang.png) |
| Popup | Đang ghi | ĐẠT | Đang ghi thì thẻ phát hiện bị bỏ và popup không mở (`src/detect/index.ts:156,172`); Chạy thử chỉ báo "Đang ghi rồi, mình không nhắc thêm." Trạng thái ghi hiện ở icon menubar: đồng hồ, "Đang ghi: <tên>", Dừng ghi (`electron/tray.ts`). Ảnh chụp đường chung trong app; menu menubar là menu của hệ điều hành, Playwright không chụp được. | [S6a](evidence/S6a-1280-sang.png) |
| Popup | Đã dừng | CHƯA XEM ĐƯỢC | Cần `cunot-helper mic-users` và app họp thật đang giữ micro; e2e web chỉ mô phỏng bằng nút Chạy thử. Hành vi cần xem: dừng ghi khi app họp vẫn giữ micro thì không mời ghi lại (`onMicApps` chỉ nhắc app vừa bật micro, `src/detect/index.ts:58`); app họp nhả micro thì tự dừng sau 3 giây kèm thông báo. Gộp vào checklist phần B của báo cáo tổng hợp. | — |
| Ghi chú (flow 3) | Lọc theo thư mục và nhãn | ĐẠT | Thư mục và nhãn lọc chồng lên nhau; nhãn không còn ghi chú thì tự bỏ lọc; lọc ra rỗng có nút Xoá bộ lọc (`src/screens/notes.ts:15-44`). | [S7a](evidence/S7a-1280-sang.png) |
| Trình soạn (flow 3) | Sửa tiêu đề và tóm tắt tại chỗ | ĐẠT | Tiêu đề lưu theo từng phím, xoá trắng thì lưu "Ghi chú không tên"; mục tóm tắt lưu khi rời ô hoặc bấm Enter và đánh dấu phiên bản "đã sửa" (`src/events/forms.ts:66,77`, `src/events/keys.ts:94`). Tải lại trang vẫn còn. Không có dấu hiệu sửa được khi rê chuột (U14). | [S7b](evidence/S7b-1280-sang.png) |
| Việc cần làm (flow 3) | Đánh dấu việc xong | LỖI (U18) | Việc rời danh sách sau 450 ms, thông báo không có Hoàn tác. | [U18](evidence/U18-1280-sang.png) |
| Trình soạn (flow 3) | Xuất Markdown | ĐẠT | Xuất file là menu sổ, mục khoá kèm lý do khi chưa tóm tắt (`src/screens/editor.ts:207`); file `<tên>-tom-tat.md` bỏ mục rỗng, việc dạng `- [x]` (`src/export/index.ts:21`). | [S7d](evidence/S7d-1280-sang.png) |

## Các chỗ gọi modal

Đếm từ `grep -rn -e "openModal(" -e "confirmModal(" src`, bỏ `src/overlays/modal.ts` (32 chỗ). Đề xuất: **Giữ** (việc lớn, nhiều bước hoặc không hoàn tác được), **Menu sổ** (chọn từ danh sách cạnh nút), **Tại chỗ** (dải báo hoặc ô sửa ngay trong màn), **Toast hoàn tác** (làm ngay, cho hoàn tác vài giây).

| # | Chỗ gọi | Hộp | Mở khi | Đề xuất |
| --- | --- | --- | --- | --- |
| 1 | `src/recording/capture.ts:39` | Ghi đè bản ghi âm cũ? / Ghi âm mới? | Bấm Ghi âm ở ghi chú đã có file hoặc lời thoại | Menu sổ xác nhận cạnh nút Ghi âm |
| 2 | `src/recording/capture.ts:207` | Micro vừa bị ngắt | Rút micro khi đang ghi | Tại chỗ (dải báo trong ghi chú) |
| 3 | `src/recording/recovery.ts:33` | Khôi phục bản ghi dang dở? | Mở app sau khi tắt ngang lúc ghi | Giữ |
| 4 | `src/recording/precheck.ts:42` | Kiểm tra trước khi ghi | Lần ghi đầu hoặc đổi micro | Giữ |
| 5 | `src/recording/errors.ts:18` | Lỗi micro (không có, đang bận…) | Không mở được micro | Giữ |
| 6 | `src/recording/errors.ts:28` | Cho phép Cú Nốt dùng micro | Quyền micro bị chặn | Giữ |
| 7 | `src/recording/review.ts:22` | Xem lại bản ghi | Dừng ghi khi tắt Tự xử lý; menu … › Đặt tên người nói | Giữ |
| 8 | `src/transcript/import.ts:44` | Thay bằng file tải lên? | Tải file lên ghi chú đã có file/lời thoại | Menu sổ xác nhận |
| 9 | `src/transcript/whisper.ts:136` | Dùng whisper.cpp trên máy? | Tạo lời thoại khi đang chọn nhận dạng khác | Menu sổ xác nhận |
| 10 | `src/transcript/whisper.ts:141` | Thay lời thoại hiện có? | Tạo lại lời thoại | Toast hoàn tác (giữ bản cũ tới khi hết hạn) |
| 11 | `src/transcript/whisper.ts:144` | Đang tạo lời thoại | Tạo lời thoại từ nút (không chạy nền) | Tại chỗ (thanh xử lý như khi chạy nền) |
| 12 | `src/transcript/whisper.ts:150` | Lỗi tạo lời thoại | whisper.cpp lỗi | Tại chỗ (dải lỗi trong khung Lời thoại) |
| 13 | `src/transcript/pack.ts:25` | Gói nhận dạng / nhận dạng qua Google | Bản web, máy chưa có gói nhận dạng | Giữ (chỉ bản web) |
| 14 | `src/ai/summary.ts:26` | Chưa chọn model tóm tắt | Tóm tắt hoặc hỏi đáp khi chưa có model | Tại chỗ (U1) |
| 15 | `src/ai/summary.ts:142` | Đang tóm tắt cuộc họp | Bấm Tóm tắt (không chạy nền) | Tại chỗ (thanh xử lý) |
| 16 | `src/ai/summary.ts:159` | Chưa tóm tắt được | Model lỗi | Tại chỗ (dải lỗi trên tab Bản tóm tắt) |
| 17 | `src/ai/summary.ts:171` | Đang chạy 2 model | Thử 2 model cùng lúc | Giữ |
| 18 | `src/ai/versions.ts:66` | So sánh hai bản tóm tắt | Bấm So sánh | Giữ |
| 19 | `src/screens/editor.ts:158` | Chèn mẫu | Bấm Mẫu ở thanh công cụ | Menu sổ |
| 20 | `src/screens/editor.ts:264` | Thử model khác | Bấm Thử model khác | Menu sổ (chọn 2 thì mở hộp #17) |
| 21 | `src/screens/templates.ts:35` | Tạo mẫu mới / Sửa mẫu | Tạo mẫu, Sửa trên thẻ mẫu | Tại chỗ (thẻ mẫu chuyển sang dạng sửa) |
| 22 | `src/screens/settings.ts:189` | Phím tắt | Phím ?, nút bàn phím ở thanh bên | Giữ (bảng tra cứu) |
| 23 | `src/events/click.ts:113` | Bỏ bản ghi dang dở? | Bấm Bỏ ở hộp khôi phục | Giữ (không hoàn tác được) |
| 24 | `src/events/click.ts:131` | Xoá file ghi âm? | Xoá file ở màn Ghi âm | Toast hoàn tác (hoãn xoá file) |
| 25 | `src/events/click.ts:132` | Xoá mọi file ghi âm? | Cài đặt › Dữ liệu › Xoá hết | Giữ |
| 26 | `src/events/click.ts:134` | Tắt chế độ Chỉ trên máy? | Chọn nhà cung cấp trên mạng khi đang khoá | Tại chỗ (dòng xác nhận trong thẻ nhà cung cấp) |
| 27 | `src/events/click.ts:139` | Xoá key của …? | Bấm Xoá key | Menu sổ xác nhận cạnh nút |
| 28 | `src/events/click.ts:178` | Xoá dữ liệu mẫu? | Bấm Xoá dữ liệu mẫu | Toast hoàn tác (đã có, bỏ hộp hỏi) |
| 29 | `src/events/click.ts:221` | Xoá lời thoại? | Menu … › Xoá lời thoại | Toast hoàn tác |
| 30 | `src/events/click.ts:222` | Xoá ghi chú? | Menu … › Xoá ghi chú | Toast hoàn tác (hoãn xoá file như `dropSampleAudio`) |
| 31 | `src/events/click.ts:237` | Đặt lại dữ liệu demo? | Bản web, Cài đặt › Dữ liệu | Giữ |
| 32 | `src/events/click.ts:240` | Xoá toàn bộ dữ liệu? | Bản desktop, Cài đặt › Dữ liệu | Giữ |

Tổng: 32 chỗ, giữ 13, chuyển 19.

## Danh sách ảnh cần chụp

Dữ liệu: bản build với dữ liệu mẫu (`n-standup-0210` là ghi chú "Standup nhóm sản phẩm"). "Người mới" nghĩa là xoá localStorage, đi qua thiết lập: điền `#ob-name`, bấm `[type=submit]`, tích `#ob-agree`, bấm `[data-action="ob-finish"]`. Khung đỏ đặt quanh phần tử ở cột cuối.

| Mã | Route / màn | Thao tác để tới trạng thái | Rộng | Chế độ | Phần tử cần khoanh |
| --- | --- | --- | --- | --- | --- |
| U1 | `#/home` | Người mới, chưa vào Model AI | 1280 | sáng | `.start-steps > li:nth-child(2)` |
| U1 | `#/note/<id vừa ghi>` | Người mới; bấm `[data-action="new-rec"]`, ghi vài giây bằng micro giả, bấm `[data-action="rec-stop"]`, chờ xử lý xong | 1280 | sáng | `#modal-root .modal` |
| U2 | `#/ai` | Bấm `[data-action="ai-provider"][data-slot="llm"][data-value="ollama"]`, chưa bấm Kết nối | 1280 | sáng | `.ai-slot[aria-labelledby="ai-llm-title"] .ai-form` |
| U2 | `#/ai` | Như trên, bấm `[data-action="ai-test"][data-slot="llm"]` khi Ollama không chạy | 1280 | sáng | `.ai-slot[aria-labelledby="ai-llm-title"] .ai-err` |
| U2 | `#/ai` | Mở trang | 1280 | sáng | `.ai-slot[aria-labelledby="ai-stt-title"] .ai-static` |
| U3 | `#/settings#mic` | Mở trang | 1280 | sáng | `#s-mic .settings-row:has(#source-select)` |
| U3 | `#/note/n-standup-0210` | Bấm `[data-action="rec-start"]` (đã tắt Kiểm tra trước khi ghi), khi đang ghi | 1280 | sáng | `.toolbar` |
| U4 | `#/note/n-standup-0210` | Bấm `[data-action="open-template-picker"]` | 1280 | sáng | `#modal-root .modal` |
| U4 | `#/note/n-standup-0210` | Bấm `[data-action="open-note-menu"]`, chọn mục "Xoá lời thoại" | 1280 | sáng | `#modal-root .modal` |
| U4 | `#/home` | Người mới, bấm `[data-action="sample-clear"]` | 1280 | sáng | `#modal-root .modal` |
| U5 | `#/home` | Bấm `.sidebar a[href="#/new"]`, không gõ gì, bấm `.nav-item[href="#/home"]` | 1280 | sáng | `.hero [data-action="go-raw"]` |
| U5 | `#/notes` | Như trên rồi vào Ghi chú | 1280 | sáng | `.list .list-row:first-child` |
| U6 | `#/note/n-standup-0210` | Mở trang | 1280 | sáng | `.toolbar` |
| U6 | `#/note/n-standup-0210` | Mở trang | 1280 | sáng | `.meta-row .tag-remove` |
| U6 | popup (`popup.html`) | Gửi thẻ `kind: 'app'` qua `cuNotPopup.onShow` | 360 | sáng | `.popup-actions .popup-mute` |
| U7 | `#/settings` | Mở trang | 1280 | sáng | `#s-account .input` |
| U7 | `#/settings` | Mở trang | 1280 | tối | `#s-account .input` |
| U8 | `#/ai` | Bấm `[data-action="ai-provider"][data-slot="llm"][data-value="gemini"]`, bấm `[data-action="confirm-ok"]` | 1280 | sáng | `[data-action="ai-key-toggle"][data-slot="llm"]` |
| U9 | `#/note/n-standup-0210` | Bấm `[data-action="open-note-menu"]` | 1280 | sáng | `.menu [data-action="clear-transcript"]` |
| U9 | `#/note/<ghi chú mới>` | Bấm `.sidebar a[href="#/new"]` | 1280 | sáng | `.listen-state [data-action="import-audio"]` |
| U10 | `#/note/<ghi chú mới>` | Bật Kiểm tra trước khi ghi, bấm `[data-action="rec-start"]` | 1280 | sáng | `#pc-consent-field` |
| U10 | `#/settings` | Người mới, bỏ trống tên | 1280 | sáng | `#acc-name` |
| U11 | `#/notes` | Dữ liệu 200 ghi chú; gõ "họp" vào `#notes-search` từng phím, ghi trace hiệu năng | 1280 | sáng | `#notes-search` (đo thời gian khung hình, không cần khoanh) |
| U12 | `#/home` | Mở trang | 390 | sáng | `#bottom-nav` |
| U12 | `#/home` | Mở trang | 768 | sáng | `#bottom-nav` |
| U13 | `#/home` | Bản desktop: giả lập app họp bật micro (`det.card` kiểu `app`) | 1280 | sáng | `#detect-root .detect-actions` |
| U13 | popup (`popup.html`) | Gửi thẻ `kind: 'app'` | 360 | sáng | `.popup-actions` |
| U14 | `#/note/n-standup-0210` | Bấm `[data-action="note-tab"][data-value="enhanced"]`, rê chuột lên `.enh-section [contenteditable="true"]` đầu tiên | 1280 | sáng | `.enh-section:first-of-type` |
| U15 | `#/recordings` | Có một file ghi âm thuộc ghi chú không thư mục (tải file `.wav` lên ghi chú mới) | 1280 | tối | `.rec-item .row-icon` |
