import { applyConnect, blockedModelText, endpointHint, isLocalLLM, llmLabel, modelLock, profileOf, provList, provOf, sttLabel, testProvider } from '../ai/providers';
import { aiCfg, peekAI } from '../config/ai';
import { effectivePrompt, isDefaultPrompt } from '../ai/prompts';
import { CLI_DEFAULT_MODEL, isCli, isRemoteModel, REMOTE_HOST_LABEL } from '../config/defaults';
import { cliBridge, cliListed, loadCli } from '../ai/cli';
import { bundledWhisper, isDefaultWhisper, isDesktop, shownWhisperURL } from '../config/platform';
import { privCfg } from '../config/privacy';
import { recCfg } from '../config/recording';
import { $, esc, icon } from '../core/dom';
import { settle } from '../core/morph';
import { state, ui } from '../core/state';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { bridge } from '../platform/bridge';
import { keyMask, keysInKeychain, keyUnreadable } from '../platform/secrets';
import { aiPage, render } from '../router';
import { getLocale, LANGUAGE_NAMES, t } from '../i18n';
import { hasModelManager, modelsTableHtml } from '../desktop/whisper-models';
import { models, onModels } from '../desktop/model-status';
import { agentsAvailable, agentsSection } from '../agents/view';
import { diarizeStatusHtml } from '../desktop/diarize-models';

/* ---------- Chỉ trên máy: luồng dữ liệu ---------- */
const flowBadges = () => ({ local: ['badge-done', t('aiScreen.flow.local')], cloud: ['badge-raw', t('aiScreen.flow.cloud')], mixed: ['badge-soon', t('aiScreen.flow.mixed')] });
function flowBadge(flow) { const FLOW = flowBadges(); const [c, txt] = FLOW[flow] || FLOW.cloud; return `<span class="badge flow-badge ${esc(c)}">${txt}</span>`; }

/* =====================================================================
   MODEL AI — cấu hình (kết quả AI vẫn là dữ liệu mẫu)
   ===================================================================== */
// Tên ngôn ngữ theo giao diện ("Tiếng Anh", không phải tên gọi của ô chọn "English", #177). Tên đứng đầu dòng gợi ý nên viết hoa chữ đầu.
const langName = (l: string) => {
  const name = l === 'auto' ? t('aiScreen.langAuto') : t(`editor.lang.name.${l === 'en' ? 'en' : 'vi'}`);
  return name.charAt(0).toLocaleUpperCase(getLocale()) + name.slice(1);
};
export let aiKeyVisible = { stt: false, llm: false };
// Đang chờ Kết nối: khối vẽ lại ở trạng thái Đang kiểm tra, ô model khoá cho tới khi có kết quả
const aiChecking = { stt: false, llm: false };

/* ---------- Màn Model AI ---------- */
function aiStatusBadge(st, checking = false, ready = false) {
  if (checking) return `<span class="badge badge-soon">${icon('refresh', 'icon icon-sm')}${t('aiScreen.status.checking')}</span>`;
  if (!st && ready) return `<span class="badge badge-done">${icon('check', 'icon icon-sm')}${t('aiScreen.status.ready')}</span>`;
  if (!st) return `<span class="badge badge-later">${icon('clock', 'icon icon-sm')}${t('aiScreen.status.notConnected')}</span>`;
  if (!st.ok) return `<span class="badge badge-raw">${icon('alert', 'icon icon-sm')}${t('aiScreen.status.error')}</span>`;
  return `<span class="badge badge-done">${icon('check', 'icon icon-sm')}${Array.isArray(st.models) ? t('aiScreen.status.connectedModels', { count: st.models.length }) : t('aiScreen.status.connected')}</span>`;
}
/** Thẻ whisper.cpp (#226): bản có sẵn (có binary, ô địa chỉ trống hay mặc định) và đã có model thì "Sẵn sàng", không chờ lần chép lời
    đầu. Server chạy theo nhu cầu (#88) nên chưa chạy không phải lỗi. Server người dùng tự chạy thì vẫn chờ bấm Kết nối. */
