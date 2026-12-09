import { aiCfg, STT_PROVIDERS } from '../config/ai';
import { bundledWhisper, bundledWhisperLog, hideWhisperSecret, isDesktop, shownWhisperURL, startBundledWhisper, whisperEndpoint, whisperHost, whisperOnDevice } from '../config/platform';
import { recCfg } from '../config/recording';
import { detailsHtml } from '../core/details';
import { $, esc, icon } from '../core/dom';
import { fmtTimer } from '../core/format';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { whisperInference, whisperRoot } from '../ai/http';
import { enhance } from '../ai/summary';
import { AudioDB } from '../data/audio-db';
import { profileOf, sttLabel } from '../ai/providers';
import { noteById } from '../data/query';
import { save, saved, saveResult } from '../data/save';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { notifyDone } from '../desktop/notify';
import { downloadingModel, recommendedModel, whisperModelMissing } from '../desktop/model-status';
import { procEnd, procSet, procStart } from '../processing';
import { dropAudio } from '../recording/files';
import { mascot } from '../shell/widgets';
import { render } from '../router';
import { type ChannelEnergy, channelEnergy, OTHER_NAME, OTHER_SPEAKER } from './channels';
import { whisperLines } from './whisper-lines';
import { chunkWav, mergeChunks, wavChunks, wavSamples } from './whisper-chunks';
import { whisperGate } from './whisper-gate';

export { whisperLines };
import { canDiarize, diarizeNote, shouldDiarize } from './diarize';
import { liveTailBusy, mergeTurns } from './live';
import { editedCount } from './edit';
import { t } from '../i18n';
import { DETECT_SECONDS, inferenceFields, langCode, pickLang, planLang, firstSpeech, type WhisperLang } from './whisper-lang';

/* ---------- whisper.cpp chạy trên máy: tạo lời thoại thật từ file ghi âm ---------- */
export const WHISPER_CMD = './build/bin/whisper-server -m models/ggml-large-v3-turbo.bin --host 127.0.0.1 --port 17821';
const PORT_BUSY = () => t('transcript.whisper.portBusy');
// Desktop: chưa tự đổi địa chỉ thì gọi whisper-server đóng gói trong app (config/platform.ts)
export function whisperURL() { return whisperEndpoint(aiCfg().stt.endpoint, bundledWhisper()); }
export function usesWhisper() { return aiCfg().stt.provider === 'local-stt'; }
/* Giải mã thẳng ở 16 kHz: decodeAudioData hạ mẫu về sampleRate của context, không giữ cả file ở 48 kHz trong bộ nhớ
   (60 phút stereo 48 kHz là khoảng 1,4 GB Float32). Không tạo được context 16 kHz, hoặc kết quả không ra 16 kHz,
   thì quay về đường cũ: giải mã ở tần số mặc định rồi lấy mẫu lại bằng OfflineAudioContext.
   onChannels: file 2 kênh thì nhận năng lượng từng kênh (transcript/channels.ts), tính trên chính bản đã giải mã.
   onSystem: file 2 kênh thì nhận WAV 16 kHz mono của kênh máy (kênh 1) cho Tách người nói (transcript/diarize.ts), cũng từ bản này.
   onLead: nhận WAV DETECT_SECONDS giây bắt đầu ở chỗ có tiếng đầu tiên, để dò ngôn ngữ (#63). */
export async function toWav16k(blob, onChannels?: (e: ChannelEnergy) => void, onSystem?: (s: { wav: Uint8Array; seconds: number }) => void, onLead?: (wav: Blob) => void) {
  const AC = window.AudioContext || (window as any).webkitAudioContext; const rate = 16000;
  let ctx; try { ctx = new AC({ sampleRate: rate }); } catch (e) { ctx = new AC(); }
  let audio; try { audio = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close().catch(() => {}); }
  if (onChannels) { const chans = []; for (let c = 0; c < audio.numberOfChannels; c++) chans.push(audio.getChannelData(c)); const e = channelEnergy(chans, audio.sampleRate); if (e) onChannels(e); }
  if (onSystem && audio.numberOfChannels >= 2) { const s = await mono16k(audio, 1); onSystem({ wav: wavBytes(s.n, rate, s.at), seconds: s.n / rate }); }
  const m = await mono16k(audio);
  if (onLead) { const s0 = firstSpeech(m.n, m.at, rate); onLead(wavBlob(Math.min(m.n - s0, DETECT_SECONDS * rate), rate, i => m.at(s0 + i))); }
  return wavBlob(m.n, rate, m.at);
}
/* Mẫu 16 kHz mono từ bản đã giải mã: channel thì lấy riêng kênh đó, không thì trộn đều các kênh. Đã ở 16 kHz thì đọc thẳng,
   không chép thêm mảng; khác thì lấy mẫu lại bằng OfflineAudioContext. */
