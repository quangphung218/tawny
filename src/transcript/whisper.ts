import { aiCfg, STT_PROVIDERS } from '../config/ai';
import { bundledWhisper, hideWhisperSecret, isDesktop, shownWhisperURL, startBundledWhisper, whisperEndpoint, whisperOnDevice } from '../config/platform';
import { recCfg } from '../config/recording';
import { detailsHtml } from '../core/details';
import { $, esc, icon, setText } from '../core/dom';
import { fmtTimer } from '../core/format';
import { setEditorPane } from '../core/pane';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { whisperInference, whisperRoot } from '../ai/http';
import { enhance } from '../ai/summary';
import { AudioDB } from '../data/audio-db';
import { langDiffers, noteLang } from '../data/meeting-lang';
import { profileOf, sttLabel } from '../ai/providers';
import { noteById } from '../data/query';
import type { TranscriptLine } from '../data/types';
import { noteWritten } from '../data/notes-store';
import { save, saveResult } from '../data/save';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { notifyDone } from '../desktop/notify';
import { comingModel, recommendedModel, whisperModelMissing } from '../desktop/model-status';
import { proc, procEnd, procSet, procStart } from '../processing';
import { waitState } from './wait';
import { importMaxBytes } from './import-types';
import { dropAudio } from '../recording/files';
import { mascot } from '../shell/widgets';
import { render, route } from '../router';
import { type ChannelEnergy, channelEnergy, OTHER_NAME, OTHER_SPEAKER } from './channels';
import { dropOverlap, whisperLines } from './whisper-lines';
import { chunkWav, type KeptChunk, liveChunks, liveLines, mergeChunks, wavChunks } from './whisper-chunks';
import { liveModelGate, whisperGate } from './whisper-gate';
import { blobPcm, extOf, firstSpeechPcm, helperPcm, type Pcm, wav16kData } from './pcm';
import { streamableFile } from './import-types';

export { whisperLines };
import { canDiarize, diarizeNote, shouldDiarize } from './diarize';
import { liveTailBusy, mergeTurns, needsRedo } from './live';
import { editedCount, editingLine, saveOpenEdit } from './edit';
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
/** Dòng "Kiểm tra địa chỉ" của hộp lỗi, chỉ cho server người dùng tự chạy. Server đóng gói thì không có dòng này (#281):
    người dùng không đổi được địa chỉ của nó */
function whisperAddressText() {
  return t('transcript.whisper.address', { url: esc(shownWhisperURL(whisperURL())) });
}
/** Dòng thời gian đã chạy của hộp đang chép. #281: không nói âm thanh đi tới địa chỉ nào */
export function whisperWhereText(elapsed: string) {
  return t('transcript.whisper.elapsed', { elapsed });
}
/** Hộp lỗi whisper.cpp (#191): một câu cho người dùng và nút Thử lại ở chân hộp. Lý do kỹ thuật, cổng, lệnh chạy server và địa chỉ
    nằm trong phần Chi tiết thu gọn. plain: câu cho người dùng, mặc định theo server đóng gói hay server tự chạy;
    extra: HTML đặt đầu phần Chi tiết (mã lỗi, nội dung server trả về). */
