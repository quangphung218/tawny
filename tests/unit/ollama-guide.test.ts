import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { netError, ollamaStream, sumJSON } from './helpers/llm';
import { corsHelp, llmErrorHtml, testProvider } from '../../src/ai/providers';
import { enhanceReal } from '../../src/ai/summary';
import { aiCfg, LLM_PROVIDERS } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh, load } from '../../src/data/store';
import { render } from '../../src/router';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { firstRunCard } from '../../src/screens/first-run';

/* Model tóm tắt mặc định là Ollama: máy chưa cài thì hộp lỗi và thẻ Bắt đầu chỉ đường cài. */
const text = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent || ''; };

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { delete (window as any).cuNot; resetSecretsForTest(); });

describe('llmErrorHtml: không gọi được Ollama', () => {
  it('chỉ 3 bước cài Ollama, tải model, mở app; chưa chọn model thì lệnh chung, không gợi ý model nào', () => {
    const h = llmErrorHtml({});
    expect(h).toContain('<ol class="w-help">');
    expect(h).toContain('href="https://ollama.com/download" target="_blank" rel="noopener"');
    expect(h).toContain('ollama.com/download');
    expect(h).toContain('<code class="w-cmd">ollama pull &lt;tên model&gt;</code>');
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
    expect(h).toContain('ollama pull &lt;tên model&gt;');
  });
  it('nhà cung cấp khác không có các bước Ollama', () => {
    aiCfg().llm.provider = 'oai-local';
    expect(llmErrorHtml({})).not.toContain('ollama.com/download');
  });
  it('lỗi HTTP giữ nguyên, không thêm các bước cài', () => {
    expect(llmErrorHtml({ kind: 'http', status: 500, body: 'boom' })).not.toContain('w-help');
  });
});

describe('Model AI: Kết nối Ollama không gọi được server', () => {
  const ollama = LLM_PROVIDERS.find(p => p.id === 'ollama')!;
  const prof = { endpoint: 'http://localhost:11434', model: 'llama3.2:3b', key: '' };
  const down = () => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => netError());

  it('desktop: chỉ các bước cài Ollama với model của profile, không nhắc CORS', async () => {
    (window as any).cuNot = { platform: 'darwin', secrets: { available: () => false, get: () => '', set: () => true, delete: () => {} } };
    resetSecretsForTest();
    const f = down();
    const r = await testProvider('llm', ollama, prof);
    f.mockRestore();
    expect(r.ok).toBe(false);
    expect(r.error).toContain('Không gọi được http://localhost:11434.');
    expect(r.error).toContain('ollama.com/download');
    expect(r.error).toContain('ollama pull llama3.2:3b');
    expect(r.error).not.toContain('OLLAMA_ORIGINS');
  });
  it('web: giữ câu cũ có hướng dẫn CORS', async () => {
    const f = down();
    const r = await testProvider('llm', ollama, prof);
    f.mockRestore();
    expect(r.error).toBe('Không gọi được http://localhost:11434. ' + corsHelp('ollama'));
    expect(r.error).toContain('OLLAMA_ORIGINS');
  });
  it('khối lỗi trên màn Model AI hiện được danh sách các bước', () => {
    aiCfg().pstatus.ollama = { ok: false, error: '<p>Không gọi được x.</p><ol class="w-help"><li>a</li></ol>' };
    state.settings.onboarded = true;
    history.replaceState(null, '', '#/ai'); render();
    const err = document.querySelector('.ai-err[role="alert"]')!;
    expect(err.querySelector(':scope > div > ol.w-help')).not.toBeNull();
  });
});

describe('thẻ Bắt đầu, bước 2: chưa kết nối model tóm tắt', () => {
  const HINT = 'Chưa kết nối được model tóm tắt.';
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; });

  it('bước 1 xong, Ollama kết nối lỗi: có link Mở Model AI, gọi đúng tên nút Kết nối', () => {
    state.settings.firstRun.done.record = true;
    aiCfg().pstatus.ollama = { ok: false };
    const h = firstRunCard();
    expect(h).toContain('Mở Model AI');
    expect(h).toContain(`<p class="step-hint">${HINT} <a href="#/ai">Mở Model AI</a>, làm theo hướng dẫn cài Ollama rồi bấm Kết nối.</p>`);
    expect(h).not.toContain('Thử kết nối');
  });
  it('tóm tắt lỗi mạng (chưa bấm Kết nối): ghi pstatus lỗi, thẻ Bắt đầu có gợi ý', async () => {
    state.settings.firstRun.done.record = true;
    const n = state.notes[0]; n.transcript = [['me', 'xin chào', 0]];
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => netError());
    await enhanceReal(n, null);
    f.mockRestore();
    expect(aiCfg().pstatus.ollama).toMatchObject({ ok: false, error: 'Tóm tắt lỗi: không gọi được http://localhost:11434.' });
    expect(load().settings.ai.pstatus.ollama.ok).toBe(false);
    const h = firstRunCard();
    expect(h).toContain(HINT);
    expect(h).toContain('bấm Kết nối.');
  });
  it('tóm tắt thành công: pstatus ok, giữ danh sách models đã có', async () => {
    state.settings.firstRun.done.record = true;
    aiCfg().pstatus.ollama = { ok: false, models: ['qwen2.5:7b', 'llama3.2:3b'] };
    const n = state.notes[0]; n.transcript = [['me', 'xin chào', 0]];
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ollamaStream(sumJSON('A')));
    await enhanceReal(n, null);
    f.mockRestore();
    expect(aiCfg().pstatus.ollama).toMatchObject({ ok: true, models: ['qwen2.5:7b', 'llama3.2:3b'] });
    expect(firstRunCard()).not.toContain(HINT);
  });
  it('model trả sai định dạng JSON: không đổi pstatus', async () => {
    const n = state.notes[0]; n.transcript = [['me', 'xin chào', 0]];
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ollamaStream('không phải json'));
    await enhanceReal(n, null);
    f.mockRestore();
    expect(aiCfg().pstatus.ollama).toBeUndefined();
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
