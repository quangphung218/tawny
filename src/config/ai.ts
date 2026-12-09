import { state } from '../core/state';
import type { AiSettings } from '../data/types';
import { save } from '../data/save';
import { completeAI, defaultAI, dropHiddenStt } from './defaults';
import { desktopStt, isDesktop, scrubWhisperSecret } from './platform';

/* =====================================================================
   MODEL AI — cấu hình
   ===================================================================== */
export { DEFAULT_PROMPT, defaultAI, LLM_PROVIDERS, STT_PROVIDERS } from './defaults';
export function aiCfg() {
  const s = state.settings;
  if (!s.ai) { s.ai = defaultAI(); save(); }
  const a = completeAI(s.ai);
  // Lời thoại qua OpenAI, Deepgram đã ẩn: cấu hình cũ chuyển sang whisper.cpp
  if (dropHiddenStt(a)) save();
  // Desktop: lời thoại mặc định bằng whisper.cpp đóng gói, không có Nhận dạng của trình duyệt
  if (desktopStt(a, isDesktop())) save();
  // Địa chỉ có đường dẫn bí mật của whisper-server đóng gói lỡ lưu từ bản trước (#178): không giữ trong dữ liệu và file sao lưu
  if (scrubWhisperSecret(a)) save();
  return a;
}
/** Cấu hình AI để vẽ màn, không ghi kho: chưa có thì dùng mặc định; các bước chuyển đổi của aiCfg chạy trên bản sao.
    Màn chào (#190) vẽ lúc khởi động. Nếu nó gọi aiCfg thì lần chuyển đổi đầu ghi cả kho ngay lúc vẽ (hàm vẽ màn không ghi state). */
export function peekAI(): AiSettings {
  const a = completeAI(JSON.parse(JSON.stringify(state.settings.ai || defaultAI())) as AiSettings);
  dropHiddenStt(a); desktopStt(a, isDesktop());
  return a;
}
