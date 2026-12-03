import { nowHM, todayISO } from '../core/clock';
import { $ } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { morph } from '../core/morph';
import { rec, recOpening, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { blankNote, noteById } from '../data/query';
import { save } from '../data/save';
import { go, route } from '../router';
import { fillAudio, marksHtml, transcriptPaneHtml } from '../screens/editor';
import { appendToWindow } from '../transcript/window';
import { mountMascots } from '../shell/widgets';

/* ---------- Ghi âm ngay, lời thoại mẫu và đánh dấu trong lúc ghi ---------- */
export const GENERIC_SCRIPT = [['me', 'Mình bắt đầu nhé, hôm nay cần chốt mấy việc chính.'], ['minh', 'Mình đã xem tài liệu từ hôm qua, có vài điểm cần làm rõ.'], ['thu', 'Về phía thiết kế thì bản mới đã cập nhật theo góp ý.'], ['me', 'Ok, vậy mình chốt phương án hai và giao Minh triển khai trước thứ Tư.'], ['minh', 'Được, mình sẽ gửi kế hoạch chi tiết chiều nay.'], ['thu', 'Mình sẽ cập nhật lại mock theo phương án hai.']];

export function recNow() {
  if (rec.active) { toast('Đang ghi một cuộc họp khác. Dừng ghi trước đã.', 'error'); return; }
  if (recOpening()) { toast('Đang chuẩn bị ghi. Chờ một chút nhé.', 'info', 2500); return; }
  const nn = blankNote('Ghi âm ' + nowHM() + ' ' + fmtDate(todayISO(), false)); state.notes.unshift(nn); save(); go('note/' + nn.id + '?rec=1');
}

/* ---------- Trong lúc ghi: lời thoại, đánh dấu ---------- */
/* Khung lời thoại bám theo cuối khi người dùng đang ở cuối; đang cuộn lên đọc thì không kéo xuống. */
const STICK_PX = 32;
function atEnd(body) { return !body || body.scrollHeight - body.scrollTop - body.clientHeight <= STICK_PX; }
function keepEnd(body, stick) { if (body && stick) body.scrollTop = body.scrollHeight; }
export function appendLine(n, line) {
  n.transcript.push(line); if (!n.attendees.includes(line[0])) n.attendees.push(line[0]); save();
  const onNote = route().name === 'note' && route().arg.split('?')[0] === n.id && !ui.chatOpen;
  if (!onNote) return;
  const list = $('#transcript-list'); const body = $('#transcript-body'); const stick = atEnd(body);
  if (list) {
    // Chỉ chèn dòng mới trước dòng "đang nghe", các dòng cũ giữ nguyên node. Lời thoại dài: cửa sổ đang ở cuối thì bám cuối
    // (gỡ dòng đầu cửa sổ, trừ dòng đang focus), đang đọc ở giữa thì chỉ thêm khoảng trống dưới (transcript/window.ts)
    appendToWindow(n); keepEnd(body, stick);
    const head = $('#side-pane .t-count'); if (head) head.textContent = n.transcript.length + ' đoạn';
  } else {
    // Dòng đầu tiên: trạng thái "đang lắng nghe" chuyển thành danh sách. So khác để giữ đầu khung, file ghi âm, dải đánh dấu.
    const pane = $('#side-pane'); if (!pane) return;
    morph(pane, transcriptPaneHtml(n)); mountMascots(pane); fillAudio(); keepEnd($('#transcript-body'), stick);
  }
}
/** Chữ đang nhận dạng dở (dòng cuối của khung lời thoại). */
export function showInterim(text) {
  const el = $('#t-interim'); if (!el || el.textContent === text) return;
  const body = $('#transcript-body'); const stick = atEnd(body); el.textContent = text; keepEnd(body, stick);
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
  const row = $('#marks-row'); if (row) { const t = document.createElement('template'); t.innerHTML = marksHtml(n); const next = t.content.firstElementChild as HTMLElement; row.hidden = next.hidden; morph(row, next.innerHTML); }
  toast(`Đã đánh dấu ở ${fmtTimer(rec.seconds)}.`, 'success', 1500);
}