export function bundledReady(endpoint: string) {
  const b = bundledWhisper();
  return !!b && isDefaultWhisper(endpoint, b) && !!models.list?.ready;
}
// Danh sách model đọc xong sau khi màn đã vẽ (hay vừa tải hay xoá model): chỉ vá nhãn trạng thái, không vẽ lại màn (chữ đang gõ còn nguyên)
onModels(() => {
  const el = $('#ai-stt-status'); if (!el || aiChecking.stt) return;
  // Sự kiện tiến độ tải tới 4 lần mỗi giây: đọc bằng peekAI(), không qua aiCfg() (có thể lưu cả kho)
  const a = peekAI(); if (((ui.aiDraft || {}).stt || a.stt.provider) !== 'local-stt') return;
  const html = aiStatusBadge(a.pstatus['local-stt'], false, bundledReady(a.profiles['local-stt']?.endpoint || ''));
  // So với chuỗi đã ghi lần trước, không so innerHTML: trình duyệt đọc lại <use/> thành <use></use> nên luôn khác,
  // và mỗi lần thay node trong vùng aria-live thì trình đọc màn hình đọc lại (review #228)
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
});
// Bản web không có tiến trình chính để gọi API đám mây (ai/cloud.ts)
// CLI agent (#213) chạy ở tiến trình chính qua bridge().cliLlm
const needsDesktop = p => (isCli(p.id) ? !cliBridge() : p.flow === 'cloud' && !bridge()?.ai);
const needsModel = p => p.id !== 'browser' && p.id !== 'local-stt';
/** Ô chọn model: chỉ mở khi đã kết nối và có danh sách model thật (modelLock); khoá thì ghi lý do ngay dưới ô. */
function modelSelect(id, name, p, lock, st, cur, found) {
  const hid = `${id}-hint`;
  if (lock.locked) {
    const why = needsDesktop(p) ? t('aiScreen.needsDesktop', { provider: esc(p.name) }) : st && !st.ok ? t('aiScreen.connectFailed') : lock.reason;
    return `<select class="input" id="${esc(id)}" name="${esc(name)}" disabled aria-describedby="${esc(hid)}"><option value="${esc(cur)}">${cur ? esc(cur) : t('aiScreen.pickModel')}</option></select><span class="hint" id="${esc(hid)}">${why}</span>`;
  }
  // Model đã chọn không còn trong danh sách: bỏ chọn, cảnh báo ngay trong ô
  const gone = cur && !found.includes(cur) ? cur : '';
  // Model Ollama chạy ở ollama.com (#92): ghi rõ gửi ra ngoài; Chỉ trên máy đang bật thì không chọn được
  const lo = privCfg().localOnly; const remote = m => isRemoteModel(aiCfg(), p.id, m);
  const blocked = lo && p.id === 'ollama' && !cur ? privCfg().blockedModel : '';
  const warn = gone ? t('aiScreen.modelGone', { model: esc(gone) }) : blocked ? blockedModelText(blocked) : lock.reason;
  const label = m => remote(m) ? m + t('aiScreen.remoteSuffix', { host: REMOTE_HOST_LABEL }) + (lo ? t('aiScreen.lockedSuffix') : '') : isCli(p.id) && m === CLI_DEFAULT_MODEL ? t('aiScreen.cliDefault') : m;
  return `<select class="input" id="${esc(id)}" name="${esc(name)}"${warn ? ` aria-describedby="${esc(hid)}"` : ''}><option value="">${t('aiScreen.pickModel')}</option>${found.map(m => `<option value="${esc(m)}" ${m === cur ? 'selected' : ''}${lo && remote(m) ? ' disabled' : ''}>${esc(label(m))}</option>`).join('')}</select>${warn ? `<div class="ai-err ai-model-warn" id="${esc(hid)}">${icon('alert', 'icon icon-sm')}<span>${warn}</span></div>` : ''}`;
}
/** Số model sau khi Kết nối: nhà cung cấp chạy trên máy tách model chạy ở ollama.com ra (#92), không gọi chúng là "trên máy" */
function modelCount(p, found: string[]) {
  if (p.flow !== 'local') return t('aiScreen.count.all', { count: found.length });
  const out = found.filter(m => isRemoteModel(aiCfg(), p.id, m)).length;
  return out ? t('aiScreen.count.split', { local: found.length - out, remote: out, host: REMOTE_HOST_LABEL }) : t('aiScreen.count.local', { count: found.length });
}
/** Câu "dữ liệu rời máy" của model tóm tắt và hỏi đáp, rỗng khi model chạy trên máy (#189: trước nằm ở dải luồng dữ liệu ai-flow).
    Model Ollama chạy ở ollama.com (#92) gửi lời thoại ra ngoài dù nhà cung cấp là Ollama. OpenAI, Anthropic, Google gọi API thật ở
    tiến trình chính (ai/cloud.ts): dữ liệu rời máy, tính phí theo tài khoản; chưa kết nối thì trạng thái đã nói, không thêm câu. */
