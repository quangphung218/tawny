import { aiCfg, LLM_PROVIDERS, STT_PROVIDERS } from '../config/ai';
import { bundledWhisper, isDesktop } from '../config/platform';
import { esc } from '../core/dom';
import { SpeechRec } from '../transcript/speech';
import { WHISPER_CMD, whisperPing } from '../transcript/whisper';
import { getWebKey, hasKey, keyHint } from '../platform/secrets';
import { ollamaTags, openaiModels } from './http';

/* =====================================================================
   MODEL AI — nhà cung cấp, cấu hình đang dùng, thử kết nối
   ===================================================================== */
export function sttLabel() { const s = aiCfg().stt; const p = STT_PROVIDERS.find(x => x.id === s.provider) || STT_PROVIDERS[0]; return p.id === 'browser' ? 'Nhận dạng giọng nói của trình duyệt' : p.id === 'local-stt' ? 'whisper.cpp trên máy' : `${p.name} · ${s.model || p.models[0] || ''}`; }
export function provList(slot) { return slot === 'stt' ? STT_PROVIDERS : LLM_PROVIDERS; }
export function provOf(slot) { const c = aiCfg()[slot]; return provList(slot).find(p => p.id === c.provider) || provList(slot)[0]; }
// key chỉ có ở bản web (hoặc desktop chưa mã hoá được); key trong Keychain không về renderer, chỉ có hasKey và hint
export function profileOf(p) { const a = aiCfg(); const pr = a.profiles[p.id] || {}; return { model: pr.model || p.models[0] || '', key: getWebKey(a.profiles, p.id), hasKey: hasKey(a.profiles, p.id), hint: keyHint(a.profiles, p.id), endpoint: pr.endpoint || p.endpoint || '', models: pr.models }; }
export function isLocalLLM() { const id = aiCfg().llm.provider; return id === 'ollama' || id === 'oai-local'; }
export function llmLabel() { const p = provOf('llm'); return `${p.name} · ${aiCfg().llm.model || 'chưa chọn model'}`; }
export function llmBase() { return (aiCfg().llm.endpoint || provOf('llm').endpoint || '').trim().replace(/\/+$/, ''); }

/* ---------- Kết nối thật tới server trên máy ---------- */
export function corsHelp(pid) {
  // Desktop gọi server qua tiến trình chính (electron/main.ts) nên không vướng CORS
  if (isDesktop()) {
    if (pid === 'ollama') return 'Mở app Ollama (hoặc chạy <code>ollama serve</code>) rồi bấm Thử lại.';
    if (pid === 'oai-local') return 'Trong LM Studio: tab Developer › bật <strong>Start server</strong>.';
    if (pid === 'local-stt') return bundledWhisper() ? 'whisper.cpp đi kèm app chưa chạy. Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.' : 'Kiểm tra whisper.cpp server bạn tự chạy: server phải đang mở trên máy này.';
    return '';
  }
  if (pid === 'ollama') return 'Chạy Ollama với <code>OLLAMA_ORIGINS="*" ollama serve</code> để trình duyệt gọi được.';
  if (pid === 'oai-local') return 'Trong LM Studio: tab Developer › bật <strong>Start server</strong> và <strong>Enable CORS</strong>.';
  if (pid === 'local-stt') return `Chạy <code>${esc(WHISPER_CMD)}</code>.`;
  return '';
}
export async function testProvider(slot, p, prof) {
  const base = (prof.endpoint || p.endpoint || '').trim().replace(/\/+$/, '');
  if (p.flow === 'cloud') { if (!prof.key && !prof.hasKey) return { ok: false, error: `Cần API key của ${p.name}.` }; return { ok: true, sim: true }; }
  if (p.id === 'browser') return SpeechRec ? { ok: true, info: 'Trình duyệt có nhận dạng giọng nói.' } : { ok: false, error: 'Trình duyệt này chưa hỗ trợ nhận dạng giọng nói. Hãy dùng Chrome hoặc Edge.' };
  try {
    if (p.id === 'local-stt') { const ok = await whisperPing(base); return ok ? { ok: true, info: 'Server whisper.cpp đang chạy.' } : { ok: false, error: `Không gọi được ${esc(base)}. ` + corsHelp(p.id) }; }
    if (p.id === 'ollama') { const d = await ollamaTags(base); const models = (d.models || []).map(m => m.name); return { ok: true, models }; }
    if (p.id === 'oai-local') { const d = await openaiModels(base); const models = (d.data || []).map(m => m.id).filter(Boolean); return { ok: true, models }; }
  } catch (e) {
    if (e && e.status) return { ok: false, error: `Server trả về lỗi ${e.status}. Kiểm tra lại địa chỉ.` };
    // Desktop không vướng CORS: không gọi được Ollama thường là máy chưa cài, nên chỉ đủ các bước cài
    if (p.id === 'ollama' && isDesktop()) return { ok: false, error: `<p>Không gọi được ${esc(base)}.</p>${ollamaSetupHtml(prof.model)}` };
    return { ok: false, error: `Không gọi được ${esc(base)}. ` + corsHelp(p.id) };
  }
  return { ok: false, error: 'Không rõ nhà cung cấp.' };
}
export function pullHint(pid) { return pid === 'ollama' ? 'Chưa có model nào. Cài một model, ví dụ <code>ollama pull qwen2.5:7b</code>, rồi bấm Thử lại.' : 'Chưa có model nào được nạp. Mở LM Studio, tải một model rồi bấm Load.'; }

export function llmErrorHtml(e) {
  const pid = aiCfg().llm.provider;
  if (e && e.kind === 'http') {
    const nf = e.status === 404 || /not found|no such model|model/i.test(e.body || '');
    return `<p>${esc(provOf('llm').name)} trả về lỗi <strong>${e.status}</strong>.</p>${e.body ? `<pre class="w-err">${esc(e.body)}</pre>` : ''}${nf && pid === 'ollama' ? `<p class="small">Có thể máy chưa có model <code>${esc(aiCfg().llm.model)}</code>. Chạy <code>ollama pull ${esc(aiCfg().llm.model)}</code> hoặc chọn model khác trong Model AI.</p>` : ''}`;
  }
  if (pid === 'ollama') return `<p>Không gọi được <code>${esc(llmBase())}</code>.</p>${isDesktop() ? '' : `<p class="small">${corsHelp(pid)}</p>`}${ollamaSetupHtml()}`;
  return `<p>Không gọi được <code>${esc(llmBase())}</code>.</p><p class="small">${corsHelp(pid)}</p>`;
}
// Model tóm tắt mặc định là Ollama: máy mới thường chưa cài, nên chỉ đủ các bước thay vì chỉ bảo mở server.
// Desktop bỏ đoạn corsHelp vì bước 3 đã nói mở app Ollama rồi bấm Thử lại.
function ollamaSetupHtml(model = aiCfg().llm.model) {
  model = model || 'qwen2.5:7b';
  return `<ol class="w-help"><li><strong>Cài Ollama</strong><span>Tải tại <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com/download</a>.</span></li><li><strong>Tải model</strong><code class="w-cmd">ollama pull ${esc(model)}</code></li><li><strong>Mở app Ollama rồi bấm Thử lại</strong></li></ol>`;
}
export function useFor(provider, model) { const p = LLM_PROVIDERS.find(x => x.id === provider); const pr = profileOf(p); return { provider, model, endpoint: pr.endpoint, temperature: aiCfg().llm.temperature, prompt: aiCfg().llm.prompt }; }
