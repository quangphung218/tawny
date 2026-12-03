import { save } from '../data/save';
import { render } from '../router';
import { renderSidebar } from '../shell';
import { state } from './state';
import { toast } from './toast';
import { t } from '../i18n';

/* ---------- THEME (sáng / tối / theo hệ thống) ---------- */
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
export function resolvedTheme() { const t = state.settings.theme || 'system'; return t === 'system' ? (darkMQ.matches ? 'dark' : 'light') : t; }
export function applyTheme() { document.documentElement.dataset.theme = resolvedTheme(); }
export function toggleTheme() { state.settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark'; save(); applyTheme(); render(); toast(resolvedTheme() === 'dark' ? t('core.theme.nowDark') : t('core.theme.nowLight'), 'info', 1800); }
/** Gọi một lần lúc khởi động (main.ts), đúng vị trí của prototype. */
export function initTheme() {
  if (darkMQ.addEventListener) darkMQ.addEventListener('change', () => { if (state.settings.theme === 'system') { applyTheme(); if (state.settings.onboarded) renderSidebar(); } });
  applyTheme();
}
