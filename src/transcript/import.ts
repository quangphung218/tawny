import { dropTranslation } from './translated';
import { isDesktop } from '../config/platform';
import { $, esc } from '../core/dom';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { stampLang } from '../data/meeting-lang';
import { blankNote, noteById, uid } from '../data/query';
import type { Note } from '../data/types';
import { noteWritten } from '../data/notes-store';
import { saveResult, saved } from '../data/save';
import { trashed } from '../data/trash';
import { recSaving, unsaved } from '../data/unsaved';
import { stay } from '../core/stay';
import { confirmModal } from '../overlays/modal';
import { genericScript } from '../recording/live';
import { go, render, route } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { mp4Cut } from './mp4-cut';
import { toWav16k, usesWhisper, whisperCancel, whisperRunning, whisperTranscribe } from './whisper';
import { extOf, helperPcm, pcmWav } from './pcm';
import { bridge, type InboxFail, type InboxFile } from '../platform/bridge';
import { parseTranscript, transcriptKind } from './subtitles';
import { AUDIO_MAX_BYTES, type FileLike, importMaxBytes, isMediaFile, isTranscriptFile, isVideoFile, TRANSCRIPT_MAX_BYTES, VIDEO_MAX_BYTES } from './import-types';
import { enhance } from '../ai/summary';
import { replaceContent } from './voice-names';
import { t } from '../i18n';
import { scrubStorage } from '../data/compact';

/* ---------- Tải file ghi âm có sẵn ---------- */
let importTarget = null;
/** Ghi chú đang ghi, hay bản ghi vừa dừng của nó đang được lưu: báo và trả true, file nhập sẽ thay hay bị bản ghi đó thay */
function recBusy(n: Note): boolean {
  const why = busyWith(n); if (why) toast(t(why), 'error', 4500); return !!why;
}
const busyWith = (n: Note) => (rec.active && rec.noteId === n.id ? 'transcript.drop.recording' : recSaving(n.id) ? 'recording.savingWait' : '');
/** Gọi lúc bắt đầu nhập hay lúc hỏi Thay file. Hàm trả về cho biết từ đó ghi chú đã có thêm bản ghi hay lời thoại mà người dùng chưa
    đồng ý thay: file nhập phải sang ghi chú riêng */
function contentWatch(n: Note | null): () => boolean {
  const clip = () => n && (n.audio?.id || unsaved.files.get(n.id)?.audio.id); const was = clip(); const empty = !n || !filled(n);
  return () => !!n && (!!busyWith(n) || (!!clip() && clip() !== was) || (empty && filled(n)));
}
const newNote = (file: File): Note => { const n: Note = blankNote(file.name.replace(/\.[^.]+$/, '').slice(0, 80) || t('transcript.import.defaultTitle')); state.notes.unshift(n); return n; };
const ownNoteToast = (file: File, kept: Note) => toast(t('transcript.import.ownNote', { file: esc(file.name), title: esc(kept.title) }), 'info', 8000);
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
/** File bị cụt; 'unread' khi không đọc được file (không có quyền, file đã bị xoá, ổ đã ngắt) */
const cutOff = (file: File): Promise<boolean | 'unread'> => mp4Cut(file).catch(() => 'unread' as const);
/** Tiếng của video: WAV 16 kHz mono (1 giờ khoảng 115 MB thay vì 0,3–1 GB video). null khi video không có tiếng đọc được.
    Bản desktop: tawny-helper giải mã theo luồng ở tiến trình con, WAV ghép dần từng mẩu (#224); lượt chép sau đọc thẳng WAV này,
    không giải mã lại. Helper không dùng được (bản web, helper cũ, file AVFoundation không đọc): giải mã cả file trong renderer như
    trước, chỉ khi file trong giới hạn của đường đó (1 GB). 'too-big': quá giới hạn đó; 'failed': helper bị dừng từ ngoài (app thoát). */
