# Lỗi QA: Tawny bản desktop

Lỗi tìm được khi chạy bộ QA (`npm run test:e2e:qa`, kịch bản ở [test-plan.md](test-plan.md)) trên app Electron, ngày 25/10/2026, commit `d1fdb55`. Test bắt lỗi được đánh dấu `knownBug('QA-NNN')` và giữ đỏ; sửa xong lỗi thì test chuyển sang nhóm "knownBug đã hết lỗi?", lúc đó bỏ `knownBug` ở test.

Mức: 🔴 mất dữ liệu hoặc chặn luồng chính · 🟠 sai kết quả hoặc khó thoát · 🟡 thông báo kém, khó hiểu · 🔵 nhỏ.

Đã đối chiếu với `tests/KNOWN_ISSUES.md` và các lỗi đã ghi trước đợt QA này (mã `P28-xx`, `NAVI-n`). Lỗi đã có không lặp lại ở đây, xem mục cuối.

## Tóm tắt

| Mã | Mức | Lỗi | Test |
| --- | --- | --- | --- |
| QA-001 | 🔴 | ~~App bị tắt ngang (Force Quit, hết pin, treo máy) trong vài giây sau khi gõ thì mất cả ghi chú vừa tạo; có lần mất sạch về màn chào lần đầu~~ Đã sửa (#71) | `data-loss.spec.ts` › NT-03, NT-03b |
| QA-002 | 🟠 | Chữ tiếng Việt dạng tổ hợp (NFD) không khớp dạng dựng sẵn (NFC): nhãn và thư mục trùng mà trông giống hệt, tìm kiếm không thấy | `vietnamese.spec.ts` › NT-07, NT-10, NT-11, NT-11b |
| QA-003 | 🟠 | Gõ địa chỉ Ollama thiếu `http://`: báo "Không gọi được" và bảo cài Ollama, dù Ollama đang chạy đúng cổng | `model-connect.spec.ts` › FR-09 |
| QA-004 | 🟡 | Bấm đúp Ghi âm ngay tạo hai ghi chú, một ghi chú rỗng bị bỏ lại. **Đã sửa** (#95) | `recording.spec.ts` › GA-Q04 |
| QA-005 | 🟡 | whisper đi kèm app báo lỗi khi tạo lời thoại: hộp lỗi đầy thuật ngữ và nói sai lý do ("chưa chạy") | `summary.spec.ts` › TT-Q06 |
| QA-006 | 🟡 | Sửa câu thông báo ghi âm rồi rời Cài đặt mà chưa bấm Lưu: mất chữ, không hỏi | `vietnamese.spec.ts` › VI-02 |
| QA-007 | 🔵 | Tiêu đề chỉ có emoji hay chữ không Latin: file xuất tên `md.md` | `export.spec.ts` › EX-04 |
| QA-008 | 🔵 | File ghi âm hỏng: hộp lỗi nói "Trình duyệt" và có nút Mở Model AI không liên quan. **Đã sửa** (#403) | `import.spec.ts` › IM-03 |

## QA-001 🔴 Tắt ngang vài giây sau khi gõ là mất ghi chú, có lần mất sạch dữ liệu

- **Bước tái hiện**
  1. Mở app, Ghi chú mới, gõ tiêu đề và vài dòng ghi chú tay.
  2. Trong khoảng 1 giây sau phím cuối, tắt ngang app: Force Quit (⌥⌘⎋), máy hết pin, treo máy phải giữ nút nguồn. Test dùng `SIGKILL`.
  3. Mở lại app.
- **Mong đợi**: ghi chú và chữ đã gõ còn nguyên. Ghi chú tay của người dùng là dữ liệu chính của app.
- **Thực tế**: ghi chú vừa tạo không còn. Ở bộ test, app mở ra màn chào lần đầu "Xin chào, mình là Tawny!": mất cả tên, đồng ý chính sách và mọi thay đổi trước đó. Khi khám phá bằng tay, một ghi chú tạo khoảng 4 phút trước khi tắt ngang cũng mất. Ghi chú gõ xong rồi chờ 10 giây mới tắt thì còn. Thoát êm bằng ⌘Q thì còn (NT-04 pass).
- **Bằng chứng**: [evidence/QA-001-sau-tat-ngang.png](evidence/QA-001-sau-tat-ngang.png), màn chào lần đầu sau khi mở lại. 4/4 lần chạy (2 lượt × 2 test).
- **Nguyên nhân**: `save()` (`src/data/save.ts:9`) ghi cả state vào `localStorage` theo từng phím. Chromium chỉ ghi `localStorage` xuống đĩa sau một quãng trễ, và kéo dài quãng trễ khi có nhiều lần ghi liên tiếp. Tiến trình bị giết trước lúc đó thì mọi thay đổi trong quãng trễ mất hết. P28 R13 (mất bản ghi dở khi tắt ngang) cùng gốc này nhưng chỉ nói phần meta ghi âm.
- **Gợi ý sửa**: lưu dữ liệu ghi chú ra file trong `userData` qua tiến trình chính (ghi file tạm rồi `rename`, gom phím trong 300–500 ms); hoặc tối thiểu gọi `session.defaultSession.flushStorageData()` từ tiến trình chính sau mỗi lần `save()` đã gom. Sửa cùng R13.
- **Đã sửa (#71)**: ô tiêu đề và ô ghi chú tay lưu gộp (`saveSoon`, `src/data/save.ts`): 400 ms sau phím cuối, muộn nhất 2 giây khi gõ liên tục, lưu ngay khi rời ô, cửa sổ mất focus, bị ẩn hay trang đóng. Sau mỗi lần lưu gộp, renderer gọi `tawny:flush-storage`, tiến trình chính chạy `flushStorageData()` để ghi xuống đĩa ngay. NT-03, NT-03b pass, đã bỏ `knownBug`. Còn lại: chữ gõ trong khoảng 400 ms (gõ liên tục: 2 giây) cuối trước khi tắt ngang vẫn mất; R13 (bản ghi dở) chưa sửa.

## QA-002 🟠 Chữ tiếng Việt dạng tổ hợp (NFD) không khớp dạng dựng sẵn (NFC)

- **Bối cảnh**: cùng một chữ "dự án" có hai cách mã hoá Unicode trông giống hệt. NFD gặp khi dán chữ từ PDF, từ tên file trên macOS, hay gõ bằng Unikey/EVKey để bảng mã "Unicode tổ hợp". Người dùng không phân biệt được hai dạng.
- **Bước tái hiện**
  1. Thêm nhãn "dự án" cho một ghi chú, rồi dán thêm "dự án" dạng NFD.
  2. Tạo thư mục "Sản phẩm" dạng NFD khi đã có thư mục "Sản phẩm".
  3. Ở màn Ghi chú gõ "phỏng vấn" dạng NFD; hoặc có ghi chú tiêu đề NFD rồi tìm bằng ⌘K với chữ gõ thường (NFC).
- **Mong đợi**: báo trùng nhãn, báo trùng thư mục; tìm thấy ghi chú ở cả hai dạng.
- **Thực tế**: ghi chú có hai nhãn "dự án" giống hệt (ảnh), có hai thư mục "Sản phẩm", tìm kiếm trả "Không có ghi chú nào khớp". Tên file `.m4a` từ Finder thành tiêu đề ghi chú (`src/transcript/import.ts`) cũng có thể ở dạng NFD.
- **Bằng chứng**: [evidence/QA-002-nhan-trung.png](evidence/QA-002-nhan-trung.png). 8/8 lần chạy.
- **Gợi ý sửa**: chuẩn hoá `.normalize('NFC')` ở mọi chỗ nhận chữ từ người dùng (`normalizeTag` ở `src/data/tag-name.ts:8`, `sameName` ở `src/data/folders.ts:57`, tiêu đề ở `src/events/forms.ts:66`, tên file ở `src/transcript/import.ts`) và ở chỗ so khớp (`src/data/query.ts:39`, `src/screens/notes.ts:12`, `src/overlays/palette.ts:23`). Thêm migration chuẩn hoá dữ liệu cũ.
- **Đề xuất thêm, không tính lỗi**: tìm không dấu ("phong van" thấy "Phỏng vấn") chưa có trong spec; người gõ nhanh hay tắt bộ gõ hay tìm kiểu này.

## QA-003 🟠 Địa chỉ Ollama thiếu `http://` bị báo như chưa cài Ollama

- **Bước tái hiện**: Model AI › Ollama › ô Địa chỉ máy chủ gõ `127.0.0.1:11434` (thiếu `http://`, có thể thừa khoảng trắng) › Kết nối. Ollama đang chạy đúng cổng đó.
- **Mong đợi**: tự thêm `http://` và kết nối được; hoặc báo rõ "Địa chỉ cần bắt đầu bằng http://".
- **Thực tế**: thông báo "Chưa kết nối được", khung đỏ "Không gọi được 127.0.0.1:…" kèm các bước "Cài Ollama", "Tải model `ollama pull`", "Mở app Ollama rồi bấm Thử lại". Người dùng làm theo cũng không hết lỗi vì Ollama đã cài và đang chạy.
- **Bằng chứng**: [evidence/QA-003-dia-chi-thieu-http.png](evidence/QA-003-dia-chi-thieu-http.png). 2/2 lượt.
- **Gợi ý sửa**: `testProvider` (`src/ai/providers.ts:39`) chỉ `trim()` và bỏ `/` cuối. Thêm `http://` khi thiếu scheme, ở cả lúc Lưu (`keptEndpoint` trong `src/screens/ai.ts`).

## QA-004 🟡 Bấm đúp Ghi âm ngay tạo hai ghi chú

- **Bước tái hiện**: Trang chủ › bấm đúp nút Ghi âm ngay (người dùng văn phòng hay bấm đúp mọi nút).
- **Mong đợi**: một ghi chú, một hộp Kiểm tra trước khi ghi.
- **Thực tế**: một hộp kiểm tra nhưng có hai ghi chú mới "Ghi âm hh:mm dd/mm". Ghi chú thứ nhất rỗng, nằm lại trong danh sách. 2/2 lượt.
- **Nguyên nhân**: `recNow()` (`src/recording/live.ts:16-19`) tạo ghi chú ngay mỗi lần bấm; cờ `rec.starting` chỉ được đặt sau, ở bước chuẩn bị ghi.
- **Gợi ý sửa**: chặn lần bấm thứ hai trong lúc đang chuyển sang ghi chú mới (cờ riêng hoặc bỏ qua khi URL đang là `?rec=1`). Cùng nhóm với P28 U5 (ghi chú rác).
- **Đã sửa** (#95): `recOpening()` (`src/core/state.ts`) chặn tạo ghi chú mới khi địa chỉ còn `?rec=1`, khi router đã hẹn `recStart` (`rec.opening`) hoặc `rec.starting`. Dùng chung cho Ghi âm ngay, menubar, phím tắt, thẻ phát hiện. GA-Q04 bỏ `knownBug`, hai lần bấm gửi trong cùng một task nên luôn rơi vào khoảng chờ.

## QA-005 🟡 Hộp lỗi khi whisper đi kèm app trả lỗi: thuật ngữ và sai lý do

- **Bước tái hiện**: ghi 3 giây, Dừng ghi; whisper-server đi kèm app trả HTTP 500 (test dùng whisper giả `FAKE_WHISPER_MODE=fail`).
- **Mong đợi**: một câu người dùng văn phòng hiểu ("Chưa tạo được lời thoại. File ghi âm vẫn được giữ."), nút Thử lại.
- **Thực tế**: hộp "whisper.cpp báo lỗi" ghi "Server trả về lỗi **500**", khối JSON `{"error":"failed to process audio"}`, "Xem log của whisper.cpp", đường dẫn `/var/folders/…/whisper-server.log`, mục "Kiểm tra địa chỉ: Đang gọi tới http://127.0.0.1:17821/inference. Đổi ở Model AI nếu server chạy cổng khác" và nút Mở Model AI. Hộp còn ghi "whisper.cpp đi kèm app chưa chạy", sai: server đang chạy và đã trả lời.
- **Bằng chứng**: [evidence/QA-005-loi-whisper.png](evidence/QA-005-loi-whisper.png). 2/2 lượt.
- **Gợi ý sửa**: `src/transcript/whisper.ts:167` và `whisperHelpHtml` (`:110`). Với whisper đi kèm app: tách trường hợp "không gọi được" (gợi ý ⌘Q rồi mở lại) khỏi "đã trả lỗi" (gợi ý Thử lại); bỏ địa chỉ, cổng, Model AI; đưa JSON và đường dẫn log vào phần "Chi tiết" thu gọn.

## QA-006 🟡 Câu thông báo ghi âm mất khi rời Cài đặt mà chưa bấm Lưu

- **Bước tái hiện**: Cài đặt › Quyền riêng tư › Câu thông báo, sửa câu › bấm Trang chủ ở thanh bên.
- **Mong đợi**: chữ được giữ như ghi chú tay (tự lưu), hoặc app hỏi trước khi rời.
- **Thực tế**: chữ vừa sửa mất, không báo. Câu cũ vẫn dùng ở hộp Kiểm tra trước khi ghi. Tên hiển thị (Tài khoản) cũng cần bấm Lưu tên. 2/2 lượt.
- **Gợi ý sửa**: `consent-save` ở `src/events/click.ts:107` chỉ chạy khi bấm nút. Lưu khi `change`/`blur` của `#consent-text`, giữ nút Lưu làm xác nhận.

## QA-007 🔵 Tiêu đề chỉ có emoji: file xuất tên `md.md`

- **Bước tái hiện**: ghi chú tiêu đề "📌📌" (hoặc "会議") › Xuất file › Ghi chú đầy đủ (.md).
- **Mong đợi**: tên file có nghĩa, ví dụ `ghi-chu-2026-10-25.md`.
- **Thực tế**: app đề xuất tên `.md`; Electron đổi tên bắt đầu bằng dấu chấm thành `md.md`. 2/2 lượt. Cùng gốc, chưa chạy thử từng file: `.srt`, `-tom-tat.md`, `-loi-thoai.txt` cũng mất phần tên.
- **Gợi ý sửa**: `slug()` (`src/core/files.ts:5`) trả rỗng; dùng `slug(n.title) || 'ghi-chu-' + n.date` ở `src/events/click.ts:129-130,211-212`, như `audioFileName` đã làm.

## QA-008 🔵 Hộp lỗi file ghi âm hỏng nói "Trình duyệt"

- **Bước tái hiện**: Ghi âm › Tải file lên › chọn file `.mp3` hỏng.
- **Mong đợi**: "Không đọc được file ghi âm" với lời của app desktop và việc cần làm tiếp.
- **Thực tế**: nội dung "Trình duyệt không chuyển được file này sang WAV…" trong app desktop; chân hộp có nút Mở Model AI, không liên quan tới file hỏng. 2/2 lượt.
- **Bằng chứng**: [evidence/QA-008-file-hong.png](evidence/QA-008-file-hong.png).
- **Gợi ý sửa**: `src/transcript/whisper.ts:155`: dùng "Tawny" khi `isDesktop()`; `fail()` chỉ thêm nút Mở Model AI cho lỗi kết nối.
- **Đã sửa** (#403): `importAudio` (`src/transcript/import.ts`) kiểm file trước khi tạo ghi chú. File hỏng chỉ có một thông báo. IM-03 bỏ `knownBug`.

## Lỗi đã biết, test bắt lại (không lập mã mới)

| Mã gốc | Lỗi | Test |
| --- | --- | --- |
| P28-R13 | Tắt ngang khi đang ghi: mở lại không hỏi khôi phục. Đã sửa (#303) | `data-loss.spec.ts` › GA-Q07 |
| NAVI-2 (P28-U1) | Sau onboarding không có bước Kết nối model | `first-run.spec.ts` › FR-05 |
| P28-D5 | Bỏ trống tên thì app lưu chữ "bạn" làm tên | `first-run.spec.ts` › FR-04 |
| P28-U5 | Ghi chú rác: thêm đường Huỷ ở hộp Kiểm tra trước khi ghi cũng để lại ghi chú "Ghi âm hh:mm" rỗng. Đã sửa (#232) | `recording.spec.ts` › GA-Q03 |

Thấy thêm khi khám phá, đã ghi từ trước nên không lập mã: "còn trống khoảng 62844,9 MB" ở hộp kiểm tra, "Hôm nay có 4 cuộc họp trong lịch" với dữ liệu mẫu, ghi xong vẫn hiện "Chưa có lời thoại · Bấm Ghi âm khi cuộc họp bắt đầu" dù đã có file, thuật ngữ `ollama serve`, tham số `-m` ở màn Model AI (P28-U2).
