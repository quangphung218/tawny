import { aiCfg } from '../config/ai';
import { announce } from '../core/announce';
import { esc, icon } from '../core/dom';
import { rec, state } from '../core/state';
import { folders } from '../data/folders';
import { isSampleNote, makeNotes, SAMPLE_FOLDERS } from '../data/sample';
import { save } from '../data/save';
import type { Folder, Note } from '../data/types';
import { proc } from '../processing';
import { dropAudio } from '../recording/files';
import { mascot } from '../shell/widgets';

/* =====================================================================
   TRẢI NGHIỆM LẦN ĐẦU: thẻ Bắt đầu và dải dữ liệu mẫu (design/first-run.md)
   Chỉ hiện khi có settings.firstRun, tức người dùng vừa đi qua ob-finish. Dữ liệu cũ
   và fixture parity (đặt onboarded thẳng vào localStorage) không có nhóm này nên không thấy gì.
   ===================================================================== */
export type FirstRunStep = 'record' | 'summary' | 'tasks';
const STEPS: FirstRunStep[] = ['record', 'summary', 'tasks'];
const STEP_NAMES: Record<FirstRunStep, string> = { record: 'Ghi âm thử một cuộc họp', summary: 'Tóm tắt ghi chú vừa ghi', tasks: 'Xem việc cần làm' };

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
  if (STEPS.every(s => d[s])) return 'Xong cả 3 bước. Bạn đã sẵn sàng dùng Cú Nốt.';
  return `Xong bước ${STEPS.indexOf(step) + 1} trên 3 của hướng dẫn Bắt đầu: ${STEP_NAMES[step]}.`;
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

export function sampleBanner() {
  const n = sampleNotes().length;
  return `<div class="card card-soft card-sky sample-bar" role="region" aria-label="Dữ liệu mẫu">${icon('info')}<p class="od-field"><strong>Đang xem dữ liệu mẫu</strong><span>${n} ghi chú mẫu giúp bạn xem thử Cú Nốt. Ghi chú bạn tự tạo sẽ không bị xoá.</span></p><button type="button" class="btn btn-sm" data-action="sample-clear">${icon('trash', 'icon icon-sm')}Xoá dữ liệu mẫu</button></div>`;
}

export function firstRunCard() {
  const fr = state.settings.firstRun; if (!fr || fr.dismissed) return '';
  const d = firstRunDone(); const count = STEPS.filter(s => d[s]).length;
  if (count === 3 && fr.celebrated && !celebratedNow.has(fr)) return '';
  if (count === 3) return `<section class="card card-mint start-card" aria-labelledby="start-title"><div class="start-done">${mascot('done')}<div class="od-stack" style="--od-gap:4px"><span class="eyebrow">Đã xong 3/3 bước</span><h2 id="start-title">Bạn đã sẵn sàng!</h2><p>Từ giờ, vào họp chỉ cần bấm Ghi âm ngay. Cú Nốt lo phần ghi chú và việc cần làm.</p></div><button type="button" class="btn" data-action="first-run-dismiss">${icon('check')}Đóng hướng dẫn</button></div></section>`;
  // Bước tiếp theo: bước chưa xong có số nhỏ nhất mà làm được (bước 2 cần bước 1)
  const next = STEPS.find(s => !d[s] && (s !== 'summary' || d.record));
  const step = (s: FirstRunStep, n: number, desc: string, doneDesc: string, action: string, hint = '') => {
    const cls = d[s] ? 'is-done' : s === next ? 'is-next' : s === 'summary' && !d.record ? 'is-later' : '';
    const badge = d[s] ? `<span class="badge badge-done">${icon('check', 'icon icon-sm')}Xong</span>` : s === next ? '<span class="badge badge-next">Tiếp theo</span>' : '';
    return `<li class="start-step ${cls}"><div class="step-top"><span class="step-num" aria-hidden="true">${d[s] ? icon('check', 'icon icon-sm') : n}</span>${badge}</div><h3>${STEP_NAMES[s]}</h3><p>${d[s] ? doneDesc : desc}</p>${d[s] ? '' : hint + action}</li>`;
  };
  const btn = (s: FirstRunStep) => `btn btn-sm${s === next ? ' btn-primary' : ''}`;
  // Ghi chú tự tạo mới nhất chưa tóm tắt
  const raw = state.notes.filter(n => !isSampleNote(n.id) && !n.enhanced && ((n.transcript && n.transcript.length) || n.audio || (n.raw && n.raw.trim())))
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))[0];
  const recBtn = `<button type="button" class="${btn('record')}" data-action="new-rec" ${rec.active ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic', 'icon icon-sm')}Ghi âm thử</button>`;
  const sumAct = !d.record ? '<span class="step-hint">Cần xong bước 1 trước.</span>' : `<a class="${btn('summary')}" href="#/${raw ? 'note/' + esc(raw.id) + '?sum=1' : 'notes'}">${icon('sparkles', 'icon icon-sm')}Mở ghi chú để tóm tắt</a>`;
  // Chỉ đọc kết quả đã lưu (aiCfg().pstatus, ghi khi Kết nối hoặc khi tóm tắt), không gọi mạng lúc vẽ
  const llmDown = d.record && !d.summary && aiCfg().pstatus[aiCfg().llm.provider]?.ok === false;
  const sumHint = llmDown ? '<p class="step-hint">Chưa kết nối được model tóm tắt. <a href="#/ai">Mở Model AI</a>, làm theo hướng dẫn cài Ollama rồi bấm Kết nối.</p>' : '';
  const taskBtn =`<a class="${btn('tasks')}" href="#/tasks">${icon('tasks', 'icon icon-sm')}Mở Việc cần làm</a>`;
  return `<section class="card start-card" aria-labelledby="start-title">
    <div class="start-head"><div class="od-stack"><h2 id="start-title">Bắt đầu với Cú Nốt</h2><p>${count ? `Làm tốt lắm! Còn ${3 - count} bước nữa.` : 'Làm thử một lần để thấy Cú Nốt biến một cuộc họp thành ghi chú và việc cần làm.'}</p></div><button type="button" class="btn btn-sm btn-ghost" data-action="first-run-dismiss">${icon('x', 'icon icon-sm')}Ẩn hướng dẫn</button></div>
    <div class="start-meter"><strong>Đã xong ${count}/3 bước</strong><span class="progress" aria-hidden="true"><span style="--p:${(count / 3).toFixed(4)}"></span></span></div>
    <ol class="start-steps">${step('record', 1, 'Bấm ghi, nói vài câu rồi dừng. Không cần cuộc họp thật.', 'Đã lưu thành một ghi chú mới.', recBtn)}${step('summary', 2, 'Cú Nốt rút ra ý chính, quyết định và việc cần làm.', 'Đã có bản tóm tắt và việc cần làm.', sumAct, sumHint)}${step('tasks', 3, 'Việc từ mọi cuộc họp gom về một chỗ, tick khi xong.', 'Đã mở Việc cần làm.', taskBtn)}</ol>
  </section>`;
}
