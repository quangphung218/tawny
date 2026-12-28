import { autoProbe, probeLocal, quick, quickInUse } from '../ai/quick-setup';
import { sttLabel } from '../ai/providers';
import { aiCfg, peekAI } from '../config/ai';
import { bundledWhisper } from '../config/platform';
import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { downloadingModel, models, onModels, pct, recommendedModel, refreshModels, rowTotal, whisperModelMissingNow } from '../desktop/model-status';
import { modelErrText, modelPart } from '../desktop/model-text';
import { downloadRecommended } from '../desktop/whisper-models';
import { state } from '../core/state';
import { save } from '../data/save';
import { t } from '../i18n';
import { openModal } from '../overlays/modal';
import { mascot } from '../shell/widgets';
import { policyItems } from './settings';

/* =====================================================================
   ONBOARDING (#190): một màn chào thay cho 4 bước (Tên → Quyền riêng tư → Micro → AI).
   · Quyền riêng tư: 3 câu quan trọng nhất, link mở đủ chính sách (policyItems, như Cài đặt › Quyền riêng tư).
     Bấm "Bắt đầu dùng Tawny" là đồng ý: ob-finish ghi settings.policyAccepted như trước (events/click.ts).
   · Thử micro chuyển về Kiểm tra trước khi ghi (recording/precheck.ts), không còn ở đây.
   · Hai thẻ trạng thái tự dò: Lời thoại (whisper.cpp và model chép lời) và Tóm tắt (Ollama, LM Studio trên máy).
     Dò chạy nền, không khoá nút Bắt đầu. Kết quả dò chỉ vá hai thẻ tại chỗ (patchObStatus), không vẽ lại cả màn:
     ô tên đang gõ giữ nguyên chữ và focus.
   · Ngôn ngữ cuộc họp (#318, #321): chọn sẵn theo ngôn ngữ của máy, bấm chọn là lưu ngay.
   · Bản desktop chưa có model chép lời: màn hiện là tự tải model nên dùng (#321), thẻ Lời thoại báo phần trăm. Bấm Bắt đầu lúc nào cũng được.
   ===================================================================== */
export let ob: { name: string } = { name: '' };
let shown = false; // màn chào đang hiện: chỉ đặt focus vào ô tên và dò AI lần đầu vẽ, không mỗi lần vẽ lại

/** Về màn chào (sau Xoá toàn bộ dữ liệu): quên tên đang gõ và kết quả dò. */
export function resetOnboarding() { ob = { name: '' }; shown = false; quick.found = null; quick.checking = false; quick.seq++; }

/** Kết quả thiết lập, ghi vào settings.firstRun.setup lúc ob-finish. Micro không còn thử ở đây nên luôn là chưa thử. */
export function obSetup() { return { mic: 'skipped', ai: aiCfg().llm.model ? 'ok' : 'skipped' } as const; }

/** Tên ở ô nhập lúc bấm Bắt đầu: đọc thẳng từ ô (người dùng có thể bấm nút mà không Enter), không có ô thì lấy bản đã ghi. */
export function obName() { const inp = $('#ob-name') as HTMLInputElement | null; return (inp ? inp.value : ob.name).trim(); }

