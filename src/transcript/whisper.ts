import { aiCfg, STT_PROVIDERS } from '../config/ai';
import { bundledWhisper, hideWhisperSecret, isDesktop, shownWhisperURL, startBundledWhisper, whisperEndpoint, whisperOnDevice } from '../config/platform';
import { recCfg } from '../config/recording';
import { detailsHtml } from '../core/details';
import { $, esc, icon, setText } from '../core/dom';
import { fmtTimer } from '../core/format';
import { isTyping } from '../core/morph';
import { setEditorPane } from '../core/pane';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { whisperInference, whisperRoot } from '../ai/http';
import { enhance } from '../ai/summary';
import { AudioDB } from '../data/audio-db';
import { dropAutoLang, langDiffers, lockTrackLang, mainLang, noteLang, setTrackLang, trackLang, trackLangAuto, trackLangCuts } from '../data/meeting-lang';
import { profileOf, sttLabel } from '../ai/providers';
import { noteById } from '../data/query';
import type { Note, TranscriptLine } from '../data/types';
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
import { type Bleed, trackMutes } from './bleed';
import { OTHER_NAME, OTHER_SPEAKER, speakerOf, trackOf } from './channels';
import { replaceContent, sameFile, splitOf } from './voice-names';
import { HOP, type Track } from './segmenter';
import { dropEcho, dropOverlap, whisperLines } from './whisper-lines';
import { type Chunk, CHUNK_S, chunkWav, cutChunks, hasSound, type KeptChunk, langSecond, liveChunks, liveLines, mergeChunks, wavChunks } from './whisper-chunks';
import { liveModelGate, whisperGate } from './whisper-gate';
import { blobPcm, extOf, firstSpeechPcm, helperPcm, type Pcm, wav16kData } from './pcm';
import { streamableFile } from './import-types';

export { whisperLines };
import { canDiarize, diarizeNote, shouldDiarize } from './diarize';
import { liveTailBusy, mergeTurns, needsRedo } from './live';
import { editedCount, editingLine, saveOpenEdit } from './edit';
import { t } from '../i18n';
import { clearly, langPieces, mixedLangs, type Piece, switchAt } from './lang-cut';
import { LangTimeline } from './lang-timeline';
import { hopLevels, splitTurns, type Turns, turnsOf } from './turns';
import { type Gap, webmGaps } from './webm-gaps';
import { DETECT_SECONDS, inferenceFields, langCode, lockedLang, pickLang, planLang, firstSpeech, heardLang, MIN_DETECT_S, type WhisperLang } from './whisper-lang';

/* ---------- whisper.cpp chạy trên máy: tạo lời thoại thật từ file ghi âm ---------- */
export const WHISPER_CMD = './build/bin/whisper-server -m models/ggml-large-v3-turbo.bin --host 127.0.0.1 --port 17821';
const PORT_BUSY = () => t('transcript.whisper.portBusy');
// Desktop: chưa tự đổi địa chỉ thì gọi whisper-server đóng gói trong app (config/platform.ts)
export function whisperURL() { return whisperEndpoint(aiCfg().stt.endpoint, bundledWhisper()); }
export function usesWhisper() { return aiCfg().stt.provider === 'local-stt'; }
/* Giải mã thẳng ở 16 kHz: decodeAudioData hạ mẫu về sampleRate của context, không giữ cả file ở 48 kHz trong bộ nhớ
   (60 phút stereo 48 kHz là khoảng 1,4 GB Float32). Không tạo được context 16 kHz, hoặc kết quả không ra 16 kHz,
   thì quay về đường cũ: giải mã ở tần số mặc định rồi lấy mẫu lại bằng OfflineAudioContext.
   onLead: nhận WAV DETECT_SECONDS giây bắt đầu ở chỗ có tiếng đầu tiên, để dò ngôn ngữ (#63). */
export async function toWav16k(blob, onLead?: (wav: Blob) => void) { return monoWav(await decode16k(blob), onLead); }
/** Bản đã giải mã. gaps: chỗ mất âm thanh lúc ghi (webm-gaps.ts, #404), mono16k chèn im lặng ở đó để mẫu thứ i đúng là giây i / RATE của file */
interface Decoded { audio: AudioBuffer; gaps: Gap[] }
async function decode16k(blob: Blob): Promise<Decoded> {
  const AC = window.AudioContext || (window as any).webkitAudioContext;
  let ctx; try { ctx = new AC({ sampleRate: RATE }); } catch (e) { ctx = new AC(); }
  try {
    // Đọc mốc trước: decodeAudioData lấy luôn bộ nhớ của file
    const file = await blob.arrayBuffer(); const gaps = webmGaps(file);
    return { audio: await ctx.decodeAudioData(file), gaps };
  } finally { ctx.close().catch(() => {}); }
}
const RATE = 16000;
type Samples = { n: number; at: (i: number) => number };
const leadWav = ({ n, at }: Samples) => { const s0 = firstSpeech(n, at, RATE); return wavBlob(Math.min(n - s0, DETECT_SECONDS * RATE), RATE, i => at(s0 + i)); };
async function monoWav(audio: Decoded, onLead?: (wav: Blob) => void) {
  const m = await mono16k(audio);
  if (onLead) onLead(leadWav(m));
  return wavBlob(m.n, RATE, m.at);
}
/** Kênh máy (kênh 1) của file hai kênh cho Tách người nói (transcript/diarize.ts) */
const sysTrack = (s: Samples) => ({ wav: wavBytes(s.n, RATE, s.at), seconds: s.n / RATE });
/** Giải mã file 'mic+system' chỉ để lấy kênh máy */
export async function systemTrack(blob: Blob) {
  const got = await decode16k(blob); if (got.audio.numberOfChannels < 2) throw new Error('mono');
  return sysTrack(await mono16k(got, 1));
}
/** Hai track của file 'mic+system' (#287), đã tắt tiếng phần kênh kia lọt vào (transcript/bleed.ts) */
async function trackWavs(audio: Decoded, onSystem?: (s: { wav: Uint8Array; seconds: number }) => void): Promise<{ track: Track; wav: Blob; echo: Bleed; turns: Turns }[]> {
  const raw: Record<Track, Samples> = { me: await mono16k(audio, 0), them: await mono16k(audio, 1) };
  if (onSystem) onSystem(sysTrack(raw.them));
  const mutes = await trackMutes(raw.me.at, raw.them.at, raw.me.n);
  const heard = (track: Track): Samples => ({ n: raw[track].n, at: i => (mutes[track][Math.floor(i / HOP)] ? 0 : raw[track].at(i)) });
  const me = heard('me'), them = heard('them'); const turns = turnsOf({ me: hopLevels(me.n, me.at), them: hopLevels(them.n, them.at) });
  return ([['them', them], ['me', me]] as const).map(([track, s]) => ({ track, wav: wavBlob(s.n, RATE, s.at), echo: mutes.echo, turns: turns[track] }));
}
/* Mẫu 16 kHz mono từ bản đã giải mã: channel thì lấy riêng kênh đó, không thì trộn đều các kênh. Đã ở 16 kHz thì đọc thẳng,
   không chép thêm mảng; khác thì lấy mẫu lại bằng OfflineAudioContext. */
