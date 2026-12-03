import { aiCfg, LLM_PROVIDERS, STT_PROVIDERS } from '../config/ai';
import { REMOTE_HOST_LABEL, remoteTagNames } from '../config/defaults';
import { bundledWhisper, isDesktop } from '../config/platform';
import { esc } from '../core/dom';
import { SpeechRec } from '../transcript/speech';
import { WHISPER_CMD, whisperPing } from '../transcript/whisper';
import { deleteKey, getWebKey, hasKey, keyHint, keysInKeychain, setKey } from '../platform/secrets';
import { connectCloud } from './cloud';
import { ollamaTags, openaiModels } from './http';

/* =====================================================================
   MODEL AI — nhà cung cấp, cấu hình đang dùng, thử kết nối
   ===================================================================== */
export function sttLabel() { const s = aiCfg().stt; const p = STT_PROVIDERS.find(x => x.id === s.provider) || STT_PROVIDERS[0]; return p.id === 'browser' ? 'Nhận dạng giọng nói của trình duyệt' : p.id === 'local-stt' ? 'whisper.cpp trên máy' : `${p.name} · ${s.model || p.models[0] || ''}`; }
/** Nhà cung cấp chọn được (bỏ mục ẩn) */
export function provList(slot) { return (slot === 'stt' ? STT_PROVIDERS : LLM_PROVIDERS).filter(p => !('hidden' in p && p.hidden)); }
export function provOf(slot) { const c = aiCfg()[slot]; return provList(slot).find(p => p.id === c.provider) || provList(slot)[0]; }
// key chỉ có ở bản web (hoặc desktop chưa mã hoá được); key trong Keychain không về renderer, chỉ có hasKey và hint.
// Không có model mặc định: chưa chọn thì model rỗng.
export function profileOf(p) { const a = aiCfg(); const pr = a.profiles[p.id] || {}; return { model: pr.model || '', key: getWebKey(a.profiles, p.id), hasKey: hasKey(a.profiles, p.id), hint: keyHint(a.profiles, p.id), endpoint: pr.endpoint || p.endpoint || '', models: pr.models }; }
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
  if (p.flow === 'cloud') {
    if (!prof.key && !prof.hasKey) return { ok: false, kind: 'nokey', error: `Cần API key của ${p.name}.` };
    // prof.key là key vừa dán; rỗng thì tiến trình chính dùng key đã lưu trong Keychain.
    // Không mã hoá được thì main không giữ key nào: gửi key đang nằm trong hồ sơ như bản web
    const key = prof.key || (keysInKeychain() ? '' : getWebKey(aiCfg().profiles, p.id));
    const r = await connectCloud(p.id, key);
    if ('error' in r) return { ok: false, kind: r.kind, error: r.error };
    // Kết nối được nhưng tiến trình chính không mã hoá để lưu được: giữ key trong hồ sơ như bản web
    if (!r.stored && key) setKey(aiCfg().profiles, p.id, key);
    return { ok: true, models: r.models };
  }
  if (p.id === 'browser') return SpeechRec ? { ok: true, info: 'Trình duyệt có nhận dạng giọng nói.' } : { ok: false, error: 'Trình duyệt này chưa hỗ trợ nhận dạng giọng nói. Hãy dùng Chrome hoặc Edge.' };
  try {
    if (p.id === 'local-stt') { const ok = await whisperPing(base); return ok ? { ok: true, info: 'Server whisper.cpp đang chạy.' } : { ok: false, error: `Không gọi được ${esc(base)}. ` + corsHelp(p.id) }; }
    // remote: model Ollama chạy ở ollama.com (#92), applyConnect cất vào profiles.ollama.remote
    if (p.id === 'ollama') { const d = await ollamaTags(base); const models = (d.models || []).map(m => m.name); return { ok: true, models, remote: remoteTagNames(d.models) }; }
    if (p.id === 'oai-local') { const d = await openaiModels(base); const models = (d.data || []).map(m => m.id).filter(Boolean); return { ok: true, models }; }
  } catch (e) {
    if (e && e.status) return { ok: false, error: `Server trả về lỗi ${e.status}. Kiểm tra lại địa chỉ.` };
    // Desktop không vướng CORS: không gọi được Ollama thường là máy chưa cài, nên chỉ đủ các bước cài
    if (p.id === 'ollama' && isDesktop()) return { ok: false, error: `<p>Không gọi được ${esc(base)}.</p>${ollamaSetupHtml(prof.model)}` };
    return { ok: false, error: `Không gọi được ${esc(base)}. ` + corsHelp(p.id) };
  }
  return { ok: false, error: 'Không rõ nhà cung cấp.' };
}
export function pullHint(pid) {
  if (pid === 'ollama') return 'Chưa có model nào. Cài một model bằng <code>ollama pull &lt;tên model&gt;</code> rồi bấm Thử lại.';
  if (pid === 'oai-local') return 'Chưa có model nào được nạp. Mở LM Studio, tải một model rồi bấm Load.';
  const p = [...STT_PROVIDERS, ...LLM_PROVIDERS].find(x => x.id === pid);
  return `Tài khoản ${esc(p ? p.name : pid)} chưa có model nào dùng được.`;
}

