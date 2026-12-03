import { applyConnect, blockedModelText, isLocalLLM, llmLabel, modelLock, profileOf, provList, provOf, corsHelp, sttLabel, testProvider } from '../ai/providers';
import { aiCfg, DEFAULT_PROMPT } from '../config/ai';
import { isRemoteModel, REMOTE_HOST_LABEL } from '../config/defaults';
import { bundledWhisper, isDefaultWhisper, isDesktop, whisperEndpoint } from '../config/platform';
import { privCfg } from '../config/privacy';
import { recCfg } from '../config/recording';
import { $, esc, icon } from '../core/dom';
import { state, ui } from '../core/state';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { bridge } from '../platform/bridge';
import { keyMask, keysInKeychain } from '../platform/secrets';
import { render } from '../router';

/* ---------- Chỉ trên máy: luồng dữ liệu ---------- */
const FLOW = { local: ['badge-done', 'Trên máy'], cloud: ['badge-raw', 'Gửi ra ngoài'], mixed: ['badge-soon', 'Trên máy hoặc Google'] };
function flowBadge(flow) { const [c, t] = FLOW[flow] || FLOW.cloud; return `<span class="badge flow-badge ${c}">${t}</span>`; }

/* =====================================================================
   MODEL AI — cấu hình (kết quả AI vẫn là dữ liệu mẫu)
   ===================================================================== */
const LANG_NAME = { vi: 'Tiếng Việt', en: 'English', auto: 'Tự nhận diện' };
export let aiKeyVisible = { stt: false, llm: false };
// Đang chờ Kết nối: khối vẽ lại ở trạng thái Đang kiểm tra, ô model khoá cho tới khi có kết quả
const aiChecking = { stt: false, llm: false };
const NEW_KEY_ERR = 'Bấm Kết nối để kiểm tra và dùng key mới.';

