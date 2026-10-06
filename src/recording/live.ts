import { $ } from '../core/dom';
import { fmtDate, fmtTimer, pad } from '../core/format';
import { rec, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { DEMO_NOW, TODAY } from '../data/demo-time';
import { blankNote, noteById } from '../data/query';
import { save } from '../data/save';
import { go, route } from '../router';
import { fillAudio, marksHtml, sidePaneHtml, tLine } from '../screens/editor';
import { mountMascots } from '../shell/widgets';

/* ---------- Ghi âm ngay, lời thoại mẫu và đánh dấu trong lúc ghi ---------- */
export const GENERIC_SCRIPT = [['me', 'Mình bắt đầu nhé, hôm nay cần chốt mấy việc chính.'], ['minh', 'Mình đã xem tài liệu từ hôm qua, có vài điểm cần làm rõ.'], ['thu', 'Về phía thiết kế thì bản mới đã cập nhật theo góp ý.'], ['me', 'Ok, vậy mình chốt phương án hai và giao Minh triển khai trước thứ Tư.'], ['minh', 'Được, mình sẽ gửi kế hoạch chi tiết chiều nay.'], ['thu', 'Mình sẽ cập nhật lại mock theo phương án hai.']];

export function recNow() {
  if (rec.active) { toast('Đang ghi một cuộc họp khác. Dừng ghi trước đã.', 'error'); return; }
  const nn = blankNote('Ghi âm ' + pad(DEMO_NOW.getHours()) + ':' + pad(DEMO_NOW.getMinutes()) + ' ' + fmtDate(TODAY, false)); state.notes.unshift(nn); save(); go('note/' + nn.id + '?rec=1');
}

/* ---------- Trong lúc ghi: lời thoại, đánh dấu ---------- */
export function appendLine(n, line) {
  n.transcript.push(line); if (!n.attendees.includes(line[0])) n.attendees.push(line[0]); save();
  const onNote = route().name === 'note' && route().arg.split('?')[0] === n.id && !ui.chatOpen;
  if (!onNote) return;
  const list = $('#transcript-list');
  if (list) {
    const live = list.querySelector('.t-live'); const el = document.createElement('div'); el.innerHTML = tLine(line, n.transcript.length - 1, n);
    list.insertBefore(el.firstElementChild, live); const body = $('#transcript-body'); if (body) body.scrollTop = body.scrollHeight;
    const head = $('#side-pane .t-count'); if (head) head.textContent = n.transcript.length + ' đoạn';
  } else { const pane = $('#side-pane'); if (pane) { pane.outerHTML = sidePaneHtml(n); mountMascots($('#side-pane')); fillAudio(); const body = $('#transcript-body'); if (body) body.scrollTop = body.scrollHeight; } }
}
export function scheduleLine() {
  clearTimeout(rec.lineTimer);
  rec.lineTimer = setTimeout(() => {
    if (!rec.active || rec.paused) return;
    const n = noteById(rec.noteId); if (!n) return;
    const script = (n.script && n.script.length ? n.script : GENERIC_SCRIPT);
    if (rec.lineIdx < script.length) { const l = script[rec.lineIdx++]; appendLine(n, [l[0], l[1], rec.seconds]); scheduleLine(); }
  }, 2200 + Math.random() * 1400);
}
export function addMark() {
  if (!rec.active) return; const n = noteById(rec.noteId); if (!n) return;
  n.marks = n.marks || []; n.marks.push({ t: Math.max(0, rec.seconds - 2), label: 'Đánh dấu ' + (n.marks.length + 1) }); save();
  const row = $('#marks-row'); if (row) { row.outerHTML = marksHtml(n); }
  toast(`Đã đánh dấu ở ${fmtTimer(rec.seconds)}.`, 'success', 1500);
}
