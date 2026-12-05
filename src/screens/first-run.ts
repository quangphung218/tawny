import { aiCfg } from '../config/ai';
import { bundledWhisper } from '../config/platform';
import { onModels, pct, recommendedModel, whisperModelMissingNow } from '../desktop/model-status';
import { announce } from '../core/announce';
import { esc, icon } from '../core/dom';
import { rec, state } from '../core/state';
import { folders } from '../data/folders';
import { t } from '../i18n';
import { isSampleNote, makeNotes, SAMPLE_FOLDERS } from '../data/sample';
import { save } from '../data/save';
import type { Folder, Note } from '../data/types';
import { proc } from '../processing';
import { dropAudio } from '../recording/files';
import { gcMedia } from '../media/store';
import { mascot } from '../shell/widgets';

/* =====================================================================
   TRẢI NGHIỆM LẦN ĐẦU: thẻ Bắt đầu và dải dữ liệu mẫu (design/first-run.md)
   Chỉ hiện khi có settings.firstRun, tức người dùng vừa đi qua ob-finish. Dữ liệu cũ
   và fixture parity (đặt onboarded thẳng vào localStorage) không có nhóm này nên không thấy gì.
   ===================================================================== */
export type FirstRunStep = 'record' | 'summary' | 'tasks';
const STEPS: FirstRunStep[] = ['record', 'summary', 'tasks'];
const stepName = (s: FirstRunStep) => t(`firstRun.step.${s}` as const);

export { isSampleNote };
export function sampleNotes() { return state.notes.filter(n => isSampleNote(n.id)); }

// Ghi chú đang ghi hoặc đang xử lý nền: xoá giữa chừng thì lần ghi/xử lý ghi vào ghi chú không còn
const busy = (id: string) => (rec.active && rec.noteId === id) || proc.noteId === id;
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
  const ids = new Set(state.notes.map(n => n.id));
  removed.forEach(x => { if (!ids.has(x.note.id)) dropAudio(x.note); });
  void gcMedia(); // ảnh người dùng đã thêm vào ghi chú mẫu (#58)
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

/* Bước chỉ xong qua markFirstRun ở đúng chỗ thao tác xong (design/first-run.md mục 4), không suy từ dữ liệu
   lúc vẽ: suy ngầm sẽ chốt bước mà không đọc câu tiến độ, và đánh dấu bước 1 ngay khi đang ghi. */
export function firstRunDone(): Record<FirstRunStep, boolean> {
  const done = state.settings.firstRun?.done || {};
  return { record: !!done.record, summary: !!done.summary, tasks: !!done.tasks };
}
/** Đánh dấu một bước xong. Trả về câu cho #sr-live nếu bước vừa đổi sang xong, ngược lại chuỗi rỗng. */
export function markFirstRun(step: FirstRunStep) {
  const fr = state.settings.firstRun;
  if (!fr || fr.dismissed || fr.done[step]) return '';
  fr.done[step] = true;
  const d = firstRunDone();
  if (STEPS.every(s => d[s])) return t('firstRun.allDone');
  return t('firstRun.stepDone', { n: STEPS.indexOf(step) + 1, step: stepName(step) });
}
/* Câu tiến độ chờ ghép vào câu #sr-live kế tiếp của chính thao tác: announce() thay chữ cũ nên đọc riêng hai lần sẽ mất câu đầu. */
let pendingStep = '';
/** Đánh dấu bước xong (bỏ qua khi làm trên ghi chú mẫu), lưu, và giữ câu tiến độ chờ đọc. */
export function firstRunStep(step: FirstRunStep, noteId?: string) {
  if (noteId && isSampleNote(noteId)) return '';
  const msg = markFirstRun(step); if (msg) { save(); pendingStep = msg; }
  return msg;
}
/** Ghép câu tiến độ đang chờ (nếu có) vào sau câu của thao tác. */
export function withFirstRun(msg: string) { const p = pendingStep; pendingStep = ''; return [msg, p].filter(Boolean).join(' '); }
/** Đọc qua #sr-live câu của thao tác kèm câu tiến độ còn chờ; không có gì thì không đọc. */
export function announceFirstRun(msg = '') { const m = withFirstRun(msg); if (m) announce(m); }