/* ---------- Màn Model AI ---------- */
function aiStatusBadge(st, checking = false) {
  if (checking) return `<span class="badge badge-soon">${icon('refresh', 'icon icon-sm')}Đang kiểm tra</span>`;
  if (!st) return `<span class="badge badge-later">${icon('clock', 'icon icon-sm')}Chưa kết nối</span>`;
  if (!st.ok) return `<span class="badge badge-raw">${icon('alert', 'icon icon-sm')}Lỗi</span>`;
  return `<span class="badge badge-done">${icon('check', 'icon icon-sm')}Đã kết nối${Array.isArray(st.models) ? ` · ${st.models.length} model` : ''}</span>`;
}
// Bản web không có tiến trình chính để gọi API đám mây (ai/cloud.ts)
const needsDesktop = p => p.flow === 'cloud' && !bridge()?.ai;
const needsModel = p => p.id !== 'browser' && p.id !== 'local-stt';
/** Ô chọn model: chỉ mở khi đã kết nối và có danh sách model thật (modelLock); khoá thì ghi lý do ngay dưới ô. */
function modelSelect(id, name, p, lock, st, cur, found) {
  const hid = `${id}-hint`;
  if (lock.locked) {
    const why = needsDesktop(p) ? `Kết nối ${esc(p.name)} cần bản desktop Cú Nốt.` : st && !st.ok ? 'Chưa kết nối được, xem lỗi ở trên. Sửa rồi bấm Kết nối lại.' : lock.reason;
    return `<select class="input" id="${id}" name="${name}" disabled aria-describedby="${hid}"><option value="${esc(cur)}">${cur ? esc(cur) : 'Chọn model…'}</option></select><span class="hint" id="${hid}">${why}</span>`;
  }
  // Model đã chọn không còn trong danh sách: bỏ chọn, cảnh báo ngay trong ô
  const gone = cur && !found.includes(cur) ? cur : '';
  // Model Ollama chạy ở ollama.com (#92): ghi rõ gửi ra ngoài; Chỉ trên máy đang bật thì không chọn được
  const lo = privCfg().localOnly; const remote = m => isRemoteModel(aiCfg(), p.id, m);
  const blocked = lo && p.id === 'ollama' && !cur ? privCfg().blockedModel : '';
  const warn = gone ? `Model <code>${esc(gone)}</code> không còn trong danh sách. Chọn model khác.` : blocked ? blockedModelText(blocked) : lock.reason;
  const label = m => remote(m) ? `${m} · gửi ra ngoài (${REMOTE_HOST_LABEL})${lo ? ' · đang khoá' : ''}` : m;
  return `<select class="input" id="${id}" name="${name}"${warn ? ` aria-describedby="${hid}"` : ''}><option value="">Chọn model…</option>${found.map(m => `<option value="${esc(m)}" ${m === cur ? 'selected' : ''}${lo && remote(m) ? ' disabled' : ''}>${esc(label(m))}</option>`).join('')}</select>${warn ? `<div class="ai-err ai-model-warn" id="${hid}">${icon('alert', 'icon icon-sm')}<span>${warn}</span></div>` : ''}`;
}
/** Số model sau khi Kết nối: nhà cung cấp chạy trên máy tách model chạy ở ollama.com ra (#92), không gọi chúng là "trên máy" */
function modelCount(p, found: string[]) {
  if (p.flow !== 'local') return `${found.length} model`;
  const out = found.filter(m => isRemoteModel(aiCfg(), p.id, m)).length;
  return out ? `${found.length - out} model trên máy, ${out} model trên ${REMOTE_HOST_LABEL}` : `${found.length} model trên máy`;
}
export function renderAI() {
  const cfg = aiCfg(); const lo = privCfg().localOnly; const rc = recCfg();
  const advChangedFor = slot => slot === 'stt' ? (!!rc.vocab || privCfg().cloudSpeech !== 'ask') : (!!(cfg.llm.chat && cfg.llm.chat.on) || Number(cfg.llm.temperature) !== 0.3 || cfg.llm.prompt !== DEFAULT_PROMPT);
  const advOpenFor = slot => (ui.aiAdv && ui.aiAdv[slot] !== undefined) ? ui.aiAdv[slot] : advChangedFor(slot);
  const slotHtml = (slot, title, sub) => {
    // Desktop: ẩn Nhận dạng của trình duyệt (Web Speech không chạy trong Electron)
    const list = provList(slot).filter(x => !(isDesktop() && x.id === 'browser')); const active = provOf(slot); const did = (ui.aiDraft || {})[slot];
    const p = list.find(x => x.id === did) || active; const prof = profileOf(p);
    // Đang kiểm tra: chưa có kết quả mới, không hiện lỗi hay danh sách model của lần trước
    const checking = aiChecking[slot]; const st = checking ? null : cfg.pstatus[p.id];
    if (p.id === 'local-stt' && bundledWhisper()) prof.endpoint = whisperEndpoint(prof.endpoint, bundledWhisper());
    const isActive = p.id === active.id; const found = st && st.ok && Array.isArray(st.models) ? st.models : null;
    const lock = checking ? { locked: true, reason: 'Đang kiểm tra kết nối…' } : modelLock(slot, p, prof, st);
    const modelField = p.id === 'browser' ? ''
      : p.id === 'local-stt' ? `<div class="field"><span class="label">Model</span><p class="ai-static">Do lệnh chạy server quyết định qua tham số <code>-m</code>. Muốn đổi model, chạy lại server với file model khác.</p></div>`
      : `<div class="field" data-field="model"><label for="ai-${slot}-model">Model${found && found.length ? ` <span class="small muted">· ${modelCount(p, found)}</span>` : ''}</label>${modelSelect(`ai-${slot}-model`, 'model', p, lock, st, prof.model, found)}</div>`;
    const connectBtn = `<button type="button" class="btn" data-action="ai-test" data-slot="${slot}"${needsDesktop(p) ? ` disabled aria-describedby="ai-${slot}-connect-why"` : ''}${checking ? ' aria-busy="true" aria-disabled="true"' : ''}>${icon(checking ? 'refresh' : 'link', 'icon icon-sm')}${checking ? 'Đang kiểm tra…' : cfg.pstatus[p.id] ? 'Kết nối lại' : 'Kết nối'}</button>${needsDesktop(p) ? `<span class="small muted" id="ai-${slot}-connect-why">Cần bản desktop</span>` : ''}`;
    return `<section class="card ai-slot" aria-labelledby="ai-${slot}-title">
      <div class="ai-slot-head"><div class="od-stack" style="--od-gap:2px"><span class="eyebrow">${slot === 'stt' ? 'Bước 1' : 'Bước 2'}</span><h2 id="ai-${slot}-title">${title}</h2><span class="small muted">${sub}</span></div>
        <span class="od-stack" style="--od-gap:4px;align-items:flex-end"><span aria-live="polite">${aiStatusBadge(st, checking)}</span><span class="small muted od-nowrap">${isActive ? 'Đang dùng' : 'Chưa áp dụng'}</span></span></div>
      <ol class="ai-steps"><li><strong>Chọn nhà cung cấp</strong></li></ol>
      <div class="provider-grid" role="radiogroup" aria-label="Nhà cung cấp cho ${title}">${list.map(x => `<button type="button" class="option-card ${x.id === p.id ? 'is-selected' : ''} ${lo && x.flow === 'cloud' ? 'is-locked' : ''}" role="radio" aria-checked="${x.id === p.id}" data-action="ai-provider" data-slot="${slot}" data-value="${x.id}"><strong>${x.name}${x.id === active.id ? ' <span class="small">· đang dùng</span>' : ''}</strong><span>${x.desc}</span>${lo && x.flow === 'cloud' ? `<span class="badge flow-badge badge-later">${icon('lock-open', 'icon icon-xs')}Đang khoá</span>` : flowBadge(x.flow)}</button>`).join('')}</div>
      <form class="ai-form" data-form="ai" data-slot="${slot}" data-provider="${p.id}" novalidate>
        ${p.id === 'browser' ? '' : `<ol class="ai-steps" start="2"><li><strong>Kết nối</strong></li></ol>`}
        ${p.key ? `<div class="field" data-field="key"><label for="ai-${slot}-key">API key${prof.hasKey ? '' : '<span class="req" aria-hidden="true">*</span>'}</label><div class="key-row"><input class="input" id="ai-${slot}-key" name="key" type="${aiKeyVisible[slot] ? 'text' : 'password'}" value="" autocomplete="off"${prof.hasKey ? '' : ' aria-required="true"'} aria-describedby="ai-${slot}-key-hint ai-${slot}-key-err" placeholder="${prof.hasKey ? `Đã lưu key ${esc(keyMask(aiCfg().profiles, p.id))}` : `Dán API key của ${esc(p.name)}`}"><button type="button" class="btn btn-icon" data-action="ai-key-toggle" data-slot="${slot}" aria-label="${aiKeyVisible[slot] ? 'Ẩn key' : 'Hiện key'}">${icon(aiKeyVisible[slot] ? 'x' : 'search', 'icon icon-sm')}</button>${prof.hasKey ? `<button type="button" class="btn" data-action="ai-key-remove" data-slot="${slot}" data-provider="${p.id}">${icon('trash', 'icon icon-sm')}Xoá key</button>` : ''}</div><span class="hint" id="ai-${slot}-key-hint">${prof.hasKey ? `${esc(prof.hint)}. ` : ''}${keysInKeychain() ? 'Lưu trong Keychain của máy.' : isDesktop() ? 'Mỗi nhà cung cấp lưu key riêng, chỉ trên máy này.' : 'Mỗi nhà cung cấp lưu key riêng, chỉ trong trình duyệt trên máy này.'}</span><span class="error" id="ai-${slot}-key-err">${icon('alert', 'icon icon-sm')}<span data-key-err>Cần API key để dùng ${p.name}.</span></span></div>` : ''}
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
          ${(() => { const ch = cfg.llm.chat || {}; return `<div class="ai-chat">
              <label class="switch"><input type="checkbox" name="chatOn" data-action="chat-on" ${ch.on ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>Dùng model khác cho Hỏi đáp</strong><span>Tóm tắt nên dùng model lớn cho chính xác, hỏi đáp dùng model nhỏ cho nhanh</span></span></label>
              <div class="field" id="ai-chat-model-wrap" ${ch.on ? '' : 'hidden'}><label for="ai-chat-model">Model cho Hỏi đáp</label>${modelSelect('ai-chat-model', 'chatModel', p, { ...lock, reason: lock.locked ? lock.reason : st && st.chatMissing && !ch.model ? `Model <code>${esc(st.chatMissing)}</code> không còn trong danh sách. Chọn model khác.` : '' }, st, ch.model || '', found)}</div>
            </div>`; })()}
          <div class="field"><label for="ai-llm-temp">Độ sáng tạo: <span id="ai-temp-val">${cfg.llm.temperature}</span></label><input class="range" id="ai-llm-temp" name="temperature" type="range" min="0" max="1" step="0.1" value="${cfg.llm.temperature}"><span class="hint">Thấp: bám sát lời thoại. Cao: diễn đạt tự do hơn.</span></div>
          <div class="field"><label for="ai-llm-prompt">Câu lệnh tóm tắt</label><textarea class="input" id="ai-llm-prompt" name="prompt" rows="4">${esc(cfg.llm.prompt)}</textarea><div><button type="button" class="btn btn-sm btn-ghost" data-action="ai-prompt-reset">${icon('refresh', 'icon icon-sm')}Điền lại câu lệnh gốc</button></div></div>
          </div></details>`}
        <div class="od-cluster" style="--od-gap:8px">${connectBtn}<button type="submit" class="btn btn-primary">${icon('check', 'icon icon-sm')}${isActive ? 'Lưu' : 'Lưu và dùng ' + esc(p.name)}</button>${!isActive ? `<button type="button" class="btn btn-ghost" data-action="ai-draft-cancel" data-slot="${slot}">Huỷ</button>` : ''}</div>
      </form>
    </section>`;
  };
  // Model Ollama chạy ở ollama.com (#92) gửi lời thoại ra ngoài dù nhà cung cấp là Ollama
  const llmRemote = isRemoteModel(cfg, cfg.llm.provider, cfg.llm.model) || !!(cfg.llm.chat && cfg.llm.chat.on && isRemoteModel(cfg, cfg.llm.provider, cfg.llm.chat.model));
  const realLlm = isLocalLLM() && !llmRemote;
  // Lời thoại chỉ qua Trình duyệt hoặc whisper.cpp (OpenAI, Deepgram ẩn): luôn chạy thật.
  // Tóm tắt và hỏi đáp qua OpenAI, Anthropic, Google gọi API thật ở tiến trình chính (ai/cloud.ts): dữ liệu rời máy, tính phí theo tài khoản.
  const llmNote = () => { if (llmRemote) return `gửi lời thoại lên ${REMOTE_HOST_LABEL}`; const p = provOf('llm'); const st = cfg.pstatus[p.id]; return st && st.ok ? `gọi thật, gửi lời thoại lên ${esc(p.name)} và tính phí theo tài khoản` : 'chưa kết nối'; };
  return `<section class="screen" aria-labelledby="ai-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">Tuỳ chỉnh AI</span><h1 id="ai-title">Model AI</h1><p class="muted">Chọn model chuyển giọng nói thành chữ và model tóm tắt.</p></div></div>
    <div class="card local-bar"><label class="switch"><input type="checkbox" data-action="setting-toggle" data-key="privacy.localOnly" ${lo ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>Chỉ trên máy</strong><span>${lo ? 'Đang khoá các model gửi dữ liệu ra ngoài' : 'Đang cho phép model trên mạng. Dữ liệu sẽ được gửi tới nhà cung cấp'}</span></span></label></div>
    <p class="small muted ai-real-note">${isDesktop() ? 'Chạy thật: whisper.cpp đi kèm app, Ollama, LM Studio' : 'Chạy thật: Chrome, whisper.cpp, Ollama, LM Studio'} · OpenAI, Anthropic, Google: tóm tắt và hỏi đáp gọi thật${isDesktop() ? '' : ' ở bản desktop'}, lời thoại và ghi chú gửi lên nhà cung cấp, tính phí theo tài khoản.</p>
    <ol class="ai-flow" aria-label="Model đang dùng ở đâu">
      <li><span class="vs-icon" aria-hidden="true">${icon('mic')}</span><span class="od-field"><strong>Ghi âm → Lời thoại</strong><span>${esc(sttLabel())} · chạy thật</span></span></li>
      <li><span class="vs-icon" aria-hidden="true">${icon('sparkles')}</span><span class="od-field"><strong>Tóm tắt và Hỏi đáp</strong><span>${esc(llmLabel())}${cfg.llm.chat && cfg.llm.chat.on ? ` · hỏi đáp: ${esc(cfg.llm.chat.model)}` : ''} · ${realLlm ? 'chạy thật' : llmNote()}</span></span></li>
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
// Không ghi key ở đây: key chỉ được lưu khi Kết nối thành công (tiến trình chính, hoặc testProvider khi không mã hoá được)
function keepProfile(p, prof) { const a = aiCfg(); a.profiles[p.id] = { ...(a.profiles[p.id] || {}), model: prof.model, endpoint: keptEndpoint(p, prof.endpoint) }; }
// Ô model là select đã gắn combobox (core/select.ts): focus vào combobox; ô đang khoá thì focus nút Kết nối
function focusModel(f, slot) {
  const sel = f.model; const box = sel && $(`#${sel.id}-cb`);
  if (sel && !sel.disabled) { (box || sel).focus(); return; }
  const b = f.querySelector('[data-action="ai-test"]:not([disabled])') || f.querySelector(`#ai-${slot}-model-cb`); if (b) b.focus();
}
// Đặt chữ lỗi trước khi bật .has-error: overlays/fields.ts đọc chữ này cho trình đọc màn hình lúc lỗi hiện
function keyError(f, p, msg = `Cần API key để dùng ${p.name}.`) {
  const field = f.querySelector('[data-field="key"]'); const t = field.querySelector('[data-key-err]'); if (t) t.textContent = msg;
  field.classList.add('has-error'); f.key.focus();
}
export function saveAIForm(f) {
  const { slot, p, prof } = readAIForm(f); const c = aiCfg()[slot];
  if (p.key && !prof.key && !prof.hasKey) { keyError(f, p); return false; }
  // Key vừa dán chưa qua Kết nối: không lưu ngầm bỏ key. Kết nối thành công thì ô key đã được xoá trống
  if (p.flow === 'cloud' && !needsDesktop(p) && f.key && f.key.value.trim()) { keyError(f, p, NEW_KEY_ERR); return false; }
  if (needsModel(p) && !prof.model) {
    toast(f.model && !f.model.disabled ? 'Chọn model trước khi lưu.' : needsDesktop(p) ? `Kết nối ${p.name} cần bản desktop Cú Nốt.` : 'Bấm Kết nối để lấy danh sách model, rồi chọn model trước khi lưu.', 'error', 3500);
    focusModel(f, slot); return false;
  }
  // Chỉ trên máy (#92): không lưu model Ollama chạy ở ollama.com, kể cả model Hỏi đáp
  const chatPick = f.chatOn && f.chatOn.checked && f.chatModel ? f.chatModel.value.trim() : '';
  const out = [prof.model, chatPick].find(m => isRemoteModel(aiCfg(), p.id, m));
  if (privCfg().localOnly && out) { toast(`${esc(out)} gửi lời thoại tới ${REMOTE_HOST_LABEL}. Chọn model chạy trên máy, hoặc tắt Chỉ trên máy.`, 'error', 4500); focusModel(f, slot); return false; }
  keepProfile(p, prof);
  // Desktop: key chỉ nằm trong Keychain, không chép vào cấu hình lưu ở localStorage
  c.provider = p.id; c.model = prof.model; c.key = keysInKeychain() ? '' : profileOf(p).key; c.endpoint = keptEndpoint(p, prof.endpoint);
  if (f.temperature) c.temperature = +f.temperature.value;
  if (f.prompt) c.prompt = f.prompt.value.trim() || DEFAULT_PROMPT;
  if (f.chatOn) c.chat = { on: f.chatOn.checked && !!(f.chatModel && f.chatModel.value.trim()), model: f.chatModel ? f.chatModel.value.trim() : '' };
  aiCfg().status[slot] = aiCfg().pstatus[p.id] || null;
  if (slot === 'llm' && c.model) delete privCfg().blockedModel;
  ui.aiDraft = { ...(ui.aiDraft || {}), [slot]: null };
  save(); return true;
}
export async function aiTest(btn) {
  const slot = btn.dataset.slot; const f = $(`[data-form="ai"][data-slot="${slot}"]`); if (!f) return;
  if (aiChecking[slot]) return;
  const { p, prof } = readAIForm(f);
  if (p.key && !prof.key && !prof.hasKey) { keyError(f, p); return; }
  keepProfile(p, prof); save();
  // Vẽ lại ở trạng thái Đang kiểm tra (nút aria-busy, ô model khoá); key đã đọc vào prof, ô key vẽ lại trống
  aiChecking[slot] = true; render();
  let r;
  try { r = await testProvider(slot, p, prof); } finally { aiChecking[slot] = false; }
  // Không tự chọn model đầu: model cũ còn trong danh sách thì giữ, không thì để trống cho người dùng chọn
  const model = applyConnect(p, r, prof.model);
  save(); render();
  // Key đã được kiểm tra và lưu: xoá khỏi ô (morph giữ giá trị khi ô đang focus) để Lưu không bị chặn
  const keyIn = r.ok && $(`#ai-${slot}-key`) as HTMLInputElement; if (keyIn) keyIn.value = '';
  const n = Array.isArray(r.models) ? r.models.length : -1;
  toast(!r.ok ? (p.flow === 'cloud' ? r.error : 'Chưa kết nối được. Xem hướng dẫn ngay dưới ô địa chỉ.')
    : n < 0 ? `Đã kết nối ${p.name}.` : `Đã kết nối ${p.name}, tìm thấy ${n} model.${n && !model ? ' Chọn một model để dùng.' : ''}`, r.ok ? 'success' : 'error', 3500);
}
