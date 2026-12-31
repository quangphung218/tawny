import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { downloadBlob, slug } from '../core/files';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { save, whenSaved } from '../data/save';
import { allNotes } from '../data/trash';
import { unheard } from '../transcript/live';
import { t } from '../i18n';

/* ---------- File ghi âm trong IndexedDB: URL để nghe, tải về, xoá ---------- */
export const audioURLs = {};
export async function audioURL(id) {
  if (audioURLs[id]) return audioURLs[id];
  const blob = await AudioDB.get(id).catch(() => null); if (!blob) return null;
  audioURLs[id] = URL.createObjectURL(blob); return audioURLs[id];
}
export function dropAudio(n) { if (!n || !n.audio) return; const id = n.audio.id; if (audioURLs[id]) { URL.revokeObjectURL(audioURLs[id]); delete audioURLs[id]; } AudioDB.del(id).catch(() => {}); delete n.audio; }
/** Xoá file ghi âm của ghi chú đã xoá hẳn, trừ khi có ghi chú đang dùng file đó (trong thùng rác, vừa khôi phục từ bản sao lưu trong lúc chờ lưu) */
export function dropGoneAudio(n) { if (n && n.audio && !allNotes().some(x => x.audio && x.audio.id === n.audio.id)) dropAudio(n); }
/** Bỏ file ghi âm khỏi ghi chú ngay, nhưng chưa xoá file. Gọi hàm trả về sau save(): file chỉ bị xoá khi ghi chú không còn file đó đã nằm trên đĩa. */
export function detachAudio(n): () => void {
  if (!n || !n.audio) return () => {};
  const old = { audio: n.audio }; delete n.audio;
  return () => whenSaved(() => dropGoneAudio(old));
}
export function audioExt(mime) { return /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'webm'; }
function audioFileName(n) { return `${slug(n.title) || 'ghi-am'}-${n.date}.${audioExt(n.audio ? n.audio.mime : '')}`; }
export function pickMime() { if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return ''; return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t)) || ''; }
export async function downloadAudio(n) {
  if (!n.audio) { toast(t('recording.files.none'), 'error'); return; }
  const blob = await AudioDB.get(n.audio.id).catch(() => null);
  if (!blob) { toast(isDesktop() ? t('recording.files.notFoundDesktop') : t('recording.files.notFoundWeb'), 'error'); return; }
  downloadBlob(audioFileName(n), blob); toast(t('recording.files.downloading'));
}

/* ---------- Tự xoá file ghi âm quá hạn ---------- */
export function purgeOldAudio() {
  const d = recCfg().keepDays; if (!d) return;
  const cut = Date.now() - d * 864e5; let k = 0; let texts = 0; const drops: (() => void)[] = [];
  // Ghi chú chờ chép lời (#56) hay chưa chép xong (#358): file là bản duy nhất của cuộc họp, giữ tới khi chép lời xong
  allNotes().forEach((n: any) => { if (n.audio && n.audio.createdAt && n.audio.createdAt < cut && !n.whisperQueue && !unheard(n)) { drops.push(detachAudio(n)); k++; if (n.transcript.length) texts++; } });
  if (k) {
    save(); drops.forEach(drop => drop());
    // Bản ghi không có tiếng nói thì không có lời thoại nào để giữ (#402)
    toast(t(texts === k ? 'recording.files.purged' : 'recording.files.purgedSome', { count: k, days: d }), 'info', 5000);
  }
}
