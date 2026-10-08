import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { llmErrorHtml } from '../../src/ai/providers';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { firstRunCard } from '../../src/screens/first-run';

/* Model tóm tắt mặc định là Ollama: máy chưa cài thì hộp lỗi và thẻ Bắt đầu chỉ đường cài. */
const text = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent || ''; };

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { delete (window as any).cuNot; resetSecretsForTest(); });

describe('llmErrorHtml: không gọi được Ollama', () => {
  it('chỉ 3 bước cài Ollama, tải model đang cấu hình, mở app', () => {
    const h = llmErrorHtml({});
    expect(h).toContain('<ol class="w-help">');
    expect(h).toContain('href="https://ollama.com/download" target="_blank" rel="noopener"');
    expect(h).toContain('ollama.com/download');
    expect(h).toContain('<code class="w-cmd">ollama pull qwen2.5:7b</code>');
    expect(text(h)).toContain('Mở app Ollama rồi bấm Thử lại');
    // Bản web vẫn giữ cách chạy Ollama cho trình duyệt gọi được
    expect(h).toContain('OLLAMA_ORIGINS');
  });
  it('dùng tên model đang cấu hình', () => {
    aiCfg().llm.model = 'llama3.2:3b';
    expect(llmErrorHtml({})).toContain('ollama pull llama3.2:3b');
  });
  it('desktop: không lặp câu mở Ollama, không nhắc CORS', () => {
    (window as any).cuNot = { platform: 'darwin', secrets: { available: () => false, get: () => '', set: () => true, delete: () => {} } };
    resetSecretsForTest();
    const h = llmErrorHtml({});
    expect(h).not.toContain('OLLAMA_ORIGINS');
    expect(text(h).match(/Mở app Ollama/g)).toHaveLength(1);
    expect(h).toContain('ollama pull qwen2.5:7b');
  });
  it('nhà cung cấp khác không có các bước Ollama', () => {
    aiCfg().llm.provider = 'oai-local';
    expect(llmErrorHtml({})).not.toContain('ollama.com/download');
  });
  it('lỗi HTTP giữ nguyên, không thêm các bước cài', () => {
    expect(llmErrorHtml({ kind: 'http', status: 500, body: 'boom' })).not.toContain('w-help');
  });
});

describe('thẻ Bắt đầu, bước 2: chưa kết nối model tóm tắt', () => {
  const HINT = 'Chưa kết nối được model tóm tắt.';
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; });

  it('bước 1 xong, Ollama thử kết nối lỗi: có link Mở Model AI', () => {
    state.settings.firstRun.done.record = true;
    aiCfg().pstatus.ollama = { ok: false };
    const h = firstRunCard();
    expect(h).toContain('Mở Model AI');
    expect(h).toContain(`<p class="step-hint">${HINT} <a href="#/ai">Mở Model AI</a> để cài và thử kết nối.</p>`);
  });
  it('chưa thử kết nối hoặc đã kết nối được: không có gợi ý', () => {
    state.settings.firstRun.done.record = true;
    expect(firstRunCard()).not.toContain(HINT);
    aiCfg().pstatus.ollama = { ok: true, models: ['qwen2.5:7b'] };
    expect(firstRunCard()).not.toContain(HINT);
  });
  it('bước 1 chưa xong hoặc bước 2 đã xong: không có gợi ý', () => {
    aiCfg().pstatus.ollama = { ok: false };
    expect(firstRunCard()).not.toContain(HINT);
    state.settings.firstRun.done = { record: true, summary: true };
    expect(firstRunCard()).not.toContain(HINT);
  });
  it('chỉ xét provider đang dùng', () => {
    state.settings.firstRun.done.record = true;
    aiCfg().pstatus.ollama = { ok: false };
    aiCfg().llm.provider = 'oai-local';
    expect(firstRunCard()).not.toContain(HINT);
  });
});