/* ---------- Chọn model sau khi kết nối ----------
   Không có model mặc định: ô chọn model chỉ mở khi đã kết nối được và có danh sách model thật. */
const slotOf = p => (STT_PROVIDERS.some(x => x.id === p.id) ? 'stt' : 'llm');
const CONNECT_FIRST = 'Bấm Kết nối để lấy danh sách model';
/** Ô chọn model có khoá không và vì sao. reason là HTML (lỗi kết nối có thể kèm hướng dẫn). */
export function modelLock(slot, p, prof, st): { locked: boolean; reason: string } {
  // Trình duyệt và whisper.cpp không có ô chọn model
  if (p.id === 'browser' || p.id === 'local-stt') return { locked: false, reason: '' };
  if (!st) return { locked: true, reason: CONNECT_FIRST };
  if (!st.ok) return { locked: true, reason: st.error || CONNECT_FIRST };
  // ok nhưng không có danh sách (ví dụ pstatus do một lần tóm tắt thành công ghi lại)
  if (!Array.isArray(st.models)) return { locked: true, reason: CONNECT_FIRST };
  if (!st.models.length) return { locked: true, reason: pullHint(p.id) };
  if (st.missing && !prof.model) return { locked: false, reason: `Model <code>${esc(st.missing)}</code> không còn trong danh sách. Chọn model khác.` };
  return { locked: false, reason: '' };
}
/** Ghi kết quả Kết nối vào pstatus. Thành công: giữ model nếu còn trong danh sách, không thì bỏ chọn và ghi
    pstatus.missing = model cũ; model Hỏi đáp của nhà cung cấp đang dùng cũng vậy (pstatus.chatMissing); không tự chọn model đầu. Thất bại (key sai, hết hạn mức, mất mạng…): giữ nguyên
    model và nhà cung cấp đang dùng, chỉ ghi lỗi. Trả model sau khi áp dụng. Người gọi tự save(). */
export function applyConnect(p, r, prevModel = ''): string {
  const a = aiCfg(); const c = a[slotOf(p)];
  const st: Record<string, any> = { ...r, at: Date.now() };
  let model = prevModel;
  if (r.ok && Array.isArray(r.models)) {
    if (prevModel && !r.models.includes(prevModel)) { st.missing = prevModel; model = ''; }
    a.profiles[p.id] = { ...(a.profiles[p.id] || {}), model, ...(Array.isArray(r.remote) ? { remote: r.remote } : {}) };
    if (c.provider === p.id && c.model && !r.models.includes(c.model)) c.model = '';
    if (c.provider === p.id && c.chat && c.chat.model && !r.models.includes(c.chat.model)) { st.chatMissing = c.chat.model; c.chat.model = ''; }
  }
  a.pstatus[p.id] = st;
  return model;
}
/** Xoá key của nhà cung cấp: xoá khỏi Keychain/hồ sơ, xoá trạng thái kết nối và model đã chọn.
    Đang dùng nhà cung cấp này thì model của slot thành rỗng. Người gọi tự save(). */
export function removeKey(pid) {
  const a = aiCfg();
  deleteKey(a.profiles, pid);
  delete a.pstatus[pid];
  if (a.profiles[pid]) delete a.profiles[pid].model;
  for (const slot of ['stt', 'llm']) {
    const c = a[slot];
    if (c.provider === pid) { c.model = ''; c.key = ''; a.status[slot] = null; }
  }
}

/** Câu báo khi Chỉ trên máy chặn model gửi dữ liệu ra ngoài (llmChat ném kind 'local-only'). HTML. */
export function localOnlyText(model: string, provider = 'ollama') {
  const to = provider === 'ollama' ? REMOTE_HOST_LABEL : (LLM_PROVIDERS.find(x => x.id === provider) || { name: provider }).name;
  return `Model <code>${esc(model)}</code> gửi lời thoại tới ${esc(to)} nên bị khoá khi bật Chỉ trên máy. Chọn model chạy trên máy trong Model AI, hoặc tắt Chỉ trên máy.`;
}
/** Câu báo model Ollama remote đã bị bỏ chọn khi bật Chỉ trên máy (privacy.blockedModel). HTML. */
export function blockedModelText(model: string) {
  return `Model <code>${esc(model)}</code> chạy trên máy chủ ${REMOTE_HOST_LABEL} nên đã được bỏ chọn khi bật Chỉ trên máy. Chọn model chạy trên máy, hoặc tắt Chỉ trên máy để dùng lại.`;
}
/** Câu báo khi câu trả lời của model trên máy dừng giữa chừng (llmChat ném kind 'stream', 'incomplete', 'length', 'filtered', #85).
    Chuỗi rỗng nếu không phải các loại này. HTML. */
