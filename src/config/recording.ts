import { state } from '../core/state';
import { save } from '../data/save';
import { defaultRecCfg } from './defaults';

/* ---------- Cấu hình ghi âm ---------- */
export { consentShown, DEFAULT_CONSENT, defaultRecCfg, isDefaultConsent } from './defaults';
export function recCfg() { const s = state.settings; if (!s.recording) { s.recording = defaultRecCfg(); save(); } else { const d = defaultRecCfg(); for (const k in d) if (!(k in s.recording)) s.recording[k] = d[k]; } return s.recording; }
