import { mountApp } from './helpers/env';
import { privCfg } from '../../src/config/privacy';
import { replaceState, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { renderAI } from '../../src/screens/ai';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readStoredKey, unreadableIds } from '../../electron/secret-read';
import { initKeyNotice, KEY_NOTICE_MS, providerNames } from '../../src/desktop/key-notice';
import { testProvider } from '../../src/ai/providers';
import { LLM_PROVIDERS } from '../../src/config/defaults';
import { setLocale, t } from '../../src/i18n';
import { keyUnreadable, resetSecretsForTest, unreadableKeys } from '../../src/platform/secrets';

/* Đổi tên Cú Nốt → Tawny: trên macOS, Linux safeStorage đặt tên khoá theo tên app, nên key lưu trước khi đổi tên không giải mã
   được nữa. Anh chốt 04/12/2026: chấp nhận nhập lại key, nhưng app phải báo rõ, không hiện như chưa từng có key. */

const enc = (s: string) => Buffer.from(s).toString('base64');
/** decrypt giả: chỉ giải mã được chuỗi bắt đầu bằng "ok:", còn lại ném lỗi như safeStorage với khoá khác */
const decrypt = (b: Buffer) => { const s = b.toString(); if (!s.startsWith('ok:')) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.'); return s.slice(3); };

describe('electron/secret-read: đọc key đã lưu', () => {
  it('giải mã được: trả key, không đánh dấu', () => {
    expect(readStoredKey(enc('ok:sk-123'), true, decrypt)).toEqual({ key: 'sk-123', unreadable: false });
  });
  it('giải mã lỗi (khoá Keychain khác tên): key rỗng, đánh dấu unreadable', () => {
    expect(readStoredKey(enc('hootnote-cipher'), true, decrypt)).toEqual({ key: '', unreadable: true });
  });
  it('giải mã ra chuỗi rỗng: cũng là không đọc được', () => {
    expect(readStoredKey(enc('ok:'), true, decrypt)).toEqual({ key: '', unreadable: true });
  });
  it('chưa lưu key, hay máy không mã hoá được: không đánh dấu', () => {
    for (const entry of [undefined, '', null, 42]) expect(readStoredKey(entry, true, decrypt)).toEqual({ key: '', unreadable: false });
    const spy = vi.fn(decrypt);
    expect(readStoredKey(enc('hootnote-cipher'), false, spy)).toEqual({ key: '', unreadable: false });
    expect(spy).not.toHaveBeenCalled();
  });
  it('unreadableIds: chỉ các mục không giải mã được', () => {
    expect(unreadableIds({ anthropic: enc('old'), openai: enc('ok:sk'), gemini: enc('old2') }, true, decrypt)).toEqual(['anthropic', 'gemini']);
    expect(unreadableIds({ anthropic: enc('old') }, false, decrypt)).toEqual([]);
  });
});

describe('electron/main.ts nối secret-read vào IPC cu-not:secret', () => {
  const main = readFileSync(path.resolve(import.meta.dirname, '../../electron/main.ts'), 'utf8');
  it("op 'has' trả thêm unreadable: true chỉ khi key hỏng (giữ nguyên { has, hint } như cũ); op 'unreadable' trả danh sách id", () => {
    expect(main).toMatch(/op === 'has'\) \{ const k = keyState\(id\); e\.returnValue = \{ has: !!k\.key, hint: keyHint\(k\.key\), \.\.\.\(k\.unreadable \? \{ unreadable: true \} : \{\}\) \}/);
    expect(main).toMatch(/op === 'unreadable'\) \{ e\.returnValue = unreadableIds\(readSecrets\(\), ok, decryptKey\)/);
    // storedKey (dùng khi gọi API) đi qua cùng hàm đọc
    expect(main).toMatch(/function storedKey\(id: string\) \{ return keyState\(id\)\.key; \}/);
  });
});

/** window.cuNot.secrets giả: unreadable là các id có mục cũ không giải mã được, has trả như electron/main.ts */
function bridgeWith(unreadable: string[], saved: Record<string, string> = {}) {
  const secrets = {
    available: () => true,
    has: (id: string) => ({ has: !!saved[id], hint: saved[id] ? '••••' + saved[id].slice(-4) : '', unreadable: !saved[id] && unreadable.includes(id) }),
    unreadable: vi.fn(() => unreadable.filter(id => !saved[id])),
    set: vi.fn(() => true), delete: vi.fn(),
  };
  (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, secrets };
  resetSecretsForTest();
  return secrets;
}
const toasts = () => [...document.querySelectorAll('#toast-root .toast')] as HTMLElement[];

afterEach(() => { delete (window as any).cuNot; resetSecretsForTest(); setLocale('en'); vi.useRealTimers(); });

describe('renderer: báo nhập lại key', () => {
  it('lúc mở app: một thông báo lỗi nêu nhà cung cấp, có link tới AI models, hiện đủ lâu', () => {
    mountApp(); vi.useFakeTimers();
    bridgeWith(['anthropic', 'openai-stt', 'openai']);
    initKeyNotice();
    const [el] = toasts();
    expect(toasts()).toHaveLength(1);
    expect(el.className).toContain('toast-error');
    expect(el.textContent).toContain('Anthropic, OpenAI');
    expect(el.textContent).toContain('Enter them again in AI models');
    expect(el.querySelector('a')!.getAttribute('href')).toBe('#/ai');
    vi.advanceTimersByTime(KEY_NOTICE_MS - 500);
    expect(el.isConnected).toBe(true);
  });
  it('giao diện tiếng Việt: chữ lấy từ từ điển vi', () => {
    mountApp(); setLocale('vi');
    bridgeWith(['gemini']);
    initKeyNotice();
    expect(toasts()[0].textContent).toContain('Tawny không đọc được API key đã lưu trước khi cập nhật (Google)');
  });
  it('không có key hỏng, bản web, hay bản desktop cũ thiếu op unreadable: không báo', () => {
    mountApp();
    bridgeWith([]); initKeyNotice();
    delete (window as any).cuNot; resetSecretsForTest(); initKeyNotice();
    (window as any).cuNot = { platform: 'darwin', secrets: { available: () => true, has: () => ({ has: false, hint: '' }) } }; resetSecretsForTest();
    expect(unreadableKeys()).toEqual([]);
    initKeyNotice();
    expect(toasts()).toHaveLength(0);
  });
  it('đã nhập key mới thay vào: hết đánh dấu', () => {
    bridgeWith(['anthropic'], { anthropic: 'sk-new-1234' });
    expect(keyUnreadable('anthropic')).toBe(false);
    expect(unreadableKeys()).toEqual([]);
  });
  it('kiểm kết nối hay tóm tắt khi key hỏng: lỗi nói rõ key cũ không đọc được, không chỉ "cần API key"', async () => {
    bridgeWith(['anthropic']);
    const p = LLM_PROVIDERS.find(x => x.id === 'anthropic')!;
    const r = await testProvider('llm', p, { key: '', hasKey: false, endpoint: '' });
    expect(r).toMatchObject({ ok: false, kind: 'nokey', error: t('ai.cloud.keyUnreadable', { provider: 'Anthropic' }) });
    bridgeWith([]);
    expect((await testProvider('llm', p, { key: '', hasKey: false, endpoint: '' })).error).toBe(t('ai.cloud.nokey', { provider: 'Anthropic' }));
  });
  it('providerNames: bỏ trùng, id lạ giữ nguyên', () => {
    expect(providerNames(['openai', 'openai-stt', 'x-unknown'])).toEqual(['OpenAI', 'x-unknown']);
  });
});

describe('màn AI models: ô API key của nhà cung cấp có key hỏng', () => {
  const keyHintOf = () => { const d = document.createElement('div'); d.innerHTML = renderAI(); return d.querySelector('#ai-llm-key-hint') as HTMLElement; };
  afterEach(() => { ui.aiDraft = undefined; });
  it('ghi rõ key cũ không đọc được, bảo dán lại; key còn tốt thì không', () => {
    replaceState(fresh()); mountApp(); privCfg().localOnly = false; ui.aiDraft = { llm: 'anthropic' };
    bridgeWith(['anthropic']);
    expect(keyHintOf().querySelector('[data-key-unreadable]')!.textContent).toBe(t('aiScreen.key.unreadable'));
    bridgeWith([], { anthropic: 'sk-new-1234' });
    expect(keyHintOf().querySelector('[data-key-unreadable]')).toBeNull();
    bridgeWith([]);
    expect(keyHintOf().querySelector('[data-key-unreadable]')).toBeNull();
  });
});
