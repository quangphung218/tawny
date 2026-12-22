# Cài Tawny trên Mac

Trang này giúp bạn tải, cài và mở Tawny lần đầu. Bạn không cần biết lập trình hay GitHub.

**[Tải Tawny cho Mac](https://github.com/quangphung218/tawny/releases/latest/download/Tawny-mac-arm64.dmg)** (file `.dmg`, khoảng 140 MB)

## Trước khi bắt đầu

Tawny chạy trên máy Mac có đủ hai điều kiện:

- Chip Apple (M1 trở lên). Mac chip Intel không chạy được Tawny.
- macOS 13 trở lên.

Để kiểm tra, mở menu Apple ở góc trên bên trái màn hình. Chọn **Giới thiệu về máy Mac này** (*About This Mac*), rồi xem dòng chip và dòng macOS.

Apple chưa xác nhận Tawny, nên macOS chặn app ở lần mở đầu. Bước 3 và bước 4 cho phép Tawny mở. Bản cập nhật trong app không cần làm lại. Nếu bạn tải và cài lại từ file `.dmg`, làm lại hai bước này.

## Cài và mở Tawny

### Bước 1. Tải file cài

Bấm [Tải Tawny cho Mac](https://github.com/quangphung218/tawny/releases/latest/download/Tawny-mac-arm64.dmg). Trình duyệt lưu file `Tawny-mac-arm64.dmg` vào thư mục **Tải về** (*Downloads*). Nếu link không chạy, xem [Nếu Tawny chưa mở được](#nếu-tawny-chưa-mở-được).

### Bước 2. Kéo Tawny vào thư mục Ứng dụng

Bấm đúp file vừa tải. Trong cửa sổ hiện ra, kéo biểu tượng **Tawny** vào thư mục **Ứng dụng** (*Applications*).

### Bước 3. Mở Tawny lần đầu

Mở thư mục **Ứng dụng**, rồi bấm đúp **Tawny**. macOS hiện hộp này:

| | Mac tiếng Việt | Mac tiếng Anh |
| --- | --- | --- |
| Tiêu đề | “Tawny” chưa được mở | “Tawny” Not Opened |
| Nội dung | Apple không thể xác minh rằng “Tawny” không chứa phần mềm độc hại có thể gây hại cho máy Mac hoặc xâm phạm quyền riêng tư của bạn. | Apple could not verify “Tawny” is free of malware that may harm your Mac or compromise your privacy. |
| Bấm nút | **Xong** | **Done** |

Không bấm **Chuyển vào Thùng rác** (*Move to Trash*). Nút đó xoá Tawny khỏi thư mục Ứng dụng.

Trên macOS 13 và 14, chữ trong hộp khác một chút. Đóng hộp đó, rồi làm bước 4.

### Bước 4. Cho phép Tawny mở

1. Mở menu Apple › **Cài đặt hệ thống** (*System Settings*).
2. Bấm **Quyền riêng tư & Bảo mật** (*Privacy & Security*) ở thanh bên.
3. Cuộn xuống phần **Bảo mật** (*Security*). Tìm dòng này:

   | Mac tiếng Việt | Mac tiếng Anh |
   | --- | --- |
   | “Tawny” đã bị chặn để bảo vệ máy Mac của bạn. | “Tawny” was blocked to protect your Mac. |

4. Bấm **Vẫn mở** (*Open Anyway*) ở cạnh dòng đó.
5. Trong hộp **Mở “Tawny”?** (*Open “Tawny”?*), bấm **Vẫn mở** (*Open Anyway*). Trên macOS 13 và 14, nút này có thể là **Mở** (*Open*).
6. Nhập mật khẩu của máy Mac, hoặc dùng Touch ID.

Tawny mở và hiện màn chào. Từ lần sau, bấm đúp Tawny là app mở ngay.

Làm tiếp theo mục [Mở lần đầu](huong-dan-su-dung.md#mở-lần-đầu) trong hướng dẫn sử dụng.

## Nếu Tawny chưa mở được

**Link tải không chạy.** Mở [trang bản mới nhất](https://github.com/quangphung218/tawny/releases/latest). Trong phần **Assets**, bấm file có đuôi `-mac-arm64.dmg`.

**Không thấy nút Vẫn mở.** Nút này chỉ có trong khoảng một giờ sau khi bạn thử mở app. Làm lại bước 3, rồi làm bước 4.

**Vẫn không thấy nút.** Nếu máy do công ty quản lý, hỏi bộ phận IT. Nếu là máy của bạn, mở app **Terminal**, dán lệnh dưới đây rồi nhấn Enter:

```bash
xattr -dr com.apple.quarantine /Applications/Tawny.app
```

Lệnh này bỏ bước kiểm tra của macOS cho riêng Tawny. Chỉ chạy lệnh khi bạn đã tải Tawny từ link ở trang này. Sau đó mở lại Tawny.

**macOS báo “Tawny” bị hỏng và không thể mở được** (*“Tawny” is damaged and can’t be opened*). Xoá Tawny trong thư mục **Ứng dụng** và file `.dmg` đã tải. Sau đó làm lại từ bước 1. Nếu vẫn báo như vậy, [báo lỗi cho nhóm Tawny](https://github.com/quangphung218/tawny/issues).

**Máy của bạn dùng Windows hoặc Linux.** Xem mục [Install](../README.md#install) trong README (tiếng Anh).
