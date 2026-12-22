import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../src/i18n';
import { privCfg } from '../../src/config/privacy';
import { corsHelp } from '../../src/ai/providers';
import { aiCfg } from '../../src/config/ai';
import { replaceState, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { renderAI } from '../../src/screens/ai';
import { policyText, renderSettings } from '../../src/screens/settings';

/* Bản desktop gọi Ollama, LM Studio, whisper.cpp qua tiến trình chính và cất key ở Keychain:
   chữ ở Model AI, Cài đặt, Ghi âm không nói tới CORS hay trình duyệt (browser). Bản web giữ chữ cũ.
   Chữ lấy từ từ điển English (giao diện mặc định); luật cấm áp cho cả chữ Việt lẫn English. */
const BUNDLED = 'http://127.0.0.1:51234';
function desktop({ keychain = true, whisper = { endpoint: BUNDLED } as { endpoint: string } | null } = {}) {
  const secrets = { available: () => keychain, has: () => ({ has: false, hint: '' }), set: () => true, delete: () => {} };
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper, secrets };
  resetSecretsForTest();
}
const WEB_ONLY = /trình duyệt|browser|index\.html|Chrome|CORS|OLLAMA_ORIGINS/i;
const BROWSER = /trình duyệt|browser/i;
const text = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent || ''; };
const withCloudLlm = () => { ui.aiDraft = { llm: 'openai' }; };

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { setLocale('en'); delete (window as any).tawny; resetSecretsForTest(); ui.aiDraft = undefined; });

describe('desktop: Model AI, Cài đặt, Ghi âm', () => {
  beforeEach(() => desktop());

  it('corsHelp chỉ cách mở server, không nhắc CORS', () => {
    for (const pid of ['ollama', 'oai-local', 'local-stt']) expect(corsHelp(pid), pid).not.toMatch(WEB_ONLY);
    expect(corsHelp('ollama')).not.toContain('OLLAMA_ORIGINS');
    expect(text(corsHelp('ollama'))).toBe('Open the Ollama app (or run ollama serve), then click Try again.');
    expect(text(corsHelp('oai-local'))).toBe('In LM Studio: Developer tab › turn on Start server.');
    expect(corsHelp('local-stt')).toContain('Quit Tawny (⌘Q) and open it again.');
  });
  it('whisper.cpp không đóng gói: không bảo mở lại app', () => {
    delete (window as any).tawny; desktop({ whisper: null });
    expect(corsHelp('local-stt')).not.toMatch(WEB_ONLY);
    expect(corsHelp('local-stt')).not.toMatch(/đi kèm app|bundled/i);
  });
  it('chính sách quyền riêng tư: key ở Keychain, không nhắc trình duyệt', () => {
    expect(policyText()).not.toMatch(BROWSER);
    expect(policyText()).toContain('API key: Stored in Keychain, sent only to the matching provider.');
  });
  it('chính sách trên desktop: không có mục nhận dạng qua Google, phụ đề đếm đúng số mục (#293)', () => {
    for (const lang of ['en', 'vi'] as const) for (const cloudSpeech of ['ask', 'always', 'never']) {
      setLocale(lang); privCfg().cloudSpeech = cloudSpeech as 'ask' | 'always' | 'never';
      expect(policyText(), `${lang} ${cloudSpeech}`).not.toMatch(/Google|recognition pack|gói nhận dạng/);
      expect(policyText().split('\n').filter(l => /^\d+\. /.test(l)).map(l => parseInt(l, 10))).toEqual([1, 2, 3, 4, 5, 6]);
      const box = document.createElement('div'); box.innerHTML = renderSettings(); const p = box.querySelector('#privacy-policy')!;
      expect(p.querySelectorAll('.policy-list > li')).toHaveLength(6);
      expect(p.querySelector('summary')!.textContent).toContain(lang === 'vi' ? '6 điều Tawny cam kết' : '6 commitments from Tawny');
    }
  });
  it('desktop không có Keychain: key chỉ gửi cho đúng nhà cung cấp', () => {
    delete (window as any).tawny; desktop({ keychain: false });
    expect(policyText()).not.toMatch(BROWSER);
    expect(policyText()).toContain('API key: Sent only to the matching provider.');
  });
  it('ô API key ở Model AI không ghi chỗ lưu key (#281)', () => {
    withCloudLlm();
    const t = text(renderAI());
    expect(t).not.toContain('Stored in Keychain.');
    expect(t).not.toMatch(/chỉ trong trình duyệt|only in the browser/i);
  });
  it('Cài đặt: không có dòng môi trường chạy (#281), bộ nhớ, privacy-note, lịch macOS thay lịch mô phỏng', () => {
    const t = text(renderSettings());
    expect(t).not.toContain('Running:');
    expect(t).not.toContain('are only sent to the model you choose');
    expect(t).toContain('App storage');
    expect(t).not.toContain('Browser storage');
    expect(t).not.toMatch(/máy chủ Google|Google’s servers/);
    expect(t).toContain('macOS Calendar');
    expect(t).not.toContain('Create notes from your calendar · simulated');
    expect(t).not.toContain('Microsoft 365 and Exchange · simulated');
  });
});

