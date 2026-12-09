# Trải nghiệm lần đầu: thẻ Bắt đầu, dữ liệu mẫu, trạng thái rỗng

> Đã thay một phần (12/2026): #190 bỏ thẻ Bắt đầu và gộp onboarding thành một màn chào; #188 đổi dải dữ liệu mẫu thành một dòng. Dữ liệu mẫu và trạng thái rỗng vẫn theo tài liệu này. Hành vi hiện tại: `docs/desktop.md` mục "Onboarding và tóm tắt nhanh".

Dự án P2 · hạng mục d1 · bản để anh duyệt trước khi code.

- Mockup: `design/first-run/index.html` (lối vào: `design/first-run.html`)
- Lý do thiết kế, tự soát: `design/first-run/README.md`
- Token: `design/tokens.json`

Tài liệu này là bản chốt cho phiên code. Không tạo token màu mới. Class mới chỉ có `sample-bar`, `badge-sample`, `empty-sm`, `start-*`, `step-*`; CSS mẫu nằm trong `<style>` của mockup, mục "MỚI".

## 1. Điều kiện hiện và ẩn

Thêm vào `settings` một nhóm, chỉ tạo khi người dùng bấm **Đồng ý và bắt đầu** (`ob-finish`):

```ts
firstRun: {
  hidden: false,          // bấm Ẩn hướng dẫn hoặc Đóng hướng dẫn
  done: { record: false, summarize: false, tasks: false },
  celebrated: false,      // đã thấy thẻ chúc mừng ít nhất một lần mở app
}
```

Mỗi ghi chú tạo bởi `makeNotes()` mang thêm `sample: true`.

| Thành phần | Hiện khi | Ẩn khi |
|---|---|---|
| Thẻ Bắt đầu | Có `settings.firstRun` và `hidden = false` | Bấm **Ẩn hướng dẫn**; bấm **Đóng hướng dẫn** ở thẻ chúc mừng; hoặc đã xong 3 bước và `celebrated = true` (từ lần mở app sau) |
| Dải "Đang xem dữ liệu mẫu" | Có `settings.firstRun` và còn ít nhất một ghi chú `sample: true` | Xoá dữ liệu mẫu, hoặc người dùng tự xoá hết ghi chú mẫu |
| Nhãn **Mẫu** trên hàng ghi chú, thẻ họp, tiêu đề nhóm ở Việc cần làm | Ghi chú có `sample: true` và có `settings.firstRun` | Như trên |
| Trạng thái rỗng (mục 6) | Theo dữ liệu: không có ghi chú / không có việc | Có dữ liệu |

Dữ liệu cũ (không có `firstRun`) và các fixture của `test:parity` không thấy thẻ, dải hay nhãn, nên parity vẫn xanh. Cài đặt › Dữ liệu › Đặt lại dữ liệu demo đưa về onboarding, qua `ob-finish` lại thì `firstRun` được tạo mới.

## 2. Vị trí

Trang chủ, từ trên xuống:

1. Dải dữ liệu mẫu (trên cùng, trước hero)
2. Hero (không đổi)
3. **Thẻ Bắt đầu với Tawny**: dưới hero, trên khối số liệu
4. Số liệu, Hôm nay, Gần đây, Việc cần làm (không đổi bố cục)

Thẻ chỉ có ở Trang chủ. Dải mẫu chỉ có ở Trang chủ; các màn khác dùng nhãn **Mẫu**.

## 3. Câu chữ chốt

### Dải dữ liệu mẫu

| Phần | Chữ |
|---|---|
| Tiêu đề | Đang xem dữ liệu mẫu |
| Mô tả | {n} ghi chú mẫu giúp bạn xem thử Tawny. Ghi chú bạn tự tạo sẽ không bị xoá. |
| Nút | Xoá dữ liệu mẫu |
| Nhãn trên hàng | Mẫu |
| Tên vùng (aria-label) | Dữ liệu mẫu |

### Hộp xác nhận

| Phần | Chữ |
|---|---|
| Tiêu đề | Xoá dữ liệu mẫu? |
| Đoạn 1 | Tawny sẽ xoá {n} ghi chú mẫu, kèm bản tóm tắt và việc cần làm của chúng. |
| Đoạn 2 | Ghi chú bạn tự tạo vẫn giữ nguyên. Ngay sau khi xoá, bạn vẫn bấm Hoàn tác được. |
| Nút | Huỷ · Xoá dữ liệu mẫu (nút đỏ `btn-danger`) |
| Thông báo xong | Đã xoá {n} ghi chú mẫu. + Hoàn tác |
| Thông báo lỗi | Chưa xoá được dữ liệu mẫu. Thử lại sau ít phút. |

