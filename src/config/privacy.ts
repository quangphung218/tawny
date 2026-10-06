import { state } from '../core/state';
import { save } from '../data/save';
import { ensurePrivacy } from './defaults';

/* ---------- Chỉ trên máy: luồng dữ liệu và đồng ý ---------- */
export { isCloud } from './defaults';
export function privCfg() {
  const s = state.settings;
  if (ensurePrivacy(s)) save();
  return s.privacy;
}