export function streamErrorText(e, name = provOf('llm').name) {
  if (!e) return '';
  if (e.kind === 'stream') return `${esc(name)} báo lỗi giữa chừng nên câu trả lời chưa xong, chưa lưu${e.body ? `: ${esc(e.body)}` : ''}. Thử lại; lỗi lặp lại thì chọn model nhỏ hơn trong Model AI.`;
  if (e.kind === 'incomplete') return `${esc(name)} dừng giữa chừng, câu trả lời chưa xong nên chưa lưu. Thử lại.`;
  if (e.kind === 'length') return 'Câu trả lời dài quá giới hạn của model nên bị cắt, chưa lưu. Chọn model khác trong Model AI rồi thử lại.';
  if (e.kind === 'filtered') return `${esc(name)} dừng câu trả lời vì bộ lọc nội dung, chưa lưu. Đổi câu hỏi, hoặc chọn model khác trong Model AI.`;
  return '';
}
export function llmErrorHtml(e) {
  const pid = aiCfg().llm.provider;
  // Nhà cung cấp đám mây: tiến trình chính đã phân loại lỗi, câu tiếng Việt đặt ở ai/cloud.ts
  if (e && e.cloud) return `<p>${esc(e.message)}</p>`;
  if (e && e.kind === 'local-only') return `<p>${localOnlyText(e.model, e.provider)}</p>`;
  // llmChat chặn trước khi gửi để Ollama không âm thầm cắt phần đầu lời thoại
  if (e && e.kind === 'ctx') return `<p>Nội dung gửi model dài khoảng <strong>${e.tokens}</strong> token, vượt ngữ cảnh tối đa ${e.max} token, nên mình chưa gửi để model không bỏ sót phần đầu.</p><p class="small">Rút gọn Ghi chú tay của cuộc họp rồi thử lại.</p>`;
  const cut = streamErrorText(e);
  if (cut) return `<p>${cut}</p>`;
  if (e && e.kind === 'http') {
    const nf = e.status === 404 || /not found|no such model|model/i.test(e.body || '');
    return `<p>${esc(provOf('llm').name)} trả về lỗi <strong>${e.status}</strong>.</p>${e.body ? `<pre class="w-err">${esc(e.body)}</pre>` : ''}${nf && pid === 'ollama' ? `<p class="small">Có thể máy chưa có model <code>${esc(aiCfg().llm.model)}</code>. Chạy <code>ollama pull ${esc(aiCfg().llm.model)}</code> hoặc chọn model khác trong Model AI.</p>` : ''}`;
  }
  if (pid === 'ollama') return `<p>Không gọi được <code>${esc(llmBase())}</code>.</p>${isDesktop() ? '' : `<p class="small">${corsHelp(pid)}</p>`}${ollamaSetupHtml()}`;
  return `<p>Không gọi được <code>${esc(llmBase())}</code>.</p><p class="small">${corsHelp(pid)}</p>`;
}
// Model tóm tắt mặc định là Ollama: máy mới thường chưa cài, nên chỉ đủ các bước thay vì chỉ bảo mở server.
// Desktop bỏ đoạn corsHelp vì bước 3 đã nói mở app Ollama rồi bấm Thử lại.
// Chưa chọn model thì chỉ ghi lệnh chung, không gợi ý model cụ thể nào.
function ollamaSetupHtml(model = aiCfg().llm.model) {
  return `<ol class="w-help"><li><strong>Cài Ollama</strong><span>Tải tại <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com/download</a>.</span></li><li><strong>Tải model</strong><code class="w-cmd">ollama pull ${model ? esc(model) : '&lt;tên model&gt;'}</code></li><li><strong>Mở app Ollama rồi bấm Thử lại</strong></li></ol>`;
}
export function useFor(provider, model) { const p = LLM_PROVIDERS.find(x => x.id === provider); const pr = profileOf(p); return { provider, model, endpoint: pr.endpoint, temperature: aiCfg().llm.temperature, prompt: aiCfg().llm.prompt }; }
