import { getLocale, setLocale } from '../i18n';
import { bridge } from '../platform/bridge';
import { migrate } from './migrate';
import { builtinTemplates, makeNotes, sampleSet, usePeople } from './sample';
import type { AppState, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  // Dữ liệu prototype (tên người dùng mẫu tiếng Việt); blank() đặt tên và ngôn ngữ theo ngôn ngữ giao diện lúc tạo
  name: sampleSet('vi').people.me.name, language: 'vi', mic: 'built-in', systemAudio: true, autoEnhance: true, autoV2: true, defaultTemplate: 'general',
  calendars: { google: true, outlook: false }, integrations: { slack: true, notion: false, email: true }, onboarded: false, theme: 'system',
};

/* ---------- STATE ---------- */
export const STORE_KEY = 'tawny-v1';
/** Nháp của ô tiêu đề, ô ghi chú tay chưa vào lần lưu gộp (data/save.ts saveSoon): { edits: [{ id, field, value }] }.
    Ghi mỗi phím, chỉ chứa ô đang sửa nên nhỏ. Renderer crash trước lần lưu gộp thì load() áp nháp vào ghi chú (#71).
    Tên không bắt đầu bằng STORE_KEY để không lẫn với bản sao lưu `<STORE_KEY>-corrupt-*`. */
export const DRAFT_KEY = 'tawny-draft-v1';
const DRAFT_FIELDS = ['title', 'raw'] as const;
/** Sự cố lúc đọc dữ liệu, để báo người dùng một lần lúc mở app (data/save.ts announceStoreIssue):
    backup: dữ liệu hỏng đã chép sang `key`; templates: đã thêm lại mẫu bị thiếu;
    blocked: dữ liệu hỏng mà không chép được (bộ nhớ đầy) nên khoá chính giữ nguyên, save() không ghi cho tới khi xử lý. */
export const storeIssue: { kind: '' | 'backup' | 'templates' | 'blocked'; key: string } = { kind: '', key: '' };
/** Người dùng đã xử lý (Đặt lại, Xoá toàn bộ dữ liệu): bỏ chặn save() */
export function clearStoreIssue() { storeIssue.kind = ''; storeIssue.key = ''; }
/** Đọc dữ liệu đã lưu, nâng lên DATA_VERSION rồi lưu lại (kế hoạch P28 D1/D2).
    Thiếu templates thì thêm lại mẫu có sẵn, thiếu settings thì dùng mặc định. JSON hỏng hay thiếu notes thì dùng dữ liệu mẫu
    như prototype; migrate lỗi thì mở dữ liệu trắng. Hai trường hợp này chép chuỗi cũ sang `<STORE_KEY>-corrupt-<thời điểm>`
    trước khi ghi đè; không chép được thì không ghi đè. */
export function load(): AppState {
  const s = loadState();
  // Ngôn ngữ giao diện theo dữ liệu đã lưu; dữ liệu cũ chưa có uiLang thì English (cài mới: dữ liệu mẫu đã dựng bằng English)
  setLocale(s.settings.uiLang);
  useStoredPeople(s);
  return s;
}
/** Tên người trong dữ liệu mẫu theo bộ đang nằm trong kho (dữ liệu cũ không có sampleLang: bộ tiếng Việt).
    Gọi mỗi khi state đổi cả kho: mở app (load), đặt lại, khôi phục bản sao lưu (core/state replaceState). */
export function useStoredPeople(s: AppState) { usePeople(s.settings?.sampleLang === 'en' ? 'en' : 'vi'); }
/* #136 (src/data/compact.ts, electron/storage-compact.ts): lần viết lại Local Storage trước bị ngắt (app tắt sau khi xoá localStorage,
   trước khi ghi lại xong) thì preload có bản chụp từ file rescue. Khoá đang có trong kho là bản mới hơn (ghi sau lúc xoá), giữ nguyên;
   khoá thiếu thì ghi lại từ bản chụp. Còn khoá chính nghĩa là state đã lưu sau lúc chụp: không ghi lại nháp (DRAFT_KEY, đã cũ hơn
   khoá chính). Mất khoá chính thì ghi khoá chính của bản chụp, sau cùng. File rescue chỉ bị xoá sau khi app viết lại xong một lần
   nữa (hadRescue, src/main.ts). Không suy "còn khoá chính" là "đã ghi lại xong": save() (rời cửa sổ, lưu gộp) có thể chạy giữa lúc
   xoá và lúc ghi lại. */
