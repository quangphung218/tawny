// Đường dẫn trong bản đóng gói theo hệ điều hành, dùng chung cho mọi script --check-app và check-packaged-launch.mjs.
// Khớp electron-builder.yml: productName Tawny, linux.executableName tawny; electron-builder --dir hay dist:* ghi vào release/.
//   macOS   release/mac-arm64/Tawny.app        tài nguyên: Contents/Resources   file chạy: Contents/MacOS/<CFBundleExecutable>
//   Linux   release/linux-unpacked             tài nguyên: resources             file chạy: tawny
//   Windows release/win-unpacked               tài nguyên: resources             file chạy: Tawny.exe
// process.resourcesPath của app trỏ vào thư mục tài nguyên ở trên (electron/whisper.ts, electron/diarize.ts).
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const PRODUCT_NAME = 'Tawny';
export const LINUX_EXECUTABLE = 'tawny';

/** Bản đóng gói mặc định của máy đang chạy script */
export function defaultApp(platform = process.platform, root = ROOT) {
  if (platform === 'darwin') return path.join(root, 'release', 'mac-arm64', `${PRODUCT_NAME}.app`);
  if (platform === 'win32') return path.join(root, 'release', 'win-unpacked');
  return path.join(root, 'release', 'linux-unpacked');
}

/** process.resourcesPath của bản đóng gói */
export function resourcesDir(app, platform = process.platform) {
  return platform === 'darwin' ? path.join(app, 'Contents', 'Resources') : path.join(app, 'resources');
}

/** File thực thi chính; macOS đọc CFBundleExecutable trong Info.plist (rỗng nếu không đọc được) */
export function executableOf(app, platform = process.platform) {
  if (platform === 'win32') return path.join(app, `${PRODUCT_NAME}.exe`);
  if (platform !== 'darwin') return path.join(app, LINUX_EXECUTABLE);
  const plist = path.join(app, 'Contents', 'Info.plist');
  const r = spawnSync('plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', plist], { encoding: 'utf8' });
  const name = r.status === 0 ? r.stdout.trim() : '';
  return name ? path.join(app, 'Contents', 'MacOS', name) : '';
}

/** Tên file chạy theo hệ điều hành (whisper-server.exe trên Windows) */
export const exeName = (name, platform = process.platform) => (platform === 'win32' ? `${name}.exe` : name);
