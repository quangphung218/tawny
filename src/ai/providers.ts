import { aiCfg, LLM_PROVIDERS, STT_PROVIDERS } from '../config/ai';
import { isCli, REMOTE_HOST_LABEL, remoteTagNames } from '../config/defaults';
import { bundledWhisper, isDefaultWhisper, isDesktop, shownWhisperURL, whisperEndpoint, whisperOnDevice } from '../config/platform';
import { detailsHtml } from '../core/details';
import { esc } from '../core/dom';
import { SpeechRec } from '../transcript/speech';
import { WHISPER_CMD, whisperPing } from '../transcript/whisper';
import { deleteKey, getWebKey, hasKey, keyHint, keysInKeychain, keyUnreadable, setKey } from '../platform/secrets';
import { t } from '../i18n';
import { cliBridge, cliFound, connectCli, loginOf, type CliError } from './cli';
import { connectCloud } from './cloud';
import { ollamaTags, openaiModels } from './http';

/* =====================================================================
   MODEL AI — nhà cung cấp, cấu hình đang dùng, thử kết nối
   ===================================================================== */
export function sttLabel(a = aiCfg()) { const s = a.stt; const p = STT_PROVIDERS.find(x => x.id === s.provider) || STT_PROVIDERS[0]; return p.id === 'browser' ? t('ai.stt.browser') : p.id === 'local-stt' ? t('ai.stt.local') : `${p.name} · ${s.model || p.models[0] || ''}`; }
/** Nhà cung cấp chọn được (bỏ mục ẩn). CLI agent (#213) chỉ có ở bản desktop và khi dò thấy trên máy; đang dùng thì vẫn hiện
    (CLI bị gỡ sau khi chọn: thẻ còn đó để người dùng thấy và đổi). */
export function provList(slot) {
  const cur = slot === 'llm' ? aiCfg().llm.provider : '';
  return (slot === 'stt' ? STT_PROVIDERS : LLM_PROVIDERS).filter(p => !('hidden' in p && p.hidden) && (!isCli(p.id) || (!!cliBridge() && (cliFound(p.id) || p.id === cur))));
}
export function provOf(slot) { const c = aiCfg()[slot]; return provList(slot).find(p => p.id === c.provider) || provList(slot)[0]; }
// key chỉ có ở bản web (hoặc desktop chưa mã hoá được); key trong Keychain không về renderer, chỉ có hasKey và hint.
// Không có model mặc định: chưa chọn thì model rỗng.
export function profileOf(p, a = aiCfg()) { const pr = a.profiles[p.id] || {}; return { model: pr.model || '', key: getWebKey(a.profiles, p.id), hasKey: hasKey(a.profiles, p.id), hint: keyHint(a.profiles, p.id), endpoint: pr.endpoint || p.endpoint || '', models: pr.models }; }
export function isLocalLLM() { const id = aiCfg().llm.provider; return id === 'ollama' || id === 'oai-local'; }
export function llmLabel() { const p = provOf('llm'); return `${p.name} · ${aiCfg().llm.model || t('ai.noModel')}`; }
export function llmBase() { return (aiCfg().llm.endpoint || provOf('llm').endpoint || '').trim().replace(/\/+$/, ''); }
/** Không gọi được model tóm tắt (#191): câu cho người dùng, không có địa chỉ. Server trên máy này thì "Ollama chưa chạy trên máy này",
    máy khác thì "Chưa kết nối được …". Địa chỉ thật để trong phần Chi tiết thu gọn (core/details.ts). */
export function unreachableText() { return t(whisperOnDevice(llmBase()) ? 'ai.err.notRunning' : 'ai.err.notReachable', { provider: esc(provOf('llm').name) }); }

