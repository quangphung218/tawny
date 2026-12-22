import { isDesktop } from '../config/platform';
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
import { audioExt, detachAudio } from './files';
import { clearPending, PENDING_KEY, pendingPart } from './capture';
import { t } from '../i18n';

/* ---------- Khôi phục bản ghi dang dở ---------- */
/** Ghép các mẩu theo thứ tự từ mẩu 0 (có header webm), dừng ở mẩu đầu tiên bị thiếu. */
async function pendingBlob(meta) {
  const parts: Blob[] = [];
  for (let i = 0; i < meta.parts; i++) {
    const b = await AudioDB.get(pendingPart(i)).catch(() => null);
    if (!b) break;
    parts.push(b);
  }
  return parts.length ? new Blob(parts, { type: meta.mime }) : null;
}
/** Còn bản ghi dang dở thì mở hộp khôi phục và trả true; không còn (hoặc các mẩu đã mất) thì dọn và trả false. */
export async function checkRecovery() {
  let meta = null; try { meta = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { meta = null; }
  if (!meta) { localStorage.removeItem(PENDING_KEY); return false; }
  const blob = await (typeof meta.parts === 'number' ? pendingBlob(meta) : AudioDB.get('pending').catch(() => null));
  if (!blob || !blob.size) { clearPending(); return false; }
  recovery.blob = blob; recovery.meta = meta;
  openModal({ title: t('recording.recover.title'), body: `<div class="od-row-top" style="--od-gap:16px">${mascot('done', 'mascot-sm')}<div class="od-stack" style="--od-gap:8px"><p>${t('recording.recover.body', { title: esc(meta.title) })}</p><p class="small muted od-nowrap">${fmtTimer(meta.seconds)} · ${fmtBytes(blob.size)}</p></div></div>`,
    foot: `<button class="btn btn-ghost" data-action="recover-drop">${t('recording.recover.drop')}</button><button class="btn btn-primary" data-action="recover-save">${icon('check', 'icon icon-sm')}${t('recording.recover.save')}</button>` });
  return true;
}
export const recovery: Record<string, any> = { blob: null, meta: null };
export function recoverFailText() { return isDesktop() ? t('recording.recover.failDesktop') : t('recording.recover.failWeb'); }
export async function recoverSave() {
  const { blob, meta } = recovery; if (!blob) return;
  let n = noteById(meta.noteId); if (!n) { n = blankNote(meta.title); state.notes.unshift(n); }
  const id = uid('a');
  try { await AudioDB.put(id, blob); } catch (e) { downloadBlob(`${slug(meta.title)}.${audioExt(meta.mime)}`, blob); toast(recoverFailText(), 'error', 5000); clearPending(); closeModal(); return; }
  const dropOld = detachAudio(n);
  n.audio = { id, mime: blob.type || meta.mime, size: blob.size, duration: meta.seconds, createdAt: Date.now(), recovered: true };
  if (!n.recLang) stampLang(n);
  recovery.blob = null; save(); dropOld();
  // Lưu hỏng thì giữ bản ghi dở: lần mở app sau hỏi khôi phục lại. Không dùng whenSaved: chờ lâu thì có thể xoá bản ghi dở của lần ghi mới
  void saved().then(ok => { if (ok && !rec.active) clearPending(); });
  closeModal(true); go('note/' + n.id); toast(t('recording.recover.done'), 'success');
}
