import { nowHM, todayISO } from '../core/clock';
import { $, setText } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { morph } from '../core/morph';
import { rec, recOpening, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { blankNote, noteById } from '../data/query';
import { save } from '../data/save';
import { go, route } from '../router';
import { currentPath, markDraft } from './draft';
import { fillAudio, marksHtml, transcriptPaneHtml } from '../screens/editor';
import { appendToWindow } from '../transcript/window';
import { mountMascots } from '../shell/widgets';
import { t } from '../i18n';

/* ---------- Ghi âm ngay, lời thoại mẫu và đánh dấu trong lúc ghi ---------- */
/** Lời thoại mẫu khi ghi chú không có kịch bản riêng: theo ngôn ngữ giao diện lúc gọi (ghi vào note.transcript) */
export function genericScript(): [string, string][] {
  return [['me', t('recording.sampleScript.1')], ['minh', t('recording.sampleScript.2')], ['thu', t('recording.sampleScript.3')], ['me', t('recording.sampleScript.4')], ['minh', t('recording.sampleScript.5')], ['thu', t('recording.sampleScript.6')]];
}

export function recNow() {
  if (rec.active) { toast(t('recording.busyOtherLive'), 'error'); return; }
  if (recOpening()) { toast(t('recording.preparing'), 'info', 2500); return; }
  // Nháp tới khi bắt đầu ghi: huỷ bước kiểm tra mà ghi chú còn rỗng thì xoá (#232, recording/draft.ts)
  const nn = blankNote(t('recording.quickTitle', { time: nowHM(), date: fmtDate(todayISO(), false) })); markDraft(nn, currentPath()); state.notes.unshift(nn); save(); go('note/' + nn.id + '?rec=1');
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
    const head = $('#side-pane .t-count'); if (head) setText(head, t('recording.segments', { count: n.transcript.length }));
  } else {
    // Dòng đầu tiên: trạng thái "đang lắng nghe" chuyển thành danh sách. So khác để giữ đầu khung, file ghi âm, dải đánh dấu.
    const pane = $('#side-pane'); if (!pane) return;
    morph(pane, transcriptPaneHtml(n)); mountMascots(pane); fillAudio(); keepEnd($('#transcript-body'), stick);
  }
}
/** Chữ đang nhận dạng dở (dòng cuối của khung lời thoại). */
export function showInterim(text) {
  const el = $('#t-interim'); if (!el || el.textContent === text) return;
  const body = $('#transcript-body'); const stick = atEnd(body); setText(el, text); keepEnd(body, stick);
}
export function scheduleLine() {
  clearTimeout(rec.lineTimer);
  rec.lineTimer = setTimeout(() => {
    if (!rec.active || rec.paused) return;
    const n = noteById(rec.noteId); if (!n) return;
    const script = (n.script && n.script.length ? n.script : genericScript());
    if (rec.lineIdx < script.length) { const l = script[rec.lineIdx++]; appendLine(n, [l[0], l[1], rec.seconds]); scheduleLine(); }
  }, 2200 + Math.random() * 1400);
}
export function addMark() {
  if (!rec.active) return; const n = noteById(rec.noteId); if (!n) return;
  n.marks = n.marks || []; n.marks.push({ t: Math.max(0, rec.seconds - 2), label: t('recording.markN', { n: n.marks.length + 1 }) }); save();
  const row = $('#marks-row'); if (row) { const t = document.createElement('template'); t.innerHTML = marksHtml(n); const next = t.content.firstElementChild as HTMLElement; row.hidden = next.hidden; morph(row, next.innerHTML); }
  toast(t('recording.marked', { time: fmtTimer(rec.seconds) }), 'success', 1500);
}
