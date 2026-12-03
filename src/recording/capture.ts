import { isDesktop } from '../config/platform';
import { privCfg } from '../config/privacy';
import { recCfg } from '../config/recording';
import { nowMinutes, todayISO } from '../core/clock';
import { $$, esc } from '../core/dom';
import { fmtTimer } from '../core/format';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { enhance } from '../ai/summary';
import { AudioDB } from '../data/audio-db';
import { save } from '../data/save';
import { downloadBlob, slug } from '../core/files';
import { minutesOf, noteById, uid } from '../data/query';
import { syncInert } from '../overlays/focus';
import { confirmModal, openModal } from '../overlays/modal';
import { autoProcess } from '../processing';
import { render } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { askPersist } from '../screens/settings';
import { resolveSpeech } from '../transcript/pack';
import { speechStart, speechStop } from '../transcript/speech';
import { usesWhisper } from '../transcript/whisper';
import { ensureLiveMic, getMic, listMics, micErrKind, micPermState, needCheck, perm, stopStream } from './devices';
import { micProblemModal, permExplainModal } from './errors';
import { audioExt, dropAudio, pickMime } from './files';
import { scheduleLine } from './live';
import { bridge, type SysAudioKind } from '../platform/bridge';
import { startSysAudio, stopSysAudio, SYSAUDIO_PERM_GUIDE, sysAudioNode, tryDisplayMedia, type SysAudioSession } from './sysaudio';
import { precheckModal } from './precheck';
import { reviewModal } from './review';
import { checkRecovery } from './recovery';

/* =====================================================================
   GHI ÂM THẬT — MediaRecorder + IndexedDB + nhận dạng giọng nói của trình duyệt
   ===================================================================== */
export const media: Record<string, any> = { stream: null, recorder: null, chunks: [], ctx: null, analyser: null, raf: null, sr: null, srOn: false, mime: '' };

function askReplace(n, then) {
  if (!n.audio && !n.transcript.length) { then(); return; }
  confirmModal({ title: n.audio ? 'Ghi đè bản ghi âm cũ?' : 'Ghi âm mới?', text: n.audio ? `“${esc(n.title)}” đã có file ghi âm ${fmtTimer(n.audio.duration)}. Ghi âm mới sẽ thay file cũ và lời thoại hiện có.` : `Lời thoại hiện có (${n.transcript.length} đoạn) sẽ được thay bằng lời thoại của lần ghi mới.`, okLabel: 'Ghi âm mới', onOk() { dropAudio(n); n.transcript = []; n.tsource = null; n.duration = 0; save(); then(); } });
}

/* ---------- Cấu hình ghi âm ---------- */
export const QUALITY = {
  eco: { label: 'Tiết kiệm', bps: 32000, hint: 'Khoảng 14 MB mỗi giờ, đủ nghe lời nói' },
  standard: { label: 'Chuẩn', bps: 64000, hint: 'Khoảng 28 MB mỗi giờ, nên dùng' },
  high: { label: 'Cao', bps: 128000, hint: 'Khoảng 56 MB mỗi giờ, cho phòng ồn' },
};

