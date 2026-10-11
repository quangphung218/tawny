import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { corsHelp } from '../../src/ai/providers';
import { aiCfg } from '../../src/config/ai';
import { privCfg } from '../../src/config/privacy';
import { replaceState, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { renderAI } from '../../src/screens/ai';
import { renderRecordings } from '../../src/screens/recordings';
import { policyText, renderSettings } from '../../src/screens/settings';

/* Bản desktop gọi Ollama, LM Studio, whisper.cpp qua tiến trình chính và cất key ở Keychain:
   chữ ở Model AI, Cài đặt, Ghi âm không nói tới CORS hay trình duyệt. Bản web giữ chữ cũ. */
const BUNDLED = 'http://127.0.0.1:51234';
function desktop({ keychain = true, whisper = { endpoint: BUNDLED } as { endpoint: string } | null } = {}) {
  const secrets = { available: () => keychain, has: () => ({ has: false, hint: '' }), set: () => true, delete: () => {} };
  (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, whisper, secrets };
  resetSecretsForTest();
}
const WEB_ONLY = /trình duyệt|index\.html|Chrome|CORS|OLLAMA_ORIGINS/i;
const text = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent || ''; };
const withCloudLlm = () => { privCfg().localOnly = false; ui.aiDraft = { llm: 'openai' }; };

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { delete (window as any).cuNot; resetSecretsForTest(); ui.aiDraft = undefined; });

describe('desktop: Model AI, Cài đặt, Ghi âm', () => {
  beforeEach(() => desktop());

  it('corsHelp chỉ cách mở server, không nhắc CORS', () => {
    for (const pid of ['ollama', 'oai-local', 'local-stt']) expect(corsHelp(pid), pid).not.toMatch(WEB_ONLY);
    expect(corsHelp('ollama')).not.toContain('OLLAMA_ORIGINS');
    expect(text(corsHelp('ollama'))).toBe('Mở app Ollama (hoặc chạy ollama serve) rồi bấm Thử lại.');
    expect(text(corsHelp('oai-local'))).toBe('Trong LM Studio: tab Developer › bật Start server.');
    expect(corsHelp('local-stt')).toContain('Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.');
  });
  it('whisper.cpp không đóng gói: không bảo mở lại app', () => {
    delete (window as any).cuNot; desktop({ whisper: null });
    expect(corsHelp('local-stt')).not.toMatch(WEB_ONLY);
    expect(corsHelp('local-stt')).not.toContain('đi kèm app');
  });
  it('chính sách quyền riêng tư: key ở Keychain, không nhắc trình duyệt', () => {
    expect(policyText()).not.toContain('trình duyệt');
    expect(policyText()).toContain('API key: Lưu trong Keychain của máy');
  });
  it('desktop không có Keychain: key vẫn chỉ lưu trên máy', () => {
    delete (window as any).cuNot; desktop({ keychain: false });
    expect(policyText()).not.toContain('trình duyệt');
    expect(policyText()).toContain('API key: Chỉ lưu trên máy này');
  });
  it('ô API key ở Model AI ghi Keychain', () => {
    withCloudLlm();
    const t = text(renderAI());
    expect(t).toContain('Lưu trong Keychain của máy.');
    expect(t).not.toContain('chỉ trong trình duyệt');
  });
  it('Cài đặt: môi trường chạy, bộ nhớ, privacy-note, lịch trên máy Mac thay lịch mô phỏng', () => {
    const t = text(renderSettings());
    expect(t).toContain('Đang chạy: Ứng dụng Cú Nốt trên máy.');
    expect(t).toContain('Bộ nhớ của app');
    expect(t).not.toContain('Bộ nhớ trình duyệt');
    expect(t).not.toContain('máy chủ Google');
    expect(t).toContain('Lịch trên máy Mac');
    expect(t).not.toContain('Tự tạo ghi chú theo lịch · mô phỏng');
    expect(t).not.toContain('Microsoft 365 và Exchange · mô phỏng');
  });
  it('Ghi âm: lưu trên máy này', () => {
    const t = text(renderRecordings());
    expect(t).toContain('Lưu trên máy này. Tải về những file quan trọng.');
    expect(t).not.toContain('trong trình duyệt trên máy này');
  });
});