async function videoAudio(file: File): Promise<{ blob: Blob; seconds: number } | null | 'too-big' | 'failed' | 'corrupt' | 'crash'> {
  const cut = await cutOff(file); if (cut) return cut === 'unread' ? 'failed' : 'corrupt';
  let bad: 'corrupt' | 'crash' | null = null;
  try {
    const r = await helperPcm(file, new AbortController().signal, undefined, extOf(file.name, file.type));
    if (!('kind' in r)) {
      try { return r.samples > 0 ? { blob: await pcmWav(r), seconds: r.samples / 16000 } : null; } finally { r.close(); }
    }
    if (r.kind === 'no-audio') return null;
    if (r.kind === 'cancel') return 'failed';
    // Có helper mà AVFoundation không đọc được: trình duyệt cũng không đọc được nữa thì là file hỏng, không phải video không có tiếng
    if (canStream()) bad = r.kind === 'unsupported' ? 'corrupt' : 'crash';
  } catch (e) { /* helper lỗi: giải mã trong renderer */ }
  if (file.size > importMaxBytes(file, false)) return 'too-big';
  try {
    const wav = await toWav16k(file);
    const seconds = Math.max(0, (wav.size - 44) / 2 / 16000);
    return seconds > 0 ? { blob: wav, seconds } : null;
  } catch (e) { return file.size ? bad : 'corrupt'; }
}
/** Độ dài (giây) trình duyệt đọc được từ phần đầu file; 0 khi file không ghi độ dài; null khi không mở được file; 'late' khi quá 30 giây */
function probeSeconds(file: Blob): Promise<number | null | 'late'> {
  return new Promise(res => {
    const a = new Audio(); const url = URL.createObjectURL(file);
    const end = (v: number | null | 'late') => { clearTimeout(timer); URL.revokeObjectURL(url); res(v); };
    const timer = setTimeout(() => end('late'), 30_000);
    a.preload = 'metadata'; a.onloadedmetadata = () => end(isFinite(a.duration) ? Math.round(a.duration) : 0); a.onerror = () => end(null); a.src = url;
  });
}
/** Độ dài của file âm thanh, hoặc vì sao không nhập được (#403). Chromium không mở được mà AVFoundation đọc được (m4a Lossless của Ghi âm trên
    iPhone): hỏi tawny-helper. slow: gọi trước khi hỏi, vì helper giải mã cả file.
    corrupt: rỗng, bị cụt hay sai nội dung. crash: helper không chạy xong, hay báo error (có thể do không ghi được file ra); failed: helper bị dừng hay không chép được file sang (đĩa đầy):
    không biết file có hỏng không. Máy chậm mà không có helper để hỏi: nhập như cũ, chưa biết độ dài. */
async function audioSeconds(file: File, slow?: () => void): Promise<{ seconds: number } | { fail: 'corrupt' | 'no-audio' | 'crash' | 'failed' }> {
  const cut = !file.size || await cutOff(file); if (cut) return { fail: cut === 'unread' ? 'failed' : 'corrupt' };
  const seconds = await probeSeconds(file); if (typeof seconds === 'number') return { seconds };
  if (seconds === 'late' && !canStream()) return { seconds: 0 };
  slow?.();
  const r = await helperPcm(file, new AbortController().signal, undefined, extOf(file.name, file.type)).catch(() => ({ kind: 'cancel' as const }));
  if ('kind' in r) return { fail: r.kind === 'cancel' ? 'failed' : r.kind === 'no-audio' ? 'no-audio' : r.kind === 'unsupported' ? 'corrupt' : 'crash' };
  r.close(); return r.samples ? { seconds: r.samples / 16000 } : { fail: 'no-audio' };
}
const filled = (n: Note) => !!(n.audio || n.transcript.length);
/** Nhập một file ghi âm. target: ghi chú để gắn vào (mặc định: ghi chú của lần chọn file gần nhất, null là ghi chú mới).
    batch: nhập nhiều file liền nhau (kéo thả, src/recording/drop.ts): không mở màn ghi chú, không tự chạy whisper, người gọi chạy lần lượt.
    Trả id ghi chú khi đã nhập xong; null khi file bị từ chối, lỗi, hoặc đang chờ hộp xác nhận ghi đè. */
