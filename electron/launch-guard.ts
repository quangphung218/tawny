import { app } from 'electron';

/* Bản đóng gói không nhận đầu vào lúc khởi động từ tiến trình khác trên máy (#78). Tiến trình nào mở được Tawny.app với
   biến môi trường hay switch của nó cũng được macOS tính quyền Micro, Âm thanh của máy, Lịch của Tawny.
   - Node (ELECTRON_RUN_AS_NODE, NODE_OPTIONS, --inspect): chặn bằng Electron fuses trong electron-builder.yml.
   - Biến môi trường dev và e2e: devEnv() trả undefined khi app.isPackaged. Mọi chỗ trong electron/ đọc biến qua đây
     (tests/unit/launch-guard.test.ts quét để không ai đọc process.env trực tiếp).
   - Switch Chromium (--remote-debugging-port, --gpu-launcher…): fuse không chặn. stripSwitches() gỡ mọi switch trừ
     ALLOWED_SWITCHES, gọi ở đầu main.ts trước khi Chromium mở tiến trình GPU, renderer hay cổng DevTools. */

/** Biến chỉ dành cho electron:dev và test e2e chạy từ mã nguồn */
export const DEV_ENV = [
  'VITE_DEV_SERVER_URL',
  'TAWNY_USER_DATA',
  'TAWNY_HELPER',
  'TAWNY_WHISPER_BIN',
  'TAWNY_WHISPER_MODEL',
  'TAWNY_WHISPER_VAD',
  'TAWNY_WHISPER_CATALOG',
  'TAWNY_WHISPER_IDLE_MS',
  'TAWNY_LLAMA_BIN',
  'TAWNY_LLAMA_MODEL',
  'TAWNY_DIARIZE_DIR',
  'TAWNY_DIARIZE_CATALOG',
  'TAWNY_AGENT_PATH',
  'TAWNY_ICLOUD_DIR',
  'TAWNY_SEND_SERVER',
  'TAWNY_UPDATE_FEED',
  'TAWNY_UPDATE_PUBKEY',
  'TAWNY_UPDATE_TARGET',
] as const;
export type DevEnvName = (typeof DEV_ENV)[number];

/** Giá trị biến dev; bản đóng gói luôn trả undefined. */
export function devEnv(name: DevEnvName, { packaged = app.isPackaged, env = process.env }: { packaged?: boolean; env?: NodeJS.ProcessEnv } = {}): string | undefined {
  return packaged ? undefined : env[name];
}

/** Biến môi trường cho tiến trình con: của app, thêm more */
export const childEnv = (more: Record<string, string>): NodeJS.ProcessEnv => ({ ...process.env, ...more });

/** Linux: đang chạy từ file .AppImage (runtime của AppImage đặt APPIMAGE = đường dẫn file). Chỉ dùng để chọn cách cập nhật
    (electron/update-policy.ts updateMode): đặt giả biến này chỉ đổi từ "báo bản mới" sang "tải nền rồi hỏi khởi động lại",
    file tải về vẫn bị electron-updater kiểm sha512 theo latest-linux.yml của GitHub Releases. Ngoài Linux luôn ''. */
export function appImagePath({ platform = process.platform, env = process.env }: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {}): string {
  return platform === 'linux' ? env.APPIMAGE || '' : '';
}

/** Switch bản đóng gói còn nhận. user-data-dir: scripts/check-packaged-launch.mjs mở app với thư mục dữ liệu tạm;
    switch này chỉ đổi chỗ đọc ghi dữ liệu, không chạy được code. */
export const ALLOWED_SWITCHES = new Set(['user-data-dir']);

/** Tên switch trong argv (--name, --name=value, -name: Chromium trên macOS nhận cả hai tiền tố, phân biệt hoa thường). Sau "--" không còn switch. */
export function switchNames(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (const a of argv) {
    if (a === '--') break;
    const m = /^--?([^=\s-][^=\s]*)/.exec(a);
    if (m && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

interface CommandLine { removeSwitch(name: string): void }
/** Bản đóng gói: gỡ mọi switch ngoài ALLOWED_SWITCHES. Trả tên các switch đã gỡ. */
export function stripSwitches(argv: readonly string[], commandLine: CommandLine, packaged: boolean): string[] {
  if (!packaged) return [];
  const removed = switchNames(argv.slice(1)).filter(n => !ALLOWED_SWITCHES.has(n));
  for (const n of removed) commandLine.removeSwitch(n);
  return removed;
}