export function llmDataNote() {
  const cfg = aiCfg();
  const remote = isRemoteModel(cfg, cfg.llm.provider, cfg.llm.model) || !!(cfg.llm.chat && cfg.llm.chat.on && isRemoteModel(cfg, cfg.llm.provider, cfg.llm.chat.model));
  if (remote) return t('aiScreen.llmNote.remote', { host: REMOTE_HOST_LABEL });
  if (isLocalLLM()) return '';
  const p = provOf('llm'); const st = cfg.pstatus[p.id];
  if (st && st.ok && isCli(p.id)) return t('aiScreen.llmNote.cli', { provider: esc(p.name), vendor: esc((p as { vendor?: string }).vendor || p.name) });
  return st && st.ok ? t('aiScreen.llmNote.cloud', { provider: esc(p.name) }) : '';
}
export function renderAI() {
  // CLI agent (#213): dò lúc mở màn này lần đầu (dùng chung kết quả dò với Agent trên máy), xong thì vẽ lại để hiện thẻ CLI
  if (cliBridge() && !cliListed()) void loadCli().then(l => { if (l.length && aiPage()) render(); });
  const cfg = aiCfg(); const lo = privCfg().localOnly; const rc = recCfg();
  const advChangedFor = slot => slot === 'stt' ? (!!rc.vocab || privCfg().cloudSpeech !== 'ask') : (!!(cfg.llm.chat && cfg.llm.chat.on) || Number(cfg.llm.temperature) !== 0.3 || !isDefaultPrompt(cfg.llm.prompt));
  const advOpenFor = slot => (ui.aiAdv && ui.aiAdv[slot] !== undefined) ? ui.aiAdv[slot] : advChangedFor(slot);
  const slotHtml = (slot, title, sub) => {
    // Desktop: ẩn Nhận dạng của trình duyệt (Web Speech không chạy trong Electron)
    const list = provList(slot).filter(x => !(isDesktop() && x.id === 'browser')); const active = provOf(slot); const did = (ui.aiDraft || {})[slot];
    const p = list.find(x => x.id === did) || active; const prof = profileOf(p);
    // Đang kiểm tra: chưa có kết quả mới, không hiện lỗi hay danh sách model của lần trước
    const checking = aiChecking[slot]; const st = checking ? null : cfg.pstatus[p.id];
    // whisper.cpp đóng gói (desktop): ô địa chỉ để trống, gợi ý chỉ máy và cổng; địa chỉ thật có đường dẫn bí mật (#77) không hiện ra màn hình (#178)
    const bundledDefault = p.id === 'local-stt' && !!bundledWhisper() && isDefaultWhisper(prof.endpoint, bundledWhisper());
    if (bundledDefault) prof.endpoint = '';
    const isActive = p.id === active.id; const found = st && st.ok && Array.isArray(st.models) ? st.models : null;
    const lock = checking ? { locked: true, reason: t('aiScreen.checkingConn') } : modelLock(slot, p, prof, st);
    const modelField = p.id === 'browser' ? ''
      : p.id === 'local-stt' ? (hasModelManager() && !(prof.endpoint && !isDefaultWhisper(prof.endpoint, bundledWhisper())) ? `<div class="field"><span class="label">${t('aiScreen.modelLabel')}</span>${modelsTableHtml()}</div>` : `<div class="field"><span class="label">${t('aiScreen.modelLabel')}</span><p class="ai-static">${t('aiScreen.localSttModel')}</p></div>`)
      : `<div class="field" data-field="model"><label for="ai-${esc(slot)}-model">${t('aiScreen.modelLabel')}${found && found.length ? ` <span class="small muted">· ${modelCount(p, found)}</span>` : ''}</label>${modelSelect(`ai-${slot}-model`, 'model', p, lock, st, prof.model, found)}</div>`;
    const connectBtn = `<button type="button" class="btn" data-action="ai-test" data-slot="${esc(slot)}"${needsDesktop(p) ? ` disabled aria-describedby="ai-${esc(slot)}-connect-why"` : ''}${checking ? ' aria-busy="true" aria-disabled="true"' : ''}>${icon(checking ? 'refresh' : 'link', 'icon icon-sm')}${checking ? t('aiScreen.connect.checking') : cfg.pstatus[p.id] ? t('aiScreen.connect.again') : t('aiScreen.connect.button')}</button>${needsDesktop(p) ? `<span class="small muted" id="ai-${esc(slot)}-connect-why">${t('aiScreen.connect.needsDesktop')}</span>` : ''}`;
    return `<section class="card ai-slot" aria-labelledby="ai-${esc(slot)}-title">
      <div class="ai-slot-head"><div class="od-stack" style="--od-gap:2px"><h2 id="ai-${esc(slot)}-title">${title}</h2><span class="small muted">${sub}</span></div>
        <span class="od-stack" style="--od-gap:4px;align-items:flex-end"><span aria-live="polite"${p.id === 'local-stt' ? ' id="ai-stt-status"' : ''}>${aiStatusBadge(st, checking, p.id === 'local-stt' && bundledReady(prof.endpoint))}</span>${isActive ? '' : `<span class="small muted od-nowrap">${t('aiScreen.notApplied')}</span>`}</span></div>
      <ol class="ai-steps"><li><strong>${t('aiScreen.chooseProvider')}</strong></li></ol>
      <div class="provider-grid" role="radiogroup" aria-label="${t('aiScreen.providerGroup', { title })}">${list.map(x => `<button type="button" class="option-card ${x.id === p.id ? 'is-selected' : ''} ${lo && x.flow === 'cloud' ? 'is-locked' : ''}" role="radio" aria-checked="${x.id === p.id}" data-action="ai-provider" data-slot="${esc(slot)}" data-value="${esc(x.id)}"><strong>${x.name}${x.id === active.id ? ` <span class="in-use-tag">${t('aiScreen.inUseTag')}</span>` : ''}</strong><span>${x.desc}</span>${lo && x.flow === 'cloud' ? `<span class="badge flow-badge badge-later">${icon('lock-open', 'icon icon-xs')}${t('aiScreen.locked')}</span>` : flowBadge(x.flow)}</button>`).join('')}</div>
      <form class="ai-form" data-form="ai" data-slot="${esc(slot)}" data-provider="${esc(p.id)}" novalidate>
        ${p.id === 'browser' ? '' : `<ol class="ai-steps" start="2"><li><strong>${t('aiScreen.connect.button')}</strong></li></ol>`}
        ${p.key ? `<div class="field" data-field="key"><label for="ai-${esc(slot)}-key">API key${prof.hasKey ? '' : '<span class="req" aria-hidden="true">*</span>'}</label><div class="key-row"><input class="input" id="ai-${esc(slot)}-key" name="key" type="${aiKeyVisible[slot] ? 'text' : 'password'}" value="" autocomplete="off"${prof.hasKey ? '' : ' aria-required="true"'} aria-describedby="ai-${esc(slot)}-key-hint ai-${esc(slot)}-key-err" placeholder="${prof.hasKey ? t('aiScreen.key.saved', { mask: esc(keyMask(aiCfg().profiles, p.id)) }) : t('aiScreen.key.paste', { provider: esc(p.name) })}"><button type="button" class="btn btn-icon" data-action="ai-key-toggle" data-slot="${esc(slot)}" aria-label="${aiKeyVisible[slot] ? t('aiScreen.key.hide') : t('aiScreen.key.show')}">${icon(aiKeyVisible[slot] ? 'x' : 'search', 'icon icon-sm')}</button>${prof.hasKey ? `<button type="button" class="btn" data-action="ai-key-remove" data-slot="${esc(slot)}" data-provider="${esc(p.id)}">${icon('trash', 'icon icon-sm')}${t('aiScreen.key.remove')}</button>` : ''}</div><span class="hint" id="ai-${esc(slot)}-key-hint">${prof.hasKey ? `${esc(prof.hint)}. ` : keyUnreadable(p.id) ? `<strong data-key-unreadable>${t('aiScreen.key.unreadable')}</strong> ` : ''}${keysInKeychain() ? t('aiScreen.key.keychain') : isDesktop() ? t('aiScreen.key.desktop') : t('aiScreen.key.web')}</span><span class="error" id="ai-${esc(slot)}-key-err">${icon('alert', 'icon icon-sm')}<span data-key-err>${t('aiScreen.key.required', { provider: esc(p.name) })}</span></span></div>` : ''}
        ${p.endpoint ? `<div class="field"><label for="ai-${esc(slot)}-endpoint">${t('aiScreen.endpoint')}</label><input class="input" id="ai-${esc(slot)}-endpoint" name="endpoint" value="${esc(prof.endpoint)}" placeholder="${esc(bundledDefault ? shownWhisperURL(bundledWhisper()) : p.endpoint)}"><span class="hint">${endpointHint(p.id, prof.endpoint)}</span></div>` : ''}
        ${st && !st.ok ? `<div class="ai-err" role="alert">${icon('alert', 'icon icon-sm')}<div>${st.error}</div></div>` : st && st.ok && st.info ? `<p class="small muted">${esc(st.info)}</p>` : ''}
        ${p.id === 'browser' ? '' : `<ol class="ai-steps" start="3"><li><strong>${p.id === 'local-stt' ? t('aiScreen.modelLabel') : t('aiScreen.chooseModel')}</strong></li></ol>`}
        ${modelField}
        ${slot === 'stt' ? `<div class="ai-linked">
            <div class="settings-row"><div class="od-field od-fill"><strong>${t('aiScreen.lang.title')}</strong><span>${t('aiScreen.lang.hint', { lang: langName(state.settings.language) })}</span></div><a class="btn btn-sm btn-ghost od-fixed" href="#/settings#ai">${t('aiScreen.lang.change')}</a></div>
            <details class="policy ai-adv" data-adv="stt" ${advOpenFor('stt') ? 'open' : ''}><summary><span class="od-field od-fill"><strong>${t('aiScreen.advanced')}</strong><span>${p.id === 'browser' ? t('aiScreen.adv.google') : t('aiScreen.adv.vocab')}${advChangedFor('stt') ? t('aiScreen.advChanged') : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary><div class="ai-adv-body">
            ${p.id === 'browser' ? `<div class="settings-row"><div class="od-field od-fill"><strong>${t('aiScreen.adv.google')}</strong><span>${t('aiScreen.adv.googleHint')}</span></div><div class="od-fixed"><label class="sr-only" for="ai-cloud-speech">${t('aiScreen.adv.google')}</label><select class="input select-inline" id="ai-cloud-speech" data-action="setting-select" data-key="privacy.cloudSpeech">${[['ask', t('aiScreen.adv.ask')], ['always', t('aiScreen.adv.always')], ['never', t('aiScreen.adv.never')]].map(([v, txt]) => `<option value="${esc(v)}" ${privCfg().cloudSpeech === v ? 'selected' : ''}>${txt}</option>`).join('')}</select></div></div>` : ''}
            ${p.id !== 'browser' ? `<div class="field"><label for="vocab-text">${t('aiScreen.adv.vocab')}</label><textarea class="input" id="vocab-text" rows="2" placeholder="${t('aiScreen.vocab.placeholder')}">${esc(rc.vocab)}</textarea><span class="hint">${p.id === 'local-stt' ? t('aiScreen.vocab.hintLocal') : t('aiScreen.vocab.hintOther')}</span><div><button type="button" class="btn btn-sm btn-ghost" data-action="vocab-save">${icon('check', 'icon icon-sm')}${t('aiScreen.vocab.save')}</button></div></div>` : ''}
            </div></details>
          </div>`
          : `<details class="policy ai-adv" data-adv="llm" ${advOpenFor('llm') ? 'open' : ''}><summary><span class="od-field od-fill"><strong>${t('aiScreen.advanced')}</strong><span>${t('aiScreen.adv.llmHint')}${advChangedFor('llm') ? t('aiScreen.advChanged') : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary><div class="ai-adv-body">
          ${(() => { const ch = cfg.llm.chat || {}; return `<div class="ai-chat">
              <label class="switch"><input type="checkbox" name="chatOn" data-action="chat-on" ${ch.on ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>${t('aiScreen.chat.title')}</strong><span>${t('aiScreen.chat.hint')}</span></span></label>
              <div class="field" id="ai-chat-model-wrap" ${ch.on ? '' : 'hidden'}><label for="ai-chat-model">${t('aiScreen.chat.model')}</label>${modelSelect('ai-chat-model', 'chatModel', p, { ...lock, reason: lock.locked ? lock.reason : st && st.chatMissing && !ch.model ? t('aiScreen.modelGone', { model: esc(st.chatMissing) }) : '' }, st, ch.model || '', found)}</div>
            </div>`; })()}
          <div class="field"><label for="ai-llm-temp">${t('aiScreen.temp.label')} <span id="ai-temp-val">${cfg.llm.temperature}</span></label><input class="range" id="ai-llm-temp" name="temperature" type="range" min="0" max="1" step="0.1" value="${esc(cfg.llm.temperature)}"><span class="hint">${t('aiScreen.temp.hint')}</span></div>
          <div class="field"><label for="ai-llm-prompt">${t('aiScreen.prompt.label')}</label><textarea class="input" id="ai-llm-prompt" name="prompt" rows="4">${esc(effectivePrompt(cfg.llm.prompt, getLocale()))}</textarea><div><button type="button" class="btn btn-sm btn-ghost" data-action="ai-prompt-reset">${icon('refresh', 'icon icon-sm')}${t('aiScreen.prompt.reset')}</button></div></div>
          </div></details>`}
        <div class="od-cluster" style="--od-gap:8px">${connectBtn}<button type="submit" class="btn btn-primary">${icon('check', 'icon icon-sm')}${isActive ? t('common.save') : t('aiScreen.saveUse', { provider: esc(p.name) })}</button>${!isActive ? `<button type="button" class="btn btn-ghost" data-action="ai-draft-cancel" data-slot="${esc(slot)}">${t('common.cancel')}</button>` : ''}</div>
      </form>
    </section>`;
  };
  const note = llmDataNote();
  return `<section class="screen" aria-labelledby="ai-title">
    <div class="screen-head"><div class="od-stack"><a class="btn btn-sm btn-ghost crumb-back back-link" href="#/settings#ai">${icon('back', 'icon icon-sm')}${t('shell.nav.settings')}</a><h1 id="ai-title">${t('common.aiModels')}</h1><p class="muted">${t('aiScreen.lead')}</p></div></div>
    <div class="card local-bar"><label class="switch"><input type="checkbox" data-action="setting-toggle" data-key="privacy.localOnly" ${lo ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>${t('aiScreen.localOnly.title')}</strong><span>${lo ? t('aiScreen.localOnly.on') : t('aiScreen.localOnly.off')}</span></span></label></div>
    ${note ? `<p class="small muted ai-data-note" data-ai-note>${icon('info', 'icon icon-sm')}<span>${note}</span></p>` : ''}
    <div class="ai-grid">${slotHtml('stt', t('aiScreen.slot.sttTitle'), t('aiScreen.slot.sttSub'))}${slotHtml('llm', t('aiScreen.slot.llmTitle'), t('aiScreen.slot.llmSub'))}</div>
    ${agentsSection()}
  </section>`;
}
/* =====================================================================
   Cài đặt › Model AI (#189): ba dòng, mỗi dòng một trạng thái. Lưới nhà cung cấp, địa chỉ, key mở ở trang con #/settings/ai
   ===================================================================== */
/** Trạng thái của model đang dùng cho slot: Trình duyệt không cần kết nối nên Sẵn sàng; còn lại theo lần Kết nối gần nhất */
function slotStatus(slot: 'stt' | 'llm') {
  const p = provOf(slot);
  if (p.id === 'browser') return `<span class="badge badge-done" data-ai-status="${esc(slot)}">${icon('check', 'icon icon-sm')}${t('settings.ai.ready')}</span>`;
  return aiStatusBadge(aiCfg().pstatus[p.id]).replace('<span class="badge', `<span data-ai-status="${esc(slot)}" class="badge`);
}
type RowFn = (title: string, hint: string, control: string) => string;
type SwFn = (key: string, label: string, hint: string, checked: boolean) => string;
type SelFn = (id: string, key: string, label: string, opts: [string | number, string][], cur: unknown) => string;
export function aiSectionHtml(sw: SwFn, row: RowFn, sel: SelFn, language: string) {
  const cfg = aiCfg(); const lo = privCfg().localOnly; const rc = recCfg(); const note = llmDataNote();
  const chat = cfg.llm.chat && cfg.llm.chat.on && cfg.llm.chat.model ? ` · ${t('settings.ai.chatModel', { model: esc(cfg.llm.chat.model) })}` : '';
  const line = (label: string, slot: 'stt' | 'llm') => `<span class="ai-row-hint"><span>${label}</span>${slotStatus(slot)}</span>`;
  return `<section class="card settings-section" id="s-ai"><h2>${icon('sparkles')}${t('common.aiModels')}</h2>
    <div class="settings-row">${sw('privacy.localOnly', t('aiScreen.localOnly.title'), lo ? t('aiScreen.localOnly.on') : t('aiScreen.localOnly.off'), lo)}</div>
    <div class="settings-row" data-ai-row="stt"><div class="od-field"><strong>${t('settings.ai.stt')}</strong>${line(esc(sttLabel()), 'stt')}</div><div class="od-fixed">${sel('lang-select', 'language', t('settings.transcript.langLabel'), [['vi', LANGUAGE_NAMES.vi], ['en', LANGUAGE_NAMES.en], ['auto', t('settings.transcript.langAuto')]], language)}</div></div>
    <div class="settings-row" data-ai-row="llm"><div class="od-field"><strong>${t('settings.ai.llm')}</strong>${line(esc(llmLabel()) + chat, 'llm')}${note ? `<span class="small ai-row-note" data-ai-note>${icon('info', 'icon icon-sm')}${note}</span>` : ''}</div></div>
    ${isDesktop() ? `<div class="settings-row">${sw('recording.diarizeLocal', t('settings.transcript.diarizeTitle'), t('settings.transcript.diarizeHint'), rc.diarizeLocal)}${rc.diarizeLocal ? diarizeStatusHtml() : ''}</div>` : ''}
    ${agentsAvailable() ? row(t('agents.section.title'), t('settings.ai.agentsHint'), `<a class="btn btn-sm btn-ghost" href="#/settings/ai#ai-agents">${t('settings.ai.agentsOpen')}</a>`) : ''}
    <div class="settings-block-foot"><a class="btn btn-sm" href="#/settings/ai" id="ai-change">${icon('settings', 'icon icon-sm')}${t('settings.ai.change')}</a></div>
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
function keyError(f, p, msg = t('aiScreen.key.required', { provider: p.name })) {
  const field = f.querySelector('[data-field="key"]'); const errEl = field.querySelector('[data-key-err]'); if (errEl) errEl.textContent = msg;
  field.classList.add('has-error'); f.key.focus();
}
export function saveAIForm(f) {
  const { slot, p, prof } = readAIForm(f); const c = aiCfg()[slot];
  if (p.key && !prof.key && !prof.hasKey) { keyError(f, p); return false; }
  // Key vừa dán chưa qua Kết nối: không lưu ngầm bỏ key. Kết nối thành công thì ô key đã được xoá trống
  if (p.flow === 'cloud' && !needsDesktop(p) && f.key && f.key.value.trim()) { keyError(f, p, t('aiScreen.newKeyErr')); return false; }
  if (needsModel(p) && !prof.model) {
    toast(f.model && !f.model.disabled ? t('aiScreen.toast.pickModel') : needsDesktop(p) ? t('aiScreen.needsDesktop', { provider: esc(p.name) }) : t('aiScreen.toast.connectFirst'), 'error', 3500);
    focusModel(f, slot); return false;
  }
  // Chỉ trên máy (#92): không lưu model Ollama chạy ở ollama.com, kể cả model Hỏi đáp
  const chatPick = f.chatOn && f.chatOn.checked && f.chatModel ? f.chatModel.value.trim() : '';
  const out = [prof.model, chatPick].find(m => isRemoteModel(aiCfg(), p.id, m));
  if (privCfg().localOnly && out) { toast(t('aiScreen.toast.remoteBlocked', { model: esc(out), host: REMOTE_HOST_LABEL }), 'error', 4500); focusModel(f, slot); return false; }
  keepProfile(p, prof);
  // Desktop: key chỉ nằm trong Keychain, không chép vào cấu hình lưu ở localStorage
  c.provider = p.id; c.model = prof.model; c.key = keysInKeychain() ? '' : profileOf(p).key; c.endpoint = keptEndpoint(p, prof.endpoint);
  if (f.temperature) c.temperature = +f.temperature.value;
  // Prompt trống hay đúng bằng prompt mặc định (mọi ngôn ngữ) thì lưu '': tóm tắt dùng mặc định theo ngôn ngữ cuộc họp
  if (f.prompt) c.prompt = isDefaultPrompt(f.prompt.value) ? '' : f.prompt.value.trim();
  if (f.chatOn) c.chat = { on: f.chatOn.checked && !!(f.chatModel && f.chatModel.value.trim()), model: f.chatModel ? f.chatModel.value.trim() : '' };
  aiCfg().status[slot] = aiCfg().pstatus[p.id] || null;
  if (slot === 'llm' && c.model) delete privCfg().blockedModel;
  ui.aiDraft = { ...(ui.aiDraft || {}), [slot]: null };
  // Đã lưu: ô theo giá trị vừa lưu (bỏ khoảng trắng, prompt trống về mặc định), ô key trống
  settle(f.key, ''); settle(f.endpoint, c.endpoint); settle(f.prompt, effectivePrompt(c.prompt, getLocale()));
  save(); return true;
}
export async function aiTest(btn) {
  const slot = btn.dataset.slot; const f = $(`[data-form="ai"][data-slot="${esc(slot)}"]`); if (!f) return;
  if (aiChecking[slot]) return;
  const { p, prof } = readAIForm(f);
  if (p.key && !prof.key && !prof.hasKey) { keyError(f, p); return; }
  keepProfile(p, prof); save();
  // Key đã đọc vào prof: xoá khỏi ô để Lưu không bị chặn khi kết nối được; kết nối lỗi thì dán lại. Ô địa chỉ theo giá trị vừa lưu
  settle(f.key, ''); settle(f.endpoint, aiCfg().profiles[f.dataset.provider].endpoint);
  // Vẽ lại ở trạng thái Đang kiểm tra (nút aria-busy, ô model khoá)
  aiChecking[slot] = true; render();
  let r;
  try { r = await testProvider(slot, p, prof); } finally { aiChecking[slot] = false; }
  // Không tự chọn model đầu: model cũ còn trong danh sách thì giữ, không thì để trống cho người dùng chọn
  const model = applyConnect(p, r, prof.model);
  save(); render();
  const n = Array.isArray(r.models) ? r.models.length : -1;
  toast(!r.ok ? (isCli(p.id) ? t('aiScreen.toast.cliFailed', { provider: esc(p.name) }) : p.flow === 'cloud' ? r.error : t('aiScreen.toast.connectFailed'))
    : n < 0 ? t('aiScreen.toast.connected', { provider: esc(p.name) }) : t('aiScreen.toast.connectedModels', { provider: esc(p.name), count: n }) + (n && !model ? t('aiScreen.toast.pickOne') : ''), r.ok ? 'success' : 'error', 3500);
}
