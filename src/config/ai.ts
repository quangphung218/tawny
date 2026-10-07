import { state } from '../core/state';
import { save } from '../data/save';
import { completeAI, defaultAI } from './defaults';
import { desktopStt, isDesktop } from './platform';

/* =====================================================================
   MODEL AI — cấu hình (kết quả AI vẫn là dữ liệu mẫu)
   ===================================================================== */
export { DEFAULT_PROMPT, defaultAI, LLM_PROVIDERS, STT_PROVIDERS } from './defaults';
export function aiCfg() {
  const s = state.settings;
  if (!s.ai) { s.ai = defaultAI(); save(); }
  const a = completeAI(s.ai);
  // Desktop: lời thoại mặc định bằng whisper.cpp đóng gói, không có Nhận dạng của trình duyệt
  if (desktopStt(a, isDesktop())) save();
  return a;
}
