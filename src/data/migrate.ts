import { completeAI, defaultDetect, defaultRecCfg, dropUntestedDefaultModel, ensurePrivacy, isCloud } from '../config/defaults';
import { todayISO } from '../core/clock';
import { hasKey, keysInKeychain, setKey } from '../platform/secrets';
import type { AppState } from './types';

/* ---------- Phiên bản dữ liệu lưu ở localStorage ----------
   Mỗi migration nâng từ phiên bản `to - 1` lên `to`, chạy tuần tự. Dữ liệu không có schemaVersion là v0
   (prototype). Thêm phiên bản mới: tăng DATA_VERSION và thêm một mục vào cuối MIGRATIONS. */
export const DATA_VERSION = 3;

interface Migration { to: number; up(s: any): void }

/** Model các bản trước tự đặt sẵn (defaultAI, ensurePrivacy, nút tắt Chỉ trên máy), migration v3 bỏ đi */
export const LEGACY_DEFAULT_MODELS = ['qwen2.5:7b', 'llama3.1:8b'];

export const MIGRATIONS: Migration[] = [
  {
    // v0 → v1: gom các bước nâng cấp chắp vá của prototype lúc khởi động (theo đúng thứ tự cũ).
    to: 1,
    up(s) {
      const st = s.settings;
      if (!st.theme) st.theme = 'system';
      // recCfg: tạo nhóm ghi âm hoặc bổ sung trường mới, không ghi đè giá trị đã có
      if (!st.recording) st.recording = defaultRecCfg();
      else { const d = defaultRecCfg(); for (const k in d) if (!(k in st.recording)) st.recording[k] = d[k]; }
      // privCfg: tạo nhóm privacy, chuyển model đám mây về chạy trên máy
      ensurePrivacy(st);
      if (st.ai) completeAI(st.ai);
      // detectCfg: tạo nhóm tự phát hiện; danh sách đã Bỏ qua chỉ giữ trong ngày
      if (!st.detect) st.detect = defaultDetect();
      if (st.detect.dismissed && st.detect.dismissed.date !== todayISO()) st.detect.dismissed = { date: todayISO(), ids: [] };
      // autoV2: bật lại tự tóm tắt một lần cho dữ liệu cũ
      if (!st.autoV2) { st.autoEnhance = true; st.autoV2 = true; }
    },
  },
  {
    // v1 → v2: bản desktop chuyển API key ra khỏi localStorage, cất vào Keychain (platform/secrets.ts). Bản web giữ nguyên.
    to: 2,
    up(s) {
      const a = s.settings.ai;
      if (!a || !keysInKeychain()) return;
      if (!a.profiles) a.profiles = {};
      for (const id of Object.keys(a.profiles)) { const k = a.profiles[id] && a.profiles[id].key; if (k) setKey(a.profiles, id, k); else if (a.profiles[id]) delete a.profiles[id].key; }
      // stt.key, llm.key là bản sao key của nhà cung cấp đang dùng (nhà cung cấp chạy trên máy không cần key)
      for (const slot of ['stt', 'llm']) {
        const c = a[slot]; if (!c || !c.key) continue;
        if (isCloud(slot, c.provider) && !hasKey(a.profiles, c.provider)) setKey(a.profiles, c.provider, c.key);
        c.key = '';
      }
    },
  },
  {
    // v2 → v3: không còn model mặc định. Bỏ model app tự đặt mà chưa từng kết nối được, chuyển khỏi google-stt (đã bỏ).
    to: 3,
    up(s) {
      const a = s.settings.ai;
      if (a) dropUntestedDefaultModel(completeAI(a), LEGACY_DEFAULT_MODELS);
    },
  },
];

/** Nâng dữ liệu lên DATA_VERSION (sửa trực tiếp và trả lại chính object đó). Dữ liệu từ phiên bản mới hơn giữ nguyên. */
export function migrate(s: any): AppState {
  let v = typeof s.schemaVersion === 'number' ? s.schemaVersion : 0;
  for (const m of MIGRATIONS) {
    if (m.to <= v) continue;
    m.up(s); v = m.to;
  }
  s.schemaVersion = v;
  return s;
}
