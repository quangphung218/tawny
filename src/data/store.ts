import { makeNotes, TEMPLATES } from './sample';
import type { AppState, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  name: 'Tuấn Anh', language: 'vi', mic: 'built-in', systemAudio: true, autoEnhance: true, autoV2: true, defaultTemplate: 'general',
  calendars: { google: true, outlook: false }, integrations: { slack: true, notion: false, email: true }, onboarded: false, theme: 'system',
};

/* ---------- STATE ---------- */
export const STORE_KEY = 'hat-ghi-chu-proto-v1';
export function load(): AppState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) { const s = JSON.parse(raw); if (s && s.notes && s.templates) return s; }
  } catch (e) { /* bỏ qua dữ liệu hỏng */ }
  return fresh();
}
export function fresh(): AppState { return { notes: makeNotes(), templates: TEMPLATES.map(t => ({ ...t, sections: [...t.sections] })), settings: { ...DEFAULT_SETTINGS, calendars: { ...DEFAULT_SETTINGS.calendars }, integrations: { ...DEFAULT_SETTINGS.integrations } } }; }