### Thẻ Bắt đầu với Tawny

| Phần | 0 bước | 1–2 bước |
|---|---|---|
| Tiêu đề | Bắt đầu với Tawny | Bắt đầu với Tawny |
| Mô tả | Làm thử một lần để thấy Tawny biến một cuộc họp thành ghi chú và việc cần làm. | Làm tốt lắm! Còn {3 − n} bước nữa. |
| Tiến độ | Đã xong {n}/3 bước | |
| Nút góc | Ẩn hướng dẫn | |

| Bước | Tiêu đề | Mô tả khi chưa xong | Nút | Mô tả khi xong |
|---|---|---|---|---|
| 1 | Ghi âm thử một cuộc họp | Bấm ghi, nói vài câu rồi dừng. Không cần cuộc họp thật. | Ghi âm thử (`data-action="new-rec"`) | Đã lưu thành một ghi chú mới. |
| 2 | Tóm tắt ghi chú vừa ghi | Tawny rút ra ý chính, quyết định và việc cần làm. | Mở ghi chú để tóm tắt (mở ghi chú tự tạo mới nhất chưa tóm tắt, focus nút Tóm tắt cuộc họp). Khi bước 1 chưa xong: không có nút, thay bằng dòng "Cần xong bước 1 trước." | Đã có bản tóm tắt và việc cần làm. |
| 3 | Xem việc cần làm | Việc từ mọi cuộc họp gom về một chỗ, tick khi xong. | Mở Việc cần làm (`#/tasks`) | Đã mở Việc cần làm. |

Nhãn trạng thái của bước: **Tiếp theo** (bước chưa xong có số nhỏ nhất mà làm được) và **Xong**. Bước khác không có nhãn.

### Thẻ chúc mừng (3/3)

| Phần | Chữ |
|---|---|
| Dòng trên | Đã xong 3/3 bước |
| Tiêu đề | Bạn đã sẵn sàng! |
| Mô tả | Từ giờ, vào họp chỉ cần bấm Ghi âm ngay. Tawny lo phần ghi chú và việc cần làm. |
| Nút | Đóng hướng dẫn |
| Thông báo sau khi bấm Ẩn hướng dẫn | Đã ẩn hướng dẫn Bắt đầu. + Hoàn tác |

## 4. Cách đánh dấu từng bước xong

Mỗi bước độc lập, xong theo thứ tự nào cũng được, đã xong thì không quay lại.

| Bước | Đánh dấu xong khi |
|---|---|
| 1 | Một ghi chú **không** có `sample: true` được lưu có ghi âm hoặc lời thoại sau `recStop` (kể cả nhập file âm thanh) |
| 2 | `pushVersion` thành công trên một ghi chú không có `sample: true` |
| 3 | Người dùng mở `#/tasks` khi thẻ đang hiện (bằng nút trong thẻ, thanh bên, thanh dưới hay phím G rồi T) |

Mặc định "Tự xử lý sau khi ghi" đang bật nên bước 1 và 2 thường xong cùng lúc, vì vậy 2/3 là trạng thái hay gặp nhất.

Khi đủ 3 bước: thẻ đổi sang dạng chúc mừng ngay. `celebrated = true` được ghi lúc thẻ chúc mừng vẽ lần đầu; lần mở app sau thẻ không hiện nữa.

Nút **Ghi âm thử** dùng đúng điều kiện vô hiệu của **Ghi âm ngay**: đang ghi cuộc họp khác thì `aria-disabled="true"` và `title="Đang ghi một cuộc họp khác"`.

## 5. Focus và trình đọc màn hình

Thẻ là `<section aria-labelledby>` có tiêu đề `h2`; các bước là `<ol>`. Số thứ tự và dấu tick là trang trí (`aria-hidden`); nhãn chữ "Tiếp theo"/"Xong" được đọc. Thanh tiến độ `aria-hidden`, chữ "Đã xong n/3 bước" được đọc.

