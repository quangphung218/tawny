import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { corsHelp } from '../../src/ai/providers';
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
  it('Cài đặt: môi trường chạy, bộ nhớ, privacy-note, lịch mô phỏng', () => {
    const t = text(renderSettings());
    expect(t).toContain('Đang chạy: Ứng dụng Cú Nốt trên máy.');
    expect(t).toContain('Bộ nhớ của app');
    expect(t).not.toContain('Bộ nhớ trình duyệt');
    expect(t).not.toContain('máy chủ Google');
    expect(t).toContain('Tự tạo ghi chú theo lịch · mô phỏng');
    expect(t).toContain('Microsoft 365 và Exchange · mô phỏng');
  });
  it('Ghi âm: lưu trên máy này', () => {
    const t = text(renderRecordings());
    expect(t).toContain('Lưu trên máy này. Tải về những file quan trọng.');
    expect(t).not.toContain('trong trình duyệt trên máy này');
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
