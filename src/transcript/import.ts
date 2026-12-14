import { isDesktop } from '../config/platform';
import { $, esc } from '../core/dom';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { blankNote, noteById, uid } from '../data/query';
import { saveResult } from '../data/save';
import { confirmModal } from '../overlays/modal';
import { dropAudio } from '../recording/files';
import { genericScript } from '../recording/live';
import { go, render, route } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { toWav16k, usesWhisper, whisperCancel, whisperRunning, whisperTranscribe } from './whisper';
import { extOf, helperPcm, pcmWav } from './pcm';
import { bridge } from '../platform/bridge';
import { parseTranscript, transcriptKind } from './subtitles';
import { AUDIO_MAX_BYTES, type FileLike, importMaxBytes, isMediaFile, isTranscriptFile, isVideoFile, TRANSCRIPT_MAX_BYTES, VIDEO_MAX_BYTES } from './import-types';
import { enhance } from '../ai/summary';
import { t } from '../i18n';
import { scrubStorage } from '../data/compact';

/* ---------- Tải file ghi âm có sẵn ---------- */
let importTarget = null;
export function importFailText() { return isDesktop() ? t('transcript.import.failDesktop') : t('transcript.import.failWeb'); }
/** Ô chọn file nhận âm thanh, video (#164) và file lời thoại */
export const IMPORT_ACCEPT = 'audio/*,.m4a,.mp3,.wav,.webm,.ogg,.aac,video/mp4,video/quicktime,.mp4,.mov,.m4v,.vtt,.srt,.txt';
export function pickAudioFile(noteId) {
  importTarget = noteId || null;
  let inp = $('#audio-import') as HTMLInputElement;
  if (!inp) { inp = Object.assign(document.createElement('input'), { type: 'file', id: 'audio-import', accept: IMPORT_ACCEPT, hidden: true }); inp.dataset.action = 'audio-import'; document.body.appendChild(inp); }
  inp.value = ''; inp.click();
}
export { AUDIO_MAX_BYTES, importMaxBytes, isImportFile, isMediaFile, isTranscriptFile, isVideoFile, TRANSCRIPT_MAX_BYTES, VIDEO_MAX_BYTES } from './import-types';
/** Bản desktop có tawny-helper decode: giải mã theo luồng, giới hạn cỡ cao hơn (#224) */
export const canStream = () => !!bridge()?.decode?.available;
/** Câu báo file quá lớn, theo đúng giới hạn của đường nhập. streaming: false cho file mở từ Finder (electron/open-files.ts đọc cả file) */
export function tooBigText(file: FileLike, streaming = canStream()) {
  if (isTranscriptFile(file)) return t('transcript.import.tooBigText');
  const max = importMaxBytes(file, streaming);
  if (max === AUDIO_MAX_BYTES) return t('transcript.import.tooBig');
  if (max === VIDEO_MAX_BYTES) return t('transcript.import.tooBigVideo');
  return t(isVideoFile(file) ? 'transcript.import.tooBigVideoSize' : 'transcript.import.tooBigSize', { size: `${Math.round(max / 1024 ** 3)} GB` });
}
/** Nhập một file bất kỳ loại nào app nhận: lời thoại thì importTranscriptFile, còn lại importAudio (báo lỗi nếu không nhận) */
export function importFile(file, opts: { target?: string | null; batch?: boolean } = {}): Promise<string | null> {
  return file && isTranscriptFile(file) ? importTranscriptFile(file, opts) : importAudio(file, opts);
}
/** Tiếng của video: WAV 16 kHz mono (1 giờ khoảng 115 MB thay vì 0,3–1 GB video). null khi video không có tiếng đọc được.
    Bản desktop: tawny-helper giải mã theo luồng ở tiến trình con, WAV ghép dần từng mẩu (#224); lượt chép sau đọc thẳng WAV này,
    không giải mã lại. Helper không dùng được (bản web, helper cũ, file AVFoundation không đọc): giải mã cả file trong renderer như
    trước, chỉ khi file trong giới hạn của đường đó (1 GB). 'too-big': quá giới hạn đó; 'failed': helper bị dừng từ ngoài (app thoát). */
