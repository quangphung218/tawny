import { isDesktop, noSystemAudio } from '../config/platform';
import { consentShown, recCfg } from '../config/recording';
import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { sttLabel } from '../ai/providers';
import { closeModal, openModal } from '../overlays/modal';
import { fillStorage } from '../screens/settings';
import { QUALITY } from './capture';
import { getMic, micErrKind, micOptions, stopStream } from './devices';
import { micProblemModal } from './errors';
import { t } from '../i18n';

/* ---------- Bước 2: kiểm tra trước khi ghi ---------- */
export const pre: Record<string, any> = { stream: null, ctx: null, raf: null, noteId: null, quietSince: 0 };
export function preStop(keepStream?) {
  cancelAnimationFrame(pre.raf); if (pre.ctx) pre.ctx.close().catch(() => {});
  if (!keepStream) stopStream(pre.stream);
  Object.assign(pre, { stream: null, ctx: null, raf: null, noteId: null });
}
function preMeter() {
  cancelAnimationFrame(pre.raf); if (pre.ctx) pre.ctx.close().catch(() => {});
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext; pre.ctx = new AC(); const an = pre.ctx.createAnalyser(); an.fftSize = 512; pre.ctx.createMediaStreamSource(pre.stream).connect(an);
    const buf = new Uint8Array(an.fftSize); pre.quietSince = Date.now();
    const tick = () => {
      an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
      const l = Math.min(1, Math.sqrt(s / buf.length) * 4);
      const m = $('#pc-meter'); if (m) [...m.children].forEach((b: any, i) => b.style.transform = `scaleY(${Math.max(0.15, Math.min(1, l * (0.5 + (i % 4) * 0.18) + 0.1))})`);
      if (l > 0.08) pre.quietSince = Date.now();
      const el = $('#pc-level-text');
      if (el) { const quiet = Date.now() - pre.quietSince > 4000; const next = quiet ? t('recording.pre.noSound') : l > 0.08 ? t('recording.pre.good') : t('recording.pre.sayLine'); if (el.textContent !== next) { el.textContent = next; el.classList.toggle('is-warn', quiet); } }
      pre.raf = requestAnimationFrame(tick);
    };
    tick();
  } catch (e) { /* không có thanh mức âm */ }
}
export function precheckModal(n, stream) {
  // Hộp kiểm tra khác đang mở (Ghi âm ngay lần hai từ menubar, phím tắt): trả micro của nó trước. onClose của hộp cũ chạy khi
  // hộp này đổi tại chỗ, chỉ được dừng đúng luồng của hộp cũ, không dừng luồng vừa mở ở đây (#232)
  if (pre.stream && pre.stream !== stream) preStop();
  const c = recCfg(); pre.stream = stream; pre.noteId = n.id;
  // Linux: Chromium không thu được âm thanh của máy, thẻ này hiện "Chưa dùng được trên máy này"
  const tabOk = !noSystemAudio() && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  const src = (v, title, sub, disabled?) => `<label class="option-card src-card ${c.source === v && !disabled ? 'is-selected' : ''} ${disabled ? 'is-disabled' : ''}"><input class="sr-only" type="radio" name="pc-source" value="${esc(v)}" data-action="radio-card" ${c.source === v && !disabled ? 'checked' : ''} ${disabled ? 'disabled' : ''}><strong>${title}</strong><span>${sub}</span></label>`;
  const vocab = c.vocab.split('\n').map(x => x.trim()).filter(Boolean).length;
  // Chất lượng, bộ nhớ, lời thoại, tự dừng: mặc định đã đặt ở Cài đặt › Micro và ghi âm, chỉ hiện một dòng meta kèm "Đổi" (#187)
  const fact = (label, value) => `${label}: <strong>${value}</strong>`;
  openModal({ title: t('recording.pre.title'), body: `<div class="precheck pc-sheet">
      <div class="pc-mic">
        <div class="field"><label for="pc-mic">${t('recording.pre.mic')}</label><select class="input" id="pc-mic" data-action="pc-mic">${micOptions(c.micId)}</select></div>
        <div class="pc-level" aria-live="polite"><span class="mic-meter" id="pc-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="small" id="pc-level-text">${t('recording.pre.sayLine')}</span></div>
      </div>
      <fieldset class="pc-group"><legend>${t('recording.pre.source')}</legend><div class="src-grid">
        ${src('mic', t('recording.pre.micOnly'), t('recording.pre.micOnlySub'))}
        ${isDesktop()
    ? src('mic-tab', t('recording.pre.micSystem'), tabOk ? t('recording.pre.micSystemSub') : t('recording.pre.micSystemOff'), !tabOk)
    : src('mic-tab', t('recording.pre.micTab'), tabOk ? t('recording.pre.micTabSub') : t('recording.pre.micTabOff'), !tabOk)}
      </div></fieldset>
      ${c.consentAsk ? `<div class="pc-consent">
        <strong>${t('recording.pre.consentTitle')}</strong>
        <div class="pc-quote"><p class="consent-quote">${esc(consentShown(c.consentText))}</p><button type="button" class="btn btn-sm btn-ghost" data-action="consent-copy">${icon('copy', 'icon icon-sm')}${t('recording.pre.copyLine')}</button></div>
        <div class="field" id="pc-consent-field"><label class="check"><input type="checkbox" id="pc-consent"><span class="box">${icon('check')}</span><span class="check-text"><span>${t('recording.pre.consentCheck')}</span></span></label>
          <span class="error">${icon('alert', 'icon icon-sm')}<span>${t('recording.pre.consentError')}</span></span></div>
      </div>` : ''}
      <p class="small muted pc-defaults">${fact(t('recording.pre.quality'), `${QUALITY[c.quality].label} · ${QUALITY[c.quality].size}`)} · ${fact(t('recording.pre.storage'), `<span data-storage>${t('recording.pre.calculating')}</span>`)} · ${fact(t('recording.pre.transcript'), `${esc(sttLabel())}${vocab ? ` · ${t('recording.pre.vocab', { count: vocab })}` : ''}`)} · ${fact(t('recording.pre.autoStop'), `${c.silenceMin ? t('recording.pre.silence', { min: c.silenceMin }) : t('common.off')}${c.maxMin ? ` · ${t('recording.pre.max', { hours: c.maxMin / 60 })}` : ''}`)}
        <a class="pc-change" href="#/settings#recording" data-action="close-modal" aria-label="${t('recording.pre.changeSettings')}">${t('recording.pre.change')}</a></p>
    </div>`,
    foot: `<label class="check pc-skip"><input type="checkbox" id="pc-skip"><span class="box">${icon('check')}</span><span class="check-text"><span>${t('recording.pre.skipNext')}</span></span></label><button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" data-action="pc-start">${icon('mic', 'icon icon-sm')}${t('recording.pre.start')}</button>`,
    onClose() { if (pre.stream && pre.stream === stream) preStop(); } });
  preMeter(); fillStorage();
}
export async function precheckSwitchMic(id) {
  recCfg().micId = id; save(); stopStream(pre.stream);
  try { pre.stream = await getMic(); preMeter(); toast(t('recording.pre.micChanged'), 'info', 1500); }
  catch (err) { const nid = pre.noteId; preStop(); closeModal(true); micProblemModal(micErrKind(err), nid); }
}