export function whisperHelpHtml(reason, plain = defaultPlain(), extra = '') {
  return `<div class="od-stack" style="--od-gap:12px"><p>${plain}</p>${detailsHtml(`${extra}${reason ? `<p>${reason}</p>` : ''}${whisperStepsHtml()}`)}</div>`;
}
/** #208: server tự chạy ở máy khác thì không nói "trên máy này" */
function defaultPlain() {
  if (usesBundled()) return t('transcript.whisper.plainBundled');
  return whisperOnDevice(whisperURL()) ? t('transcript.whisper.plainOwn') : t('transcript.whisper.plainRemote');
}
function whisperStepsHtml() {
  if (isDesktop()) {
    // Server đóng gói: chỉ còn bước mở lại Tawny (#281: không hiện đường dẫn log hay địa chỉ server)
    if (usesBundled()) return `<ol class="w-help">
      <li><strong>${t('transcript.whisper.reopenTitle')}</strong><span>${t('transcript.whisper.reopen')}</span></li>
    </ol>`;
    return `<ol class="w-help">
      <li><strong>${t('transcript.whisper.ownServerTitle')}</strong><span>${t('transcript.whisper.ownServer')} ${PORT_BUSY()}</span></li>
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
export function whisperForm(wav: Blob, lg: string) {
  const fd = new FormData(); fd.append('file', wav, 'tawny.wav');
  const vocab = recCfg().vocab.split('\n').map(x => x.trim()).filter(Boolean).join(', ');
  for (const [k, v] of inferenceFields(lg === 'auto' ? 'auto' : lg === 'en' ? 'en' : 'vi', vocab)) fd.append(k, v);
  return fd;
}
/** Gửi một đoạn của lời thoại trực tiếp; đếm vào whisperBusy() như request cả file (#56). Lỗi HTTP thì ném.
    Đoạn đã đóng ('live') được gửi trước đoạn của lượt chép cả file (whisper-gate.ts). Xem trước ('preview') chỉ gửi khi
    không request nào đang chạy hay đang chờ, không thì trả null (bỏ lượt xem trước đó).
    base: địa chỉ server model nhanh (#330), '' là server của model đang chọn. timed: nhận thời gian xử lý, không tính lúc chờ lượt. */
export async function whisperSegment(wav: Blob, signal?: AbortSignal, kind: 'live' | 'preview' = 'live', lang: string = state.settings.language, base = '', timed?: (ms: number) => void) {
  const json = async (ask: () => Promise<Response>) => { const t0 = performance.now(); const data = await segmentJson(await ask()); timed?.(performance.now() - t0); return data; };
  wjob.inflight++;
  try {
    if (base) return await liveModelGate.run('live', signal, () => json(() => whisperInference(base, whisperForm(wav, lang), signal)));
    if (kind === 'preview') return await whisperGate.tryRun(() => json(() => whisperInference(whisperURL(), whisperForm(wav, lang), signal)));
    return await whisperGate.run('live', signal, () => json(() => whisperInference(whisperURL(), whisperForm(wav, lang), signal)));
  } finally { wjob.inflight--; }
}
async function segmentJson(res: Response) {
  if (!res.ok) throw Object.assign(new Error('http'), { status: res.status });
  return await res.json();
}
const wjob = { inflight: 0 };
/** Đọc PCM của file đang chép lỗi (khác lỗi server) */
class ReadError extends Error {}
/** File quá lớn cho đường giải mã trong renderer (helper không dùng được) */
class TooBigError extends Error { constructor(public max: number) { super('too-big'); } }
const readError = (e: unknown): never => { throw Object.assign(new ReadError('read'), { cause: e }); };
/** whisper-server trả HTTP lỗi cho một request của lượt chép cả file */
class ServerError extends Error { constructor(public status: number, public body: string) { super('http'); } }
/** Đang gửi âm thanh cho whisper-server (#56: không đổi hay xoá model lúc này, request đang chạy sẽ bị cắt) */
export function whisperBusy() { return wjob.inflight > 0; }
export async function whisperTranscribe(noteId, opts: Record<string, any> = {}) {
  const n = noteById(noteId);
  if (!n || !n.audio) { toast(t('recording.files.none'), 'error'); return; }
  // Lượt thứ hai cho cùng ghi chú khi lượt trước đang chạy nền (#223). Cùng file: không chạy, báo đang tạo.
  // File đã đổi (nhập file khác, ghi âm đè, xoá rồi gắn file mới): huỷ lượt của file cũ, đợi nó dừng hẳn rồi chạy cho file mới
  if (running.has(n.id)) {
    if (runningAudio.get(n.id) === n.audio.id) { toast(t('transcript.whisper.already'), 'info', 3000); return; }
    await whisperCancel(n.id);
    if (!state.notes.includes(n) || !n.audio) return;
    if (running.has(n.id)) { toast(t('transcript.whisper.already'), 'info', 3000); return; }
  }
  if (rec.active && rec.noteId === n.id) { toast(t('transcript.whisper.stopFirst'), 'error'); return; }
  // Lời thoại trực tiếp còn đang chép phần cuối (#61): chạy cả file lúc này sẽ ra dòng trùng
  if (liveTailBusy(n.id)) { toast(t('transcript.live.tailBusy'), 'info', 3000); return; }
  if (!usesWhisper()) {
    confirmModal({ title: t('transcript.whisper.switchTitle'), text: t('transcript.whisper.switchText', { model: esc(sttLabel()) }), okLabel: t('transcript.whisper.switchOk'),
      onOk() { const c = aiCfg().stt; const p = STT_PROVIDERS.find(x => x.id === 'local-stt'); const pr = profileOf(p); c.provider = p.id; c.model = ''; c.endpoint = pr.endpoint || p.endpoint; save(); setTimeout(() => whisperTranscribe(noteId, opts), 160); } });
    return;
  }
  // Dòng đã sửa tay (#153): hỏi riêng trước khi bỏ chỗ sửa, kể cả khi nơi gọi đã hỏi thay lời thoại (confirmed)
  // Bản ghi vừa dừng còn chờ chép (whisper-pending, needsRedo) thì không hỏi: lượt này giữ các dòng đã sửa (liveChunks)
  const redo = needsRedo(n);
  const edited = n.tsource === 'whisper-pending' || redo ? 0 : editedCount(n);
  if (edited && !opts.editsOk) { confirmModal({ title: t('transcript.edit.redoTitle'), text: t('transcript.edit.redoText', { count: edited, total: n.transcript.length }), okLabel: t('transcript.edit.redoOk'), danger: true, onOk() { setTimeout(() => whisperTranscribe(noteId, { ...opts, confirmed: true, editsOk: true }), 160); } }); return; }
  const real = /^(browser|browser-local|whisper-local)$/.test(n.tsource || '') && n.transcript.length;
  if (real && !opts.confirmed) { confirmModal({ title: t('transcript.whisper.replaceTitle'), text: t('transcript.whisper.replaceText', { count: n.transcript.length }), okLabel: t('transcript.whisper.replaceOk'), onOk() { setTimeout(() => whisperTranscribe(noteId, { ...opts, confirmed: true }), 160); } }); return; }
  // Bản cài không có model (#56): chưa tải model nào thì ghi chú vào hàng chờ, tải xong tự chạy (transcript/queue.ts).
  // Sau hộp hỏi thay lời thoại cũ: lúc chạy từ hàng chờ không hỏi lại
  if (usesBundled() && (await whisperModelMissing())) { queueTranscript(n, opts); return; }
  // Hàng chờ (#56) bỏ qua ghi chú đang chép ở đây (người dùng bấm Tạo lời thoại khi hàng chờ đang chạy ghi chú khác)
  running.add(n.id); runningAudio.set(n.id, n.audio.id);
  // App tắt giữa chừng: lần mở sau chép lại (queue.ts) rồi làm tiếp đúng bước sau
  if (redo) { n.whisperQueue = { ...n.whisperQueue!, ...(opts.then ? { then: String(opts.then) } : {}), ...(opts.drop ? { drop: true } : {}) }; save(); }
  // Panel lời thoại của ghi chú đang mở đổi sang "Đang tạo lời thoại…" (#223); các lần sau chỉ vá chữ tiến độ tại chỗ
  if (n.tsource === 'whisper-pending' && route().name === 'note' && route().arg.split('?')[0] === n.id) render();
  // runs giữ lời hứa xong sau phần dọn (running, runningAudio): whisperCancel đợi lời hứa này rồi mới chạy lượt mới
  const job = (async () => { try { await runWhisper(n, opts); } finally { running.delete(n.id); runningAudio.delete(n.id); runs.delete(n.id); if (n.whisperQueue) render(); } })();
  runs.set(n.id, job.catch(() => {}));
  await job;
}
const runs = new Map<string, Promise<void>>();
const running = new Set<string>();
/** File ghi âm (audio id) mà lượt đang chạy của ghi chú đang chép */
const runningAudio = new Map<string, string>();
/** Lượt bị huỷ vì file đã đổi (whisperCancel): không báo "Đã huỷ" */
const quietCancel = new WeakSet<AbortController>();
/** Ghi chú đang được chép lời bằng whisper (từ lúc qua bước kiểm model tới khi xong hay lỗi) */
export const whisperRunning = (noteId: string) => running.has(noteId);
/** Tiến độ lượt chép của ghi chú (#223): đoạn đã xong / tổng số đoạn; null khi chưa chia đoạn */
const progress = new Map<string, { done: number; total: number }>();
const ctrls = new Map<string, AbortController>();
/** Chữ tiến độ cho panel lời thoại (screens/editor.ts): "Đang tạo lời thoại… 37/141" */
export function whisperProgressText(noteId: string) {
  const p = progress.get(noteId);
  // Cùng số với hộp và thanh ("Phần 8/68"): đoạn đang gửi, không phải đoạn đã xong
  return p && p.total > 1 ? t('transcript.whisper.creatingN', { done: Math.min(p.total, p.done + 1), total: p.total }) : t('transcript.whisper.creating');
}
/** Huỷ lượt chép đang chạy của ghi chú (nhập file khác thay file ghi âm của nó); xong khi lượt đó đã dừng hẳn */
export async function whisperCancel(noteId: string, opts: { quiet?: boolean } = { quiet: true }) {
  const c = ctrls.get(noteId); if (c) { if (opts.quiet) quietCancel.add(c); c.abort(); }
  await runs.get(noteId);
}
/** "Phần 37/141 · còn khoảng 4 phút": part là đoạn đang gửi; còn lại ước theo thời gian trung bình các đoạn đã xong */
export function partText(done: number, total: number, msLeft: number | null) {
  const part = Math.min(total, done + 1);
  if (msLeft == null) return t('transcript.whisper.part', { part, total });
  const min = Math.round(msLeft / 60000);
  return min < 1 ? t('transcript.whisper.partLeftShort', { part, total }) : t('transcript.whisper.partLeft', { part, total, min });
}
let jobSeq = 0;
/** Nguồn PCM của file ghi âm (#224). File 'mic+system' cần năng lượng từng kênh và kênh máy: giải mã cả file trong renderer như trước
    (toWav16k). Còn lại: WAV 16 kHz mono đọc thẳng; bản desktop có tawny-helper thì giải mã theo luồng ở tiến trình con;
    helper không dùng được (bản web, helper cũ, webm/ogg) thì toWav16k. */
async function openPcm(n, blob: Blob, signal: AbortSignal, cb: { energy?: (e: ChannelEnergy) => void; sys?: (s: { wav: Uint8Array; seconds: number }) => void; lead?: boolean; decode?: (pct: number) => void }): Promise<{ pcm: Pcm; lead: Blob | null }> {
  const lead = async (pcm: Pcm) => { if (!cb.lead) return null; const s0 = await firstSpeechPcm(pcm); return chunkWav(pcm, { from: s0, to: Math.min(pcm.samples, s0 + DETECT_SECONDS * 16000) }); };
  if (n.audio.channels !== 'mic+system') {
    // Chỉ đọc header khi file có vẻ là WAV (kiểu MIME hay đuôi): file khác không tốn thêm lượt đọc
    const data = /wav/i.test(`${n.audio.mime || ''} ${n.audio.name || ''}`) ? await wav16kData(blob) : null;
    if (data) { const pcm = blobPcm(blob, data); return { pcm, lead: await lead(pcm) }; }
    if (streamableFile({ type: n.audio.mime, name: n.audio.name || '' })) {
      const r = await helperPcm(blob, signal, (s, d) => { if (d > 0) cb.decode?.(Math.min(99, Math.floor((s / d) * 100))); }, extOf(n.audio.name, n.audio.mime));
      if (!('kind' in r)) { try { return { pcm: r, lead: await lead(r) }; } catch (e) { r.close(); throw e; } }
      if (r.kind === 'no-audio') throw new Error('no-audio');
      // Helper bị dừng từ ngoài (app thoát): báo lỗi đọc, không giải mã lại cả file trong renderer
      if (r.kind === 'cancel') throw new Error('cancel');
      // unsupported / error: giải mã trong renderer như trước, trong giới hạn cỡ của đường này (dưới đây)
    }
  }
  if (signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
  // Giải mã trong renderer giữ cả file trong bộ nhớ: file nhập lớn hơn giới hạn cũ (500 MB, video 1 GB) thì báo, không giải mã (#224)
  const max = importMaxBytes({ type: n.audio.mime, name: n.audio.name || '' }, false);
  if (n.audio.imported && blob.size > max) throw new TooBigError(max);
  let leadBlob: Blob | null = null;
  const wav = await toWav16k(blob, cb.energy, cb.sys, cb.lead ? b => { leadBlob = b; } : undefined);
  return { pcm: blobPcm(wav, { offset: 44, bytes: wav.size - 44 }), lead: leadBlob };
}
async function runWhisper(n, opts: Record<string, any>) {
  // Lời thoại chép trong lúc ghi (#330): đoạn âm thanh có dòng người dùng đã sửa, đang mở ô sửa hay đã xoá (held) thì giữ lời thoại
  // trực tiếp, không chép lại (liveChunks). Tính một lần ở đây: trong lúc chép, edit.ts không cho sửa dòng nào khác
  const redo = needsRedo(n); const keep = redo || n.tsource === 'whisper-pending';
  const span = (l: TranscriptLine): [number, number] => [l[2] ?? 0, l[3] ?? l[2] ?? 0];
  const held: [number, number][] = keep ? [...n.transcript.filter(l => l[4] || editingLine(n, l)).map(span), ...(n.tGone || [])] : [];
  // whisper-pending: lời thoại trực tiếp dừng vì lỗi, sau dòng cuối của nó chưa có chữ
  const until = redo ? Infinity : Math.max(0, ...n.transcript.map(l => span(l)[1]), ...(n.tGone || []).map(x => x[1]));
  // Nghe lại chừng này giây trước until, trừ khi chỗ đó là dòng người dùng đã xoá (chữ đã xoá không được trở lại)
  const UNTIL_BACK_S = 1; const back = (n.tGone || []).some(x => x[1] >= until - UNTIL_BACK_S) ? 0 : UNTIL_BACK_S;
  let plans: KeptChunk[] = [];
  const ctrl = new AbortController(); const jid = ++jobSeq; const t0 = Date.now(); let done = false;
  // Chạy nền: từ đầu (opts.bg) hoặc sau khi người dùng ẩn hộp (Esc, ×, Chạy nền). Mọi nhánh kết thúc đọc biến này, không đọc opts.bg
  let bg = !!opts.bg;
  const audioId = n.audio.id;
  ctrls.set(n.id, ctrl);
  let detail = t('transcript.whisper.stepWav');
  // Hộp của job này đang mở: chỉ sửa DOM trong hộp có data-wjob của job (job khác có thể đang mở hộp của nó)
  const box = (): HTMLElement | null => document.querySelector<HTMLElement>(`#modal-root [data-wjob="${esc(String(jid))}"]`)?.closest('.modal') || null;
  const inBox = (sel: string) => box()?.querySelector<HTMLElement>(sel) || null;
  // Thanh xử lý: chỉ sửa khi job đang giữ thanh; thanh trống thì giành lại (giữ mốc giờ). Không giành thanh của việc khác.
  const own = () => proc.ctrl === ctrl;
  // Thanh đang giữ việc khác: báo một lần rằng job này chờ (huỷ được ở panel lời thoại của ghi chú), rồi giành thanh khi thanh trống
  let told = false;
  const claim = () => {
    if (proc.noteId) { if (proc.ctrl !== ctrl && !told) { told = true; toast(t('transcript.whisper.waitBar', { title: esc(n.title) }), 'info', 5000); } return; }
    procStart(n, t('transcript.whisper.stage'), detail, ctrl); proc.t0 = t0;
  };
  const show = (d: string) => { detail = d; if (!bg) return; if (own()) procSet(d); else claim(); };
  const endBar = () => { if (own()) procEnd(); };
  const panel = (text: string) => document.querySelectorAll(`[data-wprogress="${CSS.escape(n.id)}"]`).forEach(el => setText(el, text));
  const step = (i) => { show(['', t('transcript.whisper.stepWav'), t('transcript.whisper.stepListen'), t('transcript.whisper.stepJoin')][i]); [1, 2, 3].forEach(k => { const el = inBox('#w-s' + k); if (el) { el.classList.toggle('is-done', k < i); el.classList.toggle('is-active', k === i); } }); };
  const toBg = () => { bg = true; claim(); };
  if (bg) claim(); else openModal({ title: t('transcript.whisper.stage'), body: `<div class="od-row-top" style="--od-gap:16px">${mascot('processing', 'mascot-sm')}<div class="od-stack od-fill" style="--od-gap:12px">
      <ol class="w-steps" aria-live="polite" data-wjob="${esc(String(jid))}"><li id="w-s1" class="is-active">${t('transcript.whisper.s1')}</li><li id="w-s2"><span>${t('transcript.whisper.s2', { duration: `<span class="od-nowrap">${fmtTimer(n.audio.duration)}</span>` })}</span></li><li id="w-s3">${t('transcript.whisper.s3')}</li></ol>
      <div class="w-progress od-stack" style="--od-gap:4px" id="w-progress" hidden><progress id="w-progress-bar" max="1" value="0"></progress><span class="small" id="w-progress-text" aria-live="polite"></span></div>
      <p class="small muted">${whisperWhereText('<span id="w-elapsed" class="od-nowrap">00:00</span>')}</p></div></div>`,
    // Huỷ là nút riêng (#223). Esc, × và Chạy nền chỉ ẩn hộp: job chạy tiếp ở thanh xử lý.
    // Cả hai nút mang close-modal (lối đóng chung); nút Huỷ huỷ job trước, onClose thấy đã huỷ thì không chuyển nền
    foot: `<button class="btn" id="w-cancel" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" data-action="close-modal">${t('transcript.whisper.background')}</button>`,
    onOpen(root) { const c = root.querySelector<HTMLElement>('#w-cancel'); if (c) c.onclick = () => ctrl.abort(); },
    onClose() { if (!done && !ctrl.signal.aborted) toBg(); } });
  const timer = setInterval(() => {
    const el = inBox('#w-elapsed'); if (el) el.textContent = fmtTimer(Math.round((Date.now() - t0) / 1000));
    // Chạy nền mà thanh vừa trống (job khác xong hay bị huỷ): hiện job này ngay, không đợi đoạn sau
    if (bg && !done && !proc.noteId) claim();
  }, 1000);
  // Kết thúc: thanh xử lý (nếu job giữ), hộp (chỉ hộp của job này), đồng hồ
  const finish = () => { done = true; clearInterval(timer); if (bg) endBar(); else if (box()) closeModal(true); else endBar(); };
  // opts.quiet (#157, ghi chú từ thư mục nhập tự động): không bao giờ mở hộp. Chạy nền mà người dùng đang mở hộp khác: không thay hộp đó (mất chữ đang gõ), chỉ báo lỗi bằng thông báo
  const fail = (title, html) => { if (redo && !stale()) { keepLive(); return; } finish(); notifyDone(n, 'transcriptFail'); if (opts.quiet || (bg && $('#modal-root')?.firstElementChild)) { toast(`${title} · ${esc(n.title)}`, 'error', 8000); return; } openModal({ title, body: html, foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a><button class="btn btn-primary" data-action="whisper-run" data-note="${esc(n.id)}"${opts.lang ? ` data-lang="${esc(opts.lang)}"` : ''}>${icon('refresh', 'icon icon-sm')}${t('common.retry')}</button>` }); };
  // Chép lại không thành (lỗi, huỷ, không ra dòng nào): lời thoại trực tiếp là bản cuối, làm tiếp các bước sau của nó.
  // Không xoá file ghi âm dù đã chọn Chỉ giữ lời thoại: file là cách duy nhất để chép lại bằng model đang chọn
  let post: Record<string, any> | null = null;
  // all: không có gì hỏng, chỉ là không còn đoạn nào phải chép; file ghi âm xoá như đã chọn
  const keepLive = (all = false) => {
    finish(); delete n.whisperQueue; delete n.tGone;
    const { drop, ...rest } = opts; const next = all ? opts : rest; post = bg ? { ...next, bg: true } : next;
    if (drop && !all) toast(t('transcript.keptRecording'), 'info', 6000);
  };
  // quietCancel: file ghi âm sắp bị thay hay xoá, không làm tiếp bước nào cho nó
  const cancelled = () => { if (redo && !stale() && !quietCancel.has(ctrl)) { keepLive(); return; } finish(); if (!quietCancel.has(ctrl)) toast(t('transcript.whisper.cancelled'), 'info', 2000); };
  // Ghi chú đã bị xoá, hay file ghi âm đã bị thay giữa chừng: không ghi kết quả vào đó
  const stale = () => !state.notes.includes(n) || n.audio?.id !== audioId;
  let pcm: Pcm | null = null;
  try {
    let energy: ChannelEnergy | null = null;
    // Ngôn ngữ: ép (nút Chép lại bằng …) → lúc ghi hay Cài đặt (noteLang) → đã khoá cho ghi chú → dò trên đoạn có tiếng đầu tiên (#63)
    const plan = planLang(noteLang(n), n.whisper, opts.lang); let lead: Blob | null = null;
    // Kênh máy cho Tách người nói lấy ngay lúc giải mã, không giải mã file lần hai; bỏ tham chiếu ngay khi dùng xong
    let sys: { wav: Uint8Array; seconds: number } | null = null;
    try {
      const blob = await AudioDB.get(audioId); if (!blob) throw new Error('missing');
      const r = await openPcm(n, blob, ctrl.signal, {
        energy: n.audio.channels === 'mic+system' ? e => { energy = e; } : undefined,
        sys: canDiarize(n) ? s => { sys = s; } : undefined,
        lead: plan === 'detect',
        decode: pct => { const s1 = inBox('#w-s1'); if (s1) s1.textContent = t('transcript.whisper.decodePct', { pct }); show(t('transcript.whisper.decodePct', { pct })); },
      });
      pcm = r.pcm; lead = r.lead;
      const s1 = inBox('#w-s1'); if (s1) s1.textContent = t('transcript.whisper.s1');
    } catch (e) {
      if (ctrl.signal.aborted) { cancelled(); return; }
      if (e instanceof TooBigError) { fail(t('transcript.whisper.readFailTitle'), t('transcript.whisper.tooBigFallback')); return; }
      fail(t("transcript.whisper.readFailTitle"), t("transcript.whisper.readFail")); return;
    }
    if (ctrl.signal.aborted) { cancelled(); return; }
    // whisper-server đóng gói chỉ chạy khi cần (#88): lần đầu sau khi mở app hay sau 10 phút rảnh phải nạp model (khoảng 0,5 giây)
    const warm = usesBundled() ? startBundledWhisper() : null;
    if (warm) {
      show(t('transcript.whisper.stepLoad'));
      const s2 = inBox('#w-s2'); const label = s2?.innerHTML;
      if (s2) { s2.textContent = t('transcript.whisper.stepLoad'); s2.classList.add('is-active'); inBox('#w-s1')?.classList.replace('is-active', 'is-done'); }
      await warm;
      const s2b = inBox('#w-s2'); if (s2b && label != null) s2b.innerHTML = label;
      if (ctrl.signal.aborted) { cancelled(); return; }
    }
    step(2);
    const vocab = recCfg().vocab.split('\n').map(x => x.trim()).filter(Boolean).join(', ');
    let data; let seam = -1; let runs: { at: number; data: any }[][] = []; let lang: WhisperLang | 'auto' = plan === 'detect' ? 'auto' : plan;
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
      const src = pcm;
      const all = isDesktop() ? await wavChunks(src).catch(readError) : [{ from: 0, to: src.samples }];
      plans = liveChunks(all, n.transcript, held, until, back);
      const chunks = plans.filter(c => !c.live);
      // Mọi đoạn đều giữ lời thoại trực tiếp: không còn gì để chép, làm tiếp các bước sau (kể cả xoá file ghi âm nếu đã chọn)
      if (stale()) { cancelled(); return; }
      if (redo && !chunks.length) { saveOpenEdit(n.id); keepLive(true); return; }
      // Dò lỗi ('auto'): đoạn sau dùng ngôn ngữ server báo ở đoạn đầu nếu là vi/en, như whisper dò một lần ở 30 giây đầu khi chép cả file.
      // Biến riêng: không đổi lang, để lượt dò lỗi không khoá ngôn ngữ cho ghi chú (n.whisper.auto)
      let chunkLang: WhisperLang | 'auto' = lang;
      const parts: { at: number; data: any }[] = [];
      // Tiến độ (#223): hộp (thanh + chữ), thanh xử lý khi chạy nền, panel lời thoại của ghi chú. Sửa tại chỗ, không vẽ lại trang
      const tListen = Date.now();
      const tick = () => {
        const k = parts.length; const total = chunks.length; if (total < 2) return;
        progress.set(n.id, { done: k, total });
        const text = partText(k, total, k ? ((Date.now() - tListen) / k) * (total - k) : null);
        const wrap = inBox('#w-progress'); if (wrap) wrap.hidden = false;
        const bar = inBox('#w-progress-bar') as HTMLProgressElement | null; if (bar) bar.value = k / total;
        const tx = inBox('#w-progress-text'); if (tx) tx.textContent = text;
        show(text); panel(whisperProgressText(n.id));
      };
      tick();
      for (const c of chunks) {
        // File ghi âm bị xoá hay thay giữa chừng: dừng ngay, không chép tiếp file cũ
        if (stale()) { quietCancel.add(ctrl); ctrl.abort(); throw new DOMException('The operation was aborted.', 'AbortError'); }
        // Cả với server người dùng tự chạy: không nạp chữ đoạn trước làm ngữ cảnh (gây lặp câu), chặn token không phải lời nói
        const file = chunks.length === 1 && c.to - c.from === src.samples && src.whole ? src.whole : await chunkWav(src, c).catch(readError);
        const fd = new FormData(); fd.append('file', file, 'tawny.wav'); for (const [k, v] of inferenceFields(chunkLang, vocab)) fd.append(k, v);
        const part = await whisperGate.run('file', ctrl.signal, async () => {
          const res = await whisperInference(whisperURL(), fd, ctrl.signal);
          if (!res.ok) throw new ServerError(res.status, hideWhisperSecret((await res.text().catch(() => '')).slice(0, 200)));
          return await res.json();
        });
        parts.push({ at: c.from / 16000, data: part });
        if (chunkLang === 'auto') chunkLang = langCode(part?.language) || 'auto';
        tick();
      }
      // Một đoạn bắt đầu ở giây 0: dùng thẳng. Đoạn duy nhất nằm sau đoạn giữ lại thì mốc phải cộng đầu đoạn
      data = parts.length === 1 && !parts[0].at ? parts[0].data : mergeChunks(parts);
      // Mỗi dãy đoạn chép liền nhau đọc riêng: chữ sau một đoạn giữ lại không ghép vào dòng trước đoạn đó
      runs = []; let next = 0;
      plans.forEach((c, i) => { if (c.live) return; if (!i || plans[i - 1].live) { if (i && plans[i - 1].to > c.from) seam = runs.length; runs.push([]); } runs[runs.length - 1].push(parts[next++]); });
    } catch (e) {
      if (ctrl.signal.aborted) { cancelled(); return; }
      if (e instanceof ServerError) { fail(t('transcript.whisper.serverErrTitle'), whisperHelpHtml(usesBundled() ? '' : t('transcript.whisper.seeWindow'), t('transcript.whisper.plainServer'), `${t('transcript.whisper.serverErr', { status: e.status })}${e.body ? `<pre class="w-err">${esc(e.body)}</pre>` : ''}`)); return; }
      // Đọc PCM lỗi (file tạm của helper đã bị xoá, IndexedDB lỗi): báo không đọc được file, không báo lỗi server
      if (e instanceof ReadError) { fail(t('transcript.whisper.readFailTitle'), t('transcript.whisper.readFail')); return; }
      // Server đóng gói: người dùng không tự chạy whisper.cpp nên tiêu đề nói việc chưa xong, không nói tên server
      fail(usesBundled() ? t('transcript.whisper.connectTitleBundled') : t('transcript.whisper.connectTitle'), whisperHelpHtml(t('transcript.whisper.connect', { url: esc(shownWhisperURL(whisperURL())) }))); return;
    } finally { wjob.inflight--; }
    pcm.close(); pcm = null;
    step(3);
    if (stale()) { cancelled(); return; }
    // Dãy bắt đầu trước until (seam): bỏ chữ đã có ở cuối lời thoại trực tiếp
    const unseam = (l: TranscriptLine[]) => dropOverlap(l, liveLines(plans, n.transcript).at(-1)?.[1] || '', until).lines;
    const fresh: TranscriptLine[] = runs.length < 2 && seam < 0 ? whisperLines(data, energy) : runs.flatMap((x, i) => { const l = whisperLines(mergeChunks(x), energy); return i === seam ? unseam(l) : l; });
    if (redo && !fresh.length) { keepLive(); return; }
    saveOpenEdit(n.id);
    const kept = held.length ? liveLines(plans, n.transcript) : []; energy = null;
    const lines = kept.length ? [...fresh, ...kept].sort((a, b) => (a[2] ?? 0) - (b[2] ?? 0)) : fresh;
    finish();
    // Không nghe thấy lời nào (#236): nhớ theo id file ghi âm, để khung lời thoại báo "không có lời nói" thay vì "chưa có lời thoại".
    // File ghi âm đổi (ghi lại, nhập file khác) thì id khác, trạng thái tự hết. Lưu ngay: đường này không qua saveResult.
    if (!lines.length) { if (n.audio) n.noSpeech = n.audio.id; save(); render(); toast(t('transcript.whisper.noSpeech'), 'info', 4500); notifyDone(n, 'transcriptFail'); return; }
    delete n.noSpeech; delete n.tGone;
    // Lời thoại đã có: hết chờ. Lỗi, huỷ, không nghe thấy tiếng hay app tắt giữa chừng thì giữ cờ chờ để Tự xoá không xoá file ghi âm (#56)
    delete n.whisperQueue;
    n.transcript = lines; n.tsource = 'whisper-local'; n.attendees = [...new Set(['me', ...n.attendees])];
    // Tên mặc định của người bên kia; tên người dùng đã đặt ở hộp Xem lại thì giữ khi chạy lại whisper
    if (lines.some(l => l[0] === OTHER_SPEAKER)) { n.speakers = n.speakers || {}; if (!n.speakers[OTHER_SPEAKER]) n.speakers[OTHER_SPEAKER] = OTHER_NAME; }
    // lang: mã vi/en, ưu tiên ngôn ngữ server báo như trước (ai/prompts.ts meetingLang đọc để chọn ngôn ngữ tóm tắt). Cài đặt Tự nhận diện: auto: true khoá ngôn ngữ cho ghi chú (dò ra, hoặc người dùng
    // chọn lại bằng nút Chép lại bằng …), lần chạy sau dùng lại, không dò lại
    n.whisper = { at: Date.now(), model: data.model || '', seconds: Math.round((Date.now() - t0) / 1000), lang: langCode(data.language) || (lang === 'auto' ? data.language || 'auto' : lang), ...(state.settings.language === 'auto' && lang !== 'auto' ? { auto: true } : {}), ...(langCode(opts.lang) ? { chosen: true } : {}) };
    aiCfg().status.stt = { ok: true, at: Date.now() };
    progress.delete(n.id);
    // Lưu hỏng (bộ nhớ đầy, #160): báo mỗi lần, và afterTranscript không xoá file ghi âm
    saveResult(); render();
    toast(t('transcript.whisper.done', { time: fmtTimer(n.whisper.seconds) }), 'success', 4500);
    // Tóm tắt nối sau chạy nền nếu lượt này đã chuyển nền
    await afterTranscript(n, bg ? { ...opts, bg: true } : opts, async () => { const s = sys; sys = null; if (!s) throw new Error('mono'); return s; });
    sys = null;
  } finally {
    if (!done) finish();
    pcm?.close();
    if (ctrls.get(n.id) === ctrl) ctrls.delete(n.id);
    // Panel đang báo tiến độ (data-wprogress): vẽ lại để về đúng trạng thái (lời thoại, hay Chưa có lời thoại sau khi huỷ, lỗi)
    if (progress.delete(n.id) || document.querySelector(`[data-wprogress="${CSS.escape(n.id)}"]`)) render();
    if (post) await postLive(n.id, post);
  }
}
/** Ghi chú vào hàng chờ model (#56): giữ lựa chọn của lần chạy này (tóm tắt sau, xoá file sau), báo cho người dùng và mời tải
    model nên dùng. Đang tải rồi thì ghi chú đang mở tự báo tiến độ (wait.ts, #321); ghi chú không mở thì hộp báo sẽ tự chạy. */
export function queueTranscript(n, opts: Record<string, any> = {}) {
  n.whisperQueue = { ...(needsRedo(n) ? { redo: n.audio.id } : {}), ...(opts.then ? { then: String(opts.then) } : {}), ...(opts.drop ? { drop: true } : {}), at: Date.now() };
  if (!n.transcript.length && n.tsource !== 'whisper-pending') n.tsource = 'whisper-pending';
  save(); render();
  if (opts.quiet) return;
  const going = comingModel(); const rec = recommendedModel();
  if (going && waitState(n) && route().name === 'note' && route().arg.split('?')[0] === n.id) return showWait(t('transcript.queue.downloading', { title: esc(n.title) }));
  const text = going ? t('transcript.queue.downloading', { title: esc(n.title) }) : t('transcript.queue.text', { title: esc(n.title) });
  const get = !going && rec ? `<button class="btn btn-primary" data-action="wm-get">${icon('download', 'icon icon-sm')}${t('transcript.queue.get', { size: rec.sizeMB })}</button>` : '';
  openModal({ title: t('transcript.queue.title'), body: `<div class="od-row-top" style="--od-gap:16px">${mascot('idle', 'mascot-sm')}<p class="od-fill">${text}</p></div>`,
    foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('transcript.queue.choose')}</a><button class="btn" data-action="close-modal">${t('transcript.queue.later')}</button>${get}` });
}
/** Khung chờ phải nhìn thấy được lúc vừa ghi xong: cửa sổ hẹp thì khung nằm ở tab Lời thoại đang ẩn, cửa sổ vừa thì nằm dưới ô ghi chú.
    Đang gõ ghi chú hay đang mở Hỏi đáp thì không dời màn, chỉ báo bằng toast. */
function showWait(text: string) {
  const box = $('[data-wait]');
  const seen = () => { if (!box) return false; const r = box.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; };
  if (seen()) return;
  if (!box || document.activeElement?.matches('input, textarea')) { toast(text, 'info', 6000); return; }
  setEditorPane('side');
  if (!seen()) box.scrollIntoView?.({ block: 'center' });
}
/* Tách người nói (tuỳ chọn) chạy sau whisper, trước tóm tắt và trước khi xoá file (Chỉ giữ lời thoại);
   lỗi hay huỷ thì giữ Tôi / Người bên kia và vẫn xoá file như đã chọn. after: việc làm ngay sau tách người nói (gộp dòng của lời thoại trực tiếp).
   Chỉ giữ lời thoại: lời thoại phải lưu được trước (saveResult true) mới xoá file; lưu hỏng thì giữ file, vì app tắt lúc đó mất cả hai (#160). */
async function afterTranscript(n, opts: Record<string, any>, loadSys: () => Promise<{ wav: Uint8Array; seconds: number }>, after?: () => void) {
  try {
    if (shouldDiarize(n)) await diarizeNote(n.id, loadSys);
  } finally {
    if (after) after();
  }
  // Vào thùng rác trong lúc tách người nói (#316): dừng ở đây, giữ file ghi âm cho lần khôi phục
  if (!state.notes.includes(n)) return;
  // Bản desktop: lời thoại phải tới file trên đĩa (noteWritten) rồi mới xoá file ghi âm
  // Ngôn ngữ có thể sai (langDiffers): giữ file để còn chép lại được
  if (opts.drop && n.audio && langDiffers(n)) toast(t('transcript.keptAudio', { lang: esc(t(`editor.lang.name.${noteLang(n) === 'en' ? 'en' : 'vi'}`)) }), 'info', 6000);
  else if (opts.drop && saveResult() && await noteWritten(n.id)) { dropAudio(n); save(); render(); }
  // Chỉ báo bước cuối: còn tóm tắt nối sau thì tóm tắt báo. Tóm tắt không chạy (chưa chọn model: hộp Chưa có AI) thì báo lời thoại đã xong.
  // Báo cả khi người dùng bấm tay (#173): tiến trình chính chỉ hiện khi cửa sổ ẩn, thu nhỏ hay không focus (electron/notify.ts)
  if (opts.then === 'enhance' && enhance(n.id, { bg: opts.bg, auto: !!opts.bg, ...(opts.quiet ? { quiet: true } : {}) })) return;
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
