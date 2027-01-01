import { allNotes, anyNote } from '../data/trash';
import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { esc, icon } from '../core/dom';
import { fmtBytes, fmtTimer } from '../core/format';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { downloadBlob, slug } from '../core/files';
import { blankNote, noteById, uid } from '../data/query';
import { stampLang } from '../data/meeting-lang';
import { save, saved } from '../data/save';
import { closeModal, openModal } from '../overlays/modal';
import { go } from '../router';
import { mascot } from '../shell/widgets';
import { audioExt } from './files';
import { replaceContent } from '../transcript/voice-names';
import { PENDING_KEY, pendingMeta, pendingPart, slotPrefix, type PendingMeta } from './capture';
import { busySlots } from '../data/unsaved';
import { drainQueue, queueEntry } from '../transcript/queue';
import { usesWhisper } from '../transcript/whisper';
import { t } from '../i18n';

/* ---------- Khôi phục bản ghi dang dở ---------- */
/** Độ dài một mẩu của guardsOn, để ước lượng thời lượng khi mẩu không có thông tin đi kèm (bản 0.3.4) */
const PART_SEC = 5;
interface Pending { blobs: Blob[]; keys: string[]; gap: boolean; meta: { noteId: string; title: string; mime: string; seconds: number; channels: string; micOnly: boolean; at: number } }

/** Bản ghi 2 kênh của 0.3.4 không lưu channels: đọc số kênh trong OpusHead (byte thứ 9) ở đầu mẩu 0. Micro stereo khi tắt khử tiếng
    vọng cũng ra 2 kênh, nên chỉ nhận khi nguồn thu là micro và âm thanh của máy */
async function headerChannels(head: Blob): Promise<string> {
  // lastOk là nguồn của lần ghi trước: bản nâng cấp đổi source sang mic-tab trước khi hộp khôi phục mở (migrate.ts v13)
  if ((recCfg().lastOk?.source || recCfg().source) !== 'mic-tab') return '';
  const b = new Uint8Array(await head.slice(0, 4096).arrayBuffer().catch(() => new ArrayBuffer(0)));
  const at = new TextDecoder('latin1').decode(b).indexOf('OpusHead');
  return at >= 0 && b[at + 9] === 2 ? 'mic+system' : '';
}
/** Đọc bản ghi dở từ các khoá pending-* trong IndexedDB: các mẩu liền nhau từ mẩu 0 (có header webm), dừng ở mẩu đầu tiên bị thiếu.
    Không có mẩu 0 thì null; đọc lỗi thì ném lỗi (khác với không có). localStorage chỉ bổ sung tên, ghi chú, thời lượng cho dữ liệu của bản 0.3.4 (#303). */
