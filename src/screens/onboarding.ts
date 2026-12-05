import { autoProbe, quickHtml, quickInUse, probeLocal, quick } from '../ai/quick-setup';
import { sttLabel } from '../ai/providers';
import { aiCfg } from '../config/ai';
import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { t } from '../i18n';
import { bridge } from '../platform/bridge';
import { browserGuide, getMic, micErrKind, stopStream } from '../recording/devices';
import { mascot } from '../shell/widgets';
import { policyItems } from './settings';

/* =====================================================================
   ONBOARDING (#65): Tên → Quyền riêng tư → Micro → AI.
   Quyền riêng tư đứng trước hai bước thiết lập: người dùng đồng ý trước khi app mở micro hay dò AI.
   Micro và AI bỏ qua được ("Để sau"); bước bỏ qua hiện lại thành mục mở ở thẻ Bắt đầu (first-run.ts).
   ===================================================================== */
export const OB_STEPS = ['name', 'privacy', 'mic', 'ai'] as const;
export type MicState = 'idle' | 'asking' | 'listening' | 'heard' | 'silent' | 'denied' | 'nomic' | 'busy' | 'unsupported';
export let ob: Record<string, any> = { step: 0, name: '', mic: 'idle' as MicState };
let shownStep = -1; // bước đang hiện: chỉ đặt focus vào ô tên khi vừa tới bước 1, không giành focus mỗi lần vẽ lại

/** Về đầu onboarding (sau Xoá toàn bộ dữ liệu): dừng micro đang thử, quên tên, đồng ý và kết quả thử. */
export function resetOnboarding() { obMicStop(); ob = { step: 0, name: '', mic: 'idle' }; shownStep = -1; quick.found = null; quick.checking = false; quick.seq++; }

/** Kết quả hai bước thiết lập, ghi vào settings.firstRun.setup lúc ob-finish */
export function obSetup() { return { mic: ob.mic === 'heard' ? 'ok' : 'skipped', ai: aiCfg().llm.model ? 'ok' : 'skipped' } as const; }

/* ---------- Bước micro: mở micro, thanh mức như Kiểm tra trước khi ghi (recording/precheck.ts), đạt khi nghe thấy tiếng thật ---------- */
const mic: { stream: MediaStream | null; ctx: AudioContext | null; raf: number; loud: number; quiet: number } = { stream: null, ctx: null, raf: 0, loud: 0, quiet: 0 };
// Mức âm (0..1) coi là có tiếng, như precheck. Đủ LOUD_FRAMES khung có tiếng là đạt; QUIET_FRAMES khung liền (~5 giây) không có tiếng là im lặng.
export const MIC_LEVEL = 0.08; const LOUD_FRAMES = 6; const QUIET_FRAMES = 300;
export function obMicStop() {
  cancelAnimationFrame(mic.raf); mic.raf = 0;
  if (mic.ctx) mic.ctx.close().catch(() => {});
  stopStream(mic.stream); mic.stream = null; mic.ctx = null;
  if (ob.mic === 'listening' || ob.mic === 'asking' || ob.mic === 'silent') ob.mic = 'idle';
}
function setMic(st: MicState) { if (ob.mic === st) return; ob.mic = st; if (ob.step === 2) renderOnboarding(); }
/** Một khung đo: trả trạng thái mới theo mức âm (hàm thuần để test). */
export function micFrame(level: number, c: { loud: number; quiet: number }, st: MicState): MicState {
  // Đếm dồn khung có tiếng từ lúc bấm Thử (tiếng nói có quãng ngắt giữa các từ); khung im liền nhau thì đếm riêng
  if (level > MIC_LEVEL) { c.loud++; c.quiet = 0; } else c.quiet++;
  if (st === 'heard') return st;
  if (c.loud >= LOUD_FRAMES) return 'heard';
  if (c.quiet >= QUIET_FRAMES) return 'silent';
  return st === 'silent' && c.quiet === 0 ? 'listening' : st;
}
export async function obMicTest() {
  obMicStop(); mic.loud = 0; mic.quiet = 0;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setMic('unsupported'); return; }
  setMic('asking');
  // Desktop macOS: hộp xin quyền của hệ điều hành trước (như lúc bấm Ghi âm)
  const ask = bridge()?.askMicrophone;
  if (ask) { let okd = true; try { okd = await ask(); } catch { /* main cũ: để getUserMedia tự hỏi */ } if (!okd) { setMic('denied'); return; } }
  let stream: MediaStream;
  try { stream = await getMic(); } catch (err) { setMic(micErrKind(err) as MicState); return; }
  // Người dùng đã rời bước micro trong lúc chờ quyền
  if (ob.step !== 2) { stopStream(stream); return; }
  mic.stream = stream; setMic('listening');
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext; mic.ctx = new AC(); const an = mic.ctx.createAnalyser(); an.fftSize = 512; mic.ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const tick = () => {
      an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
      const l = Math.min(1, Math.sqrt(s / buf.length) * 4);
      const m = $('#ob-meter'); if (m) { [...m.children].forEach((b: any, i) => b.style.transform = `scaleY(${Math.max(0.15, Math.min(1, l * (0.5 + (i % 4) * 0.18) + 0.1))})`); m.dataset.level = l.toFixed(3); }
      setMic(micFrame(l, mic, ob.mic));
      mic.raf = requestAnimationFrame(tick);
    };
    tick();
  } catch { /* không có AudioContext: không đo được mức, coi như đã mở được micro */ setMic('heard'); }
}
/** Mở phần quyền micro của hệ điều hành (macOS, Windows). Không có thì không vẽ nút. */
export function obOpenMicSettings() { void bridge()?.openMicSettings?.(); }

