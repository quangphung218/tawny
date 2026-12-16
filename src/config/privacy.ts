import { state } from '../core/state';
import { save } from '../data/save';
import type { PrivacySettings } from '../data/types';
import { addPrivacy } from './defaults';

/* ---------- Quyền riêng tư: nhận dạng giọng nói trên mạng, lưu trữ lâu dài ---------- */
export { isCloud } from './defaults';
export function privCfg(): PrivacySettings {
  const s = state.settings;
  if (s.privacy) return s.privacy;
  const p = addPrivacy(s); save();
  return p;
}