describe('Model AI: ô model khoá kèm lý do, key che, Xoá key', () => {
  const html = () => { const d = document.createElement('div'); d.innerHTML = renderAI(); return d; };
  const llm = (d: HTMLElement) => d.querySelector('section[aria-labelledby="ai-llm-title"]') as HTMLElement;
  function desktopWithKey(has = true) {
    const secrets = { available: () => true, has: () => ({ has, hint: has ? '••••1234' : '' }), set: () => true, delete: () => {} };
    (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper: { endpoint: BUNDLED }, secrets, ai: { connect: async () => ({ ok: true, models: [], stored: true }) } };
    resetSecretsForTest();
  }

  it('không còn chữ mô phỏng; chưa kết nối: nhãn Chưa kết nối, ô model khoá kèm lý do, nút Kết nối', () => {
    desktopWithKey(false); withCloudLlm();
    const d = html(); const s = llm(d);
    expect(d.textContent).not.toMatch(/mô phỏng|simulated/i);
    expect(d.querySelector('.ai-sim-note')).toBeNull();
    expect(s.querySelector('.ai-slot-head .badge')!.textContent).toBe('Not connected');
    const sel = s.querySelector('select#ai-llm-model') as HTMLSelectElement;
    expect(sel.disabled).toBe(true);
    expect(sel.getAttribute('aria-describedby')).toBe('ai-llm-model-hint');
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toBe('Click Connect to load the model list');
    const btn = s.querySelector('[data-action="ai-test"]') as HTMLButtonElement;
    expect(btn.textContent).toBe('Connect'); expect(btn.disabled).toBe(false);
    const key = s.querySelector('#ai-llm-key') as HTMLInputElement;
    expect(key.value).toBe(''); expect(key.placeholder).toBe('Paste your OpenAI API key');
    expect(s.querySelector('[data-action="ai-key-remove"]')).toBeNull();
  });
  it('đã có key: ô key trống, placeholder 4 ký tự cuối, có nút Xoá key', () => {
    desktopWithKey(); withCloudLlm();
    const s = llm(html());
    const key = s.querySelector('#ai-llm-key') as HTMLInputElement;
    expect(key.value).toBe(''); expect(key.placeholder).toBe('Saved key ••••1234');
    expect(s.querySelector('[data-action="ai-key-remove"]')!.textContent).toBe('Remove key');
  });
  it('đã kết nối: Đã kết nối · N model, option đầu Chọn model… rỗng, nút Kết nối lại; ghi chú luồng nói rõ tóm tắt gọi thật và tính phí', () => {
    desktopWithKey(); withCloudLlm();
    aiCfg().pstatus.openai = { ok: true, models: ['gpt-4.1', 'gpt-4o-mini'] };
    const d = html(); const s = llm(d);
    expect(s.querySelector('.ai-slot-head .badge')!.textContent).toBe('Connected · 2 models');
    const sel = s.querySelector('select#ai-llm-model') as HTMLSelectElement;
    expect(sel.disabled).toBe(false);
    expect([...sel.options].map(o => [o.value, o.textContent])).toEqual([['', 'Choose a model…'], ['gpt-4.1', 'gpt-4.1'], ['gpt-4o-mini', 'gpt-4o-mini']]);
    expect(sel.value).toBe('');
    expect(s.querySelector('[data-action="ai-test"]')!.textContent).toBe('Reconnect');
    // Hỏi đáp cùng quy tắc
    const chat = s.querySelector('select#ai-chat-model') as HTMLSelectElement;
    expect(chat.disabled).toBe(false); expect(chat.options[0].textContent).toBe('Choose a model…');

    // Đang dùng OpenAI đã kết nối: luồng ghi gọi thật, gửi dữ liệu đi và tính phí; không còn chữ kết quả mẫu
    aiCfg().llm.provider = 'openai'; ui.aiDraft = undefined;
    // Cài đặt › Model AI, dòng Tóm tắt và hỏi đáp (#189, trước là dải ai-flow); trang nhà cung cấp ghi cùng câu
    const llmRow = () => { const d = document.createElement('div'); d.innerHTML = renderSettings(); return d.querySelector('[data-ai-row="llm"]')!.textContent!; };
    const flow = llmRow();
    expect(flow).toContain('OpenAI · ');
    expect(flow).toContain('billed to your OpenAI account');
    expect(flow).not.toMatch(/kết quả mẫu|sample/i);
    expect(html().querySelector('[data-ai-note]')!.textContent).toContain('billed to your OpenAI account');
    // Chưa kết nối: một trạng thái Chưa kết nối, không có câu gửi dữ liệu
    delete aiCfg().pstatus.openai;
    expect(llmRow()).toContain('OpenAI · no model selected');
    expect(llmRow()).toContain('Not connected');
    expect(llmRow()).not.toContain('bills your account');
  });
  it('model đã chọn không còn trong danh sách: cảnh báo trong ô, không tự chọn model khác', () => {
    desktopWithKey(); withCloudLlm();
    aiCfg().pstatus.openai = { ok: true, models: ['gpt-4.1'] };
    aiCfg().profiles.openai = { model: 'gpt-4-old' };
    const s = llm(html());
    const sel = s.querySelector('select#ai-llm-model') as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toBe('Model gpt-4-old is no longer in the list. Choose another model.');
  });
  it('kết nối lỗi: nhãn Lỗi, ô model khoá, lý do chỉ tới lỗi', () => {
    desktopWithKey(); withCloudLlm();
    aiCfg().pstatus.openai = { ok: false, kind: 'auth', error: 'The key is invalid or has been revoked.' };
    const s = llm(html());
    expect(s.querySelector('.ai-slot-head .badge')!.textContent).toBe('Error');
    expect(s.querySelector('.ai-err')!.textContent).toContain('The key is invalid');
    expect((s.querySelector('select#ai-llm-model') as HTMLSelectElement).disabled).toBe(true);
    // Lý do gọi đúng tên nút đang hiện (có pstatus thì nút ghi Reconnect / Kết nối lại)
    expect(s.querySelector('[data-action="ai-test"]')!.textContent).toBe('Reconnect');
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toContain('Reconnect');
  });
  it('bản web: nút Kết nối của nhà cung cấp đám mây tắt, lý do Cần bản desktop', () => {
    withCloudLlm();
    const s = llm(html());
    const btn = s.querySelector('[data-action="ai-test"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-describedby')).toBe('ai-llm-connect-why');
    expect(s.querySelector('#ai-llm-connect-why')!.textContent).toBe('Requires the desktop app');
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toBe('Connecting OpenAI requires the Tawny desktop app.');
  });
});