function micStepHtml() {
  const st: MicState = ob.mic;
  const live = st === 'listening' || st === 'heard' || st === 'silent';
  const msg: Partial<Record<MicState, string>> = {
    idle: t('onboarding.mic.idle'), asking: t('onboarding.mic.asking'), listening: t('onboarding.mic.listening'), heard: t('onboarding.mic.heard'),
    silent: t('onboarding.mic.silent'), denied: `${t('onboarding.mic.denied')} ${browserGuide()}`, nomic: t('recording.err.nomic'), busy: t('recording.err.busy'),
    unsupported: t('onboarding.mic.unsupported'),
  };
  const bad = st === 'denied' || st === 'nomic' || st === 'busy' || st === 'silent' || st === 'unsupported';
  const canSettings = !!bridge()?.openMicSettings && (st === 'denied' || st === 'silent');
  return `<div class="od-stack" style="--od-gap:8px"><span class="eyebrow">${t('onboarding.step', { n: 3 })}</span><h2>${t('onboarding.mic.title')}</h2><p class="muted">${t('onboarding.mic.lead')}</p></div>
    <div class="ob-mic ${bad ? 'is-warn' : ''}" data-mic="${esc(st)}">
      <div class="pc-level"><span class="mic-meter" id="ob-meter" aria-hidden="true"${live ? '' : ' hidden'}><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>
        <span class="small${bad ? ' is-warn' : ''}" id="ob-mic-status" role="status">${st === 'heard' ? icon('check', 'icon icon-sm') : bad ? icon('alert', 'icon icon-sm') : ''}${msg[st]}</span></div>
      <div class="od-cluster" style="--od-gap:8px">${st === 'heard' ? '' : `<button type="button" class="btn${st === 'idle' ? ' btn-primary' : ''}" data-action="ob-mic-test"${st === 'asking' ? ' aria-disabled="true"' : ''}>${icon(st === 'idle' ? 'mic' : 'refresh', 'icon icon-sm')}${st === 'idle' || st === 'asking' ? t('onboarding.mic.test') : t('onboarding.mic.retry')}</button>`}${canSettings ? `<button type="button" class="btn" data-action="ob-mic-settings">${icon('settings', 'icon icon-sm')}${t('onboarding.mic.openSettings')}</button>` : ''}</div>
    </div>
    <div class="od-row" style="justify-content:space-between"><button type="button" class="btn" data-action="ob-back">${icon('back')}${t('common.back')}</button><span class="od-cluster" style="--od-gap:8px">${st === 'heard' ? '' : `<button type="button" class="btn btn-ghost" data-action="ob-skip">${t('onboarding.later')}</button>`}<button type="button" class="btn${st === 'heard' ? ' btn-primary btn-lg' : ''}" data-action="ob-next"${st === 'heard' ? '' : ' aria-disabled="true"'}>${t('onboarding.continue')} ${icon('chevron')}</button></span></div>`;
}

function aiStepHtml() {
  const picked = !!quickInUse();
  const local = aiCfg().stt.provider === 'local-stt';
  return `<div class="od-stack" style="--od-gap:8px"><span class="eyebrow">${t('onboarding.step', { n: 4 })}</span><h2>${t('onboarding.ai.title')}</h2><p class="muted">${t('onboarding.ai.lead')}</p></div>
    <ul class="pc-facts ob-facts"><li><span>${t('onboarding.ai.stt')}</span><strong>${esc(sttLabel())} · ${local ? t('onboarding.ai.sttLocal') : t('onboarding.ai.sttBrowser')}</strong></li></ul>
    <div class="ai-quick" id="ai-quick">${quickHtml(false)}</div>
    <p class="small muted">${t('onboarding.ai.laterHint')}</p>
    <div class="od-row" style="justify-content:space-between"><button type="button" class="btn" data-action="ob-back">${icon('back')}${t('common.back')}</button>${picked
    ? `<button type="button" class="btn btn-primary btn-lg" data-action="ob-finish">${icon('sparkles')}${t('onboarding.start')}</button>`
    : `<button type="button" class="btn" data-action="ob-finish" data-skip="ai">${t('onboarding.laterStart')}</button>`}</div>`;
}

