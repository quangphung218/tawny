import { state } from '../core/state';
import { save } from '../data/save';

/* ---------- Tự phát hiện cuộc họp: cấu hình ---------- */
export function detectCfg() { const s = state.settings; if (!s.detect) { s.detect = { calendar: true, lead: 15, apps: true, micSwitch: true, muted: [] }; save(); } return s.detect; }
