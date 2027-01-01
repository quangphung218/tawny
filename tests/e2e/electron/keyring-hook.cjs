/* Nạp trước tiến trình chính bằng `-r` trên Linux (launch.ts linuxHooks). Playwright thêm --password-store=basic vào mọi app Electron
   (playwright-core/lib/server/electron/loader.js), nên safeStorage báo không mã hoá được. File này nạp sau loader đó và chọn lại keyring.
   Chỉ dùng trong scripts/e2e-linux.sh: keyring ở đó là bản mới trong thư mục tạm, không phải keyring của người dùng. */
require('electron').app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