async function mono16k(audio, channel?: number): Promise<{ n: number; at: (i: number) => number }> {
  const rate = 16000;
  const chans = []; if (channel == null) for (let c = 0; c < audio.numberOfChannels; c++) chans.push(audio.getChannelData(c)); else chans.push(audio.getChannelData(channel));
  if (audio.sampleRate === rate) return { n: audio.length, at: i => { let s = 0; for (const ch of chans) s += ch[i]; return s / chans.length; } };
  let buf = audio;
  if (channel != null) { buf = new AudioBuffer({ length: audio.length, numberOfChannels: 1, sampleRate: audio.sampleRate }); buf.copyToChannel(chans[0], 0); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * rate)), rate);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const data = (await off.startRendering()).getChannelData(0);
  return { n: data.length, at: i => data[i] };
}
// WAV PCM 16-bit mono; sample(i) trả mẫu Float32 thứ i
export function wavBlob(n, rate, sample) { return new Blob([wavBytes(n, rate, sample)], { type: 'audio/wav' }); }
function wavBytes(n, rate, sample) {
  const ab = new ArrayBuffer(44 + n * 2); const v = new DataView(ab);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, sample(i))); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(ab);
}
export async function whisperPing(url) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 3000);
  try { await whisperRoot(url || whisperURL(), ctrl.signal); return true; } catch (e) { return false; } finally { clearTimeout(t); }
}
// Desktop gọi whisper.cpp qua tiến trình chính nên không vướng CORS; server đóng gói tự chạy cùng app (electron/whisper.ts)
export const usesBundled = () => !!bundledWhisper() && whisperURL() === bundledWhisper();
/** Dòng "Kiểm tra địa chỉ" của hộp lỗi: server đóng gói chỉ hiện máy và cổng, không hiện đường dẫn bí mật (#178) */
function whisperAddressText() {
  return usesBundled() ? t('transcript.whisper.addressBundled', { url: esc(shownWhisperURL(whisperURL())) }) : t('transcript.whisper.address', { url: esc(shownWhisperURL(whisperURL())) });
}
/** Câu "âm thanh đi tới đâu" của hộp đang chép (#178): server trên máy này thì nói rõ không rời máy, chỉ kèm tên máy */
export function whisperWhereText(elapsed: string) {
  const url = whisperURL();
  return whisperOnDevice(url) ? t('transcript.whisper.elapsedLocal', { elapsed, host: esc(whisperHost(url)) }) : t('transcript.whisper.elapsed', { elapsed, url: esc(shownWhisperURL(url)) });
}
/** Hộp lỗi whisper.cpp (#191): một câu cho người dùng và nút Thử lại ở chân hộp. Lý do kỹ thuật, cổng, lệnh chạy server và địa chỉ
    nằm trong phần Chi tiết thu gọn. plain: câu cho người dùng, mặc định theo server đóng gói hay server tự chạy;
    extra: HTML đặt đầu phần Chi tiết (mã lỗi, nội dung server trả về). */