async function readPending(slot = 0): Promise<Pending | null> {
  const all = new Set<string>(await AudioDB.keys(slot ? slotPrefix(slot) : 'pending'));
  const get = (k: string) => (all.has(k) ? AudioDB.get(k) : null);
  const info: PendingMeta | null = await get(pendingMeta(slot));
  const blobs: Blob[] = []; const keys: string[] = [];
  // Có pending-meta thì mẩu sau secs.length là phần còn sót của bản ghi khác
  for (let i = 0; !info || i < info.secs.length; i++) { const k = pendingPart(i, slot); const b = await get(k); if (!b) break; blobs.push(b); keys.push(k); }
  if (info && blobs.length) return { blobs, keys, gap: blobs.length < info.secs.length, meta: { ...info, seconds: info.secs[blobs.length - 1] } };

  // Bản 0.3.4 trở về trước chỉ có chỗ 0
  if (slot) return null;
  let old: any = null; try { old = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { /* hỏng: coi như không có */ }
  // Ghi chú đã có file ghi âm: thông tin trong localStorage là của lần ghi trước, không phải của các mẩu này
  if (anyNote(old?.noteId)?.audio) old = null;
  let seconds = old?.seconds || 0; let last = blobs.length;
  if (blobs.length) {
    // localStorage của 0.3.4 xuống đĩa trễ: thường ít mẩu hơn số mẩu có thật
    const known = old?.parts || 0;
    seconds = blobs.length < known ? Math.round(seconds * blobs.length / known) : seconds + (blobs.length - known) * PART_SEC;
    last = Math.max(known, ...[...all].map(k => Number(/^pending-(\d+)$/.exec(k)?.[1] ?? -1) + 1));
  } else { const b = await get('pending'); if (!b) return null; blobs.push(b); keys.push('pending'); }
  return { blobs, keys, gap: blobs.length < last, meta: { noteId: old?.noteId || '', title: old?.title || t('recording.recover.untitled'), mime: old?.mime || blobs[0].type || 'audio/webm', seconds, channels: await headerChannels(blobs[0]), micOnly: false, at: 0 } };
}
/** Các mẩu này đã nằm trong file ghi âm của một ghi chú: file cuối và file khôi phục đều bắt đầu bằng đúng các byte của chúng.
    App tắt sau khi lưu ghi chú và trước khi xoá mẩu thì còn sót lại như vậy. */
async function savedAlready(blobs: Blob[]) {
  const size = blobs.reduce((k, b) => k + b.size, 0); const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
  for (const n of allNotes()) {
    if (!n.audio || n.audio.size < size) continue;
    const file: Blob | null = await AudioDB.get(n.audio.id).catch(() => null); if (!file) continue;
    let at = 0; let same = true;
    for (const b of blobs) {
      const [x, y] = await Promise.all([bytes(b), bytes(file.slice(at, at + b.size))]); at += b.size;
      same = x.length === y.length && x.every((v, i) => v === y[i]); if (!same) break;
    }
    // Ghi chú chưa xuống đĩa (bộ nhớ đầy lúc dừng ghi) thì các mẩu vẫn là bản cần giữ
    if (same) return saved();
  }
  return false;
}
/** Chỉ xoá các mẩu đã ghép: mẩu sau chỗ thiếu ở lại trong IndexedDB */
function dropPending(keys: string[], slot = 0) { if (!slot) localStorage.removeItem(PENDING_KEY); return Promise.all([...keys, pendingMeta(slot)].map(k => AudioDB.del(k).catch(() => {}))); }
/** Các chỗ có mẩu (slotPrefix), trừ chỗ của file còn giữ trong bộ nhớ: app đang tự lưu lại file đó */
async function slots() {
  const held = busySlots();
  const found = (await AudioDB.keys('pending')).flatMap(k => { const m = /^pending(\d*)(-|$)/.exec(k); return m ? [Number(m[1])] : []; });
  return [...new Set([0, ...found])].filter(s => !held.includes(s)).sort((a, b) => a - b);
}

/** Còn bản ghi dang dở thì mở hộp khôi phục và trả true; không còn (hoặc đã nằm trong một ghi chú) thì trả false.
    starting: sắp ghi mới. Kho đọc lỗi thì không biết còn bản ghi dở hay không: báo và trả true, vì ghi mới sẽ đè các mẩu. */
export async function checkRecovery(starting = false) {
  let p: Pending | null = null; let slot = 0;
  try {
    for (slot of await slots()) {
      p = await readPending(slot); if (!p) continue;
      if (!(await savedAlready(p.blobs).catch(() => false))) break;
      void dropPending(p.keys, slot); p = null;
    }
    recovery.dropped = false;
  } catch (e) {
    // Trình duyệt không có IndexedDB thì không có mẩu nào để đè. Người dùng đã chọn Bỏ bản ghi (dropped) thì cho ghi mới.
    if (!starting || !window.indexedDB || recovery.dropped) return false;
    openModal({ title: t('recording.recover.readTitle'), body: `<p>${t('recording.recover.readBody')}</p>`,
      foot: `<button class="btn btn-ghost" data-action="recover-drop">${t('recording.recover.drop')}</button><button class="btn btn-primary" data-action="close-modal">${t('recording.gotIt')}</button>` });
    return true;
  }
  if (!p) { localStorage.removeItem(PENDING_KEY); return false; }
  const { meta } = p; const blob = new Blob(p.blobs, { type: meta.mime });
  Object.assign(recovery, { blob, meta, keys: p.keys, slot });
  openModal({ title: t('recording.recover.title'), body: `<div class="od-row-top" style="--od-gap:16px">${mascot('done', 'mascot-sm')}<div class="od-stack" style="--od-gap:8px"><p>${t('recording.recover.body', { title: esc(meta.title) })}</p>${p.gap ? `<p>${t('recording.recover.gap')}</p>` : ''}<p class="small muted od-nowrap">${fmtTimer(meta.seconds)} · ${fmtBytes(blob.size)}</p></div></div>`,
    foot: `<button class="btn btn-ghost" data-action="recover-drop">${t('recording.recover.drop')}</button><button class="btn btn-primary" data-action="recover-save">${icon('check', 'icon icon-sm')}${t('recording.recover.save')}</button>` });
  return true;
}
export const recovery: Record<string, any> = { blob: null, meta: null, keys: [], slot: 0, dropped: false };
/** Vừa xử lý xong một bản ghi dở: còn bản khác (#405) thì hỏi tiếp. Đang ghi thì mẩu trên đĩa là của bản đang ghi */
export function nextRecovery() { if (!rec.active && !rec.starting) void checkRecovery(); }
export function recoverFailText() { return isDesktop() ? t('recording.recover.failDesktop') : t('recording.recover.failWeb'); }
export async function recoverSave() {
  const { blob, meta, keys, slot } = recovery; if (!blob) return;
  recovery.blob = null; // bấm hai lần không lưu hai bản
  const id = uid('a');
  // Lưu hỏng: giữ các mẩu, lần mở app sau hỏi lại
  try { await AudioDB.putDurable(id, blob); } catch (e) { downloadBlob(`${slug(meta.title)}.${audioExt(meta.mime)}`, blob); toast(recoverFailText(), 'error', 5000); closeModal(); return; }
  // Ghi chú đã nhận file khác sau khi app tắt: bản khôi phục sang ghi chú riêng. File có từ trước là file người dùng đã đồng ý ghi đè
  let n = noteById(meta.noteId); if (!n || (n.audio && n.audio.createdAt > meta.at)) { n = blankNote(meta.title); state.notes.unshift(n); }
  const dropOld = replaceContent(n, { audio: { id, mime: blob.type || meta.mime, size: blob.size, duration: meta.seconds, createdAt: Date.now(), recovered: true, ...(meta.channels ? { channels: meta.channels } : {}), ...(meta.micOnly ? { micOnly: true } : {}) } });
  n.duration = Math.max(1, Math.round(meta.seconds / 60));
  if (!n.recLang) stampLang(n);
  // Bản ghi này chưa chép xong: vào hàng chờ, cùng lần lưu với n.audio (#358)
  delete n.whisperQueue;
  if (!n.transcript.length && usesWhisper()) n.tsource = 'whisper-pending';
  if (n.tsource === 'whisper-pending') n.whisperQueue = queueEntry();
  save(); dropOld();
  // Lưu hỏng thì giữ bản ghi dở: lần mở app sau hỏi khôi phục lại. Không dùng whenSaved: chờ lâu thì có thể xoá bản ghi dở của lần ghi mới
  void saved().then(ok => { if (ok && !rec.active) void dropPending(keys, slot).then(nextRecovery); });
  closeModal(true); go('note/' + n.id); toast(t('recording.recover.done'), 'success');
  void drainQueue();
}