/* ---------- Đếm ngược ---------- */
function countdown(sec = 3) {
  return new Promise(resolve => {
    const root = document.createElement('div'); root.className = 'countdown'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Sắp bắt đầu ghi');
    root.innerHTML = `<div class="cd-box"><span class="cd-num" aria-live="assertive">${sec}</span><span class="small">Sắp bắt đầu ghi</span><button class="btn btn-sm" type="button">Huỷ</button></div>`;
    document.body.appendChild(root); syncInert(); const btn = root.querySelector('button'); btn.focus();
    let left = sec; let done = false;
    const end = ok => { if (done) return; done = true; clearInterval(timer); document.removeEventListener('keydown', onKey, true); root.remove(); syncInert(); resolve(ok); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
    document.addEventListener('keydown', onKey, true); btn.addEventListener('click', () => end(false));
    const timer = setInterval(() => { left--; if (left <= 0) { end(true); return; } const num: any = root.querySelector('.cd-num'); num.textContent = left; num.classList.remove('is-pop'); void num.offsetWidth; num.classList.add('is-pop'); }, 1000);
  });
}

/* ---------- Bắt đầu ghi ---------- */
export async function recStart(noteId, opts: Record<string, any> = {}) {
  if (rec.active) { toast('Đang ghi cuộc họp khác. Dừng ghi trước đã.', 'error'); return; }
  if (rec.starting) { toast('Đang chuẩn bị ghi. Chờ một chút nhé.', 'info', 2500); return; }
  const n = noteById(noteId); if (!n) return;
  if (!opts.confirmed) { askReplace(n, () => recStart(noteId, { ...opts, confirmed: true })); return; }
  if (opts.sample) { beginRec(n, 'sample'); return; }
  if (!window.isSecureContext) { micProblemModal('insecure', noteId); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { micProblemModal('unsupported', noteId); return; }
  // Từ đây tới beginRec có nhiều bước chờ (quyền, micro, âm thanh của máy, đếm ngược): chặn lần bắt đầu thứ hai chen vào
  rec.starting = true;
  try { await prepareRec(n, opts); } finally { rec.starting = false; }
}
async function prepareRec(n, opts) {
  const noteId = n.id;
  // Lần dừng trước còn đang lưu file cuối: pending-* của nó chỉ được xoá sau khi lưu xong, đọc PENDING_KEY lúc này sẽ hỏi khôi phục nhầm
  await stopSettled();
  // Còn bản ghi dang dở chưa xử lý (đóng hộp khôi phục bằng Esc): hỏi lại, ghi mới sẽ đè các mẩu pending-*
  if (localStorage.getItem(PENDING_KEY) && await checkRecovery()) return;
  const st = await micPermState();
  if (st === 'denied') { micProblemModal('denied', noteId); return; }
  if (st !== 'granted' && !opts.explained) { permExplainModal(noteId); return; }
  rec.requesting = true; if (st !== 'granted') toast(isDesktop() ? 'macOS sẽ hỏi quyền micro. Chọn OK nhé.' : 'Trình duyệt đang hỏi quyền micro. Chọn Cho phép nhé.', 'info', 3000);
  let stream;
  try { stream = await getMic(); }
  catch (err) { rec.requesting = false; micPermState(); micProblemModal(micErrKind(err), noteId); return; }
  rec.requesting = false; perm.state = 'granted'; await listMics();
  /* Bước kiểm tra chỉ hiện lần đầu, hoặc khi micro, nguồn thu đã đổi so với lần ghi trước */
  if (recCfg().precheck && !opts.skipCheck && needCheck()) { precheckModal(n, stream); return; }
  stream = await ensureLiveMic(stream);
  rec.remind = recCfg().consentAsk && !opts.fromCard;
  await capture(n, stream);
}
/* Desktop không chia sẻ tab mà thu âm thanh của máy (electron/main.ts); bản web giữ chữ của prototype */
export function recStartedText(withDisplay: boolean, remind: boolean) {
  return `Đã bắt đầu ghi${withDisplay ? (isDesktop() ? ' micro và âm thanh của máy' : ' micro và âm thanh tab') : ''}.${remind ? ' Nhớ báo mọi người là đang ghi.' : ''}`;
}
export function sysAudioEndedText() { return isDesktop() ? 'Âm thanh của máy bị ngắt. Vẫn ghi tiếp từ micro.' : 'Đã ngừng chia sẻ tab. Vẫn ghi tiếp từ micro.'; }
export function sysAudioMixFailText() { return isDesktop() ? 'Không trộn được âm thanh của máy. Mình chỉ ghi từ micro.' : 'Không trộn được âm thanh tab. Mình chỉ ghi từ micro.'; }
/** Chờ lần dừng ghi trước lưu xong (recStop). Quá 30 giây thì thôi chờ, để không khoá việc ghi mới mãi. */
function stopSettled() {
  if (!media.stopping) return Promise.resolve();
  return Promise.race([media.stopping, new Promise(r => setTimeout(r, 30_000))]);
}
/** Bắt đầu thu từ luồng micro đã có (nút Bắt đầu của bước kiểm tra). Đang ghi hay đang chuẩn bị ghi thì trả micro, không thu. */
export async function startCapture(n, micStream) {
  if (rec.active || rec.starting) { stopStream(micStream); toast('Đang ghi cuộc họp khác. Dừng ghi trước đã.', 'error'); return; }
  rec.starting = true;
  try { await capture(n, micStream); } finally { rec.starting = false; }
}
async function capture(n, micStream) {
  const c = recCfg(); let disp = null; let sys: SysAudioSession | null = null; let recStream = micStream;
  media.speech = await resolveSpeech();
  const desktop = isDesktop(); const sysApi = desktop ? bridge()?.sysAudio : undefined;
  if (c.source === 'mic-tab' && (sysApi || navigator.mediaDevices.getDisplayMedia)) {
    toast(desktop ? 'Cú Nốt thu thêm âm thanh của máy (Zoom, Meet…).' : 'Chọn tab cuộc họp và bật “Chia sẻ âm thanh của tab”.', 'info', 4500);
    // Desktop: thử cunot-helper (Core Audio tap) trước. Không thu được thì quay về getDisplayMedia như bản 0.1, trừ khi thiếu quyền
    let fail: SysAudioKind | '' = '';
    if (sysApi) { const r = await startSysAudio(sysApi); if ('kind' in r) fail = r.kind; else sys = r; }
    const fallback = !sysApi || (!!fail && tryDisplayMedia(fail));
    if (!sys && fallback && navigator.mediaDevices.getDisplayMedia) {
      try {
        disp = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        if (!disp.getAudioTracks().length) { stopStream(disp); disp = null; toast(desktop ? 'Không thu được âm thanh của máy. Mình chỉ ghi từ micro.' : 'Tab đã chọn chưa bật chia sẻ âm thanh. Mình chỉ ghi từ micro.', 'error', 5000); }
      } catch (e) { disp = null; toast(desktop ? 'Không thu được âm thanh của máy. Mình chỉ ghi từ micro.' : 'Bạn chưa chọn tab. Mình chỉ ghi từ micro.', 'info', 4000); }
    } else if (!sys) toast(`Không thu được âm thanh của máy. Mình chỉ ghi từ micro.${fail === 'permission' ? ` ${SYSAUDIO_PERM_GUIDE}` : ''}`, 'error', fail === 'permission' ? 8000 : 5000);
  }
  if (c.countdown && !(await countdown(3))) { stopStream(micStream); stopStream(disp); stopSysAudio(sys); toast('Đã huỷ ghi âm.', 'info', 1800); return; }
  // Ghi chú bị xoá (hay dữ liệu bị đặt lại) trong lúc chuẩn bị: không ghi vào object đã rời khỏi state
  if (noteById(n.id) !== n) { stopStream(micStream); stopStream(disp); stopSysAudio(sys); toast('Ghi chú đã bị xoá nên mình huỷ ghi âm.', 'info', 3000); return; }
  try {
    // Context chạy ở tần số của helper để worklet không phải lấy mẫu lại; trình duyệt từ chối thì worklet tự nội suy
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    try { media.ctx = sys ? new AC({ sampleRate: sys.sampleRate }) : new AC(); } catch (e) { media.ctx = new AC(); }
    media.analyser = media.ctx.createAnalyser(); media.analyser.fftSize = 512;
    const micSrc = media.ctx.createMediaStreamSource(micStream); micSrc.connect(media.analyser);
    const ended = () => { if (rec.active) toast(sysAudioEndedText(), 'info', 4000); };
    const other = sys ? await sysAudioNode(media.ctx, sys, ended) : disp ? media.ctx.createMediaStreamSource(new MediaStream(disp.getAudioTracks())) : null;
    if (other) {
      // 2 kênh: kênh 0 là micro, kênh 1 là âm thanh của máy/tab. Analyser nghe cả hai để mức âm và phát hiện im lặng tính cả người bên kia
      const merger = media.ctx.createChannelMerger(2); micSrc.connect(merger, 0, 0); other.connect(merger, 0, 1); other.connect(media.analyser);
      const dest = media.ctx.createMediaStreamDestination(); dest.channelCount = 2; merger.connect(dest);
      recStream = dest.stream;
      if (disp) disp.getTracks().forEach(t => t.onended = ended);
    }
  } catch (e) {
    if (media.ctx) media.ctx.close().catch(() => {});
    media.ctx = null; media.analyser = null; recStream = micStream;
    if (disp || sys) { stopStream(disp); disp = null; stopSysAudio(sys); sys = null; toast(sysAudioMixFailText(), 'error', 4000); }
    // Chỉ ghi micro: dựng lại analyser nghe micro để mức âm và phát hiện im lặng vẫn chạy. Lỗi nữa thì để null, recWatch bỏ qua phần đo tiếng
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      media.ctx = new AC(); media.analyser = media.ctx.createAnalyser(); media.analyser.fftSize = 512;
      media.ctx.createMediaStreamSource(micStream).connect(media.analyser);
    } catch (e2) {
      if (media.ctx) media.ctx.close().catch(() => {});
      media.ctx = null; media.analyser = null;
    }
  }
  media.stream = micStream; media.display = disp; media.sys = sys; media.channels = disp || sys ? 'mic+system' : ''; media.mime = pickMime(); media.chunks = []; media.dirty = false;
  const opt: MediaRecorderOptions = { audioBitsPerSecond: QUALITY[c.quality].bps }; if (media.mime) opt.mimeType = media.mime;
  try { media.recorder = new MediaRecorder(recStream, opt); } catch (e) { media.recorder = new MediaRecorder(recStream); }
  media.mime = media.recorder.mimeType || media.mime || 'audio/webm';
  media.recorder.ondataavailable = e => { if (e.data && e.data.size) { media.chunks.push(e.data); media.dirty = true; } };
  // Lỗi encoder: MediaRecorder tự dừng, recStop lưu phần đã có
  media.recorder.onerror = () => { if (!rec.active || rec.mode !== 'real') return; recStop(); toast('Ghi âm bị lỗi. Mình đã dừng và lưu phần đã ghi.', 'error', 6000); };
  micStream.getAudioTracks().forEach(t => t.onended = micLost);
  media.recorder.start(1000);
  media.lastVoice = Date.now(); rec.speaker = 'me';
  bridge()?.power?.onEvent(powerStop);
  levelLoop(); beginRec(n, 'real'); guardsOn(n);
}
export function beginRec(n, mode) {
  Object.assign(rec, { noteId: n.id, active: true, paused: false, seconds: 0, lineIdx: 0, mode, speaker: 'me' });
  rec.timer = setInterval(() => { if (rec.paused) return; rec.seconds++; $$('[data-rec-timer]').forEach(el => el.textContent = fmtTimer(rec.seconds)); hearTick(); recWatch(); }, 1000);
  const sp = mode === 'real' ? media.speech : 'sample';
  n.tsource = sp === 'local' ? 'browser-local' : sp === 'cloud' ? 'browser' : (mode === 'real' ? (usesWhisper() ? 'whisper-pending' : 'model-sample') : 'sample'); save();
  if (sp === 'local' || sp === 'cloud') speechStart(n, sp === 'local'); else if (n.tsource !== 'whisper-pending') scheduleLine();
  toast(mode === 'real' ? recStartedText(!!(media.display || media.sys), rec.remind) : 'Đang chạy lời thoại mẫu, không tạo file ghi âm.', 'info', rec.remind ? 5000 : 3200);
  rec.remind = false;
  render();
}

/* ---------- Bảo vệ trong lúc ghi ---------- */
export const PENDING_KEY = 'cu-not-pending-rec';
/** Khoá IndexedDB của mẩu thứ i trong bản ghi dở. Mẩu 0 chứa header webm nên khôi phục phải ghép từ mẩu 0. */
export const pendingPart = (i: number) => `pending-${i}`;
async function wakeOn() { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') media.wake = await navigator.wakeLock.request('screen'); } catch (e) { media.wake = null; } }
function guardsOn(n) {
  wakeOn();
  clearInterval(media.persist);
  // Mỗi lần chỉ lưu các chunk mới kể từ lần trước; lưu lỗi thì giữ nguyên để lần sau lưu lại đúng mẩu đó
  let parts = 0; let saved = 0; let busy = false;
  media.persist = setInterval(() => {
    if (busy || !media.dirty || media.chunks.length <= saved) return; media.dirty = false; busy = true;
    const end = media.chunks.length;
    // recStop chờ lần lưu này xong rồi mới xoá pending-*, để không còn mẩu nào ghi sau khi đã xoá
    media.persistJob = AudioDB.put(pendingPart(parts), new Blob(media.chunks.slice(saved, end), { type: media.mime })).then(() => {
      parts++; saved = end;
      // Đã dừng ghi: không ghi meta nữa, recStop xoá các mẩu sau khi file cuối đã lưu
      if (!rec.active) return;
      try { localStorage.setItem(PENDING_KEY, JSON.stringify({ noteId: n.id, title: n.title, mime: media.mime, seconds: rec.seconds, parts, at: Date.now() })); } catch (e) { /* bộ nhớ đầy */ }
    }).catch(() => { media.dirty = true; }).finally(() => { busy = false; });
  }, 5000);
}
/** Ngừng lưu mẩu và nhả wake lock; pending-* còn nguyên để khôi phục được tới khi file cuối đã lưu */
function guardsPause() {
  clearInterval(media.persist); media.persist = null;
  if (media.wake) { media.wake.release().catch(() => {}); media.wake = null; }
}
function guardsOff() { guardsPause(); clearPending(); }
export function clearPending() { localStorage.removeItem(PENDING_KEY); AudioDB.del('pending').catch(() => {}); AudioDB.delPrefix('pending-').catch(() => {}); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && rec.active && rec.mode === 'real') wakeOn(); });
window.addEventListener('beforeunload', e => { if (rec.active && rec.mode === 'real') { e.preventDefault(); e.returnValue = ''; } });
function recWatch() {
  if (rec.mode !== 'real') return; const c = recCfg();
  if (c.maxMin && rec.seconds >= c.maxMin * 60) { toast(`Đã ghi đủ ${c.maxMin / 60} giờ theo giới hạn trong Cài đặt. Mình dừng và lưu file.`, 'info', 6000); recStop(); return; }
  // Không có analyser thì không đo được tiếng: không coi là im lặng
  if (!media.analyser) return;
  const quiet = Date.now() - media.lastVoice;
  if (c.silenceMin && quiet > c.silenceMin * 60000) { recStop(); toast(`Mình đã tự dừng vì ${c.silenceMin} phút không có tiếng.`, 'info', 6000); return; }
  // Ghi chú gắn lịch: quá giờ kết thúc 5 phút mà 2 phút gần nhất không có tiếng
  const n = noteById(rec.noteId);
  if (n && n.calendar && n.end && n.date === todayISO() && nowMinutes() > minutesOf(n.end) + 5 && quiet > 120000) { recStop(); toast('Mình đã tự dừng vì đã quá giờ kết thúc trong lịch và không còn tiếng.', 'info', 6000); }
}
/* Máy ngủ hay vừa thức dậy (electron/main.ts gửi qua powerMonitor): dừng và lưu phần đã ghi */
function powerStop() {
  if (!rec.active || rec.mode !== 'real') return;
  recStop(); toast('Mình đã dừng và lưu vì máy chuyển sang chế độ ngủ.', 'info', 6000);
}
export function micLost() {
  if (!rec.active || rec.mode !== 'real') return;
  const t = rec.seconds; recStop({ silentReview: true });
  openModal({ title: 'Micro vừa bị ngắt', body: `<p>Micro bị rút ra hoặc bị tắt nên mình đã dừng và lưu phần đã ghi (<span class="od-nowrap">${fmtTimer(t)}</span>). Cắm lại micro rồi tạo bản ghi mới để ghi tiếp.</p>`, foot: `<button class="btn btn-primary" data-action="close-modal">Đã hiểu</button>` });
}