/* ---------- Thẻ Lời thoại ---------- */
/* Hàm vẽ đọc cấu hình bằng peekAI, không ghi kho. obSetup (lúc bấm Bắt đầu) vẫn dùng aiCfg. */
const wantsModel = () => !!bundledWhisper() && peekAI().stt.provider === 'local-stt';
function sttStatus() {
  if (wantsModel() && whisperModelMissingNow()) {
    const r = recommendedModel();
    if (r) {
      const going = r.state === 'downloading';
      const text = going ? t('onboarding.stt.getting', { part: modelPart(state.settings.language), pct: pct(r.have, rowTotal(r)) }) : r.error ? modelErrText(r.error) : t('onboarding.stt.needModel', { size: r.sizeMB });
      const btn = going ? '' : `<button type="button" class="btn btn-sm" data-action="wm-get">${icon('download', 'icon icon-sm')}${r.error ? t('common.retry') : r.state === 'partial' ? t('firstRun.model.resume') : t('firstRun.model.get')}</button>`;
      return { ok: false, text, btn };
    }
  }
  const a = peekAI(); const local = a.stt.provider === 'local-stt';
  return { ok: true, text: local ? t('onboarding.stt.ready', { name: esc(sttLabel(a)) }) : t('onboarding.stt.browser'), btn: '' };
}
let held = false;
/** Xoá toàn bộ dữ liệu vẽ màn chào trước khi tiến trình chính dọn xong, và bước dọn huỷ mọi lượt tải: giữ lại, dọn xong mới tải */
export function holdDownload(on: boolean) { held = on; if (!on && shown) void refreshModels().then(autoGet).catch(() => {}); }
/** Tự tải model nên dùng khi màn chào hiện (#321). Đã có model hay đang tải (mở lại app giữa chừng) thì không tải thêm. */
async function autoGet() {
  if (held || !wantsModel()) return;
  if (!models.list) await refreshModels();
  if (!held && wantsModel() && whisperModelMissingNow() && !downloadingModel()) await downloadRecommended();
}
/* ---------- Ngôn ngữ cuộc họp ---------- */
const LANGS = ['vi', 'en', 'ja', 'auto'] as const;
function langHtml() {
  return `<fieldset class="ob-lang"><legend>${t('onboarding.lang.label')}</legend><div class="src-grid ob-langs">${LANGS.map(l => { const on = state.settings.language === l;
    return `<label class="option-card src-card${on ? ' is-selected' : ''}"><input class="sr-only" type="radio" name="ob-lang" value="${esc(l)}" data-action="ob-lang"${on ? ' checked' : ''}><strong>${t(`onboarding.lang.${l}`)}</strong></label>`; }).join('')}</div></fieldset>`;
}
/** Chọn ngôn ngữ cuộc họp ở màn chào: như chọn trong Cài đặt, từ đây không đổi theo giao diện (#318). Vá tại chỗ, ô tên giữ chữ. */
export function setObLang(lang: string) {
  if (!(LANGS as readonly string[]).includes(lang)) return;
  delete state.settings.languageFollowsUi; state.settings.language = lang; save();
  document.querySelectorAll<HTMLInputElement>('.ob-langs input').forEach(i => { i.checked = i.value === lang; i.closest('.src-card')!.classList.toggle('is-selected', i.checked); });
  patchObStatus();
}
/* ---------- Thẻ Tóm tắt ---------- */
function llmStatus() {
  const using = quickInUse(peekAI());
  if (using) return { ok: true, text: t('onboarding.llm.using', { model: esc(using) }) };
  if (!autoProbe()) return { ok: false, text: t('onboarding.llm.web') };
  if (quick.checking || !quick.found) return { ok: false, text: t('onboarding.llm.checking') };
  const found = quick.found.filter(f => f.ok);
  if (!found.length) return { ok: false, text: t('onboarding.llm.none') };
  return { ok: true, text: t('onboarding.llm.found', { name: esc(found.map(f => f.name).join(', ')) }) };
}
function statInner(kind: 'stt' | 'llm') {
  const s = kind === 'stt' ? sttStatus() : { ...llmStatus(), btn: '' };
  const ic = s.ok ? icon('check', 'icon icon-sm') : icon(kind === 'stt' ? 'mic' : 'sparkles', 'icon icon-sm');
  return `<span class="ob-stat-icon${s.ok ? ' is-ok' : ''}" aria-hidden="true">${ic}</span><span class="od-field od-fill"><strong>${t(kind === 'stt' ? 'onboarding.stt.title' : 'onboarding.llm.title')}</strong><span class="small muted" role="status">${s.text}</span>${s.btn}</span>`;
}
/** Vá hai thẻ trạng thái tại chỗ khi kết quả dò hay tiến độ tải đổi. Nút đang có focus trong thẻ thì chỉ đổi chữ trạng thái. */
export function patchObStatus() {
  if (typeof document === 'undefined') return;
  for (const kind of ['stt', 'llm'] as const) {
    const el = document.getElementById('ob-' + kind); if (!el) continue;
    const next = document.createElement('div'); next.innerHTML = statInner(kind);
    const btn = el.querySelector('button'); const nBtn = next.querySelector('button');
    const status = el.querySelector('[role="status"]'); const nStatus = next.querySelector('[role="status"]');
    if (btn && btn === document.activeElement && nBtn && btn.textContent === nBtn.textContent && status && nStatus) { status.textContent = nStatus.textContent; continue; }
    if (el.innerHTML !== next.innerHTML) el.innerHTML = next.innerHTML;
  }
}
onModels(patchObStatus);

