import { isLocalLLM, llmLabel, profileOf, provList, provOf, pullHint, corsHelp, sttLabel, testProvider } from '../ai/providers';
import { aiCfg, DEFAULT_PROMPT } from '../config/ai';
import { bundledWhisper, isDefaultWhisper, isDesktop, whisperEndpoint } from '../config/platform';
import { privCfg } from '../config/privacy';
import { recCfg } from '../config/recording';
import { $, esc, icon } from '../core/dom';
import { state, ui } from '../core/state';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { keysInKeychain, setKey } from '../platform/secrets';
import { render } from '../router';

/* ---------- Chỉ trên máy: luồng dữ liệu ---------- */
const FLOW = { local: ['badge-done', 'Trên máy'], cloud: ['badge-raw', 'Gửi ra ngoài'], mixed: ['badge-soon', 'Trên máy hoặc Google'] };
function flowBadge(flow) { const [c, t] = FLOW[flow] || FLOW.cloud; return `<span class="badge flow-badge ${c}">${t}</span>`; }

/* =====================================================================
   MODEL AI — cấu hình (kết quả AI vẫn là dữ liệu mẫu)
   ===================================================================== */
const LANG_NAME = { vi: 'Tiếng Việt', en: 'English', auto: 'Tự nhận diện' };
export let aiKeyVisible = { stt: false, llm: false };

