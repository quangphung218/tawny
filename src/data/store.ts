import { migrate } from './migrate';
import { makeNotes, SAMPLE_FOLDERS, TEMPLATES } from './sample';
import type { AppState, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  name: 'Tuấn Anh', language: 'vi', mic: 'built-in', systemAudio: true, autoEnhance: true, autoV2: true, defaultTemplate: 'general',
  calendars: { google: true, outlook: false }, integrations: { slack: true, notion: false, email: true }, onboarded: false, theme: 'system',
};

/* ---------- STATE ---------- */
export const STORE_KEY = 'hat-ghi-chu-proto-v1';
/** Đọc dữ liệu đã lưu (hỏng hoặc thiếu notes/templates thì dùng dữ liệu mẫu như prototype), nâng lên DATA_VERSION rồi lưu lại. */
export function load(): AppState {
  let s: AppState | null = null;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) { const p = JSON.parse(raw); if (p && p.notes && p.templates) s = p; }
  } catch (e) { /* bỏ qua dữ liệu hỏng */ }
  s = migrate(s || fresh());
  // Chưa dùng save() của data/save.ts: lúc này state chưa tạo xong.
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* bộ nhớ đầy */ }
  return s;
}
/** Dữ liệu mẫu như prototype: ghi chú mẫu cùng bốn thư mục của chúng. */
export function fresh(): AppState { return { ...blank(), notes: makeNotes(), folders: SAMPLE_FOLDERS.map(f => ({ ...f })) }; }
/** Sau khi xoá toàn bộ dữ liệu: không ghi chú, không thư mục, mẫu có sẵn, cài đặt mặc định (onboarded false nên app hiện lại phần hướng dẫn người mới). */
export function blank(): AppState { return { notes: [], folders: [], templates: TEMPLATES.map(t => ({ ...t, sections: [...t.sections] })), settings: { ...DEFAULT_SETTINGS, calendars: { ...DEFAULT_SETTINGS.calendars }, integrations: { ...DEFAULT_SETTINGS.integrations } } }; }