export async function importAudio(file, opts: { target?: string | null; batch?: boolean } = {}): Promise<string | null> {
  if (!file) return null;
  if (!isMediaFile(file)) { toast(t('transcript.import.notAudio'), 'error', 4500); return null; }
  if (file.size > importMaxBytes(file, canStream())) { toast(tooBigText(file), 'error', 4500); return null; }
  let was = stay();
  const target = 'target' in opts ? opts.target : importTarget; // đọc trước khi chờ: lần chọn file sau đổi importTarget
  let n: any = target ? noteById(target) : null;
  // Ghi chú đích vào thùng rác trong lúc chờ (#316): không ghi gì vào đó
  const gone = () => !!n && noteById(n.id) !== n;
  const video = isVideoFile(file); let duration = 0;
  const unreadable = () => { toast(opts.batch ? t('transcript.import.unreadableName', { file: esc(file.name) }) : t('transcript.import.unreadable'), 'error', 8000); return null; };
  // Đọc file lâu thì có thông báo ở lại tới lúc đọc xong, không tự tắt sau 3 giây (#223)
  const reading = () => toast(t('transcript.import.videoReading', { file: esc(file.name) }), 'info', 24 * 3600 * 1000);
  if (!video) {
    // Kiểm file trước khi tạo ghi chú hay hỏi Ghi đè (#403): file hỏng không để lại ghi chú trống, không đụng bản ghi đang có
    let done = () => {};
    const a = await audioSeconds(file, () => { done = reading(); }).finally(() => done());
    if ('fail' in a) {
      if (a.fail === 'corrupt') return unreadable();
      toast(t(a.fail === 'no-audio' ? 'transcript.import.noAudioTrack' : 'transcript.import.decodeFail', { file: esc(file.name) }), 'error', 6000); return null;
    }
    duration = Math.round(a.seconds);
    // Đang gõ hay đang mở hộp khác: hộp Thay file chờ, không chen vào làm mất chữ
    if (n && filled(n)) await was.free();
    if (gone()) return null;
  }
  // Ghi chú đang ghi: nhập file sẽ xoá mốc và thay file đang ghi dở (nút Tải file lên ẩn khi đang ghi; file chọn trước lúc bắt đầu ghi cũng chặn ở đây)
  if (n && recBusy(n)) return null;
  // Thay bản ghi đã có: lời thoại cũ không còn trong kho, viết lại Local Storage (#136)
  const replacing = !!n && filled(n); let changed = contentWatch(n); let kept: Note | null = null;
  const run = async (): Promise<string | null> => {
    if (replacing) was = stay(); // vừa bấm Thay file: tính lại từ lúc này
    // Video: tách tiếng trước khi tạo ghi chú, để video không có tiếng không để lại ghi chú trống
    let blob: Blob = file; let mime = file.type || 'audio/mpeg';
    if (video) {
      // Tách tiếng xong mới tạo ghi chú (#223)
      const a = await videoAudio(file).finally(reading());
      if (a === 'corrupt') return unreadable();
      if (a === 'too-big') { toast(tooBigText(file, false), 'error', 6000); return null; }
      if (a === 'failed' || a === 'crash') { toast(t('transcript.import.decodeFail', { file: esc(file.name) }), 'error', 6000); return null; }
      if (!a) { toast(t('transcript.import.noAudioTrack', { file: esc(file.name) }), 'error', 6000); return null; }
      blob = a.blob; mime = 'audio/wav'; duration = Math.round(a.seconds);
    }
    if (!n) { n = newNote(file); changed = contentWatch(n); }
    // Ghi chú đang chép lời file cũ (chạy nền, #223): huỷ lượt đó, lời thoại của file cũ không ghi vào file mới. Lượt chép của bản ghi mới thì để chạy
    if (!changed() && whisperRunning(n.id)) await whisperCancel(n.id);
    const id = uid('a');
    try { await AudioDB.put(id, blob); } catch (e) { toast(importFailText(), 'error', 4500); return null; }
    if (gone()) { void AudioDB.del(id).catch(() => {}); return null; }
    // Ghi âm vào ghi chú này trong lúc tách tiếng, lưu file hay hỏi Thay file: không đụng bản ghi
    if (changed()) { kept = n as Note; n = newNote(file); }
    // File mới đã nằm trong kho rồi mới bỏ file cũ: kho đầy thì ghi chú giữ nguyên bản ghi đang có
    const script = genericScript(); const step = duration ? Math.max(4, Math.floor(duration / script.length)) : 20; const real = usesWhisper();
    const dropOld = replaceContent(n, { audio: { id, mime, size: blob.size, duration, createdAt: Date.now(), imported: true, name: file.name }, lines: real ? [] : script.map((l, i) => [l[0], l[1], i * step]) }); stampLang(n); delete n.trackLang;
    n.marks = []; n.duration = Math.max(1, Math.round(duration / 60));
    // Lựa chọn còn chờ của file cũ (chép lại, xoá file sau khi chép) không áp cho file mới
    delete n.whisperQueue;
    // Cờ chờ lưu cùng file (#358): app tắt trước khi tới lượt thì lần mở sau chép
    delete n.tGone; dropTranslation(n); if (real) { n.tsource = 'whisper-pending'; n.whisperQueue = { at: Date.now() }; } else n.tsource = 'import';
    saveResult(); dropOld(); if (replacing) void scrubStorage(); firstRunStep('record', n.id);
    if (kept) ownNoteToast(file, kept);
    if (opts.batch) { render(); return n.id; }
    // Trong lúc đọc file, người dùng đã sang màn khác hay đang gõ: ở yên đó, chép lời chạy nền, lỗi báo bằng thông báo
    const open = route().name === 'note' && route().arg.split('?')[0] === n.id; const bg = !!kept || !was.here();
    if (open || bg) render(); else go('note/' + n.id);
    announceFirstRun();
    if (bg && !kept && !open && usesWhisper()) toast(t('transcript.import.added', { file: esc(file.name) }), 'success', 5000);
    if (usesWhisper()) setTimeout(() => whisperTranscribe(n.id, { confirmed: true, ...(bg ? { bg: true, auto: true, quiet: true } : {}) }), 300);
    else if (!kept) toast(t('transcript.import.uploadedSample', { file: esc(file.name) }), 'success', 5000);
    return n.id;
  };
  if (replacing) { confirmModal({ title: t('transcript.import.replaceTitle'), text: t('transcript.import.replaceText', { title: esc(n.title), file: esc(file.name) }), okLabel: t('transcript.import.replaceOk'), onOk: run }); return null; }
  return run();
}

