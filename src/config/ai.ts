import { state } from '../core/state';
import { save } from '../data/save';
import { completeAI, defaultAI } from './defaults';

/* =====================================================================
   MODEL AI — cấu hình (kết quả AI vẫn là dữ liệu mẫu)
   ===================================================================== */
export { DEFAULT_PROMPT, defaultAI, LLM_PROVIDERS, STT_PROVIDERS } from './defaults';
export function aiCfg() {
  const s = state.settings;
  if (!s.ai) { s.ai = defaultAI(); save(); }
  return completeAI(s.ai);
}