export function whisperHelpHtml(reason, plain = defaultPlain(), extra = '') {
  return `<div class="od-stack" style="--od-gap:12px"><p>${plain}</p>${detailsHtml(`${extra}<p>${reason}</p>${whisperStepsHtml()}`)}</div>`;
}
/** #208: server tự chạy ở máy khác thì không nói "trên máy này" */
function defaultPlain() {
  if (usesBundled()) return t('transcript.whisper.plainBundled');
  return whisperOnDevice(whisperURL()) ? t('transcript.whisper.plainOwn') : t('transcript.whisper.plainRemote');
}
function whisperStepsHtml() {
  if (isDesktop()) {
    // Đường dẫn log do tiến trình chính báo (userData thật của Electron), không viết cứng
    const logFile = bundledWhisperLog();
    const run = usesBundled()
      ? `<li><strong>${t('transcript.whisper.reopenTitle')}</strong><span>${t('transcript.whisper.reopen')}${logFile ? ` ${t('transcript.whisper.logAt', { file: esc(logFile) })}` : ''}</span></li>`
      : `<li><strong>${t('transcript.whisper.ownServerTitle')}</strong><span>${t('transcript.whisper.ownServer')} ${PORT_BUSY()}</span></li>`;
    return `<ol class="w-help">
      ${run}
      <li><strong>${t('transcript.whisper.addressTitle')}</strong><span>${whisperAddressText()}</span></li>
    </ol>`;
  }
  return `<ol class="w-help">
      <li><strong>${t('transcript.whisper.runTitle')}</strong><code class="w-cmd">${esc(WHISPER_CMD)}</code><span>${PORT_BUSY()}</span></li>
      <li><strong>${t('transcript.whisper.addressTitle')}</strong><span>${whisperAddressText()}</span></li>
      <li><strong>${t('transcript.whisper.corsTitle')}</strong><span>${t('transcript.whisper.cors')}</span></li>
    </ol>`;
}
/** Form gửi POST /inference: cả file (whisperTranscribe) và từng đoạn của lời thoại trực tiếp (transcript/live.ts) */
/** Form gửi một đoạn của lời thoại trực tiếp: cùng trường với request cả file (inferenceFields). Tự nhận diện gửi 'auto'
    vì đoạn ngắn chưa đủ để dò một lần rồi khoá như whisperTranscribe. */
export function whisperForm(wav: Blob) {
  const fd = new FormData(); fd.append('file', wav, 'tawny.wav');
  const lg = state.settings.language; const vocab = recCfg().vocab.split('\n').map(x => x.trim()).filter(Boolean).join(', ');
  for (const [k, v] of inferenceFields(lg === 'auto' ? 'auto' : lg === 'en' ? 'en' : 'vi', vocab)) fd.append(k, v);
  return fd;
}
/** Gửi một đoạn của lời thoại trực tiếp; đếm vào whisperBusy() như request cả file (#56). Lỗi HTTP thì ném.
    Đoạn đã đóng ('live') được gửi trước đoạn của lượt chép cả file (whisper-gate.ts). Xem trước ('preview') chỉ gửi khi
    không request nào đang chạy hay đang chờ, không thì trả null (bỏ lượt xem trước đó). */