async function mono16k({ audio, gaps }: Decoded, channel?: number): Promise<Samples> { return withGaps(await samples16k(audio, channel), gaps); }
/** Chèn im lặng vào các chỗ mất âm thanh. Không chép mẫu: file dài vài giờ */
function withGaps(s: Samples, gaps: Gap[]): Samples {
  if (!gaps.length) return s;
  // Đoạn có mẫu thứ k: bắt đầu ở mẫu `to` của bản đã chèn, lấy từ mẫu `from` của bản đã giải mã
  const parts = [{ to: 0, from: 0 }]; let added = 0;
  for (const g of gaps) { const from = Math.min(s.n, Math.round(g.at * RATE)); added += Math.round(g.len * RATE); parts.push({ to: from + added, from }); }
  let k = 0;
  return { n: s.n + added, at: i => {
    // Nơi gọi đọc gần như theo thứ tự, nên đoạn vừa dùng hầu như luôn đúng
    while (k && i < parts[k].to) k--; while (k + 1 < parts.length && i >= parts[k + 1].to) k++;
    const x = parts[k].from + i - parts[k].to; return x < (parts[k + 1]?.from ?? s.n) ? s.at(x) : 0;
  } };
}
async function samples16k(audio, channel?: number): Promise<Samples> {
  const rate = RATE;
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
  for (const [k, v] of inferenceFields(lg === 'auto' ? 'auto' : langCode(lg) || 'vi', vocab)) fd.append(k, v);
  return fd;
}
/** Gửi một đoạn của lời thoại trực tiếp; đếm vào whisperBusy() như request cả file (#56). Lỗi HTTP thì ném.
    Được gửi trước đoạn của lượt chép cả file (whisper-gate.ts).
    base: địa chỉ server model nhanh (#330), '' là server của model đang chọn. timed: nhận thời gian xử lý, không tính lúc chờ lượt. */
