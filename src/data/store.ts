import { migrate } from './migrate';
import { makeNotes, SAMPLE_FOLDERS, TEMPLATES } from './sample';
import type { AppState, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  name: 'Tuấn Anh', language: 'vi', mic: 'built-in', systemAudio: true, autoEnhance: true, autoV2: true, defaultTemplate: 'general',
  calendars: { google: true, outlook: false }, integrations: { slack: true, notion: false, email: true }, onboarded: false, theme: 'system', avatar: '',
};

/* ---------- STATE ---------- */
export const STORE_KEY = 'hat-ghi-chu-proto-v1';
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
  clearStoreIssue();
  let raw: string | null = null; let p: any = null;
  try { raw = localStorage.getItem(STORE_KEY); if (raw) p = JSON.parse(raw); } catch (e) { p = null; }
  if (!raw) return persist(migrate(fresh()));
  let s: AppState | null = null; let fallback = fresh;
  if (p && typeof p === 'object' && Array.isArray(p.notes)) {
    if (!Array.isArray(p.templates)) { p.templates = blank().templates; storeIssue.kind = 'templates'; }
    if (!p.settings || typeof p.settings !== 'object') p.settings = blank().settings;
    try { s = migrate(p); } catch (e) { s = null; fallback = blank; storeIssue.kind = ''; }
  }
  if (s) return persist(s);
  const key = `${STORE_KEY}-corrupt-${Date.now()}`;
  try { localStorage.setItem(key, raw); } catch (e) {
    // Bộ nhớ đầy: giữ nguyên khoá chính, chạy với dữ liệu tạm trong bộ nhớ
    storeIssue.kind = 'blocked'; return migrate(fallback());
  }
  storeIssue.kind = 'backup'; storeIssue.key = key;
  return persist(migrate(fallback()));
}
// Chưa dùng save() của data/save.ts: lúc này state chưa tạo xong.
function persist(s: AppState) { try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* bộ nhớ đầy */ } return s; }
/** Dữ liệu mẫu như prototype: ghi chú mẫu cùng bốn thư mục của chúng. */
export function fresh(): AppState { return { ...blank(), notes: makeNotes(), folders: SAMPLE_FOLDERS.map(f => ({ ...f })) }; }
/** Sau khi xoá toàn bộ dữ liệu: không ghi chú, không thư mục, mẫu có sẵn, cài đặt mặc định (onboarded false nên app hiện lại phần hướng dẫn người mới). */
export function blank(): AppState { return { notes: [], folders: [], templates: TEMPLATES.map(t => ({ ...t, sections: [...t.sections] })), settings: { ...DEFAULT_SETTINGS, calendars: { ...DEFAULT_SETTINGS.calendars }, integrations: { ...DEFAULT_SETTINGS.integrations } } }; }
