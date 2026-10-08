import { esc, icon } from '../core/dom';
import { rec, state } from '../core/state';
import { makeNotes } from '../data/sample';
import type { Note } from '../data/types';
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

// Id của ghi chú mẫu không đổi theo ngày, nên lấy một lần từ makeNotes()
let sampleIds: Set<string> | null = null;
export function isSampleNote(id: string) { if (!sampleIds) sampleIds = new Set(makeNotes().map(n => n.id)); return sampleIds.has(id); }
export function sampleNotes() { return state.notes.filter(n => isSampleNote(n.id)); }

/** Xoá mọi ghi chú mẫu. Trả về bản sao kèm vị trí cũ để hoàn tác bằng restoreSample(). */
export function clearSample(): { index: number; note: Note }[] {
  const removed = state.notes.map((note, index) => ({ index, note })).filter(x => isSampleNote(x.note.id));
  // File ghi âm bị xoá khỏi trình duyệt luôn nên bản sao không giữ audio, tránh trỏ vào file không còn
  removed.forEach(x => dropAudio(x.note));
  state.notes = state.notes.filter(n => !isSampleNote(n.id));
  state.settings.sampleCleared = true;
  return removed.map(x => ({ index: x.index, note: JSON.parse(JSON.stringify(x.note)) }));
}
/** Đưa ghi chú mẫu về đúng chỗ cũ (theo thứ tự tăng dần của vị trí, nên chèn lần lượt là khớp). */
export function restoreSample(removed: { index: number; note: Note }[]) {
  const ids = new Set(state.notes.map(n => n.id));
  for (const { index, note } of [...removed].sort((a, b) => a.index - b.index)) if (!ids.has(note.id)) state.notes.splice(Math.min(index, state.notes.length), 0, note);
  state.settings.sampleCleared = false;
}

/* Bước 1 và 2 suy từ dữ liệu; đã xong thì chốt vào done để xoá ghi chú cũng không quay lại "chưa xong". */
function derived(step: FirstRunStep) {
  const own = state.notes.filter(n => !isSampleNote(n.id));
  if (step === 'record') return own.some(n => (n.transcript && n.transcript.length) || n.audio);
  if (step === 'summary') return own.some(n => n.enhanced);
  return false;
}
export function firstRunDone(): Record<FirstRunStep, boolean> {
  const fr = state.settings.firstRun; const out = { record: false, summary: false, tasks: false };
  if (!fr) return out;
  for (const s of STEPS) { if (!fr.done[s] && derived(s)) fr.done[s] = true; out[s] = !!fr.done[s]; }
  return out;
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

export function sampleBanner() {
  const n = sampleNotes().length;
  return `<div class="card card-soft card-sky sample-bar" role="region" aria-label="Dữ liệu mẫu">${icon('info')}<p class="od-field"><strong>Đang xem dữ liệu mẫu</strong><span>${n} ghi chú mẫu giúp bạn xem thử Cú Nốt. Ghi chú bạn tự tạo sẽ không bị xoá.</span></p><button type="button" class="btn btn-sm" data-action="sample-clear">${icon('trash', 'icon icon-sm')}Xoá dữ liệu mẫu</button></div>`;
}

export function firstRunCard() {
  const d = firstRunDone(); const count = STEPS.filter(s => d[s]).length;
  if (count === 3) return `<section class="card card-mint start-card" aria-labelledby="start-title"><div class="start-done">${mascot('done')}<div class="od-stack" style="--od-gap:4px"><span class="eyebrow">Đã xong 3/3 bước</span><h2 id="start-title">Bạn đã sẵn sàng!</h2><p>Từ giờ, vào họp chỉ cần bấm Ghi âm ngay. Cú Nốt lo phần ghi chú và việc cần làm.</p></div><button type="button" class="btn" data-action="first-run-dismiss">${icon('check')}Đóng hướng dẫn</button></div></section>`;
  // Bước tiếp theo: bước chưa xong có số nhỏ nhất mà làm được (bước 2 cần bước 1)
  const next = STEPS.find(s => !d[s] && (s !== 'summary' || d.record));
  const step = (s: FirstRunStep, n: number, desc: string, doneDesc: string, action: string) => {
    const cls = d[s] ? 'is-done' : s === next ? 'is-next' : s === 'summary' && !d.record ? 'is-later' : '';
    const badge = d[s] ? `<span class="badge badge-done">${icon('check', 'icon icon-sm')}Xong</span>` : s === next ? '<span class="badge badge-next">Tiếp theo</span>' : '';
    return `<li class="start-step ${cls}"><div class="step-top"><span class="step-num" aria-hidden="true">${d[s] ? icon('check', 'icon icon-sm') : n}</span>${badge}</div><h3>${STEP_NAMES[s]}</h3><p>${d[s] ? doneDesc : desc}</p>${d[s] ? '' : action}</li>`;
  };
  const btn = (s: FirstRunStep) => `btn btn-sm${s === next ? ' btn-primary' : ''}`;
  // Ghi chú tự tạo mới nhất chưa tóm tắt
  const raw = state.notes.filter(n => !isSampleNote(n.id) && !n.enhanced && ((n.transcript && n.transcript.length) || n.audio || (n.raw && n.raw.trim())))
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))[0];
  const recBtn = `<button type="button" class="${btn('record')}" data-action="new-rec" ${rec.active ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic', 'icon icon-sm')}Ghi âm thử</button>`;
  const sumAct = !d.record ? '<span class="step-hint">Cần xong bước 1 trước.</span>' : `<a class="${btn('summary')}" href="#/${raw ? 'note/' + esc(raw.id) : 'notes'}">${icon('sparkles', 'icon icon-sm')}Mở ghi chú để tóm tắt</a>`;
  const taskBtn = `<a class="${btn('tasks')}" href="#/tasks">${icon('tasks', 'icon icon-sm')}Mở Việc cần làm</a>`;
  return `<section class="card start-card" aria-labelledby="start-title">
    <div class="start-head"><div class="od-stack"><h2 id="start-title">Bắt đầu với Cú Nốt</h2><p>${count ? `Làm tốt lắm! Còn ${3 - count} bước nữa.` : 'Làm thử một lần để thấy Cú Nốt biến một cuộc họp thành ghi chú và việc cần làm.'}</p></div><button type="button" class="btn btn-sm btn-ghost" data-action="first-run-dismiss">${icon('x', 'icon icon-sm')}Ẩn hướng dẫn</button></div>
    <div class="start-meter"><strong>Đã xong ${count}/3 bước</strong><span class="progress" aria-hidden="true"><span style="--p:${(count / 3).toFixed(4)}"></span></span></div>
    <ol class="start-steps">${step('record', 1, 'Bấm ghi, nói vài câu rồi dừng. Không cần cuộc họp thật.', 'Đã lưu thành một ghi chú mới.', recBtn)}${step('summary', 2, 'Cú Nốt rút ra ý chính, quyết định và việc cần làm.', 'Đã có bản tóm tắt và việc cần làm.', sumAct)}${step('tasks', 3, 'Việc từ mọi cuộc họp gom về một chỗ, tick khi xong.', 'Đã mở Việc cần làm.', taskBtn)}</ol>
  </section>`;
}