export async function whisperSegment(wav: Blob, signal?: AbortSignal, lang: string = state.settings.language, base = '', timed?: (ms: number) => void) {
  const json = async (ask: () => Promise<Response>) => { const t0 = performance.now(); const data = await segmentJson(await ask()); timed?.(performance.now() - t0); return data; };
  wjob.inflight++;
  try {
    if (base) return await liveModelGate.run('live', signal, () => json(() => whisperInference(base, whisperForm(wav, lang), signal)));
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
  // Chạy lại: bỏ dấu lỗi của lượt trước. Người dùng tự bấm thì hàng chờ được thử lại từ đầu
  failed.delete(`${n.id}:${n.audio.id}`); if (!opts.auto && n.whisperQueue) delete n.whisperQueue.tries;
  // Lượt trước bị huỷ hay lỗi: nút Tạo lời thoại làm tiếp bước sau đã chọn, như khi chạy từ hàng chờ (#358)
  if (!opts.then && n.whisperQueue?.then) opts = { ...opts, then: n.whisperQueue.then, autoSum: true };
  // Bản cài không có model (#56): chưa tải model nào thì ghi chú vào hàng chờ, tải xong tự chạy (transcript/queue.ts).
  // Sau hộp hỏi thay lời thoại cũ: lúc chạy từ hàng chờ không hỏi lại
  if (usesBundled() && (await whisperModelMissing())) { queueTranscript(n, opts); return; }
  // Hàng chờ và bước sau khi dừng ghi cùng chọn ghi chú này trong lúc chờ ở trên: lượt tới trước chạy
  if (running.has(n.id)) return;
  // Hàng chờ (#56) bỏ qua ghi chú đang chép ở đây (người dùng bấm Tạo lời thoại khi hàng chờ đang chạy ghi chú khác)
  running.add(n.id); runningAudio.set(n.id, n.audio.id);
  // App tắt giữa chừng: lần mở sau chép lại (queue.ts) rồi làm tiếp đúng bước sau (#330, #358). Chép lại lời thoại đã xong thì không cần:
  // lời thoại cũ còn nguyên tới khi có bản mới
  if (!n.transcript.length) n.tsource = 'whisper-pending';
  if (redo || n.tsource === 'whisper-pending') {
    const { stopped: _, ...q } = n.whisperQueue || { at: Date.now() };
    n.whisperQueue = { ...q, ...(opts.then ? { then: String(opts.then) } : {}), ...(opts.drop ? { drop: true } : {}) }; save();
  }
  // Panel lời thoại của ghi chú đang mở đổi sang "Đang tạo lời thoại…" (#223); các lần sau chỉ vá chữ tiến độ tại chỗ
  if (n.tsource === 'whisper-pending' && route().name === 'note' && route().arg.split('?')[0] === n.id) render();
  // runs giữ lời hứa xong sau phần dọn (running, runningAudio): whisperCancel đợi lời hứa này rồi mới chạy lượt mới
  const job = (async () => { try { await runWhisper(n, opts); } finally { running.delete(n.id); runningAudio.delete(n.id); runs.delete(n.id); if (n.whisperQueue || n.tsource === 'whisper-pending') render(); } })();
  runs.set(n.id, job.catch(() => {}));
  await job;
}
const runs = new Map<string, Promise<void>>();
const running = new Set<string>();
/** Ghi chú và file ghi âm đã chép mà lỗi trong phiên này: không báo "chờ tới lượt", không tự chạy lại (queue.ts gaveUp) */
const failed = new Set<string>();
export const whisperFailed = (n: Note) => !!n.audio && failed.has(`${n.id}:${n.audio.id}`);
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
/** Tìm đúng giây track đổi tiếng (#393). line chỉ biết chỗ đổi theo đầu đoạn, mà đoạn dài tới 30 giây. Trước mỗi chỗ đổi: hỏi từng mẩu của đoạn ngay
    trước và đoạn đó. Đầu và cuối track không có đoạn bên cạnh để so, nên hỏi thêm mẩu đầu và mẩu cuối khi xác suất cho thấy có hai thứ tiếng. Trả các giây phải cắt. */
async function findSwitches(src: Pcm, heardIn: { c: Chunk; part: { data: any } }[], line: LangTimeline, send: (c: Chunk, lang: WhisperLang) => Promise<any>, readError: (e: unknown) => never): Promise<number[]> {
  const chunks = heardIn.map(x => x.c);
  const piecesOf = async (c: Chunk): Promise<Piece[]> => {
    const b = await src.read(c.from, c.to).catch(readError); const at = c.from / RATE;
    return langPieces(new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1), 1 / 32768).map(p => ({ ...p, from: p.from + at, to: p.to + at }));
  };
  const ask = (p: Piece, lang: WhisperLang) => send({ from: Math.round(p.from * RATE), to: Math.round(p.to * RATE) }, lang);
  const voiced = (p: Piece[]) => p.reduce((s, x) => s + x.voiced, 0);
  for (let i = 1; i < line.parts.length; i++) {
    const a = line.parts[i - 1].lang, b = line.parts[i]; const k = chunks.findIndex(c => c.from / RATE === b.from); if (k < 1) continue;
    // Tiếng a có thể nằm ở cả hai phía của phần này (A, B, rồi lại A): bỏ các mẩu của phần trước nữa, và chỉ tìm tới mẩu đầu tiên rõ là tiếng mới trong đoạn đó
    // Chia mẩu trên các đoạn liền nhau một lần, kể cả đoạn kế tiếp: chỗ nối có thể nằm giữa câu, chia riêng thì nửa câu ngắn bị ghép vào câu tiếng khác
    const since = line.parts[i - 1].from; const p = (await piecesOf({ from: chunks[k - 1].from, to: (chunks[k + 1] || chunks[k]).to })).filter(q => q.from >= since && q.from < chunks[k].to / RATE);
    const heard = new Map<number, Promise<any>>(); const probe = (q: number) => heard.get(q) || heard.set(q, ask(p[q], a)).get(q)!;
    let sure = p.findIndex(q => q.to > b.from); if (sure < 0) continue; while (sure < p.length && !clearly(await probe(sure), b.lang)) sure++;
    if (sure < p.length) line.move(i, p[await switchAt(sure, probe, a, b.lang)].from);
  }
  // Mẩu ở mép nói rõ một thứ tiếng khác, và phần đó đủ MIN_DETECT_S giây: một phần riêng. Đọc thêm đoạn bên cạnh để câu nằm ở chỗ nối hai đoạn còn nguyên
  const edge = async ({ c, part }: { c: Chunk; part: { data: any } }, tail: boolean) => {
    const known = (tail ? line.parts.at(-1)! : line.parts[0]).lang; const whole = heardLang(part.data);
    // Cả đoạn ở mép rõ là tiếng khác thì cũng phải tìm: một đoạn chưa đủ để line đổi tiếng, và chỗ đổi có thể nằm trong đoạn bên cạnh
    const mixed = mixedLangs(part.data); if (!mixed && (!whole || whole === known || !clearly(part.data, whole))) return;
    const all = await piecesOf(tail ? { from: (chunks.at(-2) || c).from, to: c.to } : { from: c.from, to: (chunks[1] || c).to });
    // Đoạn ở mép chỉ có một mẩu mà nghe không rõ: hỏi riêng mẩu đó cũng không rõ hơn
    if (mixed && all.filter(x => (tail ? x.to > c.from / RATE : x.from < c.to / RATE)).length < 2) return;
    // Xếp từ phía trong ra mép: switchAt xét từ mép vào và dừng ở câu đầu tiên của tiếng đã biết
    const p = tail ? all.filter(x => x.from >= line.parts.at(-1)!.from) : all.filter(x => x.from < (line.parts[1]?.from ?? Infinity)).reverse(); if (p.length < 2) return;
    const data = await ask(p.at(-1)!, known); const heard = heardLang(data); if (!heard || heard === known || !clearly(data, heard)) return;
    const x = await switchAt(p.length, async q => (q === p.length - 1 ? data : ask(p[q], known)), known, heard);
    if (x > 0 && x < p.length && voiced(p.slice(x)) >= MIN_DETECT_S) line.split(p[tail ? x : x - 1].from, heard, tail);
  };
  await edge(heardIn[0], false); await edge(heardIn.at(-1)!, true);
  return line.parts.map(p => p.from).filter(x => x > 0);
}
let jobSeq = 0;
/** Một lượt nghe: cả file, hoặc một track của bản ghi hai kênh (#287). lead: đoạn để dò ngôn ngữ, chỉ có ở file một kênh */
interface Source { track?: Track; pcm: Pcm; lead: Blob | null; echo?: Bleed; turns?: Turns }
const wavPcm = (wav: Blob) => blobPcm(wav, { offset: 44, bytes: wav.size - 44 });
/** Nguồn PCM của file ghi âm (#224). File 'mic+system': giải mã cả file trong renderer rồi tách hai track. Còn lại: WAV 16 kHz mono đọc thẳng; bản desktop có tawny-helper thì giải mã theo luồng ở tiến trình con;
    helper không dùng được (bản web, helper cũ, webm/ogg) thì toWav16k. */