/* ---------- Màn Model AI ---------- */
function aiStatusBadge(st) {
  if (!st) return `<span class="badge badge-later">${icon('clock', 'icon icon-sm')}Chưa thử</span>`;
  if (!st.ok) return `<span class="badge badge-raw">${icon('alert', 'icon icon-sm')}Lỗi</span>`;
  if (st.sim) return `<span class="badge badge-soon">${icon('info', 'icon icon-sm')}Mô phỏng</span>`;
  return `<span class="badge badge-done">${icon('check', 'icon icon-sm')}Đã kết nối${Array.isArray(st.models) ? ` · ${st.models.length} model` : ''}</span>`;
}
export function renderAI() {
  const cfg = aiCfg(); const lo = privCfg().localOnly; const rc = recCfg();
  const advChangedFor = slot => slot === 'stt' ? (!!rc.vocab || privCfg().cloudSpeech !== 'ask') : (!!(cfg.llm.chat && cfg.llm.chat.on) || Number(cfg.llm.temperature) !== 0.3 || cfg.llm.prompt !== DEFAULT_PROMPT);
  const advOpenFor = slot => (ui.aiAdv && ui.aiAdv[slot] !== undefined) ? ui.aiAdv[slot] : advChangedFor(slot);
  const slotHtml = (slot, title, sub) => {
    // Desktop: ẩn Nhận dạng của trình duyệt (Web Speech không chạy trong Electron)
    const list = provList(slot).filter(x => !(isDesktop() && x.id === 'browser')); const active = provOf(slot); const did = (ui.aiDraft || {})[slot];
    const p = list.find(x => x.id === did) || active; const prof = profileOf(p); const st = cfg.pstatus[p.id];
    if (p.id === 'local-stt' && bundledWhisper()) prof.endpoint = whisperEndpoint(prof.endpoint, bundledWhisper());
    const isActive = p.id === active.id; const found = st && st.ok && Array.isArray(st.models) ? st.models : null;
    const modelField = p.id === 'browser' ? ''
      : p.id === 'local-stt' ? `<div class="field"><span class="label">Model</span><p class="ai-static">Do lệnh chạy server quyết định qua tham số <code>-m</code>. Muốn đổi model, chạy lại server với file model khác.</p></div>`
      : found ? (found.length ? `<div class="field"><label for="ai-${slot}-model">Model <span class="small muted">· ${found.length} model trên máy</span></label><select class="input" id="ai-${slot}-model" name="model">${(found.includes(prof.model) || !prof.model ? found : [prof.model, ...found]).map(m => `<option value="${esc(m)}" ${m === prof.model ? 'selected' : ''}>${esc(m)}${found.includes(m) ? '' : ' (không thấy trên máy)'}</option>`).join('')}</select></div>`
        : `<div class="field" data-field="model"><label for="ai-${slot}-model">Model</label><input class="input" id="ai-${slot}-model" name="model" value="${esc(prof.model)}"><span class="hint">${pullHint(p.id)}</span></div>`)
      : `<div class="field"><label for="ai-${slot}-model">Model</label><input class="input" id="ai-${slot}-model" name="model" list="ai-${slot}-models" value="${esc(prof.model)}" placeholder="${p.flow === 'local' ? 'Bấm Thử kết nối để lấy danh sách' : ''}"><datalist id="ai-${slot}-models">${p.models.map(m => `<option value="${esc(m)}">`).join('')}</datalist><span class="hint">${p.flow === 'local' ? 'Bấm Thử kết nối để lấy đúng danh sách model đã cài trên máy.' : 'Tên model theo tài liệu của nhà cung cấp.'}</span></div>`;
    return `<section class="card ai-slot" aria-labelledby="ai-${slot}-title">
      <div class="ai-slot-head"><div class="od-stack" style="--od-gap:2px"><span class="eyebrow">${slot === 'stt' ? 'Bước 1' : 'Bước 2'}</span><h2 id="ai-${slot}-title">${title}</h2><span class="small muted">${sub}</span></div>
        <span class="od-stack" style="--od-gap:4px;align-items:flex-end">${aiStatusBadge(st)}<span class="small muted od-nowrap">${isActive ? 'Đang dùng' : 'Chưa áp dụng'}</span></span></div>
      <ol class="ai-steps"><li><strong>Chọn nhà cung cấp</strong></li></ol>
      <div class="provider-grid" role="radiogroup" aria-label="Nhà cung cấp cho ${title}">${list.map(x => `<button type="button" class="option-card ${x.id === p.id ? 'is-selected' : ''} ${lo && x.flow === 'cloud' ? 'is-locked' : ''}" role="radio" aria-checked="${x.id === p.id}" data-action="ai-provider" data-slot="${slot}" data-value="${x.id}"><strong>${x.name}${x.id === active.id ? ' <span class="small">· đang dùng</span>' : ''}</strong><span>${x.desc}</span>${lo && x.flow === 'cloud' ? `<span class="badge flow-badge badge-later">${icon('lock-open', 'icon icon-xs')}Đang khoá</span>` : flowBadge(x.flow)}</button>`).join('')}</div>
      ${p.flow === 'cloud' ? `<p class="small ai-sim-note">${icon('info', 'icon icon-xs')}Bản này chưa gọi thật ${esc(p.name)}. Cấu hình được lưu, kết quả vẫn là dữ liệu mẫu.</p>` : ''}
      <form class="ai-form" data-form="ai" data-slot="${slot}" data-provider="${p.id}" novalidate>
        ${p.id === 'browser' ? '' : `<ol class="ai-steps" start="2"><li><strong>Kết nối</strong></li></ol>`}
        ${p.key ? `<div class="field" data-field="key"><label for="ai-${slot}-key">API key<span class="req" aria-hidden="true">*</span></label><div class="key-row"><input class="input" id="ai-${slot}-key" name="key" type="${aiKeyVisible[slot] ? 'text' : 'password'}" value="${esc(prof.key)}" autocomplete="off" placeholder="Dán API key của ${p.name}"><button type="button" class="btn btn-icon" data-action="ai-key-toggle" data-slot="${slot}" aria-label="${aiKeyVisible[slot] ? 'Ẩn key' : 'Hiện key'}">${icon(aiKeyVisible[slot] ? 'x' : 'search', 'icon icon-sm')}</button></div><span class="hint">${keysInKeychain() ? 'Lưu trong Keychain của máy.' : isDesktop() ? 'Mỗi nhà cung cấp lưu key riêng, chỉ trên máy này.' : 'Mỗi nhà cung cấp lưu key riêng, chỉ trong trình duyệt trên máy này.'}</span><span class="error">${icon('alert', 'icon icon-sm')}<span>Cần API key để dùng ${p.name}.</span></span></div>` : ''}
        ${p.endpoint ? `<div class="field"><label for="ai-${slot}-endpoint">Địa chỉ máy chủ</label><input class="input" id="ai-${slot}-endpoint" name="endpoint" value="${esc(prof.endpoint)}" placeholder="${p.endpoint}"><span class="hint">${corsHelp(p.id)}</span></div>` : ''}
        ${st && !st.ok ? `<div class="ai-err" role="alert">${icon('alert', 'icon icon-sm')}<div>${st.error}</div></div>` : st && st.ok && st.info ? `<p class="small muted">${esc(st.info)}</p>` : ''}
        ${p.id === 'browser' ? '' : `<ol class="ai-steps" start="3"><li><strong>${p.id === 'local-stt' ? 'Model' : 'Chọn model'}</strong></li></ol>`}
        ${modelField}
        ${slot === 'stt' ? `<div class="ai-linked">
            <div class="settings-row"><div class="od-field od-fill"><strong>Ngôn ngữ</strong><span>${LANG_NAME[state.settings.language] || 'Tiếng Việt'} · dùng chung cho mọi cách nhận dạng</span></div><a class="btn btn-sm btn-ghost od-fixed" href="#/settings#transcript">Đổi</a></div>
            <details class="policy ai-adv" data-adv="stt" ${advOpenFor('stt') ? 'open' : ''}><summary><span class="od-field od-fill"><strong>Nâng cao</strong><span>${p.id === 'browser' ? 'Nhận dạng qua Google' : 'Từ điển riêng'}${advChangedFor('stt') ? ' · đã chỉnh' : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary><div class="ai-adv-body">
            ${p.id === 'browser' ? `<div class="settings-row"><div class="od-field od-fill"><strong>Nhận dạng qua Google</strong><span>Khi máy chưa có gói nhận dạng</span></div><div class="od-fixed"><label class="sr-only" for="ai-cloud-speech">Nhận dạng qua Google</label><select class="input select-inline" id="ai-cloud-speech" data-action="setting-select" data-key="privacy.cloudSpeech">${[['ask', 'Hỏi mỗi lần'], ['always', 'Luôn cho phép'], ['never', 'Không, dùng mẫu']].map(([v, t]) => `<option value="${v}" ${privCfg().cloudSpeech === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>` : ''}
            ${p.id !== 'browser' ? `<div class="field"><label for="vocab-text">Từ điển riêng</label><textarea class="input" id="vocab-text" rows="2" placeholder="Mỗi dòng một từ">${esc(rc.vocab)}</textarea><span class="hint">${p.id === 'local-stt' ? 'Gửi kèm làm câu gợi ý cho whisper.cpp.' : 'Lưu cùng cấu hình.'}</span><div><button type="button" class="btn btn-sm btn-ghost" data-action="vocab-save">${icon('check', 'icon icon-sm')}Lưu từ điển</button></div></div>` : ''}
            </div></details>
          </div>`
          : `<details class="policy ai-adv" data-adv="llm" ${advOpenFor('llm') ? 'open' : ''}><summary><span class="od-field od-fill"><strong>Nâng cao</strong><span>Model riêng cho Hỏi đáp, độ sáng tạo, câu lệnh tóm tắt${advChangedFor('llm') ? ' · đã chỉnh' : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary><div class="ai-adv-body">
          ${(() => { const ch = cfg.llm.chat || {}; const list = found && found.length ? found : null; return `<div class="ai-chat">
              <label class="switch"><input type="checkbox" name="chatOn" data-action="chat-on" ${ch.on ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>Dùng model khác cho Hỏi đáp</strong><span>Tóm tắt nên dùng model lớn cho chính xác, hỏi đáp dùng model nhỏ cho nhanh</span></span></label>
              <div class="field" id="ai-chat-model-wrap" ${ch.on ? '' : 'hidden'}><label for="ai-chat-model">Model cho Hỏi đáp</label>${list ? `<select class="input" id="ai-chat-model" name="chatModel">${list.map(m => `<option value="${esc(m)}" ${m === ch.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>` : `<input class="input" id="ai-chat-model" name="chatModel" list="ai-chat-models" value="${esc(ch.model || '')}" placeholder="Ví dụ: qwen2.5:3b"><datalist id="ai-chat-models">${p.models.map(m => `<option value="${esc(m)}">`).join('')}</datalist><span class="hint">Bấm Thử kết nối để chọn từ danh sách model trên máy.</span>`}</div>
            </div>`; })()}
          <div class="field"><label for="ai-llm-temp">Độ sáng tạo: <span id="ai-temp-val">${cfg.llm.temperature}</span></label><input class="range" id="ai-llm-temp" name="temperature" type="range" min="0" max="1" step="0.1" value="${cfg.llm.temperature}"><span class="hint">Thấp: bám sát lời thoại. Cao: diễn đạt tự do hơn.</span></div>
          <div class="field"><label for="ai-llm-prompt">Câu lệnh tóm tắt</label><textarea class="input" id="ai-llm-prompt" name="prompt" rows="4">${esc(cfg.llm.prompt)}</textarea><div><button type="button" class="btn btn-sm btn-ghost" data-action="ai-prompt-reset">${icon('refresh', 'icon icon-sm')}Về câu lệnh gốc</button></div></div>
          </div></details>`}
        <div class="od-cluster" style="--od-gap:8px"><button type="button" class="btn" data-action="ai-test" data-slot="${slot}">${icon('link', 'icon icon-sm')}${st ? 'Thử lại' : 'Thử kết nối'}</button><button type="submit" class="btn btn-primary">${icon('check', 'icon icon-sm')}${isActive ? 'Lưu' : 'Lưu và dùng ' + esc(p.name)}</button>${!isActive ? `<button type="button" class="btn btn-ghost" data-action="ai-draft-cancel" data-slot="${slot}">Huỷ</button>` : ''}</div>
      </form>
    </section>`;
  };
  const realStt = provOf('stt').flow !== 'cloud'; const realLlm = isLocalLLM();
  return `<section class="screen" aria-labelledby="ai-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">Tuỳ chỉnh AI</span><h1 id="ai-title">Model AI</h1><p class="muted">Chọn model chuyển giọng nói thành chữ và model tóm tắt.</p></div></div>
    <div class="card local-bar"><label class="switch"><input type="checkbox" data-action="setting-toggle" data-key="privacy.localOnly" ${lo ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>Chỉ trên máy</strong><span>${lo ? 'Đang khoá các model gửi dữ liệu ra ngoài' : 'Đang cho phép model trên mạng. Dữ liệu sẽ được gửi tới nhà cung cấp'}</span></span></label></div>
    <p class="small muted ai-real-note">${isDesktop() ? 'Chạy thật: whisper.cpp đi kèm app, Ollama, LM Studio' : 'Chạy thật: Chrome, whisper.cpp, Ollama, LM Studio'} · Mô phỏng: OpenAI, Anthropic, Google, Deepgram (kết quả mẫu).</p>
    <ol class="ai-flow" aria-label="Model đang dùng ở đâu">
      <li><span class="vs-icon" aria-hidden="true">${icon('mic')}</span><span class="od-field"><strong>Ghi âm → Lời thoại</strong><span>${esc(sttLabel())} · ${realStt ? 'chạy thật' : 'mô phỏng'}</span></span></li>
      <li><span class="vs-icon" aria-hidden="true">${icon('sparkles')}</span><span class="od-field"><strong>Tóm tắt và Hỏi đáp</strong><span>${esc(llmLabel())}${cfg.llm.chat && cfg.llm.chat.on ? ` · hỏi đáp: ${esc(cfg.llm.chat.model)}` : ''} · ${realLlm ? 'chạy thật' : 'mô phỏng'}</span></span></li>
    </ol>
    <div class="ai-grid">${slotHtml('stt', 'Chuyển giọng nói thành chữ', 'Dùng khi ghi âm hoặc tải file lên')}${slotHtml('llm', 'Tóm tắt và hỏi đáp', 'Dùng cho Tóm tắt cuộc họp và Hỏi về cuộc họp')}</div>
  </section>`;
}
function readAIForm(f) {
  const slot = f.dataset.slot; const p = provList(slot).find(x => x.id === f.dataset.provider);
  const prof = profileOf(p);
  const out = { model: f.model ? f.model.value.trim() : prof.model, key: f.key ? f.key.value.trim() : prof.key, hasKey: prof.hasKey, endpoint: f.endpoint ? f.endpoint.value.trim() : prof.endpoint };
  return { slot, p, prof: out };
}
// Desktop: địa chỉ của whisper-server đóng gói không lưu lại (cổng có thể đổi giữa các lần mở app), để trống là dùng server đóng gói
const keptEndpoint = (p, e) => (p.id === 'local-stt' && bundledWhisper() && isDefaultWhisper(e, bundledWhisper()) ? '' : e);
function keepProfile(p, prof) { const a = aiCfg(); a.profiles[p.id] = { ...(a.profiles[p.id] || {}), model: prof.model, endpoint: keptEndpoint(p, prof.endpoint) }; if (prof.key || !prof.hasKey) setKey(a.profiles, p.id, prof.key); }
export function saveAIForm(f) {
  const { slot, p, prof } = readAIForm(f); const c = aiCfg()[slot];
  if (p.key && !prof.key && !prof.hasKey) { f.querySelector('[data-field="key"]').classList.add('has-error'); f.key.focus(); return false; }
  if (slot === 'llm' && !prof.model) { toast('Chọn hoặc gõ tên model trước khi lưu.', 'error', 3500); if (f.model) f.model.focus(); return false; }
  keepProfile(p, prof);
  // Desktop: key chỉ nằm trong Keychain, không chép vào cấu hình lưu ở localStorage
  c.provider = p.id; c.model = prof.model; c.key = keysInKeychain() ? '' : prof.key; c.endpoint = keptEndpoint(p, prof.endpoint);
  if (f.temperature) c.temperature = +f.temperature.value;
  if (f.prompt) c.prompt = f.prompt.value.trim() || DEFAULT_PROMPT;
  if (f.chatOn) c.chat = { on: f.chatOn.checked && !!(f.chatModel && f.chatModel.value.trim()), model: f.chatModel ? f.chatModel.value.trim() : '' };
  aiCfg().status[slot] = aiCfg().pstatus[p.id] || null;
  ui.aiDraft = { ...(ui.aiDraft || {}), [slot]: null };
  save(); return true;
}
export async function aiTest(btn) {
  const slot = btn.dataset.slot; const f = $(`[data-form="ai"][data-slot="${slot}"]`); if (!f) return;
  const { p, prof } = readAIForm(f);
  if (p.key && !prof.key && !prof.hasKey) { f.querySelector('[data-field="key"]').classList.add('has-error'); f.key.focus(); return; }
  keepProfile(p, prof); save();
  btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true');
  const r = await testProvider(slot, p, prof);
  aiCfg().pstatus[p.id] = { ...r, at: Date.now() };
  if (r.ok && Array.isArray(r.models) && r.models.length && !r.models.includes(prof.model)) aiCfg().profiles[p.id].model = r.models[0];
  save(); render();
  toast(!r.ok ? 'Chưa kết nối được. Xem hướng dẫn ngay dưới ô địa chỉ.' : r.sim ? `${p.name}: đã lưu key, kết nối là mô phỏng.` : Array.isArray(r.models) ? `Đã kết nối ${p.name}, tìm thấy ${r.models.length} model.` : `Đã kết nối ${p.name}.`, r.ok ? (r.sim ? 'info' : 'success') : 'error', 3500);
}
