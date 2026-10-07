import type { AiSettings } from '../data/types';
import { bridge, type CuNotBridge } from '../platform/bridge';

/* =====================================================================
   Bản desktop: whisper.cpp đóng gói sẵn (electron/whisper.ts) là cách tạo lời thoại mặc định.
   Web Speech không chạy trong Electron nên không có lựa chọn Nhận dạng của trình duyệt.
   ===================================================================== */
/** Địa chỉ mặc định của whisper.cpp trên bản web (STT_PROVIDERS, lệnh WHISPER_CMD) */
export const WEB_WHISPER_ENDPOINT = 'http://localhost:8080';

type DesktopBridge = CuNotBridge & { whisper?: { endpoint: string } | null };
export function isDesktop() { return !!bridge(); }
/** Địa chỉ whisper-server do tiến trình chính chạy, rỗng nếu bản desktop không đóng gói whisper.cpp hoặc là bản web */
export function bundledWhisper() { return ((bridge() as DesktopBridge | undefined)?.whisper?.endpoint || '').replace(/\/+$/, ''); }

const trimUrl = (u: string) => (u || '').trim().replace(/\/+$/, '');
/** Người dùng chưa tự đổi địa chỉ whisper.cpp: để trống, địa chỉ mặc định của bản web, hoặc chính địa chỉ đóng gói */
export function isDefaultWhisper(endpoint: string, bundled: string) {
  const e = trimUrl(endpoint);
  return !e || e === WEB_WHISPER_ENDPOINT || (!!bundled && e === trimUrl(bundled));
}
/** Địa chỉ gọi whisper.cpp: địa chỉ người dùng tự đặt, nếu không thì server đóng gói, cuối cùng là mặc định của bản web */
export function whisperEndpoint(endpoint: string, bundled: string) {
  if (bundled && isDefaultWhisper(endpoint, bundled)) return trimUrl(bundled);
  return trimUrl(endpoint) || WEB_WHISPER_ENDPOINT;
}
/** Desktop: đổi Nhận dạng của trình duyệt sang whisper.cpp. Trả true khi có thay đổi. */
export function desktopStt(ai: AiSettings, desktop: boolean) {
  if (!desktop || ai.stt.provider !== 'browser') return false;
  const pr = ai.profiles['local-stt'] || {};
  ai.stt = { ...ai.stt, provider: 'local-stt', model: '', endpoint: pr.endpoint || '' };
  return true;
}
