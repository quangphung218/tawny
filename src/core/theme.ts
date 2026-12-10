import { save } from '../data/save';
import { render } from '../router';
import { renderSidebar } from '../shell';
import { state } from './state';
import { toast } from './toast';
import { t } from '../i18n';
import { notePaper } from '../config/defaults';

/* ---------- THEME (sáng / tối / theo hệ thống) ---------- */
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
export function resolvedTheme() { const t = state.settings.theme || 'system'; return t === 'system' ? (darkMQ.matches ? 'dark' : 'light') : t; }
export function applyTheme() { document.documentElement.dataset.theme = resolvedTheme(); applyPaper(); }
/** Giấy ghi chú (#211): CSS (styles/note-paper.css) bắt theo data-paper trên <html>, nên đổi giấy không cần vẽ lại màn */
export function applyPaper() { document.documentElement.dataset.paper = notePaper(state.settings.notePaper); }
export function toggleTheme() { state.settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark'; save(); applyTheme(); render(); toast(resolvedTheme() === 'dark' ? t('core.theme.nowDark') : t('core.theme.nowLight'), 'info', 1800); }
/** Gọi một lần lúc khởi động (main.ts), đúng vị trí của prototype. */
export function initTheme() {
  if (darkMQ.addEventListener) darkMQ.addEventListener('change', () => { if (state.settings.theme === 'system') { applyTheme(); if (state.settings.onboarded) renderSidebar(); } });
  applyTheme();
}