/* ---------- Kết nối thật tới server trên máy ---------- */
export function corsHelp(pid, endpoint = '') {
  // Desktop gọi server qua tiến trình chính (electron/main.ts) nên không vướng CORS
  if (isDesktop()) {
    if (pid === 'ollama') return t('ai.cors.ollamaDesktop');
    if (pid === 'oai-local') return t('ai.cors.lmsDesktop');
    // Ô địa chỉ trỏ tới server người dùng tự chạy thì không nói tới bản có sẵn (#226)
    if (pid === 'local-stt') return bundledWhisper() && isDefaultWhisper(endpoint, bundledWhisper()) ? t('ai.cors.whisperBundled') : t('ai.cors.whisperOwn');
    return '';
  }
  if (pid === 'ollama') return t('ai.cors.ollamaWeb');
  if (pid === 'oai-local') return t('ai.cors.lmsWeb');
  if (pid === 'local-stt') return t('ai.cors.whisperWeb', { cmd: esc(WHISPER_CMD) });
  return '';
}
/** Gợi ý dưới ô địa chỉ (#226). whisper.cpp có sẵn chạy theo nhu cầu (#88) và tắt khi rảnh: "chưa chạy" là trạng thái thường,
    nên chỉ ghi câu trung tính. Câu "thoát hẳn Tawny rồi mở lại" (corsHelp) chỉ đi kèm lỗi thật: Kết nối không gọi được server. */
export function endpointHint(pid, endpoint = '') {
  if (isDesktop() && pid === 'local-stt' && bundledWhisper() && isDefaultWhisper(endpoint, bundledWhisper())) return t('ai.cors.whisperOnDemand');
  return corsHelp(pid, endpoint);
}
export async function testProvider(slot, p, prof) {
  const base = (prof.endpoint || p.endpoint || '').trim().replace(/\/+$/, '');
  // CLI agent (#213): không có key hay địa chỉ; Kết nối chạy một prompt nhỏ để biết CLI đã đăng nhập. error là HTML như các nhánh khác
  if (isCli(p.id)) { const r = await connectCli(p.id); return 'error' in r ? { ok: false, kind: r.kind, error: cliErrorHtml({ message: r.error, kind: r.kind, provider: p.id, detail: r.detail }) } : { ok: true, models: r.models, info: r.info }; }
  if (p.flow === 'cloud') {
    if (!prof.key && !prof.hasKey) return { ok: false, kind: 'nokey', error: t(keyUnreadable(p.id) ? 'ai.cloud.keyUnreadable' : 'ai.cloud.nokey', { provider: esc(p.name) }) };
    // prof.key là key vừa dán; rỗng thì tiến trình chính dùng key đã lưu trong Keychain.
    // Không mã hoá được thì main không giữ key nào: gửi key đang nằm trong hồ sơ như bản web
    const key = prof.key || (keysInKeychain() ? '' : getWebKey(aiCfg().profiles, p.id));
    const r = await connectCloud(p.id, key);
    if ('error' in r) return { ok: false, kind: r.kind, error: r.error };
    // Kết nối được nhưng tiến trình chính không mã hoá để lưu được: giữ key trong hồ sơ như bản web
    if (!r.stored && key) setKey(aiCfg().profiles, p.id, key);
    return { ok: true, models: r.models };
  }
  if (p.id === 'browser') return SpeechRec ? { ok: true, info: t('ai.test.browserOk') } : { ok: false, error: t('ai.test.browserNo') };
  try {
    // Ô địa chỉ trống hay mặc định trên desktop: kiểm whisper-server đóng gói. Câu lỗi (lưu vào pstatus, vào file sao lưu)
    // chỉ có máy và cổng, không có đường dẫn bí mật (#178)
    if (p.id === 'local-stt') { const url = whisperEndpoint(base, bundledWhisper()); const ok = await whisperPing(url); return ok ? { ok: true, info: t('ai.test.whisperOk') } : { ok: false, error: t('ai.err.cantReach', { url: esc(shownWhisperURL(url)) }) + ' ' + corsHelp(p.id, base) }; }
    // remote: model Ollama chạy ở ollama.com (#92), applyConnect cất vào profiles.ollama.remote
    if (p.id === 'ollama') { const d = await ollamaTags(base); const models = (d.models || []).map(m => m.name); return { ok: true, models, remote: remoteTagNames(d.models) }; }
    if (p.id === 'oai-local') { const d = await openaiModels(base); const models = (d.data || []).map(m => m.id).filter(Boolean); return { ok: true, models }; }
  } catch (e) {
    const status = (e as { status?: number } | null)?.status;
    if (status) return { ok: false, error: t('ai.test.serverError', { status }) };
    // Desktop không vướng CORS: không gọi được Ollama thường là máy chưa cài, nên chỉ đủ các bước cài
    if (p.id === 'ollama' && isDesktop()) return { ok: false, error: `<p>${t('ai.err.cantReach', { url: esc(base) })}</p>${ollamaSetupHtml(prof.model)}` };
    return { ok: false, error: t('ai.err.cantReach', { url: esc(base) }) + ' ' + corsHelp(p.id) };
  }
  return { ok: false, error: t('ai.test.unknown') };
}
export function pullHint(pid) {
  if (pid === 'ollama') return t('ai.pull.ollama');
  if (pid === 'oai-local') return t('ai.pull.lms');
  const p = [...STT_PROVIDERS, ...LLM_PROVIDERS].find(x => x.id === pid);
  return t('ai.pull.cloud', { provider: esc(p ? p.name : pid) });
}