export async function whisperSegment(wav: Blob, signal?: AbortSignal, kind: 'live' | 'preview' = 'live') {
  wjob.inflight++;
  try {
    if (kind === 'preview') return await whisperGate.tryRun(async () => segmentJson(await whisperInference(whisperURL(), whisperForm(wav), signal)));
    return await whisperGate.run('live', signal, async () => segmentJson(await whisperInference(whisperURL(), whisperForm(wav), signal)));
  } finally { wjob.inflight--; }
}
async function segmentJson(res: Response) {
  if (!res.ok) throw Object.assign(new Error('http'), { status: res.status });
  return await res.json();
}
const wjob = { ctrl: null, timer: null, inflight: 0 };
/** whisper-server trả HTTP lỗi cho một request của lượt chép cả file */
class ServerError extends Error { constructor(public status: number, public body: string) { super('http'); } }
/** Đang gửi âm thanh cho whisper-server (#56: không đổi hay xoá model lúc này, request đang chạy sẽ bị cắt) */
export function whisperBusy() { return wjob.inflight > 0; }
export async function whisperTranscribe(noteId, opts: Record<string, any> = {}) {
  const n = noteById(noteId);
  if (!n || !n.audio) { toast(t('recording.files.none'), 'error'); return; }
  if (rec.active && rec.noteId === n.id) { toast(t('transcript.whisper.stopFirst'), 'error'); return; }
  // Lời thoại trực tiếp còn đang chép phần cuối (#61): chạy cả file lúc này sẽ ra dòng trùng
  if (liveTailBusy(n.id)) { toast(t('transcript.live.tailBusy'), 'info', 3000); return; }
  if (!usesWhisper()) {
    confirmModal({ title: t('transcript.whisper.switchTitle'), text: t('transcript.whisper.switchText', { model: esc(sttLabel()) }), okLabel: t('transcript.whisper.switchOk'),
      onOk() { const c = aiCfg().stt; const p = STT_PROVIDERS.find(x => x.id === 'local-stt'); const pr = profileOf(p); c.provider = p.id; c.model = ''; c.endpoint = pr.endpoint || p.endpoint; save(); setTimeout(() => whisperTranscribe(noteId, opts), 160); } });
    return;
  }
  // Dòng đã sửa tay (#153): hỏi riêng trước khi bỏ chỗ sửa, kể cả khi nơi gọi đã hỏi thay lời thoại (confirmed)
  const edited = editedCount(n);
  if (edited && !opts.editsOk) { confirmModal({ title: t('transcript.edit.redoTitle'), text: t('transcript.edit.redoText', { count: edited, total: n.transcript.length }), okLabel: t('transcript.edit.redoOk'), danger: true, onOk() { setTimeout(() => whisperTranscribe(noteId, { ...opts, confirmed: true, editsOk: true }), 160); } }); return; }
  const real = /^(browser|browser-local|whisper-local)$/.test(n.tsource || '') && n.transcript.length;
  if (real && !opts.confirmed) { confirmModal({ title: t('transcript.whisper.replaceTitle'), text: t('transcript.whisper.replaceText', { count: n.transcript.length }), okLabel: t('transcript.whisper.replaceOk'), onOk() { setTimeout(() => whisperTranscribe(noteId, { ...opts, confirmed: true }), 160); } }); return; }
  // Bản cài không có model (#56): chưa tải model nào thì ghi chú vào hàng chờ, tải xong tự chạy (transcript/queue.ts).
  // Sau hộp hỏi thay lời thoại cũ: lúc chạy từ hàng chờ không hỏi lại
  if (usesBundled() && (await whisperModelMissing())) { queueTranscript(n, opts); return; }
  // Hàng chờ (#56) bỏ qua ghi chú đang chép ở đây (người dùng bấm Tạo lời thoại khi hàng chờ đang chạy ghi chú khác)
  running.add(n.id);
  try { await runWhisper(n, opts); } finally { running.delete(n.id); if (n.whisperQueue) render(); }
}
const running = new Set<string>();
/** Ghi chú đang được chép lời bằng whisper (từ lúc qua bước kiểm model tới khi xong hay lỗi) */
export const whisperRunning = (noteId: string) => running.has(noteId);
async function runWhisper(n, opts: Record<string, any>) {
  const ctrl = new AbortController(); wjob.ctrl = ctrl; const t0 = Date.now(); let done = false;
  const step = (i) => { if (opts.bg) procSet(['', t('transcript.whisper.stepWav'), t('transcript.whisper.stepListen'), t('transcript.whisper.stepJoin')][i]); [1, 2, 3].forEach(k => { const el = $('#w-s' + k); if (el) { el.classList.toggle('is-done', k < i); el.classList.toggle('is-active', k === i); } }); };
  if (opts.bg) procStart(n, t('transcript.whisper.stage'), t('transcript.whisper.stepWav'), ctrl); else openModal({ title: t('transcript.whisper.stage'), body: `<div class="od-row-top" style="--od-gap:16px">${mascot('processing', 'mascot-sm')}<div class="od-stack od-fill" style="--od-gap:12px">
      <ol class="w-steps" aria-live="polite"><li id="w-s1" class="is-active">${t('transcript.whisper.s1')}</li><li id="w-s2"><span>${t('transcript.whisper.s2', { duration: `<span class="od-nowrap">${fmtTimer(n.audio.duration)}</span>` })}</span></li><li id="w-s3">${t('transcript.whisper.s3')}</li></ol>
      <p class="small muted">${whisperWhereText('<span id="w-elapsed" class="od-nowrap">00:00</span>')}</p></div></div>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button>`,
    onClose() { if (!done) ctrl.abort(); clearInterval(wjob.timer); } });
  clearInterval(wjob.timer); wjob.timer = setInterval(() => { const el = $('#w-elapsed'); if (el) el.textContent = fmtTimer(Math.round((Date.now() - t0) / 1000)); }, 1000);
  const fail = (title, html) => { done = true; clearInterval(wjob.timer); if (opts.bg) procEnd(); notifyDone(n, 'transcriptFail'); openModal({ title, body: html, foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a><button class="btn btn-primary" data-action="whisper-run" data-note="${esc(n.id)}"${opts.lang ? ` data-lang="${esc(opts.lang)}"` : ''}>${icon('refresh', 'icon icon-sm')}${t('common.retry')}</button>` }); };
  let wav; let energy: ChannelEnergy | null = null;
  // Ngôn ngữ: ép (nút Chép lại bằng …) → Cài đặt → đã khoá cho ghi chú → dò trên đoạn có tiếng đầu tiên (#63)
  const plan = planLang(state.settings.language, n.whisper, opts.lang); let lead: Blob | null = null;
  // Kênh máy cho Tách người nói lấy ngay lúc giải mã, không giải mã file lần hai; bỏ tham chiếu ngay khi dùng xong
  let sys: { wav: Uint8Array; seconds: number } | null = null;
  try { const blob = await AudioDB.get(n.audio.id); if (!blob) throw new Error('missing'); wav = await toWav16k(blob, n.audio.channels === 'mic+system' ? e => { energy = e; } : undefined, canDiarize(n) ? s => { sys = s; } : undefined, plan === 'detect' ? b => { lead = b; } : undefined); }
  catch (e) { if (ctrl.signal.aborted) return; fail(t('transcript.whisper.readFailTitle'), t('transcript.whisper.readFail')); return; }
  if (ctrl.signal.aborted) return;
  // whisper-server đóng gói chỉ chạy khi cần (#88): lần đầu sau khi mở app hay sau 10 phút rảnh phải nạp model (khoảng 0,5 giây)
  const warm = usesBundled() ? startBundledWhisper() : null;
  if (warm) {
    if (opts.bg) procSet(t('transcript.whisper.stepLoad'));
    const s2 = $('#w-s2'); const label = s2?.innerHTML;
    if (s2) { s2.textContent = t('transcript.whisper.stepLoad'); s2.classList.add('is-active'); $('#w-s1')?.classList.replace('is-active', 'is-done'); }
    await warm;
    if (s2 && label != null) s2.innerHTML = label;
    if (ctrl.signal.aborted) return;
  }
  step(2);
  const vocab = recCfg().vocab.split('\n').map(x => x.trim()).filter(Boolean).join(', ');
  let data; let lang: WhisperLang | 'auto' = plan === 'detect' ? 'auto' : plan;
  wjob.inflight++;
  try {
    // Dò ngôn ngữ trong cùng inflight và cùng signal: đổi model (#56) không cắt giữa chừng, Huỷ thì dừng hẳn.
    // Server lỗi hay trả dữ liệu lạ thì gửi 'auto' như trước.
    if (plan === 'detect' && lead) {
      try {
        const dfd = new FormData(); dfd.append('file', lead, 'tawny-lang.wav'); for (const [k, v] of inferenceFields('auto', '', true)) dfd.append(k, v);
        const picked = await whisperGate.run('file', ctrl.signal, async () => { const dr = await whisperInference(whisperURL(), dfd, ctrl.signal); return dr.ok ? pickLang(await dr.json()) : null; });
        if (picked) lang = picked;
      } catch (e) { if (ctrl.signal.aborted) throw e; }
      lead = null;
    }
    // Bản desktop chia file thành đoạn ≤ 30 giây (#61): giữa hai đoạn, đoạn của lời thoại trực tiếp được gửi trước (whisper-gate.ts).
    // Bản web không có lời thoại trực tiếp: một request cả file như trước.
    const chunks = isDesktop() ? await wavChunks(wav) : [{ from: 0, to: wavSamples(wav) }];
    // Dò lỗi ('auto'): đoạn sau dùng ngôn ngữ server báo ở đoạn đầu nếu là vi/en, như whisper dò một lần ở 30 giây đầu khi chép cả file.
    // Biến riêng: không đổi lang, để lượt dò lỗi không khoá ngôn ngữ cho ghi chú (n.whisper.auto)
    let chunkLang: WhisperLang | 'auto' = lang;
    const parts: { at: number; data: any }[] = [];
    for (const c of chunks) {
      // Cả với server người dùng tự chạy: không nạp chữ đoạn trước làm ngữ cảnh (gây lặp câu), chặn token không phải lời nói
      const fd = new FormData(); fd.append('file', chunks.length > 1 ? chunkWav(wav, c) : wav, 'tawny.wav'); for (const [k, v] of inferenceFields(chunkLang, vocab)) fd.append(k, v);
      const part = await whisperGate.run('file', ctrl.signal, async () => {
        const res = await whisperInference(whisperURL(), fd, ctrl.signal);
        if (!res.ok) throw new ServerError(res.status, hideWhisperSecret((await res.text().catch(() => '')).slice(0, 200)));
        return await res.json();
      });
      parts.push({ at: c.from / 16000, data: part });
      if (chunkLang === 'auto') chunkLang = langCode(part?.language) || 'auto';
    }
    data = parts.length === 1 ? parts[0].data : mergeChunks(parts);
  } catch (e) {
    if (ctrl.signal.aborted) { toast(t('transcript.whisper.cancelled'), 'info', 2000); return; }
    if (e instanceof ServerError) { fail(t('transcript.whisper.serverErrTitle'), whisperHelpHtml(usesBundled() ? t('transcript.whisper.seeLog') : t('transcript.whisper.seeWindow'), t('transcript.whisper.plainServer'), `${t('transcript.whisper.serverErr', { status: e.status })}${e.body ? `<pre class="w-err">${esc(e.body)}</pre>` : ''}`)); return; }
    // Server đóng gói: người dùng không tự chạy whisper.cpp nên tiêu đề nói việc chưa xong, không nói tên server
    fail(usesBundled() ? t('transcript.whisper.connectTitleBundled') : t('transcript.whisper.connectTitle'), whisperHelpHtml(t('transcript.whisper.connect', { url: esc(shownWhisperURL(whisperURL())) }))); return;
  } finally { wjob.inflight--; }
  step(3);
  const lines = whisperLines(data, energy); energy = null;
  done = true; clearInterval(wjob.timer); if (opts.bg) procEnd(); else closeModal(true);
  if (!lines.length) { toast(t('transcript.whisper.noSpeech'), 'info', 4500); notifyDone(n, 'transcriptFail'); return; }
  // Lời thoại đã có: hết chờ. Lỗi, huỷ, không nghe thấy tiếng hay app tắt giữa chừng thì giữ cờ chờ để Tự xoá không xoá file ghi âm (#56)
  delete n.whisperQueue;
  n.transcript = lines; n.tsource = 'whisper-local'; n.attendees = [...new Set(['me', ...n.attendees])];
  // Tên mặc định của người bên kia; tên người dùng đã đặt ở hộp Xem lại thì giữ khi chạy lại whisper
  if (lines.some(l => l[0] === OTHER_SPEAKER)) { n.speakers = n.speakers || {}; if (!n.speakers[OTHER_SPEAKER]) n.speakers[OTHER_SPEAKER] = OTHER_NAME; }
  // lang: mã vi/en, ưu tiên ngôn ngữ server báo như trước (ai/prompts.ts meetingLang đọc để chọn ngôn ngữ tóm tắt). Cài đặt Tự nhận diện: auto: true khoá ngôn ngữ cho ghi chú (dò ra, hoặc người dùng
  // chọn lại bằng nút Chép lại bằng …), lần chạy sau dùng lại, không dò lại
  n.whisper = { at: Date.now(), model: data.model || '', seconds: Math.round((Date.now() - t0) / 1000), lang: langCode(data.language) || (lang === 'auto' ? data.language || 'auto' : lang), ...(state.settings.language === 'auto' && lang !== 'auto' ? { auto: true } : {}), ...(langCode(opts.lang) ? { chosen: true } : {}) };
  aiCfg().status.stt = { ok: true, at: Date.now() };
  // Lưu hỏng (bộ nhớ đầy, #160): báo mỗi lần, và afterTranscript không xoá file ghi âm
  saveResult(); render();
  toast(t('transcript.whisper.done', { count: lines.length, time: fmtTimer(n.whisper.seconds) }), 'success', 4500);
  await afterTranscript(n, opts, async () => { const s = sys; sys = null; if (!s) throw new Error('mono'); return s; });
  sys = null;
}
/** Ghi chú vào hàng chờ model (#56): giữ lựa chọn của lần chạy này (tóm tắt sau, xoá file sau), báo cho người dùng và mời tải
    model nên dùng. Đang tải rồi thì chỉ báo sẽ tự chạy. */
export function queueTranscript(n, opts: Record<string, any> = {}) {
  n.whisperQueue = { ...(opts.then ? { then: String(opts.then) } : {}), ...(opts.drop ? { drop: true } : {}), at: Date.now() };
  if (!n.transcript.length && n.tsource !== 'whisper-pending') n.tsource = 'whisper-pending';
  save(); render();
  const going = downloadingModel(); const rec = recommendedModel();
  const text = going ? t('transcript.queue.downloading', { title: esc(n.title) }) : t('transcript.queue.text', { title: esc(n.title) });
  const get = !going && rec ? `<button class="btn btn-primary" data-action="wm-get">${icon('download', 'icon icon-sm')}${t('transcript.queue.get', { size: rec.sizeMB })}</button>` : '';
  openModal({ title: t('transcript.queue.title'), body: `<div class="od-row-top" style="--od-gap:16px">${mascot('idle', 'mascot-sm')}<p class="od-fill">${text}</p></div>`,
    foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('transcript.queue.choose')}</a><button class="btn" data-action="close-modal">${t('transcript.queue.later')}</button>${get}` });
}
/* Tách người nói (tuỳ chọn) chạy sau whisper, trước tóm tắt và trước khi xoá file (Chỉ giữ lời thoại);
   lỗi hay huỷ thì giữ Tôi / Người bên kia và vẫn xoá file như đã chọn. after: việc làm ngay sau tách người nói (gộp dòng của lời thoại trực tiếp).
   Chỉ giữ lời thoại: lời thoại phải lưu được trước (saveResult true) mới xoá file; lưu hỏng thì giữ file, vì app tắt lúc đó mất cả hai (#160). */
async function afterTranscript(n, opts: Record<string, any>, loadSys: () => Promise<{ wav: Uint8Array; seconds: number }>, after?: () => void) {
  try {
    if (shouldDiarize(n)) await diarizeNote(n.id, loadSys);
  } finally {
    if (after) after();
    // Bản desktop: lời thoại phải tới file trên đĩa (saved) rồi mới xoá file ghi âm
    if (opts.drop && saveResult() && await saved()) { dropAudio(n); save(); render(); }
  }
  // Chỉ báo bước cuối: còn tóm tắt nối sau thì tóm tắt báo. Tóm tắt không chạy (chưa chọn model: hộp Chưa có AI) thì báo lời thoại đã xong.
  // Báo cả khi người dùng bấm tay (#173): tiến trình chính chỉ hiện khi cửa sổ ẩn, thu nhỏ hay không focus (electron/notify.ts)
  if (opts.then === 'enhance' && enhance(n.id, { bg: opts.bg, auto: !!opts.bg })) return;
  notifyDone(n, 'transcript');
}
/** Lời thoại trực tiếp đã xong nhưng còn bước sau (n.whisper.post, #61): tách người nói (giải mã file chỉ để lấy kênh máy),
    rồi gộp dòng cùng người nói, rồi xoá file nếu chọn Chỉ giữ lời thoại, rồi tóm tắt. autoProcess và Xem lại gọi thay whisperTranscribe. */
export async function postLive(noteId, opts: Record<string, any> = {}) {
  const n = noteById(noteId); if (!n) return;
  if (n.whisper) delete n.whisper.post;
  save();
  await afterTranscript(n, opts, async () => {
    const blob = n.audio ? await AudioDB.get(n.audio.id) : null; if (!blob) throw new Error('missing');
    let sys: { wav: Uint8Array; seconds: number } | null = null;
    await toWav16k(blob, undefined, s => { sys = s; });
    if (!sys) throw new Error('mono');
    return sys;
  }, () => { const cur = noteById(noteId); if (cur) { cur.transcript = mergeTurns(cur.transcript); save(); render(); } });
}
