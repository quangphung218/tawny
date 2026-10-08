import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { downloadBlob, slug } from '../core/files';
import { state } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { save } from '../data/save';

/* ---------- File ghi âm trong IndexedDB: URL để nghe, tải về, xoá ---------- */
export const audioURLs = {};
export async function audioURL(id) {
  if (audioURLs[id]) return audioURLs[id];
  const blob = await AudioDB.get(id).catch(() => null); if (!blob) return null;
  audioURLs[id] = URL.createObjectURL(blob); return audioURLs[id];
}
export function dropAudio(n) { if (!n || !n.audio) return; const id = n.audio.id; if (audioURLs[id]) { URL.revokeObjectURL(audioURLs[id]); delete audioURLs[id]; } AudioDB.del(id).catch(() => {}); delete n.audio; }
export function audioExt(mime) { return /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'webm'; }
function audioFileName(n) { return `${slug(n.title) || 'ghi-am'}-${n.date}.${audioExt(n.audio ? n.audio.mime : '')}`; }
export function pickMime() { if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return ''; return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t)) || ''; }
export async function downloadAudio(n) {
  if (!n.audio) { toast('Ghi chú này chưa có file ghi âm.', 'error'); return; }
  const blob = await AudioDB.get(n.audio.id).catch(() => null);
  if (!blob) { toast(isDesktop() ? 'Không tìm thấy file ghi âm trên máy này.' : 'Không tìm thấy file ghi âm trong trình duyệt này.', 'error'); return; }
  downloadBlob(audioFileName(n), blob); toast('Đang tải file ghi âm.');
}

/* ---------- Tự xoá file ghi âm quá hạn ---------- */
export function purgeOldAudio() {
  const d = recCfg().keepDays; if (!d) return;
  const cut = Date.now() - d * 864e5; let k = 0;
  state.notes.forEach((n: any) => { if (n.audio && n.audio.createdAt && n.audio.createdAt < cut) { dropAudio(n); k++; } });
  if (k) { save(); toast(`Đã tự xoá ${k} file ghi âm cũ hơn ${d} ngày. Lời thoại vẫn giữ nguyên.`, 'info', 5000); }
}