/* ---------- Chọn model sau khi kết nối ----------
   Không có model mặc định: ô chọn model chỉ mở khi đã kết nối được và có danh sách model thật. */
const slotOf = p => (STT_PROVIDERS.some(x => x.id === p.id) ? 'stt' : 'llm');
const connectFirst = () => t('ai.connectFirst');
/** Ô chọn model có khoá không và vì sao. reason là HTML (lỗi kết nối có thể kèm hướng dẫn). */
export function modelLock(slot, p, prof, st): { locked: boolean; reason: string } {
  // Trình duyệt và whisper.cpp không có ô chọn model
  if (p.id === 'browser' || p.id === 'local-stt') return { locked: false, reason: '' };
  if (!st) return { locked: true, reason: connectFirst() };
  if (!st.ok) return { locked: true, reason: st.error || connectFirst() };
  // ok nhưng không có danh sách (ví dụ pstatus do một lần tóm tắt thành công ghi lại)
  if (!Array.isArray(st.models)) return { locked: true, reason: connectFirst() };
  if (!st.models.length) return { locked: true, reason: pullHint(p.id) };
  if (st.missing && !prof.model) return { locked: false, reason: t('ai.modelGone', { model: esc(st.missing) }) };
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
  return t('ai.localOnly.blocked', { model: esc(model), dest: esc(to) });
}
/** Câu báo model Ollama remote đã bị bỏ chọn khi bật Chỉ trên máy (privacy.blockedModel). HTML. */
export function blockedModelText(model: string) {
  return t('ai.localOnly.deselected', { model: esc(model), host: REMOTE_HOST_LABEL });
}
/** Câu báo khi câu trả lời của model trên máy dừng giữa chừng (llmChat ném kind 'stream', 'incomplete', 'length', 'filtered', #85).
    Chuỗi rỗng nếu không phải các loại này. HTML. */
export function streamErrorText(e, name = provOf('llm').name) {
  if (!e) return '';
  if (e.kind === 'stream') return t('ai.err.stream', { provider: esc(name), detail: e.body ? `: ${esc(e.body)}` : '' });
  if (e.kind === 'incomplete') return t('ai.err.incomplete', { provider: esc(name) });
  if (e.kind === 'length') return t('ai.err.length');
  if (e.kind === 'filtered') return t('ai.err.filtered', { provider: esc(name) });
  return '';
}
/** Lỗi của CLI agent (#213): câu cho người dùng, lệnh đăng nhập khi chưa đăng nhập, chữ lỗi của CLI trong Chi tiết thu gọn (#191).
    Nút Thử lại, Mở Model AI nằm ở chân hộp lỗi của người gọi. HTML. */