| Sự kiện | Focus | Đọc qua |
|---|---|---|
| Thẻ xuất hiện lần đầu sau `ob-finish` | Không giành focus | Không đọc thêm (đã có thông báo Chào mừng) |
| Một bước vừa xong (thường ở màn khác) | Không đổi | `#sr-live`: "Xong bước {n} trên 3 của hướng dẫn Bắt đầu: {tên bước}." Ghép vào sau câu thông báo của chính thao tác (ví dụ sau câu báo đã lưu bản ghi) trong cùng một lần `announce()`, vì `announce()` thay chữ cũ |
| Xong cả 3 bước | Không đổi | `#sr-live`: "Xong cả 3 bước. Bạn đã sẵn sàng dùng Tawny." |
| Bấm Ẩn hướng dẫn / Đóng hướng dẫn | Về nút **Ghi âm ngay** trong hero | Thông báo (toast có `role="status"` trong `#toast-root` polite). Không đọc lặp qua `#sr-live` |
| Hoàn tác ẩn | Về nút **Ẩn hướng dẫn** | Thẻ hiện lại, không đọc thêm |
| Bấm Xoá dữ liệu mẫu (dải) | Hộp mở, focus vào **Huỷ** | Tiêu đề và mô tả hộp (`aria-describedby`) |
| Huỷ, Esc, nút Đóng | Về nút **Xoá dữ liệu mẫu** trong dải | |
| Xác nhận xoá | Dải biến mất, focus về **Ghi âm ngay** | Toast "Đã xoá {n} ghi chú mẫu." |
| Xoá lỗi | Focus ở lại nút trong dải | Toast lỗi |

Lưu ý cho dev: `confirmModal` hiện đặt focus vào nút xác nhận (nút đầu không có `data-action="close-modal"`). Với hộp xoá mẫu cần focus vào **Huỷ**, ví dụ thêm tuỳ chọn `focus: 'cancel'` khi gọi với `danger: true`.

Phím tắt: không thêm phím mới. Tab đi theo thứ tự đọc: dải → hero → Ẩn hướng dẫn → nút bước → số liệu.

## 6. Trạng thái rỗng

| Nơi | Điều kiện | Nội dung | Ghi chú |
|---|---|---|---|
| Trang chủ › Gần đây | Không có ghi chú nào ngoài hôm nay | **Chưa có ghi chú nào** · Ghi chú của các cuộc họp đã qua sẽ hiện ở đây. · nút nhỏ **Ghi chú mới** | `.empty.empty-sm`, không mascot, ẩn nút "Tất cả" |
| Trang chủ › Việc cần làm | `allActions()` rỗng | **Chưa có việc nào** · Việc cần làm sẽ hiện ở đây sau khi bạn tóm tắt một cuộc họp. | Thay "Xong hết việc!" chỉ khi chưa từng có việc; còn việc nhưng đã tick hết thì giữ "Xong hết việc!". Ẩn nút "Tất cả" |
| Trang chủ › hero | 0 cuộc họp hôm nay | Hôm nay chưa có cuộc họp nào trong lịch. | Tuỳ chọn, thay cho "Hôm nay có 0 cuộc họp trong lịch." |
| Ghi chú | `state.notes.length === 0` | Mascot idle · **Chưa có ghi chú nào** · Mỗi cuộc họp bạn ghi âm hoặc gõ ghi chú sẽ được lưu ở đây, nhóm theo ngày. · nút **Ghi âm ngay** | Ẩn ô tìm, chip lọc và cột thư mục. Trạng thái "lọc không ra kết quả" giữ nguyên |
| Việc cần làm | `allActions()` rỗng (bất kể bộ lọc) | Mascot idle · **Chưa có việc cần làm** · Mỗi lần tóm tắt một cuộc họp, Tawny rút ra việc cần làm và gom về đây để bạn tick khi xong. · nút **Ghi âm ngay** nếu chưa có ghi chú, **Mở ghi chú** nếu đã có | Ẩn chip trạng thái |

## 7. Trên mobile (dưới 768 px)

- Dải mẫu: biểu tượng và chữ ở trên, nút **Xoá dữ liệu mẫu** rộng hết dòng ở dưới.
- Thẻ Bắt đầu: đệm 16 px; 3 bước xếp dọc. Bước đã xong và bước bị khoá chỉ còn số, tên và nhãn (ẩn mô tả) để thẻ ngắn lại; bước tiếp theo giữ mô tả và nút rộng hết dòng.
- Thẻ chúc mừng: mascot 72 px bên trái chữ, nút xuống dòng riêng.
- Hàng ghi chú: nhãn **Mẫu** xếp trên nhãn trạng thái.
- Hộp xác nhận: hai nút cùng hàng ở 390 px; ở 320 px `modal-foot` (đã có `flex-wrap`) cho nút đỏ xuống dòng, không cuộn ngang.
- Từ 768 đến 1023 px (ví dụ 900): bố cục như desktop nhưng không có thanh bên, 3 bước vẫn nằm ngang.