describe('Model AI: ô model khoá kèm lý do, key che, Xoá key', () => {
  const html = () => { const d = document.createElement('div'); d.innerHTML = renderAI(); return d; };
  const llm = (d: HTMLElement) => d.querySelector('section[aria-labelledby="ai-llm-title"]') as HTMLElement;
  function desktopWithKey(has = true) {
    const secrets = { available: () => true, has: () => ({ has, hint: has ? '••••1234' : '' }), set: () => true, delete: () => {} };
    (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, whisper: { endpoint: BUNDLED }, secrets, ai: { connect: async () => ({ ok: true, models: [], stored: true }) } };
    resetSecretsForTest();
  }

  it('không còn chữ mô phỏng; chưa kết nối: nhãn Chưa kết nối, ô model khoá kèm lý do, nút Kết nối', () => {
    desktopWithKey(false); withCloudLlm();
    const d = html(); const s = llm(d);
    expect(d.textContent).not.toMatch(/mô phỏng/i);
    expect(d.querySelector('.ai-sim-note')).toBeNull();
    expect(s.querySelector('.ai-slot-head .badge')!.textContent).toBe('Chưa kết nối');
    const sel = s.querySelector('select#ai-llm-model') as HTMLSelectElement;
    expect(sel.disabled).toBe(true);
    expect(sel.getAttribute('aria-describedby')).toBe('ai-llm-model-hint');
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toBe('Bấm Kết nối để lấy danh sách model');
    const btn = s.querySelector('[data-action="ai-test"]') as HTMLButtonElement;
    expect(btn.textContent).toBe('Kết nối'); expect(btn.disabled).toBe(false);
    const key = s.querySelector('#ai-llm-key') as HTMLInputElement;
    expect(key.value).toBe(''); expect(key.placeholder).toBe('Dán API key của OpenAI');
    expect(s.querySelector('[data-action="ai-key-remove"]')).toBeNull();
  });
  it('đã có key: ô key trống, placeholder 4 ký tự cuối, có nút Xoá key', () => {
    desktopWithKey(); withCloudLlm();
    const s = llm(html());
    const key = s.querySelector('#ai-llm-key') as HTMLInputElement;
    expect(key.value).toBe(''); expect(key.placeholder).toBe('Đã lưu key ••••1234');
    expect(s.querySelector('[data-action="ai-key-remove"]')!.textContent).toBe('Xoá key');
  });
  it('đã kết nối: Đã kết nối · N model, option đầu Chọn model… rỗng, nút Kết nối lại; ghi chú luồng nói rõ tóm tắt gọi thật và tính phí', () => {
    desktopWithKey(); withCloudLlm();
    aiCfg().pstatus.openai = { ok: true, models: ['gpt-4.1', 'gpt-4o-mini'] };
    const d = html(); const s = llm(d);
    expect(s.querySelector('.ai-slot-head .badge')!.textContent).toBe('Đã kết nối · 2 model');
    const sel = s.querySelector('select#ai-llm-model') as HTMLSelectElement;
    expect(sel.disabled).toBe(false);
    expect([...sel.options].map(o => [o.value, o.textContent])).toEqual([['', 'Chọn model…'], ['gpt-4.1', 'gpt-4.1'], ['gpt-4o-mini', 'gpt-4o-mini']]);
    expect(sel.value).toBe('');
    expect(s.querySelector('[data-action="ai-test"]')!.textContent).toBe('Kết nối lại');
    // Hỏi đáp cùng quy tắc
    const chat = s.querySelector('select#ai-chat-model') as HTMLSelectElement;
    expect(chat.disabled).toBe(false); expect(chat.options[0].textContent).toBe('Chọn model…');

    // Đang dùng OpenAI đã kết nối: luồng ghi gọi thật, gửi dữ liệu đi và tính phí; không còn chữ kết quả mẫu
    aiCfg().llm.provider = 'openai'; ui.aiDraft = undefined;
    const flow = html().querySelector('.ai-flow')!.textContent!;
    expect(flow).toContain('OpenAI · ');
    expect(flow).toContain('gọi thật, gửi lời thoại lên OpenAI và tính phí theo tài khoản');
    expect(flow).not.toContain('kết quả mẫu');
    // Chưa kết nối: chỉ ghi chưa kết nối
    delete aiCfg().pstatus.openai;
    expect(html().querySelector('.ai-flow')!.textContent).toContain('OpenAI · chưa chọn model · chưa kết nối');
  });
  it('model đã chọn không còn trong danh sách: cảnh báo trong ô, không tự chọn model khác', () => {
    desktopWithKey(); withCloudLlm();
    aiCfg().pstatus.openai = { ok: true, models: ['gpt-4.1'] };
    aiCfg().profiles.openai = { model: 'gpt-4-old' };
    const s = llm(html());
    const sel = s.querySelector('select#ai-llm-model') as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toBe('Model gpt-4-old không còn trong danh sách. Chọn model khác.');
  });
  it('kết nối lỗi: nhãn Lỗi, ô model khoá, lý do chỉ tới lỗi', () => {
    desktopWithKey(); withCloudLlm();
    aiCfg().pstatus.openai = { ok: false, kind: 'auth', error: 'Key không hợp lệ hoặc đã bị thu hồi.' };
    const s = llm(html());
    expect(s.querySelector('.ai-slot-head .badge')!.textContent).toBe('Lỗi');
    expect(s.querySelector('.ai-err')!.textContent).toContain('Key không hợp lệ');
    expect((s.querySelector('select#ai-llm-model') as HTMLSelectElement).disabled).toBe(true);
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toContain('Kết nối lại');
  });
  it('bản web: nút Kết nối của nhà cung cấp đám mây tắt, lý do Cần bản desktop', () => {
    withCloudLlm();
    const s = llm(html());
    const btn = s.querySelector('[data-action="ai-test"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-describedby')).toBe('ai-llm-connect-why');
    expect(s.querySelector('#ai-llm-connect-why')!.textContent).toBe('Cần bản desktop');
    expect(s.querySelector('#ai-llm-model-hint')!.textContent).toBe('Kết nối OpenAI cần bản desktop Cú Nốt.');
  });
});