/** Hộp chính sách đầy đủ: cùng các mục với Cài đặt › Quyền riêng tư. */
export function obPolicyModal() {
  openModal({ title: t('onboarding.policyLabel'), size: 'modal-lg', body: `<ol class="policy-list">${policyItems().map(([ttl, d]) => `<li><strong>${ttl}</strong><span>${d}</span></li>`).join('')}</ol>`, foot: `<button type="button" class="btn" data-action="close-modal">${t('common.close')}</button>` });
}

export function renderOnboarding() {
  $('#app').classList.add('hidden'); $('#bottom-nav').classList.add('hidden'); $('#recbar-root').innerHTML = '';
  const root = $('#onboard-root');
  const facts = [['mic', 'onboarding.fact.mic'], ['info', 'onboarding.fact.tell']] as const;
  const body = `<div class="ob-head">${mascot('done')}<div class="od-stack" style="--od-gap:4px"><h1 id="ob-title">${t('onboarding.hello')}</h1><p class="muted">${t('onboarding.lead')}</p></div></div>
    <ul class="ob-facts3" aria-label="${t('onboarding.policyLabel')}">${facts.map(([ic, key], i) => `<li>${icon(ic, 'icon icon-sm')}<span>${t(key)}${i === facts.length - 1 ? ` <button type="button" class="link-btn" data-action="ob-policy">${t('onboarding.readPolicy')}</button>` : ''}</span></li>`).join('')}</ul>
    <form data-form="ob-name" novalidate><div class="field"><label for="ob-name">${t('onboarding.nameLabel')} <span class="small muted">${t('onboarding.optional')}</span></label><input class="input" id="ob-name" name="name" data-action="ob-name" value="${esc(ob.name)}" placeholder="${t('onboarding.namePlaceholder')}" autocomplete="name"></div></form>
    ${langHtml()}
    <div class="ob-status" role="group" aria-label="${t('onboarding.statusLabel')}"><div class="ob-stat" id="ob-stt">${statInner('stt')}</div><div class="ob-stat" id="ob-llm">${statInner('llm')}</div></div>
    <div class="ob-foot"><p class="small muted" id="ob-consent">${t('onboarding.consent')}</p><button type="button" class="btn btn-primary btn-lg" data-action="ob-finish" aria-describedby="ob-consent">${t('onboarding.start')} ${icon('chevron')}</button></div>`;
  // Vẽ lại (đổi giao diện sáng/tối, đổi ngôn ngữ…) chỉ đổi phần khác: mascot, ô tên đang gõ và focus được giữ
  const entered = !root.firstElementChild || !shown; shown = true;
  morph(root, `<main class="onboard"><div class="card onboard-card ob-welcome" role="region" aria-labelledby="ob-title">${body}</div></main>`);
  if (entered) {
    const inp = $('#ob-name'); if (inp) inp.focus();
    // Bản desktop: dò Ollama, LM Studio trên máy (chỉ localhost). Chạy nền, nút Bắt đầu bấm được ngay.
    if (!quick.checking && !quick.found && autoProbe()) void probeLocal(patchObStatus);
    void autoGet().catch(() => {});
  }
}