/* ---------- Trong lúc ghi: mức âm ---------- */
/** Mức âm hiện tại (0..1) của media.analyser; chưa có analyser thì 0 */
function readLevel() {
  const an = media.analyser; if (!an) return 0;
  const buf = new Uint8Array(an.fftSize); an.getByteTimeDomainData(buf);
  let sum = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
  return Math.min(1, Math.sqrt(sum / buf.length) * 4);
}
/* Đo tiếng mỗi giây trong rec.timer: cửa sổ ẩn thì requestAnimationFrame ngừng, levelLoop không chạy */
function hearTick() { if (readLevel() > 0.08) media.lastVoice = Date.now(); }
function levelLoop() {
  cancelAnimationFrame(media.raf);
  if (!media.analyser) return;
  const tick = () => {
    const lvl = rec.paused ? 0 : readLevel();
    if (lvl > 0.08) media.lastVoice = Date.now();
    $$('.lvl').forEach(m => { const bars: any = m.children; for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${Math.max(0.15, Math.min(1, lvl * [0.6, 0.9, 1, 0.85, 0.65][i % 5] + 0.12))})`; });
    media.raf = requestAnimationFrame(tick);
  };
  tick();
}
export function recTogglePause() {
  rec.paused = !rec.paused;
  if (media.recorder && media.recorder.state !== 'inactive') { try { rec.paused ? media.recorder.pause() : media.recorder.resume(); } catch (e) { /* không hỗ trợ tạm dừng */ } }
  const n = noteById(rec.noteId);
  if (rec.paused) { speechStop(); clearTimeout(rec.lineTimer); }
  else { media.lastVoice = Date.now(); if (n && /^browser/.test(n.tsource)) speechStart(n, n.tsource === 'browser-local'); else if (!n || n.tsource !== 'whisper-pending') scheduleLine(); }
  toast(rec.paused ? 'Đã tạm dừng ghi.' : 'Tiếp tục ghi.', 'info', 1800); render();
}

/* ---------- Dừng ghi và lưu ---------- */
export function recStop(opts: Record<string, any> = {}) {
  const n = noteById(rec.noteId); const seconds = rec.seconds; const mode = rec.mode;
  clearInterval(rec.timer); clearTimeout(rec.lineTimer); speechStop(); cancelAnimationFrame(media.raf);
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, lineIdx: 0, mode: null });
  const next = () => {
    if (n && mode === 'real' && n.audio) { if (opts.silentReview) return; if (state.settings.autoEnhance) autoProcess(n); else reviewModal(n); return; }
    if (n && (n.raw.trim() || n.transcript.length) && state.settings.autoEnhance) enhance(n.id);
    else if (mode !== 'real') toast('Đã dừng ghi.', 'info');
  };
  const finish = () => {
    if (n) { n.duration = (n.duration || 0) + Math.max(1, Math.round(seconds / 60)); save(); }
    // Ngay sau khi ghi chú (n.audio) đã lưu: bản ghi dở không còn cần, xoá trước khi xử lý nền (giải mã cho whisper) bắt đầu
    clearPending();
    if (n && (n.audio || n.transcript.length)) firstRunStep('record', n.id);
    render(); next();
    // Xử lý nền (procStart) đã ghép câu tiến độ vào câu của nó; còn lại thì đọc riêng
    announceFirstRun();
  };
  if (mode === 'real' && media.recorder) {
    const recorder = media.recorder;
    // Lần ghi mới chờ lần dừng này lưu xong (stopSettled)
    let settle!: () => void;
    const stopping = media.stopping = new Promise<void>(r => { settle = r; });
    const saveStopped = async () => {
      const blob = new Blob(media.chunks, { type: media.mime });
      stopStream(media.stream); stopStream(media.display); stopSysAudio(media.sys);
      if (media.ctx) { media.ctx.close().catch(() => {}); }
      // Không xoá pending-* ở đây: renderer crash trong lúc lưu file cuối (vài chục MB) thì đó là phần duy nhất còn lại.
      // finish() xoá ngay sau khi ghi chú trỏ tới file mới đã lưu
      guardsPause();
      const channels = media.channels;
      Object.assign(media, { stream: null, display: null, sys: null, channels: '', recorder: null, chunks: [], ctx: null, analyser: null });
      // Xoá toàn bộ dữ liệu: onstop chạy sau AudioDB.clear(), lưu lúc này sẽ để lại file không thuộc ghi chú nào
      if (opts.discard) { clearPending(); return; }
      // Lần lưu mẩu đang dở phải xong trước, không thì nó ghi một mẩu sau khi finish() đã xoá
      await media.persistJob;
      if (n && blob.size) {
        const id = uid('a');
        try { await AudioDB.put(id, blob); n.audio = { id, mime: blob.type || 'audio/webm', size: blob.size, duration: seconds, createdAt: Date.now(), ...(channels ? { channels } : {}) }; if (!privCfg().persistAsked) askPersist(true); }
        catch (e) { toast(isDesktop() ? 'Không lưu được file ghi âm vào Cú Nốt. Mình tải file về máy ngay để không mất.' : 'Không lưu được file ghi âm vào trình duyệt. Mình tải file về máy ngay để không mất.', 'error', 5000); downloadBlob(`${slug(n.title)}-${n.date}.${audioExt(blob.type)}`, blob); }
      }
      finish();
    };
    const done = () => saveStopped().finally(() => { if (media.stopping === stopping) media.stopping = null; settle(); });
    // Recorder đã tự dừng (micro bị rút, lỗi encoder) thì không còn sự kiện stop: lưu ngay các chunk đã có
    if (recorder.state === 'inactive') { recorder.onstop = null; done(); }
    else { recorder.onstop = done; recorder.stop(); }
  } else { stopSysAudio(media.sys); media.sys = null; guardsOff(); finish(); }
}
