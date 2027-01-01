import { peekAI } from '../config/ai';
import { bundledWhisper } from '../config/platform';
import { onModels, pct, rowTotal, recommendedModel, whisperModelMissingNow } from '../desktop/model-status';
import { modelErrText, modelPart } from '../desktop/model-text';
import { announce } from '../core/announce';
import { toast } from '../core/toast';
import { icon } from '../core/dom';
import { rec, state } from '../core/state';
import { folders } from '../data/folders';
import { t } from '../i18n';
import { isSampleNote, makeNotes, SAMPLE_FOLDERS } from '../data/sample';
import { save, whenSaved } from '../data/save';
import { recSaving } from '../data/unsaved';
import type { Folder, Note } from '../data/types';
import { proc } from '../processing';
import { dropGoneAudio } from '../recording/files';
import { gcMedia } from '../media/store';

/* =====================================================================
   TRẢI NGHIỆM LẦN ĐẦU: dải dữ liệu mẫu và dải model chép lời ở Trang chủ (#190 bỏ thẻ Bắt đầu 3 bước)
   Dải mẫu chỉ hiện khi có settings.firstRun, tức người dùng đã đi qua ob-finish. Dữ liệu cũ
   và fixture parity (đặt onboarded thẳng vào localStorage) không có nhóm này nên không thấy gì.
   ===================================================================== */
export type FirstRunStep = 'record' | 'summary' | 'tasks';
const STEPS: FirstRunStep[] = ['record', 'summary', 'tasks'];

export { isSampleNote };
export function sampleNotes() { return state.notes.filter(n => isSampleNote(n.id)); }

// Ghi chú đang ghi hoặc đang xử lý nền: xoá giữa chừng thì lần ghi/xử lý ghi vào ghi chú không còn
const busy = (id: string) => (rec.active && rec.noteId === id) || recSaving(id) || proc.noteId === id;
/** Ghi chú mẫu xoá được ngay lúc này (bỏ ghi chú mẫu đang ghi hoặc đang xử lý). */
export function clearableSample() { return sampleNotes().filter(n => !busy(n.id)); }
/** Xoá các ghi chú mẫu xoá được. Trả về bản sao (giữ audio) kèm vị trí cũ để hoàn tác bằng restoreSample().
    File ghi âm chưa bị xoá: gọi dropSampleAudio() khi hết thời gian hoàn tác. */
export function clearSample(): { index: number; note: Note }[] {
  const removed = state.notes.map((note, index) => ({ index, note })).filter(x => isSampleNote(x.note.id) && !busy(x.note.id));
  // Sao chép trước khi bỏ khỏi state: sao chép lỗi thì state chưa đổi
  const copies = removed.map(x => ({ index: x.index, note: JSON.parse(JSON.stringify(x.note)) as Note }));
  const gone = new Set(removed.map(x => x.note.id));
  state.notes = state.notes.filter(n => !gone.has(n.id));
  return copies;
}
/** Hết thời gian hoàn tác: xoá file ghi âm của những ghi chú mẫu chưa được đưa về. */
export function dropSampleAudio(removed: { index: number; note: Note }[]) {
  whenSaved(() => { removed.forEach(x => dropGoneAudio(x.note)); void gcMedia(); }); // ảnh người dùng đã thêm vào ghi chú mẫu (#58)
}
/** Đưa ghi chú mẫu về đúng chỗ cũ (theo thứ tự tăng dần của vị trí, nên chèn lần lượt là khớp). */
export function restoreSample(removed: { index: number; note: Note }[]) {
  const ids = new Set(state.notes.map(n => n.id));
  for (const { index, note } of [...removed].sort((a, b) => a.index - b.index)) if (!ids.has(note.id)) state.notes.splice(Math.min(index, state.notes.length), 0, note);
}
/* Thư mục của dữ liệu mẫu đi cùng ghi chú mẫu: xoá mẫu xong, thư mục mẫu không còn ghi chú nào (kể cả ghi chú tự tạo) cũng bỏ,
   để người dùng thấy mục Thư mục trống và tự tạo. Thư mục người dùng tự tạo không bao giờ bị đụng tới. */
/** Thư mục mẫu sẽ bị bỏ nếu các ghi chú `going` rời đi (dùng cho câu hỏi xác nhận trước khi xoá). */
export function staleSampleFolders(going: Set<string> = new Set()): { index: number; folder: Folder }[] {
  const sample = new Set(SAMPLE_FOLDERS.map(f => f.id));
  const used = new Set(state.notes.filter(n => !going.has(n.id)).map(n => n.folder));
  return folders().map((folder, index) => ({ index, folder })).filter(x => sample.has(x.folder.id) && !used.has(x.folder.id));
}
/** Bỏ thư mục mẫu không còn ghi chú nào. Trả về bản kèm vị trí cũ để hoàn tác bằng restoreFolders(). */
export function clearSampleFolders(): { index: number; folder: Folder }[] {
  const removed = staleSampleFolders();
  const gone = new Set(removed.map(x => x.folder.id));
  state.folders = folders().filter(f => !gone.has(f.id));
  return removed;
}
export function restoreFolders(removed: { index: number; folder: Folder }[]) {
  const list = folders(); const ids = new Set(list.map(f => f.id));
  for (const { index, folder } of [...removed].sort((a, b) => a.index - b.index)) if (!ids.has(folder.id)) list.splice(Math.min(index, list.length), 0, folder);
}

