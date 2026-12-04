import { state } from '../core/state';
import { save } from '../data/save';
import type { PrivacySettings } from '../data/types';
import { addPrivacy } from './defaults';

/* ---------- Chỉ trên máy: luồng dữ liệu và đồng ý ---------- */
export { isCloud } from './defaults';
export function privCfg(): PrivacySettings {
  const s = state.settings;
  if (s.privacy) return s.privacy;
  const p = addPrivacy(s); save();
  return p;
}
