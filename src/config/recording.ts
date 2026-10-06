import { state } from '../core/state';
import { save } from '../data/save';
import type { RecordingSettings } from '../data/types';

/* ---------- Cấu hình ghi âm ---------- */
export const DEFAULT_CONSENT = 'Mình xin phép ghi âm cuộc họp này để ghi chú cho chính xác. File chỉ lưu trên máy mình. Ai không đồng ý cứ báo nhé.';
export function defaultRecCfg(): RecordingSettings { return { micId: 'default', source: 'mic', quality: 'standard', noise: true, echo: true, agc: true, precheck: true, countdown: true, silenceMin: 10, maxMin: 180, consentAsk: true, consentText: DEFAULT_CONSENT, keepDays: 0, diarize: true, vocab: '' }; }
export function recCfg() { const s = state.settings; if (!s.recording) { s.recording = defaultRecCfg(); save(); } else { const d = defaultRecCfg(); for (const k in d) if (!(k in s.recording)) s.recording[k] = d[k]; } return s.recording; }