// Bản firstRun đã ghi celebrated trong lần mở app này. load() tạo object mới nên từ lần mở sau thẻ không hiện nữa.
const celebratedNow = new WeakSet<object>();
/** Gọi sau khi vẽ thẻ chúc mừng (router afterRender): ghi celebrated để từ lần mở app sau thẻ không hiện. Vẽ thẻ không ghi state. */
export function markCelebrated() {
  const fr = state.settings.firstRun; if (!fr || fr.celebrated) return;
  fr.celebrated = true; celebratedNow.add(fr); save();
}

/** Bước thiết lập đã "Để sau" ở onboarding (#65) mà vẫn còn mở: micro chưa thử và chưa ghi âm lần nào, chưa chọn model tóm tắt.
    Dữ liệu cũ (firstRun không có setup) coi như không bỏ qua bước nào. Chỉ hiện trong thẻ Bắt đầu khi thẻ còn hiện; thẻ đã xong
    hay đã ẩn thì hộp "Chưa có AI" lúc tóm tắt và Kiểm tra trước khi ghi đảm nhận hai việc này. */
export function setupOpen(): ('mic' | 'ai')[] {
  const fr = state.settings.firstRun; const s = fr && fr.setup; if (!s) return [];
  const out: ('mic' | 'ai')[] = [];
  if (s.mic === 'skipped' && !firstRunDone().record) out.push('mic');
  if (s.ai === 'skipped' && !aiCfg().llm.model) out.push('ai');
  return out;
}

/* Model chép lời (#56): bản cài không có model whisper. Bản desktop dùng whisper.cpp đóng gói mà chưa có model thì thẻ Bắt đầu
   mời tải model nên dùng, kèm tiến độ. Khung #start-model luôn được vẽ (ẩn khi không cần) để sự kiện tiến độ vá đúng phần tử
   này (patchModelItem), không render lại màn chính. */
const wantsModel = () => !!bundledWhisper() && aiCfg().stt.provider === 'local-stt';
export function modelItemInner() {
  if (!wantsModel() || !whisperModelMissingNow()) return '';
  const r = recommendedModel(); if (!r) return '';
  const going = r.state === 'downloading';
  const text = going ? t('firstRun.model.getting', { pct: pct(r.have, r.total) })
    : r.error ? t('firstRun.model.failed') : t('firstRun.model.text', { size: r.sizeMB });
  const btn = going ? '' : `<button type="button" class="btn btn-sm btn-primary" data-action="wm-get">${icon('download', 'icon icon-sm')}${r.state === 'partial' || r.error ? t('firstRun.model.resume') : t('firstRun.model.get')}</button>`;
  return `<span class="eyebrow">${t('firstRun.model.label')}</span><ul><li>${icon('mic', 'icon icon-sm')}<span role="status">${text}</span>${btn}</li></ul>`;
}
function modelItem() {
  if (!wantsModel()) return '';
  const inner = modelItemInner();
  return `<div class="start-setup" id="start-model" role="group" aria-label="${t('firstRun.model.label')}"${inner ? '' : ' hidden'}>${inner}</div>`;
}
/** Vá khung model của thẻ Bắt đầu khi trạng thái model đổi. Nút đang có focus thì giữ (chỉ đổi chữ trạng thái). */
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

export function sampleBanner() {
  const n = sampleNotes().length;
  return `<div class="card card-soft card-sky sample-bar" role="region" aria-label="${t('firstRun.sample.label')}">${icon('info')}<p class="od-field"><strong>${t('firstRun.sample.title')}</strong><span>${t('firstRun.sample.text', { count: n })}</span></p><button type="button" class="btn btn-sm" data-action="sample-clear">${icon('trash', 'icon icon-sm')}${t('firstRun.sample.clear')}</button></div>`;
}