async function videoAudio(file: File): Promise<{ blob: Blob; seconds: number } | null | 'too-big' | 'failed'> {
  try {
    const r = await helperPcm(file, new AbortController().signal, undefined, extOf(file.name, file.type));
    if (!('kind' in r)) {
      try { return r.samples > 0 ? { blob: await pcmWav(r), seconds: r.samples / 16000 } : null; } finally { r.close(); }
    }
    if (r.kind === 'no-audio') return null;
    if (r.kind === 'cancel') return 'failed';
  } catch (e) { /* helper lỗi: giải mã trong renderer */ }
  if (file.size > importMaxBytes(file, false)) return 'too-big';
  try {
    const wav = await toWav16k(file);
    const seconds = Math.max(0, (wav.size - 44) / 2 / 16000);
    return seconds > 0 ? { blob: wav, seconds } : null;
  } catch (e) { return null; }
}
/** Nhập một file ghi âm. target: ghi chú để gắn vào (mặc định: ghi chú của lần chọn file gần nhất, null là ghi chú mới).
    batch: nhập nhiều file liền nhau (kéo thả, src/recording/drop.ts): không mở màn ghi chú, không tự chạy whisper, người gọi chạy lần lượt.
    Trả id ghi chú khi đã nhập xong; null khi file bị từ chối, lỗi, hoặc đang chờ hộp xác nhận ghi đè. */
export async function importAudio(file, opts: { target?: string | null; batch?: boolean } = {}): Promise<string | null> {
  if (!file) return null;
  if (!isMediaFile(file)) { toast(t('transcript.import.notAudio'), 'error', 4500); return null; }
  if (file.size > importMaxBytes(file, canStream())) { toast(tooBigText(file), 'error', 4500); return null; }
  const video = isVideoFile(file);
  let duration: number = video ? 0 : await new Promise(res => { const a = new Audio(); const url = URL.createObjectURL(file); a.preload = 'metadata'; a.onloadedmetadata = () => { res(isFinite(a.duration) ? Math.round(a.duration) : 0); URL.revokeObjectURL(url); }; a.onerror = () => { res(0); URL.revokeObjectURL(url); }; a.src = url; });
  const target = 'target' in opts ? opts.target : importTarget;
  let n: any = target ? noteById(target) : null;
  // Ghi chú đang ghi: nhập file sẽ xoá mốc và thay file đang ghi dở (nút Tải file lên ẩn khi đang ghi; file chọn trước lúc bắt đầu ghi cũng chặn ở đây)
  if (n && rec.active && rec.noteId === n.id) { toast(t('transcript.drop.recording'), 'error', 4500); return null; }
  // Thay bản ghi đã có: lời thoại cũ không còn trong kho, viết lại Local Storage (#136)
  const replacing = !!(n && (n.audio || n.transcript.length));
  const run = async (): Promise<string | null> => {
    // Video: tách tiếng trước khi tạo ghi chú, để video không có tiếng không để lại ghi chú trống
    let blob: Blob = file; let mime = file.type || 'audio/mpeg';
    if (video) {
      // Tách tiếng xong mới tạo ghi chú (#223): thông báo ở lại tới lúc đó, không tự tắt sau 3 giây
      toast(t('transcript.import.videoReading', { file: esc(file.name) }), 'info', 24 * 3600 * 1000);
      const note = $('#toast-root')?.lastElementChild;
      const a = await videoAudio(file).finally(() => note?.remove());
      if (a === 'too-big') { toast(tooBigText(file, false), 'error', 6000); return null; }
      if (a === 'failed') { toast(t('transcript.import.decodeFail', { file: esc(file.name) }), 'error', 6000); return null; }
      if (!a) { toast(t('transcript.import.noAudioTrack', { file: esc(file.name) }), 'error', 6000); return null; }
      blob = a.blob; mime = 'audio/wav'; duration = Math.round(a.seconds);
    }
    if (!n) { n = blankNote(file.name.replace(/\.[^.]+$/, '').slice(0, 80) || t('transcript.import.defaultTitle')); state.notes.unshift(n); }
    // Ghi chú đang chép lời file cũ (chạy nền, #223): huỷ lượt đó, lời thoại của file cũ không ghi vào file mới
    if (whisperRunning(n.id)) await whisperCancel(n.id);
    dropAudio(n); const id = uid('a');
    try { await AudioDB.put(id, blob); } catch (e) { toast(importFailText(), 'error', 4500); return null; }
    n.audio = { id, mime, size: blob.size, duration, createdAt: Date.now(), imported: true, name: file.name };
    const script = genericScript(); const step = duration ? Math.max(4, Math.floor(duration / script.length)) : 20;
    n.marks = []; n.duration = Math.max(1, Math.round(duration / 60));
    if (usesWhisper()) { n.transcript = []; n.tsource = 'whisper-pending'; } else { n.transcript = script.map((l, i) => [l[0], l[1], i * step]); n.tsource = 'import'; }
    saveResult(); if (replacing) void scrubStorage(); firstRunStep('record', n.id);
    if (opts.batch) { render(); return n.id; }
    if (route().name === 'note' && route().arg.split('?')[0] === n.id) render(); else go('note/' + n.id);
    announceFirstRun();
    if (usesWhisper()) setTimeout(() => whisperTranscribe(n.id, { confirmed: true }), 300);
    else toast(t('transcript.import.uploadedSample', { file: esc(file.name) }), 'success', 5000);
    return n.id;
  };
  if (n && (n.audio || n.transcript.length)) { confirmModal({ title: t('transcript.import.replaceTitle'), text: t('transcript.import.replaceText', { title: esc(n.title), file: esc(file.name) }), okLabel: t('transcript.import.replaceOk'), onOk: run }); return null; }
  return run();
}

