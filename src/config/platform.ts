import type { AiSettings } from '../data/types';
import { bridge, type TawnyBridge } from '../platform/bridge';

/* =====================================================================
   Bản desktop: whisper.cpp đóng gói sẵn (electron/whisper.ts) là cách tạo lời thoại mặc định.
   Web Speech không chạy trong Electron nên không có lựa chọn Nhận dạng của trình duyệt.
   ===================================================================== */
/** Địa chỉ mặc định của whisper.cpp trên bản web (STT_PROVIDERS, lệnh WHISPER_CMD) */
export const WEB_WHISPER_ENDPOINT = 'http://127.0.0.1:17821';
/** Địa chỉ mặc định cũ (cổng hay trùng app khác): dữ liệu đã lưu còn địa chỉ này vẫn coi là chưa tự đổi */
export const LEGACY_WHISPER_ENDPOINT = 'http://localhost:8080';

type DesktopBridge = TawnyBridge & { whisper?: { endpoint: string; log?: string } | null; whisperStart?: () => Promise<boolean>; whisperLive?: () => Promise<string> };
export function isDesktop() { return !!bridge(); }
/** Hệ điều hành của bản desktop ('darwin', 'win32', 'linux'); bản web trả '' */
export function desktopOs() { return bridge()?.platform || ''; }
/** Bản desktop không phải macOS: không có tawny-helper (âm thanh của máy qua Core Audio, lịch trên máy Mac, app họp dùng micro),
    nên ẩn các mục đó thay vì hiện nút không dùng được. Bản web giữ phần mô phỏng của prototype. */
export function macOnlyHidden() { return isDesktop() && desktopOs() !== 'darwin'; }
/** Linux: Chromium không thu được âm thanh của máy (getDisplayMedia loopback chỉ có trên macOS và Windows) */
export function noSystemAudio() { return isDesktop() && desktopOs() === 'linux'; }
/** Nguồn thu mặc định (#284): bản desktop thu cả âm thanh của máy, để có giọng người khác khi đeo tai nghe.
    Bản web (phải chọn tab mỗi lần) và Linux (chưa thu được) giữ chỉ micro. */
export function defaultSource(): 'mic' | 'mic-tab' { return isDesktop() && !noSystemAudio() ? 'mic-tab' : 'mic'; }
/** Địa chỉ whisper-server do tiến trình chính chạy, rỗng nếu bản desktop không đóng gói whisper.cpp hoặc là bản web */
export function bundledWhisper() { return ((bridge() as DesktopBridge | undefined)?.whisper?.endpoint || '').replace(/\/+$/, ''); }
/** whisper-server đóng gói chạy theo nhu cầu (#88): chạy sẵn và chờ nạp model xong. null nếu không có server đóng gói. */
export function startBundledWhisper(): Promise<boolean> | null { const b = bridge() as DesktopBridge | undefined; return b?.whisper?.endpoint && b.whisperStart ? b.whisperStart().catch(() => false) : null; }
/** whisper-server thứ hai chạy model nhỏ đã tải, cho lời thoại trực tiếp khi model đang chọn không theo kịp (#330): địa chỉ, '' khi không có */
export function startLiveModel(): Promise<string> { return (bridge() as DesktopBridge | undefined)?.whisperLive?.().catch(() => '') ?? Promise.resolve(''); }

const trimUrl = (u: string) => (u || '').trim().replace(/\/+$/, '');
/** Dạng địa chỉ của whisper-server đóng gói: đường dẫn bí mật đổi mỗi lần mở app (electron/whisper.ts newRequestPath) */
const BUNDLED_SHAPE = /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/;
/** Người dùng chưa tự đổi địa chỉ whisper.cpp: để trống, địa chỉ mặc định của bản web (cả địa chỉ cũ), chính địa chỉ đóng gói,
    hoặc địa chỉ đóng gói của lần mở app trước (lỡ lưu vào cấu hình thì lần sau gọi tới đó chỉ nhận 404) */
export function isDefaultWhisper(endpoint: string, bundled: string) {
  const e = trimUrl(endpoint);
  return !e || e === WEB_WHISPER_ENDPOINT || e === LEGACY_WHISPER_ENDPOINT || (!!bundled && (e === trimUrl(bundled) || BUNDLED_SHAPE.test(e)));
}
/** Địa chỉ gọi whisper.cpp: địa chỉ người dùng tự đặt, nếu không thì server đóng gói, cuối cùng là mặc định của bản web */
export function whisperEndpoint(endpoint: string, bundled: string) {
  if (bundled && isDefaultWhisper(endpoint, bundled)) return trimUrl(bundled);
  return trimUrl(endpoint) || WEB_WHISPER_ENDPOINT;
}
/* Đường dẫn bí mật của whisper-server đóng gói (#77) là thứ chặn trang web khác gọi /inference: không hiện ra màn hình, hộp lỗi,
   trạng thái đã lưu hay file sao lưu (#178). Mọi chữ hiện cho người dùng có địa chỉ whisper đều đi qua hai hàm dưới. */
const SECRET_SEGMENT = /\/[0-9a-f]{32}(?![0-9A-Za-z_-])/g;
/** Bỏ mọi đoạn đường dẫn dạng /<32 ký tự hex> trong một chuỗi (địa chỉ, câu lỗi) */
export function hideWhisperSecret(text: string) { return String(text ?? '').replace(SECRET_SEGMENT, ''); }
/** Địa chỉ whisper để hiện: đã bỏ đường dẫn bí mật, bỏ / ở cuối */
export function shownWhisperURL(url: string) { return trimUrl(hideWhisperSecret(url)); }
/** Server chạy trên chính máy này (127.0.0.1, localhost, ::1): âm thanh không rời máy */
export function whisperOnDevice(url: string) {
  try { const h = new URL(url).hostname; return h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1'; } catch { return false; }
}
/** Bỏ địa chỉ đóng gói đã lỡ lưu (trạng thái Kết nối, ô địa chỉ) khi nạp dữ liệu (#178). Trả true khi có thay đổi. */
export function scrubWhisperSecret(ai: AiSettings) {
  let changed = false;
  const prof = ai.profiles && ai.profiles['local-stt'];
  if (prof && typeof prof.endpoint === 'string' && BUNDLED_SHAPE.test(trimUrl(prof.endpoint))) { prof.endpoint = ''; changed = true; }
  if (typeof ai.stt?.endpoint === 'string' && BUNDLED_SHAPE.test(trimUrl(ai.stt.endpoint))) { ai.stt.endpoint = ''; changed = true; }
  for (const st of Object.values(ai.pstatus || {}) as { error?: unknown }[]) {
    if (st && typeof st.error === 'string') { const e = hideWhisperSecret(st.error); if (e !== st.error) { st.error = e; changed = true; } }
  }
  const s = ai.status?.stt as { error?: unknown } | undefined;
  if (s && typeof s.error === 'string') { const e = hideWhisperSecret(s.error); if (e !== s.error) { s.error = e; changed = true; } }
  return changed;
}
/** Desktop: đổi Nhận dạng của trình duyệt sang whisper.cpp. Trả true khi có thay đổi. */
export function desktopStt(ai: AiSettings, desktop: boolean) {
  if (!desktop || ai.stt.provider !== 'browser') return false;
  const pr = ai.profiles['local-stt'] || {};
  ai.stt = { ...ai.stt, provider: 'local-stt', model: '', endpoint: pr.endpoint || '' };
  return true;
}