async function openPcm(n, blob: Blob, signal: AbortSignal, cb: { sys?: (s: { wav: Uint8Array; seconds: number }) => void; lead?: boolean; decode?: (pct: number) => void }): Promise<Source[]> {
  const lead = async (pcm: Pcm) => { if (!cb.lead) return null; const s0 = await firstSpeechPcm(pcm); return chunkWav(pcm, { from: s0, to: Math.min(pcm.samples, s0 + DETECT_SECONDS * 16000) }); };
  if (n.audio.channels !== 'mic+system') {
    // Chỉ đọc header khi file có vẻ là WAV (kiểu MIME hay đuôi): file khác không tốn thêm lượt đọc
    const data = /wav/i.test(`${n.audio.mime || ''} ${n.audio.name || ''}`) ? await wav16kData(blob) : null;
    if (data) { const pcm = blobPcm(blob, data); return [{ pcm, lead: await lead(pcm) }]; }
    if (streamableFile({ type: n.audio.mime, name: n.audio.name || '' })) {
      const r = await helperPcm(blob, signal, (s, d) => { if (d > 0) cb.decode?.(Math.min(99, Math.floor((s / d) * 100))); }, extOf(n.audio.name, n.audio.mime));
      if (!('kind' in r)) { try { return [{ pcm: r, lead: await lead(r) }]; } catch (e) { r.close(); throw e; } }
      if (r.kind === 'no-audio') throw new Error('no-audio');
      // Helper bị dừng từ ngoài (app thoát): báo lỗi đọc, không giải mã lại cả file trong renderer
      if (r.kind === 'cancel') throw new Error('cancel');
      // unsupported / error / crash: giải mã trong renderer như trước, trong giới hạn cỡ của đường này (dưới đây)
    }
  }
  if (signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
  // Giải mã trong renderer giữ cả file trong bộ nhớ: file nhập lớn hơn giới hạn cũ (500 MB, video 1 GB) thì báo, không giải mã (#224)
  const max = importMaxBytes({ type: n.audio.mime, name: n.audio.name || '' }, false);
  if (n.audio.imported && blob.size > max) throw new TooBigError(max);
  const audio = await decode16k(blob);
  if (n.audio.channels === 'mic+system' && audio.audio.numberOfChannels >= 2) return (await trackWavs(audio, cb.sys)).map(({ wav, ...x }) => ({ ...x, pcm: wavPcm(wav), lead: null }));
  let leadBlob: Blob | null = null;
  const wav = await monoWav(audio, cb.lead ? b => { leadBlob = b; } : undefined);
  return [{ pcm: wavPcm(wav), lead: leadBlob }];
}
const UNTIL_BACK_S = 1;
/** Đoạn chép ra chữ */
const spoke = (p: { data: any }) => !!p.data?.segments?.length;
async function runWhisper(n, opts: Record<string, any>) {
  // Lời thoại chép trong lúc ghi (#330): đoạn âm thanh có dòng người dùng đã sửa, đang mở ô sửa hay đã xoá (held) thì giữ lời thoại
  // trực tiếp, không chép lại (liveChunks). Tính một lần ở đây: trong lúc chép, edit.ts không cho sửa dòng nào khác
  // part: lời thoại trực tiếp mới có một phần (dừng vì lỗi, hay app tắt trước khi chép xong): lượt này lỗi thì vẫn còn chờ, không lấy phần đó làm bản cuối
  const part = n.tsource === 'whisper-pending'; const redo = !part && needsRedo(n); const keep = redo || part;
  const span = (l: TranscriptLine): [number, number] => [l[2] ?? 0, l[3] ?? l[2] ?? 0];
  const has = (l: TranscriptLine) => !!l[4] || editingLine(n, l);
  // Mỗi track chỉ xét dòng của nó. Dòng đã đổi người nói thì không còn biết track nào: giữ ở cả hai
  const linesNow = (track?: Track): TranscriptLine[] => n.transcript.filter(l => !track || (trackOf(l) ?? track) === track);
  const old = (track?: Track) => {
    const lines = linesNow(track);
    const gone: [number, number][] = keep ? (n.tGone || []).filter(x => !track || !x[2] || (x[2] === 'me') === (track === 'me')).map(x => [x[0], x[1]]) : [];
    // whisper-pending: lời thoại trực tiếp dừng vì lỗi, sau dòng cuối của nó chưa có chữ
    const until = redo ? Infinity : Math.max(0, ...lines.map(l => span(l)[1]), ...gone.map(x => x[1]));
    // Nghe lại chừng này giây trước until, trừ khi chỗ đó là dòng người dùng đã xoá (chữ đã xoá không được trở lại)
    return { lines, held: [...(keep ? lines.filter(has).map(span) : []), ...gone], until, back: gone.some(x => x[1] >= until - UNTIL_BACK_S) ? 0 : UNTIL_BACK_S };
  };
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
  // opts.quiet (#157, ghi chú từ thư mục nhập tự động): không bao giờ mở hộp. opts.auto (hàng chờ tự chạy, #358): lỗi báo bằng thông báo. Chạy nền mà người dùng đang mở hộp khác hay đang gõ: không mở hộp (mất chữ đang gõ), chỉ báo lỗi bằng thông báo
  const fail = (title, html) => { if (redo && !stale()) { keepLive(); return; } failed.add(`${n.id}:${audioId}`); finish(); notifyDone(n, 'transcriptFail'); if (opts.quiet || opts.auto || (bg && ($('#modal-root')?.firstElementChild || isTyping(document.activeElement || document.body)))) { toast(`${title} · ${esc(n.title)}`, 'error', 8000); return; } openModal({ title, body: html, foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a><button class="btn btn-primary" data-action="whisper-run" data-note="${esc(n.id)}"${opts.lang ? ` data-lang="${esc(opts.lang)}"` : opts.detect ? ' data-detect="1"' : ''}>${icon('refresh', 'icon icon-sm')}${t('common.retry')}</button>` }); };
  // Chép lại không thành (lỗi, huỷ, không ra dòng nào): lời thoại trực tiếp là bản cuối, làm tiếp các bước sau của nó.
  // Không xoá file ghi âm dù đã chọn Chỉ giữ lời thoại: file là cách duy nhất để chép lại bằng model đang chọn
  let post: Record<string, any> | null = null;
  // all: không có gì hỏng, chỉ là không còn đoạn nào phải chép; file ghi âm xoá như đã chọn
  const keepLive = (all = false) => {
    finish(); delete n.whisperQueue; delete n.tGone; n.tsource = 'whisper-local';
    const { drop, ...rest } = opts; const next = all ? opts : rest; post = bg ? { ...next, bg: true } : next;
    if (drop && !all) toast(t('transcript.keptRecording'), 'info', 6000);
  };
  // quietCancel: file ghi âm sắp bị thay hay xoá, không làm tiếp bước nào cho nó
  // Người dùng huỷ: không tự chép lại ở lần mở sau. Cờ ở lại để Tự xoá không xoá file ghi âm
  const cancelled = () => { const user = !stale() && !quietCancel.has(ctrl); if (redo && user) { keepLive(); return; } if (user && n.whisperQueue) { n.whisperQueue.stopped = true; save(); } finish(); if (!quietCancel.has(ctrl)) toast(t('transcript.whisper.cancelled'), 'info', 2000); };
  // Ghi chú đã bị xoá, hay file ghi âm đã bị thay giữa chừng: không ghi kết quả vào đó
  const stale = () => !state.notes.includes(n) || n.audio?.id !== audioId;
  let sources: Source[] = [];
  try {
    // Ngôn ngữ: ép (nút Chép lại bằng …) → lúc ghi hay Cài đặt (noteLang) → đã khoá cho ghi chú → dò trên đoạn có tiếng đầu tiên (#63)
    const plan = planLang(noteLang(n), opts.detect ? undefined : n.whisper, opts.lang);
    // Nút Tự nhận ngôn ngữ: bỏ qua ngôn ngữ đã chọn cho từng track; chép xong mới xoá, nên lỗi hay huỷ thì ghi chú giữ như cũ
    const picked = opts.detect ? { recLang: n.recLang } : n;
    // Hai track (#287): ngôn ngữ của track tại một giây của file; 'auto' là phải dò
    const langOf = (track: Track, c: Chunk) => langCode(opts.lang) || trackLang(picked, track, langSecond(c));
    // Kênh máy cho Tách người nói lấy ngay lúc giải mã, không giải mã file lần hai; bỏ tham chiếu ngay khi dùng xong
    let sys: { wav: Uint8Array; seconds: number } | null = null;
    try {
      const blob = await AudioDB.get(audioId); if (!blob) throw new Error('missing');
      sources = await openPcm(n, blob, ctrl.signal, {
        sys: canDiarize(n) ? s => { sys = s; } : undefined,
        lead: plan === 'detect',
        decode: pct => { const s1 = inBox('#w-s1'); if (s1) s1.textContent = t('transcript.whisper.decodePct', { pct }); show(t('transcript.whisper.decodePct', { pct })); },
      });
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
    let lang: WhisperLang | 'auto' = plan === 'detect' ? 'auto' : plan;
    // Ghi chú hai kênh tạo trước khi có trackLang: ngôn ngữ đã khoá nằm ở n.whisper, dùng cho cả hai track
    const oldLock = !opts.detect && !n.trackLang && noteLang(n) === 'auto' ? lockedLang(n.whisper) : '';
    /** Lượt chép của từng nguồn. lang: ngôn ngữ đã khoá ở track này; heard: ngôn ngữ nghe được, theo thời gian (#393); parts: kết quả theo thứ tự các đoạn không giữ lại trong plans */
    const jobs: { src: Source; old: ReturnType<typeof old>; plans: KeptChunk[]; todo: KeptChunk[]; lang: WhisperLang | 'auto'; heard?: LangTimeline; parts: { at: number; data: any }[] }[] = [];
    wjob.inflight++;
    try {
      // Bản desktop chia file thành đoạn ≤ 30 giây (#61): giữa hai đoạn, đoạn của lời thoại trực tiếp được gửi trước (whisper-gate.ts).
      // Bản web không có lời thoại trực tiếp: một request cả file như trước.
      for (const src of sources) {
        const { track, pcm } = src; const was = old(track);
        let all = isDesktop() ? await wavChunks(pcm).catch(readError) : [{ from: 0, to: pcm.samples }];
        if (track && !opts.lang) all = cutChunks(all, trackLangCuts(picked, track));
        const plans = liveChunks(all, was.lines, was.held, was.until, was.back); let todo = plans.filter(c => !c.live);
        // Track không có tiếng trong đoạn (người kia đang nói): không gửi
        if (track) { const loud: KeptChunk[] = []; for (const c of todo) if (await hasSound(pcm, c).catch(readError)) loud.push(c); todo = loud; }
        jobs.push({ src, old: was, plans, todo, lang: (track && oldLock) || 'auto', parts: [] });
      }
      // Dò ngôn ngữ trong cùng inflight và cùng signal: đổi model (#56) không cắt giữa chừng, Huỷ thì dừng hẳn.
      // Server lỗi hay trả dữ liệu lạ thì gửi 'auto' như trước.
      // Hai track: không dò riêng. Request dò không cho biết đoạn đó có lời hay không, nên ngôn ngữ lấy từ các đoạn chép ra chữ (dưới đây).
      for (const j of jobs) {
        const { lead } = j.src; j.src.lead = null; if (!lead || plan !== 'detect') continue;
        try {
          const dfd = new FormData(); dfd.append('file', lead, 'tawny-lang.wav'); for (const [k, v] of inferenceFields('auto', '', true)) dfd.append(k, v);
          const picked = await whisperGate.run('file', ctrl.signal, async () => { const dr = await whisperInference(whisperURL(), dfd, ctrl.signal); return dr.ok ? pickLang(await dr.json()) : null; });
          if (picked) lang = picked;
        } catch (e) { if (ctrl.signal.aborted) throw e; }
      }
      const total = jobs.reduce((s, j) => s + j.todo.length, 0); let sent = 0;
      // Mọi đoạn đều giữ lời thoại trực tiếp: không còn gì để chép, làm tiếp các bước sau (kể cả xoá file ghi âm nếu đã chọn)
      if (stale()) { cancelled(); return; }
      if (redo && jobs.every(j => j.plans.every(c => c.live))) { saveOpenEdit(n.id); keepLive(true); return; }
      // Tiến độ (#223): hộp (thanh + chữ), thanh xử lý khi chạy nền, panel lời thoại của ghi chú. Sửa tại chỗ, không vẽ lại trang
      const tListen = Date.now();
      const tick = () => {
        const k = sent; if (total < 2) return;
        progress.set(n.id, { done: k, total });
        const text = partText(k, total, k ? ((Date.now() - tListen) / k) * (total - k) : null);
        const wrap = inBox('#w-progress'); if (wrap) wrap.hidden = false;
        const bar = inBox('#w-progress-bar') as HTMLProgressElement | null; if (bar) bar.value = k / total;
        const tx = inBox('#w-progress-text'); if (tx) tx.textContent = text;
        show(text); panel(whisperProgressText(n.id));
      };
      tick();
      for (const j of jobs) {
        const { track, pcm: src } = j.src;
        // Dò lỗi ('auto'): đoạn sau dùng ngôn ngữ server báo ở đoạn đầu nếu là vi/en, như whisper dò một lần ở 30 giây đầu khi chép cả file.
        // Biến riêng: không đổi lang, để lượt dò lỗi không khoá ngôn ngữ cho ghi chú (n.whisper.auto)
        let heard: WhisperLang | 'auto' = track ? j.lang : lang;
        // Cuộc họp có ngôn ngữ mà track này vẫn phải dò: "Người khác" với cài đặt mặc định (#363)
        const line = new LangTimeline(langCode(noteLang(n))); const guessed: { c: KeptChunk; part: { at: number; data: any }; lang: string }[] = [];
        const spokenS = (d: any) => d.segments.reduce((s: number, x: any) => s + Math.max(0.1, (x.end - x.start) || 0), 0);
        const send = async (c: KeptChunk, chunkLang: WhisperLang | 'auto') => {
          // File ghi âm bị xoá hay thay giữa chừng: dừng ngay, không chép tiếp file cũ
          if (stale()) { quietCancel.add(ctrl); ctrl.abort(); throw new DOMException('The operation was aborted.', 'AbortError'); }
          // Cả với server người dùng tự chạy: không nạp chữ đoạn trước làm ngữ cảnh (gây lặp câu), chặn token không phải lời nói
          const file = j.todo.length === 1 && c.to - c.from === src.samples && src.whole ? src.whole : await chunkWav(src, c).catch(readError);
          const fd = new FormData(); fd.append('file', file, 'tawny.wav'); for (const [k, v] of inferenceFields(chunkLang, vocab)) fd.append(k, v);
          return whisperGate.run('file', ctrl.signal, async () => {
            const res = await whisperInference(whisperURL(), fd, ctrl.signal);
            if (!res.ok) throw new ServerError(res.status, hideWhisperSecret((await res.text().catch(() => '')).slice(0, 200)));
            return await res.json();
          });
        };
        for (const c of j.todo) {
          const set = track ? langOf(track, c) : 'auto'; const chunkLang = set === 'auto' ? heard : set;
          // Track chưa biết ngôn ngữ: nghe ở từng đoạn, như LiveLangs.ask
          const got = track && chunkLang === 'auto' ? await line.hear(l => send(c, l), c.from / RATE, spokenS, c.to - c.from > CHUNK_S * RATE) : { data: await send(c, chunkLang), lang: null };
          const part = { at: c.from / RATE, data: got.data }; j.parts.push(part); sent++;
          if (got.lang !== null) guessed.push({ c, part, lang: got.lang });
          else if (chunkLang === 'auto' && !track) heard = langCode(part.data?.language) || 'auto';
          tick();
        }
        // Đoạn server đã chép bằng ngôn ngữ khác ngôn ngữ của phần chứa nó: chép lại đoạn đó
        if (guessed.length) {
          line.settle(); const cuts = isDesktop() ? await findSwitches(src, guessed, line, send, readError) : []; j.heard = line;
          for (const g of guessed) {
            const subs = cutChunks([g.c], cuts); const want = (c: Chunk) => line.at(langSecond(c));
            if (subs.length === 1) { if (g.lang !== want(g.c)) g.part.data = await send(g.c, want(g.c)); continue; }
            const parts: { at: number; data: any }[] = []; for (const c of subs) parts.push({ at: (c.from - g.c.from) / RATE, data: await send(c, want(c)) });
            g.part.data = mergeChunks(parts);
          }
        }
        // Không nghe được lời nào để nhận: ngôn ngữ cuộc họp (cuộc họp để Tự nhận diện thì vẫn chưa biết)
        else if (track && j.lang === 'auto') j.lang = langCode(noteLang(n)) || 'auto';
      }
    } catch (e) {
      if (ctrl.signal.aborted) { cancelled(); return; }
      if (e instanceof ServerError) { fail(t('transcript.whisper.serverErrTitle'), whisperHelpHtml(usesBundled() ? '' : t('transcript.whisper.seeWindow'), t('transcript.whisper.plainServer'), `${t('transcript.whisper.serverErr', { status: e.status })}${e.body ? `<pre class="w-err">${esc(e.body)}</pre>` : ''}`)); return; }
      // Đọc PCM lỗi (file tạm của helper đã bị xoá, IndexedDB lỗi): báo không đọc được file, không báo lỗi server
      if (e instanceof ReadError) { fail(t('transcript.whisper.readFailTitle'), t('transcript.whisper.readFail')); return; }
      // Server đóng gói: người dùng không tự chạy whisper.cpp nên tiêu đề nói việc chưa xong, không nói tên server
      fail(usesBundled() ? t('transcript.whisper.connectTitleBundled') : t('transcript.whisper.connectTitle'), whisperHelpHtml(t('transcript.whisper.connect', { url: esc(shownWhisperURL(whisperURL())) }))); return;
    } finally { wjob.inflight--; }
    sources.forEach(x => x.pcm.close()); sources = [];
    step(3);
    if (stale()) { cancelled(); return; }
    // Một đoạn bắt đầu ở giây 0: dùng thẳng. Đoạn duy nhất nằm sau đoạn giữ lại thì mốc phải cộng đầu đoạn
    const join = (parts: { at: number; data: any }[]) => (parts.length === 1 && !parts[0].at ? parts[0].data : mergeChunks(parts));
    const linesOf = (j: (typeof jobs)[number]): TranscriptLine[] => {
      // Mỗi dãy đoạn chép liền nhau đọc riêng: chữ sau một đoạn giữ lại không ghép vào dòng trước đoạn đó
      const runs: { at: number; data: any }[][] = []; let seam = -1; let next = 0; const who = speakerOf(j.src.track);
      j.plans.forEach((c, i) => { if (c.live) return; if (!i || j.plans[i - 1].live) { if (i && j.plans[i - 1].to > c.from) seam = runs.length; runs.push([]); } if (j.todo.includes(c)) runs[runs.length - 1].push(j.parts[next++]); });
      // Dãy bắt đầu trước until (seam): bỏ chữ đã có ở cuối lời thoại trực tiếp
      return runs.flatMap((x, i) => { const l = whisperLines(splitTurns(join(x), j.src.turns), who); return i === seam ? dropOverlap(l, liveLines(j.plans, linesNow(j.src.track)).at(-1)?.[1] || '', j.old.until).lines : l; });
    };
    const byTime = (a: TranscriptLine, b: TranscriptLine) => (a[2] ?? 0) - (b[2] ?? 0);
    const heardLines = jobs.map(linesOf); 
    // Lời của người khác gồm cả dòng giữ lại vì người dùng đã sửa
    const others = jobs.flatMap((j, i) => (j.src.track === 'them' ? [...heardLines[i], ...(j.old.held.length ? liveLines(j.plans, linesNow('them')) : [])].sort(byTime) : []));
    const fresh = jobs.flatMap((j, i) => (j.src.track === 'me' ? dropEcho(heardLines[i], others, (a, b) => j.src.echo!.maybe(a, b)) : heardLines[i]));
    // Cả file không ra dòng nào mà lời thoại trực tiếp có: giữ lời thoại trực tiếp
    if (keep && !fresh.length && n.transcript.length) { keepLive(); return; }
    saveOpenEdit(n.id);
    // Lời thoại lúc này, không phải lúc bắt đầu: người dùng có thể vừa hoàn tác một dòng đã xoá. Dòng đã đổi người nói nằm ở cả hai track, chỉ lấy một lần
    const kept = [...new Set(jobs.flatMap(j => (j.old.held.length ? liveLines(j.plans, linesNow(j.src.track)) : [])))];
    const lines = kept.length || jobs.length > 1 ? [...fresh, ...kept].sort(byTime) : fresh;
    const parts = jobs.flatMap(j => j.parts); const data = (parts.find(spoke) || parts[0])?.data || {}; const two = jobs.length > 1;
    finish();
    // Không nghe thấy lời nào (#236): nhớ theo id file ghi âm, để khung lời thoại báo "không có lời nói" thay vì "chưa có lời thoại".
    // File ghi âm đổi (ghi lại, nhập file khác) thì id khác, trạng thái tự hết. Lưu ngay: đường này không qua saveResult.
    // Chép lại cũng vậy nên hết chờ (#358)
    if (!lines.length) { if (n.audio) n.noSpeech = n.audio.id; delete n.whisperQueue; save(); render(); toast(t('transcript.whisper.noSpeech'), 'info', 4500); notifyDone(n, 'transcriptFail'); return; }
    delete n.noSpeech; delete n.tGone;
    // Lời thoại đã có: hết chờ. Lỗi, huỷ hay app tắt giữa chừng thì giữ cờ chờ để Tự xoá không xoá file ghi âm (#56)
    delete n.whisperQueue;
    replaceContent(n, { lines }); n.tsource = 'whisper-local'; n.attendees = [...new Set(['me', ...n.attendees])];
    // Tên mặc định của người bên kia; tên người dùng đã đặt ở hộp Xem lại thì giữ khi chạy lại whisper
    if (lines.some(l => l[0] === OTHER_SPEAKER)) { n.speakers = n.speakers || {}; if (!n.speakers[OTHER_SPEAKER]) n.speakers[OTHER_SPEAKER] = OTHER_NAME; }
    // lang: mã vi/en, ưu tiên ngôn ngữ server báo như trước (ai/prompts.ts meetingLang đọc để chọn ngôn ngữ tóm tắt). Cài đặt Tự nhận diện: auto: true khoá ngôn ngữ cho ghi chú (dò ra, hoặc người dùng
    // chọn lại bằng nút Chép lại bằng …), lần chạy sau dùng lại, không dò lại
    if (opts.detect) delete n.trackLang;
    if (two) for (const j of jobs) { const tr = j.src.track!; if (langCode(opts.lang)) setTrackLang(n, tr, langCode(opts.lang) as WhisperLang); else if ((j.heard || j.lang !== 'auto') && trackLang(n, tr, 0) === 'auto') for (const p of j.heard?.parts || [{ from: 0, lang: j.lang as WhisperLang }]) lockTrackLang(n, tr, p.lang, p.from); else dropAutoLang(n, tr); }
    // Hai track: ngôn ngữ server báo ở lời của "Bạn"; đoạn không có lời thì ngôn ngữ báo về không đúng
    const main = two ? langCode(jobs.find(j => j.src.track === 'me')?.parts.filter(spoke).at(-1)?.data?.language) || langCode(mainLang(n)) : '';
    n.whisper = { at: Date.now(), model: data.model || '', seconds: Math.round((Date.now() - t0) / 1000), lang: main || langCode(data.language) || (lang === 'auto' ? data.language || 'auto' : lang), ...(two ? (trackLangAuto(n, 'me') ? { auto: true } : {}) : state.settings.language === 'auto' && lang !== 'auto' ? { auto: true } : {}), ...(langCode(opts.lang) ? { chosen: true } : {}) };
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
    sources.forEach(x => x.pcm.close());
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
    Khung Lời thoại cuộn riêng (#351): khung chờ phải nằm trong phần đang thấy của khung đó.
    Đang gõ ghi chú hay đang mở Hỏi đáp thì không dời màn, chỉ báo bằng toast. */
function showWait(text: string) {
  const box = $('[data-wait]');
  const seen = () => { if (!box) return false; const r = box.getBoundingClientRect(); const b = box.closest('#transcript-body')?.getBoundingClientRect(); return r.height > 0 && r.top >= Math.max(0, b?.top ?? 0) && r.bottom <= Math.min(innerHeight, b?.bottom ?? innerHeight); };
  if (seen()) return;
  if (!box || document.activeElement?.matches('input, textarea')) { toast(text, 'info', 6000); return; }
  setEditorPane('side');
  if (!seen()) box.scrollIntoView?.({ block: 'center' });
}
/* Tách người nói (tuỳ chọn) chạy sau whisper, trước tóm tắt và trước khi xoá file (Chỉ giữ lời thoại);
   lỗi hay huỷ thì giữ Tôi / Người bên kia và vẫn xoá file như đã chọn. after: việc làm ngay sau tách người nói (gộp dòng của lời thoại trực tiếp).
   Chỉ giữ lời thoại: lời thoại phải lưu được trước (saveResult true) mới xoá file; lưu hỏng thì giữ file, vì app tắt lúc đó mất cả hai (#160). */
async function afterTranscript(n, opts: Record<string, any>, loadSys: () => Promise<{ wav: Uint8Array; seconds: number }>, after?: () => void) {
  const split = splitOf(n);
  try {
    if (shouldDiarize(n)) await diarizeNote(n.id, loadSys);
  } finally {
    if (after && sameFile(n, split)) after();
  }
  // Ghi chú đã nhận bản ghi khác trong lúc tách: không xoá file, không tóm tắt thay cho bản ghi đó
  if (!sameFile(n, split)) return;
  // Vào thùng rác trong lúc tách người nói (#316): dừng ở đây, giữ file ghi âm cho lần khôi phục
  if (!state.notes.includes(n)) return;
  // Bản desktop: lời thoại phải tới file trên đĩa (noteWritten) rồi mới xoá file ghi âm
  // Ngôn ngữ có thể sai (langDiffers): giữ file để còn chép lại được
  if (opts.drop && n.audio && langDiffers(n)) toast(t('transcript.keptAudio', { lang: esc(t(`editor.lang.name.${langCode(noteLang(n)) || 'vi'}`)) }), 'info', 6000);
  else if (opts.drop && saveResult() && await noteWritten(n.id)) { dropAudio(n); save(); render(); }
  // Chỉ báo bước cuối: còn tóm tắt nối sau thì tóm tắt báo. Tóm tắt không chạy (chưa chọn model: hộp Chưa có AI) thì báo lời thoại đã xong.
  // Báo cả khi người dùng bấm tay (#173): tiến trình chính chỉ hiện khi cửa sổ ẩn, thu nhỏ hay không focus (electron/notify.ts)
  if (opts.then === 'enhance' && enhance(n.id, { bg: opts.bg, auto: !!(opts.bg || opts.autoSum), ...(opts.quiet ? { quiet: true } : {}) })) return;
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
    return systemTrack(blob);
  }, () => { const cur = noteById(noteId); if (cur) { cur.transcript = mergeTurns(cur.transcript); save(); render(); } });
}