describe('bản web giữ nguyên chữ cũ', () => {
  it('corsHelp', () => {
    expect(corsHelp('ollama')).toBe('Run Ollama with <code>OLLAMA_ORIGINS="*" ollama serve</code> so the browser can reach it.');
    expect(corsHelp('oai-local')).toBe('In LM Studio: Developer tab › turn on <strong>Start server</strong> and <strong>Enable CORS</strong>.');
    expect(corsHelp('local-stt')).toContain('whisper-server');
  });
  it('chính sách và ô API key', () => {
    expect(policyText()).toContain('API key: Stored only in the browser on this computer, never sent anywhere except the matching provider.');
    expect(policyText()).toContain('3. Speech recognition: If this computer can’t recognize speech, Tawny asks before sending audio to Google.');
    expect(text(renderSettings())).toContain('7 commitments from Tawny');
    withCloudLlm();
    expect(text(renderAI())).toContain('Each provider keeps its own key, only in the browser on this computer.');
  });
  it('Cài đặt: chữ cũ, chỉ thêm nhãn mô phỏng cho Lịch', () => {
    const t = text(renderSettings());
    expect(t).toContain('Browser storage');
    expect(t).toContain('Audio only goes through Google’s servers when you allow recognition via Google.');
    expect(t).not.toContain('Tawny app on this Mac');
    expect(t).toContain('Create notes from your calendar · simulated');
  });
});