let rescueSeen = false;
/** Lần mở này có bản chụp còn lại từ lần viết lại bị ngắt */
export function hadRescue() { return rescueSeen; }
function applyRescue() {
  const r = bridge()?.storageRescue;
  if (!r || typeof r !== 'object') return;
  rescueSeen = true;
  const hasStore = localStorage.getItem(STORE_KEY) !== null;
  for (const k of Object.keys(r)) {
    if (k === STORE_KEY || (hasStore && k === DRAFT_KEY) || typeof r[k] !== 'string' || localStorage.getItem(k) !== null) continue;
    try { localStorage.setItem(k, r[k]); } catch (e) { /* bộ nhớ đầy: khoá phụ mất, khoá chính thử dưới đây */ }
  }
  if (!hasStore && typeof r[STORE_KEY] === 'string') { try { localStorage.setItem(STORE_KEY, r[STORE_KEY]); } catch (e) { /* file rescue còn nguyên cho lần mở sau */ } }
}
function loadState(): AppState {
  clearStoreIssue();
  try { applyRescue(); } catch (e) { /* đọc localStorage lỗi: đi tiếp như thường, file rescue còn nguyên */ }
  let raw: string | null = null; let p: any = null;
  try { raw = localStorage.getItem(STORE_KEY); if (raw) p = JSON.parse(raw); } catch (e) { p = null; }
  if (!raw) return persist(migrate(fresh()));
  let s: AppState | null = null; let fallback = fresh;
  if (p && typeof p === 'object' && Array.isArray(p.notes)) {
    if (!Array.isArray(p.templates)) { p.templates = blank().templates; storeIssue.kind = 'templates'; }
    if (!p.settings || typeof p.settings !== 'object') p.settings = blank().settings;
    try { s = migrate(p); } catch (e) { s = null; fallback = blank; storeIssue.kind = ''; }
  }
  if (s) return persist(applyDraft(s));
  const key = `${STORE_KEY}-corrupt-${Date.now()}`;
  try { localStorage.setItem(key, raw); } catch (e) {
    // Bộ nhớ đầy: giữ nguyên khoá chính, chạy với dữ liệu tạm trong bộ nhớ
    storeIssue.kind = 'blocked'; return migrate(fallback());
  }
  storeIssue.kind = 'backup'; storeIssue.key = key;
  return persist(migrate(fallback()));
}
/** Áp nháp còn lại từ lần chạy trước (renderer crash trước lần lưu gộp) rồi bỏ nháp. Nháp của ghi chú không còn
    (đã xoá, dữ liệu đã đặt lại) hay sai dạng thì bỏ qua. Gọi trước persist() nên nháp vào khoá chính trước khi bị xoá. */
function applyDraft(s: AppState): AppState {
  let d: any = null;
  try { const raw = localStorage.getItem(DRAFT_KEY); if (raw) d = JSON.parse(raw); } catch (e) { d = null; }
  for (const e of (d && Array.isArray(d.edits) ? d.edits : [])) {
    const n = e && s.notes.find(x => x.id === e.id);
    if (n && DRAFT_FIELDS.includes(e.field) && typeof e.value === 'string') (n as any)[e.field] = e.value;
  }
  return s;
}
// Chưa dùng save() của data/save.ts: lúc này state chưa tạo xong. Ghi được khoá chính thì nháp đã nằm trong đó, bỏ nháp.
function persist(s: AppState) { try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); localStorage.removeItem(DRAFT_KEY); } catch (e) { /* bộ nhớ đầy: giữ nháp cho lần mở sau */ } return s; }
/** Dữ liệu mẫu như prototype, theo ngôn ngữ giao diện lúc tạo: ghi chú mẫu cùng bốn thư mục của chúng.
    settings.sampleLang ghi bộ dữ liệu mẫu đã dùng để tên người trong lời thoại mẫu khớp về sau (usePeople). */
export function fresh(): AppState {
  const b = blank(); const l = getLocale();
  usePeople(l);
  return { ...b, notes: makeNotes(l), folders: sampleSet(l).folders.map(f => ({ ...f })), settings: { ...b.settings, sampleLang: l } };
}
/** Sau khi xoá toàn bộ dữ liệu: không ghi chú, không thư mục, mẫu có sẵn, cài đặt mặc định (onboarded false nên app hiện lại phần hướng dẫn người mới).
    Mẫu ghi chú, tên mặc định, ngôn ngữ giao diện và ngôn ngữ cuộc họp mặc định theo ngôn ngữ giao diện lúc tạo. */
export function blank(): AppState {
  const l = getLocale();
  return { notes: [], folders: [], ask: {}, templates: builtinTemplates(l), settings: { ...DEFAULT_SETTINGS, name: sampleSet(l).people.me.name, language: l, uiLang: l, calendars: { ...DEFAULT_SETTINGS.calendars }, integrations: { ...DEFAULT_SETTINGS.integrations } } };
}