/** Chữ của file (UTF-8). FileReader thay cho Blob.text(): có ở mọi môi trường chạy app và test */
function readText(file: Blob): Promise<string> {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result || '')); fr.onerror = () => rej(fr.error); fr.readAsText(file); });
}
/** Nhập file lời thoại .vtt/.srt/.txt (#164): ghi chú mới, hoặc gắn vào ghi chú đích (hỏi Ghi đè như khi nhập file ghi âm).
    Cùng điều kiện chặn như importAudio: không gắn vào ghi chú đang ghi. Xong thì tự tóm tắt như sau khi ghi (autoEnhance).
    Trả id ghi chú khi đã nhập; null khi bị từ chối, file lỗi hay đang chờ hộp xác nhận. */
export async function importTranscriptFile(file, opts: { target?: string | null; batch?: boolean } = {}): Promise<string | null> {
  if (!file) return null;
  const kind = transcriptKind(file.name);
  if (!kind) { toast(t('transcript.import.notAudio'), 'error', 4500); return null; }
  if (file.size > TRANSCRIPT_MAX_BYTES) { toast(t('transcript.import.tooBigText'), 'error', 4500); return null; }
  let text = '';
  try { text = await readText(file); } catch (e) { toast(t('transcript.drop.unreadable', { file: esc(file.name) }), 'error', 4500); return null; }
  const parsed = parseTranscript(kind, text, t('transcript.import.unknownSpeaker'));
  if (!parsed.lines.length) { toast(t('transcript.import.emptyTranscript', { file: esc(file.name) }), 'error', 5000); return null; }
  const target = 'target' in opts ? opts.target : importTarget;
  let n: any = target ? noteById(target) : null;
  if (n && rec.active && rec.noteId === n.id) { toast(t('transcript.drop.recording'), 'error', 4500); return null; }
  const replacing = !!(n && (n.audio || n.transcript.length));
  const run = (): string => {
    if (!n) { n = blankNote(file.name.replace(/\.[^.]+$/, '').slice(0, 80) || t('transcript.import.defaultTitle')); state.notes.unshift(n); }
    // File ghi âm cũ không còn khớp lời thoại mới: bỏ (như khi nhập file ghi âm thay bản cũ)
    dropAudio(n);
    n.transcript = parsed.lines; n.speakers = parsed.speakers; n.tsource = 'file'; n.transcriptFile = { name: file.name, at: Date.now() };
    n.marks = []; delete n.whisper; delete n.whisperQueue;
    n.duration = Math.max(1, Math.round(parsed.end / 60));
    saveResult(); if (replacing) void scrubStorage(); firstRunStep('record', n.id);
    if (opts.batch) { render(); return n.id; }
    if (route().name === 'note' && route().arg.split('?')[0] === n.id) render(); else go('note/' + n.id);
    announceFirstRun();
    toast(t('transcript.import.transcriptDone', { count: parsed.lines.length, file: esc(file.name) }), 'success', 4500);
    if (state.settings.autoEnhance) enhance(n.id, { auto: true });
    return n.id;
  };
  if (replacing) { confirmModal({ title: t('transcript.import.replaceTitle'), text: t('transcript.import.replaceText', { title: esc(n.title), file: esc(file.name) }), okLabel: t('transcript.import.replaceOk'), onOk: run }); return null; }
  return run();
}
