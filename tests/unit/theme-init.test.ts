import './helpers/env';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CSP } from '../../electron/csp';

/* #171: đoạn đặt theme trước khi vẽ phải chạy được dưới CSP của bản desktop (script chỉ từ 'self').
   Inline <script> bị CSP chặn: theme chỉ được đặt khi module chính chạy, cửa sổ tối hiện khung chính sáng rồi mới chuyển tối. */

const html = readFileSync('index.html', 'utf8');
const doc = new DOMParser().parseFromString(html, 'text/html');
const directives = Object.fromEntries(CSP.split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
const scriptSrc = directives['script-src'] || directives['default-src'];

describe('index.html và CSP', () => {
  it('không có <script> inline (mọi script đều có src)', () => {
    const inline = [...doc.querySelectorAll('script')].filter(s => !s.getAttribute('src'));
    expect(inline.map(s => s.textContent!.slice(0, 60))).toEqual([]);
    // Thuộc tính on…= cũng là script inline
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });
  it('theme-init.js là script thường (không module, không async/defer) trong <head>, trước module chính: chạy trước khi vẽ', () => {
    const s = doc.head.querySelector('script[src="/theme-init.js"]')!;
    expect(s).not.toBeNull();
    expect(s.getAttribute('type')).toBeNull();
    expect(s.hasAttribute('async') || s.hasAttribute('defer')).toBe(false);
    const all = [...doc.querySelectorAll('script[src]')].map(x => x.getAttribute('src'));
    expect(all.indexOf('/theme-init.js')).toBeLessThan(all.indexOf('/src/main.ts'));
  });
  it('CSP: script chỉ từ self, không có unsafe-inline, unsafe-eval hay hash', () => {
    expect(scriptSrc).toEqual(["'self'"]);
    expect(CSP).not.toMatch(/script-src[^;]*('unsafe-inline'|'unsafe-eval'|'sha256-|'nonce-)/);
    expect(directives['default-src']).toEqual(["'self'"]);
  });
});

describe('public/theme-init.js', () => {
  const src = readFileSync('public/theme-init.js', 'utf8');
  const run = (stored: unknown, dark = false) => {
    if (stored === undefined) localStorage.removeItem('tawny-v1'); else localStorage.setItem('tawny-v1', typeof stored === 'string' ? stored : JSON.stringify(stored));
    (window as any).matchMedia = (q: string) => ({ matches: dark && q.includes('dark') });
    document.documentElement.removeAttribute('data-theme'); document.documentElement.lang = 'en';
    new Function(src)();
    return { theme: document.documentElement.dataset.theme, lang: document.documentElement.lang };
  };
  // Không unstubAllGlobals: localStorage giả của helpers/env cũng là stub
  const mm = window.matchMedia;
  afterEach(() => { (window as any).matchMedia = mm; localStorage.clear(); });

  it('theme đã lưu: dark, light', () => {
    expect(run({ settings: { theme: 'dark' } })).toEqual({ theme: 'dark', lang: 'en' });
    expect(run({ settings: { theme: 'light' } }, true)).toEqual({ theme: 'light', lang: 'en' });
  });
  it('system hay chưa lưu: theo hệ điều hành', () => {
    expect(run({ settings: { theme: 'system' } }, true).theme).toBe('dark');
    expect(run(undefined, false).theme).toBe('light');
  });
  it('giao diện tiếng Việt: lang=vi', () => {
    expect(run({ settings: { uiLang: 'vi', theme: 'dark' } })).toEqual({ theme: 'dark', lang: 'vi' });
  });
  it('chưa có dữ liệu trên máy tiếng Việt: lang=vi; đã có dữ liệu thì theo dữ liệu (#318)', () => {
    const nav = vi.spyOn(navigator, 'language', 'get').mockReturnValue('vi-VN');
    expect(run(undefined).lang).toBe('vi');
    expect(run({ settings: { uiLang: 'en' } }).lang).toBe('en');
    expect(run({ settings: {} }).lang).toBe('en');
    nav.mockReturnValue('en-US'); expect(run(undefined).lang).toBe('en');
    nav.mockRestore();
  });
  it('dữ liệu hỏng: light, không ném lỗi', () => {
    expect(run('{không phải JSON').theme).toBe('light');
  });
});