/** Nhập một file từ thư mục nhập tự động (#157, recording/inbox.ts). Khác importAudio: không toast, không hộp thoại, không đổi màn,
    không bao giờ tạo lời thoại mẫu; ghi chú mang ngày ghi của file và hash của nó; trả về chỉ khi đã lưu xuống đĩa.
    load: đọc file sau khi đã kiểm cỡ. alive: false khi kho vừa bị thay (Xoá toàn bộ, khôi phục) thì không thêm ghi chú.
    fail: file không nhập được, không thử lại. retry: chưa lưu được, thử lại sau. */
export async function importInboxAudio(f: InboxFile, load: () => Promise<File>, alive: () => boolean): Promise<{ note: string } | { fail: InboxFail } | { retry: true }> {
  const stored = async (id: string) => saveResult() && await noteWritten(id);
  // Lần trước app thoát sau khi lưu ghi chú mà chưa kịp chuyển file
  const old = state.notes.find(x => x.inbox === f.hash && f.hash);
  if (old) return await stored(old.id) ? { note: old.id } : { retry: true };
  // Ghi chú của file này đang ở thùng rác: người dùng đã xoá, không nhập lại
  const binned = trashed().find(x => x.inbox === f.hash && f.hash);
  if (binned) return saveResult() && await saved() ? { note: binned.id } : { retry: true };
  if (f.size > importMaxBytes(f, canStream())) return { fail: 'too-big' };
  const file = await load();
  let blob: Blob = file; let mime = file.type || 'audio/mpeg'; let seconds: number;
  if (isVideoFile(file)) {
    const a = await videoAudio(file);
    if (a === 'too-big') return { fail: 'too-big' };
    if (a === 'failed') return { retry: true };
    if (a === 'corrupt' || a === 'crash') return { fail: 'corrupt' };
    if (!a) return { fail: 'no-audio' };
    blob = a.blob; mime = 'audio/wav'; seconds = a.seconds;
  } else {
    const a = await audioSeconds(file);
    // failed: ném lỗi (đĩa đầy khi chép file sang helper) hay bị huỷ, thử lại sau
    if ('fail' in a) { if (a.fail === 'failed') return { retry: true }; return { fail: a.fail === 'crash' ? 'corrupt' : a.fail }; }
    seconds = a.seconds;
  }
  if (!alive()) return { retry: true };
  // Khoá theo hash: lần trước app thoát giữa lưu âm thanh và lưu ghi chú thì lần này ghi đè đúng bản đó, không để lại bản thừa
  const id = `a-${f.hash.slice(0, 24)}`; const duration = Math.round(seconds);
  try { await AudioDB.putDurable(id, blob); } catch (e) { return { retry: true }; }
  if (!alive()) { void AudioDB.del(id).catch(() => {}); return { retry: true }; }
  const n: any = blankNote(f.name.replace(/\.[^.]+$/, '').slice(0, 80) || t('transcript.import.defaultTitle'), new Date(f.recordedAt));
  Object.assign(n, { inbox: f.hash, audio: { id, mime, size: blob.size, duration, createdAt: Date.now(), imported: true, name: f.name }, marks: [], duration: Math.max(1, Math.round(duration / 60)),
    tsource: 'whisper-pending', whisperQueue: { ...(state.settings.autoEnhance ? { then: 'enhance' } : {}), at: Date.now() } });
  stampLang(n); state.notes.unshift(n);
  const ok = await stored(n.id); firstRunStep('record', n.id); render();
  return ok ? { note: n.id } : { retry: true };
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
  if (n && recBusy(n)) return null;
  const replacing = !!n && filled(n); const changed = contentWatch(n); let kept: Note | null = null;
  const run = (): string | null => {
    if (n && noteById(n.id) !== n) return null; // vào thùng rác trong lúc hỏi (#316)
    if (changed()) kept = n as Note; // ghi âm vào ghi chú này trong lúc hỏi
    if (!n || kept) n = newNote(file);
    // File ghi âm cũ không còn khớp lời thoại mới: bỏ (như khi nhập file ghi âm thay bản cũ)
    const dropOld = replaceContent(n, { audio: null, lines: parsed.lines }); dropTranslation(n); n.speakers = parsed.speakers; n.tsource = 'file'; n.transcriptFile = { name: file.name, at: Date.now() };
    n.marks = []; delete n.whisper; delete n.whisperQueue; delete n.trackLang;
    n.duration = Math.max(1, Math.round(parsed.end / 60));
    saveResult(); dropOld(); if (replacing) void scrubStorage(); firstRunStep('record', n.id);
    if (kept) ownNoteToast(file, kept);
    if (opts.batch) { render(); return n.id; }
    if (kept || route().name === 'note' && route().arg.split('?')[0] === n.id) render(); else go('note/' + n.id);
    announceFirstRun();
    if (!kept) toast(t('transcript.import.transcriptDone', { count: parsed.lines.length, file: esc(file.name) }), 'success', 4500);
    if (state.settings.autoEnhance) enhance(n.id, { auto: true, ...(kept ? { bg: true } : {}) });
    return n.id;
  };
  if (replacing) { confirmModal({ title: t('transcript.import.replaceTitle'), text: t('transcript.import.replaceText', { title: esc(n.title), file: esc(file.name) }), okLabel: t('transcript.import.replaceOk'), onOk: run }); return null; }
  return run();
}