export function renderOnboarding() {
  $('#app').classList.add('hidden'); $('#bottom-nav').classList.add('hidden'); $('#recbar-root').innerHTML = '';
  const root = $('#onboard-root');
  const dots = `<div class="dots" aria-hidden="true">${OB_STEPS.map((_, i) => `<i class="${i <= ob.step ? 'is-on' : ''}"></i>`).join('')}</div>`;
  let body = '';
  if (ob.step === 0) {
    body = `${mascot('done')}<div class="od-stack" style="text-align:center;--od-gap:8px"><span class="eyebrow">${t('onboarding.step', { n: 1 })}</span><h1>${t('onboarding.hello')}</h1><p class="muted" style="max-width:46ch;margin:0 auto">${t('onboarding.lead')}</p></div>
      <ol class="value-steps" aria-label="${t('onboarding.valueLabel')}">${[['mic', t('onboarding.value.record'), t('onboarding.value.recordDesc')], ['sparkles', t('onboarding.value.summary'), t('onboarding.value.summaryDesc')], ['tasks', t('onboarding.value.tasks'), t('onboarding.value.tasksDesc')]].map(([ic, ttl, d], i) => `<li><span class="vs-icon" aria-hidden="true">${icon(ic)}</span><span class="od-field"><strong>${i + 1}. ${ttl}</strong><span>${d}</span></span></li>`).join('')}</ol>
      <form class="od-stack" style="--od-gap:16px" data-form="ob-name" novalidate>
        <div class="field"><label for="ob-name">${t('onboarding.nameLabel')} <span class="small muted">${t('onboarding.optional')}</span></label><input class="input" id="ob-name" name="name" value="${esc(ob.name)}" placeholder="${t('onboarding.namePlaceholder')}" autocomplete="name"></div>
        <div class="od-row" style="justify-content:center"><button type="submit" class="btn btn-primary btn-lg">${t('onboarding.continue')} ${icon('chevron')}</button></div>
      </form>`;
  } else if (ob.step === 1) {
    body = `<div class="od-stack" style="--od-gap:8px"><span class="eyebrow">${t('onboarding.step', { n: 2 })}</span><h2>${t('onboarding.dataTitle')}</h2><p class="muted">${t('onboarding.dataLead')}</p></div>
      <ol class="policy-list ob-policy" aria-label="${t('onboarding.policyLabel')}">${policyItems().map(([ttl, d]) => `<li><strong>${ttl}</strong><span>${d}</span></li>`).join('')}</ol>
      <div class="field ob-agree ${ob.agreeError ? 'has-error' : ''}" id="ob-agree-field"><label class="check"><input type="checkbox" id="ob-agree" data-action="ob-agree" ${ob.agree ? 'checked' : ''} aria-describedby="ob-agree-err"><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${t('onboarding.agree')}</span><span class="small muted">${t('onboarding.agreeHint')}</span></span></label>
        <span class="error" id="ob-agree-err">${icon('alert', 'icon icon-sm')}<span>${t('onboarding.agreeError')}</span></span></div>
      <div class="od-row" style="justify-content:space-between"><button type="button" class="btn" data-action="ob-back">${icon('back')}${t('common.back')}</button><button type="button" class="btn btn-primary btn-lg" data-action="ob-agree-next" ${ob.agree ? '' : 'aria-disabled="true"'}>${t('onboarding.agreeNext')} ${icon('chevron')}</button></div>`;
  } else if (ob.step === 2) body = micStepHtml();
  else body = aiStepHtml();
  // Vẽ lại (đổi bước, đổi giao diện sáng/tối…) chỉ đổi phần khác: mascot, ô tên đang gõ và focus được giữ
  const entered = !root.firstElementChild || shownStep !== ob.step; shownStep = ob.step;
  morph(root, `<main class="onboard"><div class="card onboard-card" role="region" aria-label="${t('onboarding.regionLabel')}">${dots}${body}</div></main>`);
  const inp = $('#ob-name'); if (inp && ob.step === 0 && entered) inp.focus();
  // Vừa tới bước AI (bản desktop): dò Ollama, LM Studio trên máy (chỉ localhost)
  if (ob.step === 3 && entered && !quick.checking && !quick.found && autoProbe()) void probeLocal();
}

/** Sang bước kế (đổi bước thì dừng micro nếu rời bước micro). skip: bỏ qua bước micro. */
export function obGo(step: number) {
  if (ob.step === 2 && step !== 2) obMicStop();
  ob.step = Math.max(0, Math.min(OB_STEPS.length - 1, step)); renderOnboarding();
}
