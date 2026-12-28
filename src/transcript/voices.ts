import { rec } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { moveTasks, onlyHolder } from '../data/people';
import { noteById, whoName } from '../data/query';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { voicesChanged } from '../desktop/voice-profiles';
import { t } from '../i18n';
import { bridge, type VoiceChange } from '../platform/bridge';
import { proc } from '../processing';
import { render } from '../router';
import { esc } from '../core/dom';
import { diarizeRunning } from './diarize';
import { defaultOther, isGuess, markNamed, profileName, splitOf } from './voice-names';
import { systemTrack, whisperRunning } from './whisper';

/* ---------- Nhận giọng người đã đặt tên (#154, chỉ bản desktop, mặc định tắt) ----------
   Tiến trình chính giữ giọng (electron/voices.ts); ở đây chỉ có tên. Tên app điền nằm ở note.speakers như mọi tên khác, và ở note.guessed
   cho tới khi người dùng xác nhận (voice-names.ts). Chỉ tên người dùng đã đặt hay xác nhận mới được gửi đi thành mẫu giọng, và chỉ khi ghi chú đã
   tách người nói xong: trước đó spk2 là cả kênh máy, có thể gồm nhiều người. */

const api = () => bridge()?.voices;
/** Lời thoại của whisper đã tách người nói xong, và vẫn là của file ghi âm đang gắn (file có thể đã xoá) */
const isSplit = (n: Note) => !!n.diarized && n.tsource === 'whisper-local' && (!n.audio || n.audio.id === n.diarized);

/** Báo tiến trình chính các thay đổi vừa xảy ra. Người có tên mà chưa có giọng thì nghe lại file sau. */
function send(n: Note, changes: VoiceChange[]) {
  const v = api(); if (!v || !changes.length || !isSplit(n)) return;
  void v.set(n.id, changes, splitOf(n)).then(r => { voicesChanged(); if (r.need.length) listenSoon(n.id, r.need); }, () => {});
}
/** Người dùng vừa đặt, đổi, xoá tên hay xác nhận gợi ý của các người nói này */
export function namesChanged(n: Note, ids: string[]) { send(n, ids.filter(id => id !== 'me').map(id => ({ id, name: profileName(n, id) }))); }
/** Các dòng của `from` vừa chuyển sang `to`. Chuyển hết là gộp người: mẫu giọng đi theo. Chuyển một phần thì giọng đã nhớ của `from` có
    thể lẫn người khác: tính lại theo các dòng còn lại. Đây không phải đặt tên: người chưa có mẫu thì vẫn không có. Không còn file để tính lại thì giữ giọng đã có tên. Trả hàm gọi sau khi Hoàn tác. */
export function linesMoved(n: Note, from: string, to: string): () => void {
  const has = (id: string) => n.transcript.some(l => l[0] === id);
  const redo = (id: string): VoiceChange[] => (id === 'me' || (!n.audio && profileName(n, id)) ? [] : [{ id, redo: true, ...(has(id) && !profileName(n, id) ? { keep: true } : {}), name: has(id) ? profileName(n, id) : null }]);
  if (from !== 'me' && !has(from)) {
    send(n, [{ id: from, to, name: profileName(n, to) }]);
    return () => send(n, [{ id: from, to, back: true, name: profileName(n, from) }]);
  }
  const part = () => send(n, [...redo(from), ...(to.startsWith('u-') ? redo(to) : [])]);
  part(); return part;
}

/** "Đúng": gợi ý thành tên người dùng đã đặt */
export function confirmGuess(noteId: string, id: string) {
  const n = noteById(noteId); if (!n || !isGuess(n, id)) return;
  markNamed(n, id); save(); render(); namesChanged(n, [id]);
  toast(t('transcript.voice.confirmed', { name: esc(whoName(n, id)) }), 'success', 2500);
}
/** "Không phải": về tên mặc định; việc đã ghi theo tên đó về theo người nói */
export function rejectGuess(noteId: string, id: string) {
  const n = noteById(noteId); if (!n || !isGuess(n, id)) return;
  const from = { id, name: String(whoName(n, id)) }; const alone = onlyHolder(n, id);
  n.speakers![id] = defaultOther(n, id); delete n.guessed![id]; delete n.chunkCache;
  if (alone) moveTasks(n, [{ from, to: { id, name: String(whoName(n, id)) } }]);
  save(); render();
  toast(t('transcript.voice.rejected'), 'info', 2500);
}

/* Nghe lại file ghi âm: giải mã cả file, nên gom các lần sửa liền nhau, và chờ khi đang ghi hay đang chép */
export const LISTEN_MS = 8000;
const wanted = new Map<string, Set<string>>(); let timer: ReturnType<typeof setTimeout> | undefined; let listening = false;
function listenSoon(noteId: string, ids: string[]) {
  wanted.set(noteId, new Set([...(wanted.get(noteId) || []), ...ids]));
  clearTimeout(timer); timer = setTimeout(() => void listenNext(), LISTEN_MS);
}
async function listenNext(): Promise<void> {
  const [next] = wanted; if (!next || listening) return;
  const [noteId, ids] = next;
  if (rec.active || proc.noteId || whisperRunning(noteId) || diarizeRunning(noteId)) { timer = setTimeout(() => void listenNext(), LISTEN_MS); return; }
  wanted.delete(noteId); listening = true;
  try { await listen(noteId, [...ids]); } catch { /* không nghe lại được thì không có mẫu giọng, tên vẫn giữ */ } finally { listening = false; }
  if (wanted.size) timer = setTimeout(() => void listenNext(), LISTEN_MS);
}
async function listen(noteId: string, ids: string[]) {
  const v = api(); const n = noteById(noteId); const audio = n?.audio; const split = n ? splitOf(n) : '';
  if (!v || !n || !audio || !isSplit(n) || audio.channels !== 'mic+system') return;
  const seen = JSON.stringify(n.transcript.map(l => l[0])); const people: Record<string, [number, number][]> = {};
  for (const id of ids) if (profileName(n, id)) people[id] = n.transcript.flatMap((l, i): [number, number][] => { const from = l[2] || 0; const to = Math.min(l[3] ?? Infinity, n.transcript[i + 1]?.[2] ?? audio.duration); return l[0] === id && to > from ? [[from, to]] : []; });
  if (!Object.keys(people).length) return;
  const blob = await AudioDB.get(audio.id); if (!blob) return;
  const { wav, seconds } = await systemTrack(blob);
  // Giờ của các dòng chỉ đúng trong lượt tách lúc bắt đầu nghe
  const same = () => { const x = noteById(noteId); return x && x.audio?.id === audio.id && isSplit(x) && splitOf(x) === split ? x : null; };
  if (!same() || !await v.listen(noteId, wav, seconds, people, split)) return;
  const cur = same(); if (!cur) return;
  // Dòng đã đổi người trong lúc nghe: giọng vừa tính có thể lẫn, làm lại
  const changes = Object.keys(people).map(id => ({ id, name: profileName(cur, id) }));
  if (JSON.stringify(cur.transcript.map(l => l[0])) !== seen) { send(cur, changes.map(c => ({ ...c, redo: true }))); return; }
  await v.set(noteId, changes.map(c => ({ ...c, heard: true })), split); voicesChanged();
}