export function cliErrorHtml(e: Pick<CliError, 'message' | 'kind' | 'provider' | 'detail'>) { return `<p>${esc(e.message)}</p>${cliExtraHtml(e)}`; }
/** Phần sau câu lỗi CLI: lệnh đăng nhập (lỗi auth) và Chi tiết. Dùng cả trong bong bóng Hỏi đáp (ai/chat.ts). */
export function cliExtraHtml(e: Pick<CliError, 'kind' | 'provider' | 'detail'>) {
  const login = e.kind === 'auth' ? loginOf(e.provider) : '';
  return `${login ? `<p class="small">${t('ai.cli.loginCmd')} <code class="w-cmd">${esc(login)}</code></p>` : ''}${e.detail ? detailsHtml(`<pre class="w-err">${esc(e.detail)}</pre>`) : ''}`;
}
export function llmErrorHtml(e) {
  const pid = aiCfg().llm.provider;
  if (e && e.cli) return cliErrorHtml(e);
  // Nhà cung cấp đám mây: tiến trình chính đã phân loại lỗi, câu tiếng Việt đặt ở ai/cloud.ts
  if (e && e.cloud) return `<p>${esc(e.message)}</p>`;
  if (e && e.kind === 'local-only') return `<p>${localOnlyText(e.model, e.provider)}</p>`;
  // llmChat chặn trước khi gửi để Ollama không âm thầm cắt phần đầu lời thoại
  if (e && e.kind === 'ctx') return `<p>${t('ai.err.ctxTooLong', { tokens: e.tokens, max: e.max })}</p><p class="small">${t('ai.err.ctxFix')}</p>`;
  const cut = streamErrorText(e);
  if (cut) return `<p>${cut}</p>`;
  if (e && e.kind === 'http') {
    const nf = e.status === 404 || /not found|no such model|model/i.test(e.body || '');
    return `<p>${t('ai.err.httpHtml', { provider: esc(provOf('llm').name), status: e.status })}</p>${e.body ? `<pre class="w-err">${esc(e.body)}</pre>` : ''}${nf && pid === 'ollama' ? `<p class="small">${t('ai.err.ollamaNoModel', { model: esc(aiCfg().llm.model) })}</p>` : ''}`;
  }
  // #191: câu cho người dùng trước, địa chỉ và CORS trong Chi tiết thu gọn. Các bước cài Ollama là việc người dùng làm nên vẫn hiện
  const where = `<p>${t('ai.err.cantReachCode', { url: esc(llmBase()) })}</p>`;
  if (pid === 'ollama') return `<p>${unreachableText()}</p>${ollamaSetupHtml()}${detailsHtml(where + (isDesktop() ? '' : `<p class="small">${corsHelp(pid)}</p>`))}`;
  return `<p>${unreachableText()}</p>${detailsHtml(`${where}<p class="small">${corsHelp(pid)}</p>`)}`;
}
// Model tóm tắt mặc định là Ollama: máy mới thường chưa cài, nên chỉ đủ các bước thay vì chỉ bảo mở server.
// Desktop bỏ đoạn corsHelp vì bước 3 đã nói mở app Ollama rồi bấm Thử lại.
// Chưa chọn model thì chỉ ghi lệnh chung, không gợi ý model cụ thể nào.
function ollamaSetupHtml(model = aiCfg().llm.model) {
  return `<ol class="w-help"><li><strong>${t('ai.setup.install')}</strong><span>${t('ai.setup.download')}</span></li><li><strong>${t('ai.setup.pull')}</strong><code class="w-cmd">ollama pull ${model ? esc(model) : t('ai.setup.modelPlaceholder')}</code></li><li><strong>${t('ai.setup.open')}</strong></li></ol>`;
}
// Nhà cung cấp lạ (dữ liệu của bản mới hơn, #213 downgrade): không có hồ sơ, llmChat tự báo lỗi thay vì ném ở đây
export function useFor(provider, model) { const p = LLM_PROVIDERS.find(x => x.id === provider) || { id: provider, endpoint: '' }; const pr = profileOf(p); return { provider, model, endpoint: pr.endpoint, temperature: aiCfg().llm.temperature, prompt: aiCfg().llm.prompt }; }
