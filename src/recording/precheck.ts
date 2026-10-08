import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { sttLabel } from '../ai/providers';
import { closeModal, openModal } from '../overlays/modal';
import { fillStorage } from '../screens/settings';
import { QUALITY } from './capture';
import { getMic, micErrKind, micOptions, stopStream } from './devices';
import { micProblemModal } from './errors';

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
      const t = $('#pc-level-text');
      if (t) { const quiet = Date.now() - pre.quietSince > 4000; const next = quiet ? 'Chưa nghe thấy tiếng. Kiểm tra micro có đang tắt tiếng không.' : l > 0.08 ? 'Mức âm tốt.' : 'Nói thử một câu…'; if (t.textContent !== next) { t.textContent = next; t.classList.toggle('is-warn', quiet); } }
      pre.raf = requestAnimationFrame(tick);
    };
    tick();
  } catch (e) { /* không có thanh mức âm */ }
}
export function precheckModal(n, stream) {
  const c = recCfg(); pre.stream = stream; pre.noteId = n.id;
  const tabOk = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  const src = (v, title, sub, disabled?) => `<label class="option-card src-card ${c.source === v && !disabled ? 'is-selected' : ''} ${disabled ? 'is-disabled' : ''}"><input class="sr-only" type="radio" name="pc-source" value="${v}" data-action="radio-card" ${c.source === v && !disabled ? 'checked' : ''} ${disabled ? 'disabled' : ''}><strong>${title}</strong><span>${sub}</span></label>`;
  const vocab = c.vocab.split('\n').map(x => x.trim()).filter(Boolean).length;
  openModal({ title: 'Kiểm tra trước khi ghi', size: 'modal-lg', body: `<div class="precheck">
      <div class="pc-mic">
        <div class="field"><label for="pc-mic">Micro</label><select class="input" id="pc-mic" data-action="pc-mic">${micOptions(c.micId)}</select></div>
        <div class="pc-level" aria-live="polite"><span class="mic-meter" id="pc-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="small" id="pc-level-text">Nói thử một câu…</span></div>
      </div>
      <fieldset class="pc-group"><legend>Thu tiếng từ đâu</legend><div class="src-grid">
        ${src('mic', 'Chỉ micro', 'Họp trực tiếp, tự ghi chú')}
        ${isDesktop()
    ? src('mic-tab', 'Micro và âm thanh của máy', tabOk ? 'Thu thêm tiếng từ Zoom, Meet, Teams…' : 'Chưa dùng được trên máy này', !tabOk)
    : src('mic-tab', 'Micro và âm thanh tab', tabOk ? 'Meet, Zoom, Teams bản web. Cần Chrome hoặc Edge' : 'Trình duyệt này chưa hỗ trợ', !tabOk)}
      </div></fieldset>
      <ul class="pc-facts">
        <li><span>Chất lượng</span><strong>${QUALITY[c.quality].label} · ${QUALITY[c.quality].hint.replace('Khoảng ', '~').split(',')[0]}</strong></li>
        <li><span>Bộ nhớ</span><strong data-storage>Đang tính…</strong></li>
        <li><span>Lời thoại</span><strong>${esc(sttLabel())}${vocab ? ` · ${vocab} từ riêng` : ''}</strong></li>
        <li><span>Tự dừng</span><strong>${c.silenceMin ? `Im lặng ${c.silenceMin} phút` : 'Tắt'}${c.maxMin ? ` · tối đa ${c.maxMin / 60} giờ` : ''}</strong></li>
      </ul>
      ${c.consentAsk ? `<div class="pc-consent">
        <div class="od-stack" style="--od-gap:8px"><strong>Báo cho người dự họp trước khi ghi</strong><p class="consent-quote">${esc(c.consentText)}</p>
          <div><button type="button" class="btn btn-sm" data-action="consent-copy">${icon('copy', 'icon icon-sm')}Sao chép câu này</button></div></div>
        <div class="field" id="pc-consent-field"><label class="check"><input type="checkbox" id="pc-consent"><span class="box">${icon('check')}</span><span class="check-text"><span>Mình đã báo và mọi người đồng ý</span></span></label>
          <span class="error">${icon('alert', 'icon icon-sm')}<span>Hãy báo cho mọi người rồi tích vào ô này để bắt đầu.</span></span></div>
      </div>` : ''}
      <p class="small muted pc-links"><a href="#/settings#recording" data-action="close-modal">Đổi cài đặt ghi âm</a></p>
    </div>`,
    foot: `<label class="check pc-skip"><input type="checkbox" id="pc-skip"><span class="box">${icon('check')}</span><span class="check-text"><span>Lần sau bỏ qua bước này</span></span></label><button class="btn" data-action="close-modal">Huỷ</button><button class="btn btn-primary" data-action="pc-start">${icon('mic', 'icon icon-sm')}Bắt đầu ghi</button>`,
    onClose() { if (pre.stream) preStop(); } });
  preMeter(); fillStorage();
}
export async function precheckSwitchMic(id) {
  recCfg().micId = id; save(); stopStream(pre.stream);
  try { pre.stream = await getMic(); preMeter(); toast('Đã đổi micro.', 'info', 1500); }
  catch (err) { const nid = pre.noteId; preStop(); closeModal(true); micProblemModal(micErrKind(err), nid); }
}
