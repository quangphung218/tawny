import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { privCfg } from '../../src/config/privacy';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { initUpdates } from '../../src/desktop/updates';
import { aiPage, docTitle, render, route, settingsHome } from '../../src/router';

/* #189: ba màn cũ chuyển hướng, trang con Model AI › nhà cung cấp ở #/settings/ai, và chỗ vẽ lại theo trạng thái nền
   chỉ vẽ ở trang Cài đặt chính (không đè ô đang gõ trên form nhà cung cấp). */
const go = (h: string) => { history.replaceState(null, '', h); render(); };

beforeEach(() => {
  Element.prototype.scrollIntoView = function () {}; // jsdom chưa có; router cuộn tới mục theo neo
  replaceState(fresh()); mountApp(); state.settings.onboarded = true;
  ui.notesFilter = 'all'; ui.notesFolder = 'all'; ui.notesTag = ''; ui.searchQuery = '';
});
afterEach(() => { delete (window as any).tawny; ui.aiDraft = undefined; });

describe('địa chỉ cũ chuyển sang chỗ mới, thay tại chỗ (không thêm mục lịch sử)', () => {
  it('#/ai → Cài đặt › Model AI', () => {
    const len = history.length;
    go('#/ai');
    expect(location.hash).toBe('#/settings#ai');
    expect(history.length).toBe(len);
    expect(document.querySelector('#s-ai')).not.toBeNull();
  });
  it('#/templates → Cài đặt › Mẫu ghi chú', () => {
    go('#/templates');
    expect(location.hash).toBe('#/settings#templates');
    expect(document.querySelectorAll('#s-templates [data-tpl-card]').length).toBe(state.templates.length);
  });
  it('#/recordings → Ghi chú lọc Có ghi âm, bỏ thư mục, nhãn, từ khoá đang lọc', () => {
    ui.notesFolder = state.folders[0].id; ui.notesTag = 'sales'; ui.searchQuery = 'abc'; ui.notesFilter = 'raw';
    go('#/recordings');
    expect(location.hash).toBe('#/notes');
    expect(ui).toMatchObject({ notesFilter: 'audio', notesFolder: 'all', notesTag: '', searchQuery: '' });
    expect(document.querySelector('[data-action="notes-filter"][data-value="audio"]')!.getAttribute('aria-pressed')).toBe('true');
  });
  it('neo cũ của Cài đặt trỏ vào mục đã gộp', () => {
    for (const [from, to] of [['account', 'general'], ['appearance', 'general'], ['transcript', 'ai'], ['notes', 'templates'], ['calendar', 'detect']]) {
      go('#/settings#' + from);
      expect(location.hash, from).toBe('#/settings#' + to);
    }
    go('#/settings#privacy');
    expect(location.hash).toBe('#/settings#privacy');
  });
});

describe('trang con #/settings/ai', () => {
  it('vẽ form nhà cung cấp, tiêu đề cửa sổ là Model AI, thanh bên đánh dấu Cài đặt', () => {
    go('#/settings/ai');
    expect(route()).toEqual({ name: 'settings', arg: 'ai' });
    expect(aiPage()).toBe(true); expect(settingsHome()).toBe(false);
    expect(document.querySelector('[data-form="ai"][data-slot="llm"]')).not.toBeNull();
    expect(docTitle(route())).toBe('AI models · Tawny');
    expect(document.querySelector('#sidebar .side-settings')!.getAttribute('aria-current')).toBe('page');
  });
  it('Cài đặt › Model AI: mỗi dòng model một trạng thái', () => {
    go('#/settings');
    expect(settingsHome()).toBe(true);
    for (const slot of ['stt', 'llm']) expect(document.querySelectorAll(`[data-ai-row="${slot}"] .badge`).length, slot).toBe(1);
    expect(document.querySelector('#s-ai a#ai-change')!.getAttribute('href')).toBe('#/settings/ai');
  });
  it('updater báo trạng thái khi đang ở form nhà cung cấp: không vẽ lại, key đang gõ còn nguyên', async () => {
    let onState: (s: any) => void = () => {};
    const st = { auto: true, mode: 'install', status: 'idle', current: '0.1.0' };
    (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper: null,
      updates: { state: vi.fn(async () => st), setAuto: vi.fn(), check: vi.fn(), restart: vi.fn(), download: vi.fn(), onState: (cb: any) => { onState = cb; } } };
    privCfg().localOnly = false; ui.aiDraft = { llm: 'openai' };
    go('#/settings/ai');
    initUpdates(); await Promise.resolve();
    const key = document.querySelector('#ai-llm-key') as HTMLInputElement;
    key.value = 'sk-đang-gõ';
    (document.querySelector('#ai-llm-endpoint, #ai-llm-temp') as HTMLElement | null)?.focus();
    expect(document.activeElement).not.toBe(key);
    onState({ ...st, status: 'downloading', percent: 40 });
    expect((document.querySelector('#ai-llm-key') as HTMLInputElement).value).toBe('sk-đang-gõ');
    // Trang Cài đặt chính thì vẽ lại theo trạng thái mới
    go('#/settings');
    onState({ ...st, status: 'ready', version: '0.2.0' });
    expect(document.querySelector('#s-updates')!.textContent).toContain('0.2.0');
  });
});