describe('bản web giữ nguyên chữ cũ', () => {
  it('corsHelp', () => {
    expect(corsHelp('ollama')).toBe('Chạy Ollama với <code>OLLAMA_ORIGINS="*" ollama serve</code> để trình duyệt gọi được.');
    expect(corsHelp('oai-local')).toBe('Trong LM Studio: tab Developer › bật <strong>Start server</strong> và <strong>Enable CORS</strong>.');
    expect(corsHelp('local-stt')).toContain('whisper-server');
  });
  it('chính sách và ô API key', () => {
    expect(policyText()).toContain('API key: Chỉ lưu trong trình duyệt trên máy này, không gửi đi đâu khác ngoài nhà cung cấp tương ứng.');
    withCloudLlm();
    expect(text(renderAI())).toContain('Mỗi nhà cung cấp lưu key riêng, chỉ trong trình duyệt trên máy này.');
  });
  it('Cài đặt và Ghi âm: chữ cũ, chỉ thêm nhãn mô phỏng cho Lịch', () => {
    const t = text(renderSettings());
    expect(t).toContain('Bộ nhớ trình duyệt');
    expect(t).toContain('Âm thanh chỉ đi qua máy chủ Google khi bạn cho phép nhận dạng qua Google.');
    expect(t).not.toContain('Ứng dụng Cú Nốt trên máy');
    expect(t).toContain('Tự tạo ghi chú theo lịch · mô phỏng');
    expect(text(renderRecordings())).toContain('Lưu trong trình duyệt trên máy này. Tải về những file quan trọng.');
  });
});