export function firstRunCard() {
  const fr = state.settings.firstRun; if (!fr || fr.dismissed) return '';
  const d = firstRunDone(); const count = STEPS.filter(s => d[s]).length;
  if (count === 3 && fr.celebrated && !celebratedNow.has(fr)) return '';
  if (count === 3) return `<section class="card card-mint start-card" aria-labelledby="start-title"><div class="start-done">${mascot('done')}<div class="od-stack" style="--od-gap:4px"><span class="eyebrow">${t('firstRun.progress', { count: 3 })}</span><h2 id="start-title">${t('firstRun.readyTitle')}</h2><p>${t('firstRun.readyText')}</p></div><button type="button" class="btn" data-action="first-run-dismiss">${icon('check')}${t('firstRun.closeGuide')}</button></div></section>`;
  // Bước tiếp theo: bước chưa xong có số nhỏ nhất mà làm được (bước 2 cần bước 1)
  const next = STEPS.find(s => !d[s] && (s !== 'summary' || d.record));
  const step = (s: FirstRunStep, n: number, desc: string, doneDesc: string, action: string, hint = '') => {
    const cls = d[s] ? 'is-done' : s === next ? 'is-next' : s === 'summary' && !d.record ? 'is-later' : '';
    const badge = d[s] ? `<span class="badge badge-done">${icon('check', 'icon icon-sm')}${t('firstRun.badgeDone')}</span>` : s === next ? `<span class="badge badge-next">${t('firstRun.badgeNext')}</span>` : '';
    return `<li class="start-step ${esc(cls)}"><div class="step-top"><span class="step-num" aria-hidden="true">${d[s] ? icon('check', 'icon icon-sm') : n}</span>${badge}</div><h3>${stepName(s)}</h3><p>${d[s] ? doneDesc : desc}</p>${d[s] ? '' : hint + action}</li>`;
  };
  const btn = (s: FirstRunStep) => `btn btn-sm${s === next ? ' btn-primary' : ''}`;
  // Ghi chú tự tạo mới nhất chưa tóm tắt
  const raw = state.notes.filter(n => !isSampleNote(n.id) && !n.enhanced && ((n.transcript && n.transcript.length) || n.audio || (n.raw && n.raw.trim())))
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))[0];
  const recBtn = `<button type="button" class="${esc(btn('record'))}" data-action="new-rec" ${rec.active ? `aria-disabled="true" title="${t('firstRun.recBusy')}"` : ''}>${icon('mic', 'icon icon-sm')}${t('firstRun.tryRecord')}</button>`;
  const sumAct = !d.record ? `<span class="step-hint">${t('firstRun.needStep1')}</span>` : `<a class="${esc(btn('summary'))}" href="#/${esc(raw ? 'note/' + esc(raw.id) + '?sum=1' : 'notes')}">${icon('sparkles', 'icon icon-sm')}${t('firstRun.openToSummarize')}</a>`;
  // Chỉ đọc kết quả đã lưu (aiCfg().pstatus, ghi khi Kết nối hoặc khi tóm tắt), không gọi mạng lúc vẽ
  const llmDown = d.record && !d.summary && aiCfg().pstatus[aiCfg().llm.provider]?.ok === false;
  const sumHint = llmDown ? `<p class="step-hint">${t('firstRun.llmDown')}</p>` : '';
  const taskBtn =`<a class="${esc(btn('tasks'))}" href="#/tasks">${icon('tasks', 'icon icon-sm')}${t('firstRun.openTasks')}</a>`;
  const setup = setupOpen();
  const setupHtml = setup.length ? `<div class="start-setup" role="group" aria-label="${t('firstRun.setup.label')}"><span class="eyebrow">${t('firstRun.setup.label')}</span><ul>${setup.map(s => s === 'mic'
    ? `<li>${icon('mic', 'icon icon-sm')}<span>${t('firstRun.setup.mic')}</span></li>`
    : `<li>${icon('sparkles', 'icon icon-sm')}<span>${t('firstRun.setup.ai')}</span><a class="btn btn-sm" href="#/ai">${t('firstRun.setup.aiAction')}</a></li>`).join('')}</ul></div>` : '';
  return `<section class="card start-card" aria-labelledby="start-title">
    <div class="start-head"><div class="od-stack"><h2 id="start-title">${t('firstRun.title')}</h2><p>${count ? t('firstRun.left', { count: 3 - count }) : t('firstRun.intro')}</p></div><button type="button" class="btn btn-sm btn-ghost" data-action="first-run-dismiss">${icon('x', 'icon icon-sm')}${t('firstRun.hide')}</button></div>
    <div class="start-meter"><strong>${t('firstRun.progress', { count })}</strong><span class="progress" aria-hidden="true"><span style="--p:${(count / 3).toFixed(4)}"></span></span></div>
    ${setupHtml}${modelItem()}
    <ol class="start-steps">${step('record', 1, t('firstRun.record.desc'), t('firstRun.record.done'), recBtn)}${step('summary', 2, t('firstRun.summary.desc'), t('firstRun.summary.done'), sumAct, sumHint)}${step('tasks', 3, t('firstRun.tasks.desc'), t('firstRun.tasks.done'), taskBtn)}</ol>
  </section>`;
}
