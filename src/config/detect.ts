import { state } from '../core/state';
import { save } from '../data/save';
import { defaultDetect } from './defaults';

/* ---------- Tự phát hiện cuộc họp: cấu hình ---------- */
export function detectCfg() { const s = state.settings; if (!s.detect) { s.detect = defaultDetect(); save(); } return s.detect; }