/* Bước "đã làm lần đầu" (#190): thẻ Bắt đầu 3 bước đã bỏ, nhưng settings.firstRun.done vẫn ghi lần đầu ghi âm, tóm tắt, mở Việc
   cần làm trên ghi chú tự tạo, để lần tóm tắt đầu tiên có một thông báo chúc mừng. Chỉ ghi ở đúng chỗ thao tác xong, không suy từ
   dữ liệu lúc vẽ. Dữ liệu cũ còn dismissed, celebrated của thẻ cũ: không còn đọc, để nguyên. */
export function firstRunDone(): Record<FirstRunStep, boolean> {
  const done = state.settings.firstRun?.done || {};
  return { record: !!done.record, summary: !!done.summary, tasks: !!done.tasks };
}
/** Ghi một bước là đã làm. Trả true nếu bước vừa đổi sang đã làm (lần đầu). */
export function markFirstRun(step: FirstRunStep) {
  const fr = state.settings.firstRun;
  if (!fr || !STEPS.includes(step)) return false;
  if (!fr.done || typeof fr.done !== 'object') fr.done = {};
  if (fr.done[step]) return false;
  fr.done[step] = true;
  return true;
}
/** Ghi bước đã làm (bỏ qua ghi chú mẫu) và lưu. Lần tóm tắt đầu tiên: thông báo chúc mừng (toast đọc qua role="status"). */
export function firstRunStep(step: FirstRunStep, noteId?: string) {
  if (noteId && isSampleNote(noteId)) return false;
  if (!markFirstRun(step)) return false;
  save();
  if (step === 'summary') toast(t('firstRun.firstSummary'), 'success', 6000);
  return true;
}
/* Hai hàm dưới giữ chỗ gọi cũ (ghi âm, nhập file, tóm tắt, thanh xử lý): không còn câu tiến độ nào chờ ghép, nên chỉ đọc câu của thao tác. */
export function withFirstRun(msg: string) { return msg; }
export function announceFirstRun(msg = '') { if (msg) announce(msg); }

/* Model chép lời (#56): bản cài không có model whisper. Bản desktop dùng whisper.cpp đóng gói mà chưa có model thì Trang chủ có
   một dải mời tải model nên dùng, kèm tiến độ (trước #190 dải này nằm trong thẻ Bắt đầu). Màn chào có thẻ Lời thoại riêng
   (onboarding.ts). Khung #start-model luôn được vẽ (ẩn khi không cần) để sự kiện tiến độ vá đúng phần tử này (patchModelItem),
   không render lại màn chính. */
const wantsModel = () => !!bundledWhisper() && peekAI().stt.provider === 'local-stt';
export function modelItemInner() {
  if (!wantsModel() || !whisperModelMissingNow()) return '';
  const r = recommendedModel(); if (!r) return '';
  const going = r.state === 'downloading';
  const text = going ? t('onboarding.stt.getting', { part: modelPart(state.settings.language), pct: pct(r.have, rowTotal(r)) })
    : r.error ? modelErrText(r.error) : t('firstRun.model.text', { size: r.sizeMB });
  const btn = going ? '' : `<button type="button" class="link-btn" data-action="wm-get">${r.error ? t('common.retry') : r.state === 'partial' ? t('firstRun.model.resume') : t('firstRun.model.get')}</button>`;
  return `${icon('mic', 'icon icon-sm')}<span class="od-fill" role="status">${text}</span>${btn}`;
}
/** Dải model chép lời ở Trang chủ (ẩn khi không cần). */
export function modelStrip() {
  if (!wantsModel()) return '';
  const inner = modelItemInner();
  return `<div class="home-strip" id="start-model" role="group" aria-label="${t('firstRun.model.label')}"${inner ? '' : ' hidden'}>${inner}</div>`;
}
/** Vá dải model khi trạng thái model đổi. Nút đang có focus thì giữ (chỉ đổi chữ trạng thái). */
export function patchModelItem() {
  const el = typeof document === 'undefined' ? null : document.getElementById('start-model'); if (!el) return;
  const inner = modelItemInner();
  el.hidden = !inner;
  const status = el.querySelector('[role="status"]'); const btn = el.querySelector('button');
  const next = document.createElement('div'); next.innerHTML = inner;
  const nStatus = next.querySelector('[role="status"]'); const nBtn = next.querySelector('button');
  // Cùng nút (hay cùng không có nút): chỉ thay chữ, giữ focus
  if (status && nStatus && !!btn === !!nBtn && (!btn || btn.textContent === nBtn!.textContent)) { if (status.textContent !== nStatus.textContent) status.textContent = nStatus.textContent; return; }
  el.innerHTML = inner;
}
onModels(patchModelItem);

/** Dải dữ liệu mẫu một dòng (#188): câu ngắn và nút Xoá dữ liệu mẫu dạng link. */
export function sampleBanner() {
  const n = sampleNotes().length;
  return `<div class="home-strip sample-bar" role="region" aria-label="${t('firstRun.sample.label')}">${icon('info', 'icon icon-sm')}<p class="od-fill">${t('firstRun.sample.text', { count: n })}</p><button type="button" class="link-btn" data-action="sample-clear">${t('firstRun.sample.clear')}</button></div>`;
}
