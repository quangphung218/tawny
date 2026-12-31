import { nowHM, todayISO } from '../core/clock';
import { $, setText } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { morph } from '../core/morph';
import { rec, recOpening, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { blankNote, noteById } from '../data/query';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { go, route } from '../router';
import { currentPath, markDraft } from './draft';
import { fillAudio, marksHtml, transcriptPaneHtml } from '../screens/editor';
import { editingLine, keepMatch } from '../transcript/edit';
import { insertToWindow, lineInUse, redrawLine, removeFromWindow, selectedLine } from '../transcript/window';
import { stageLines, stageOn } from './live-stage';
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
/* Các dòng của lần ghi đang chạy: dòng mới chỉ được chen vào giữa các dòng này, không chen vào lời thoại có từ trước */
const recorded = new WeakMap<object, WeakSet<object>>();
export const newLines = (n: object) => { recorded.set(n, new WeakSet()); };
export const isRecorded = (n: object, line: object) => !!recorded.get(n)?.has(line);
/** Chỗ của dòng mới: theo giờ nói (#287). Câu của một người ra đúng thứ tự, nên chỉ xét vượt qua dòng của người khác */
function placeOf(n, line): number {
  const mine = recorded.get(n); let i = n.transcript.length; if (!mine || typeof line[2] !== 'number') return i;
  while (i > 0) { const l = n.transcript[i - 1]; if (!mine.has(l) || l[0] === line[0] || !(l[2] > line[2])) break; i--; }
  return i;
}
export function appendLine(n, line) {
  const at = placeOf(n, line); recorded.get(n)?.add(line);
  keepMatch(n, () => n.transcript.splice(at, 0, line)); if (!n.attendees.includes(line[0])) n.attendees.push(line[0]); save();
  // Màn đang ghi (#329): danh sách luôn có sẵn, câu lớn và vị trí cuộn do live-stage.ts lo
  if (stageOn()) { insertToWindow(n, at); stageLines(); return; }
  const onNote = route().name === 'note' && route().arg.split('?')[0] === n.id && !ui.chatOpen;
  if (!onNote) return;
  const list = $('#transcript-list'); const body = $('#transcript-body'); const stick = atEnd(body);
  if (list) {
    // Chỉ chèn dòng mới, các dòng cũ giữ nguyên node. Lời thoại dài: cửa sổ đang ở cuối thì bám cuối
    // (gỡ dòng đầu cửa sổ, trừ dòng đang focus), đang đọc ở giữa thì chỉ thêm khoảng trống dưới (transcript/window.ts)
    insertToWindow(n, at); keepEnd(body, stick);
    const head = $('#side-pane .t-count'); if (head) setText(head, t('recording.segments', { count: n.transcript.length }));
  } else {
    // Dòng đầu tiên: trạng thái "đang lắng nghe" chuyển thành danh sách. So khác để giữ đầu khung, file ghi âm, dải đánh dấu.
    const pane = $('#side-pane'); if (!pane) return;
    morph(pane, transcriptPaneHtml(n)); mountMascots(pane); fillAudio(); keepEnd($('#transcript-body'), stick);
  }
}
/** Gỡ một dòng của "Bạn" chỉ lặp lại lời người khác (LiveDeps.onDrop). Dòng người dùng đã sửa hay đang dùng thì giữ. */
export function dropLine(n, line) {
  const i = n.transcript.indexOf(line); if (i < 0 || line[4] || editingLine(n, line) || lineInUse(n, i)) return;
  keepMatch(n, () => n.transcript.splice(i, 1)); save();
  removeFromWindow(n, i); stageLines();
  const head = $('#side-pane .t-count'); if (head && listShown(n)) setText(head, t('recording.segments', { count: n.transcript.length }));
}
/** Câu sau cho nghe lại phần cuối của dòng này (LiveDeps.onFix, #330): đổi chữ tại chỗ, giữ nguyên node. Dòng người dùng đã sửa, đang dùng
    hay đang chọn chữ thì giữ nguyên. */
export function fixLine(n, line, text: string, end: number): boolean {
  const i = n.transcript.indexOf(line); if (i < 0 || line[4] || editingLine(n, line) || lineInUse(n, i) || selectedLine(n, i)) return false;
  keepMatch(n, () => { line[1] = text; line[3] = end; }); save();
  redrawLine(n, i); stageLines(); return true;
}
const listShown = (n: { id: string }) => ($('#transcript-list') as HTMLElement | null)?.dataset.note === n.id;
export function scheduleLine() {
  clearTimeout(rec.lineTimer);
  rec.lineTimer = setTimeout(() => {
    if (!rec.active || rec.paused) return;
    const n = noteById(rec.noteId); if (!n) return;
    const script = (n.script && n.script.length ? n.script : genericScript());
    if (rec.lineIdx < script.length) { const l = script[rec.lineIdx++]; appendLine(n, [l[0], l[1], rec.seconds]); scheduleLine(); }
  }, 2200 + Math.random() * 1400);
}
/** Đánh dấu khoảnh khắc này (nút sao trên thanh, phím M), kể cả khi đang đọc lại câu cũ */
export function addMark() {
  if (!rec.active) return; const n = noteById(rec.noteId); if (n) pushMark(n, Math.max(0, rec.seconds - 2), rec.seconds);
}
/** Danh sách dấu chỉ cao 3 hàng: cuộn tới dấu vừa thêm. Chromium tự cho phím Tab vào khung cuộn không có nút nào */
function showMark(row: HTMLElement, i: number) {
  const el = row.children[i] as HTMLElement | undefined; if (el) row.scrollTop = el.offsetTop - row.offsetTop - row.clientHeight + el.offsetHeight;
}
/** at: giây ghi vào dấu; shown: giờ báo cho người dùng. Đánh dấu lại đúng câu đã đánh dấu thì không thêm dấu nữa */
export function pushMark(n, at: number, shown = at) {
  n.marks = n.marks || [];
  if (shown !== at || !n.marks.some(m => m.t === at)) { n.marks.push({ t: at, label: t('recording.markN', { n: n.marks.length + 1 }) }); n.marks.sort((a, b) => a.t - b.t); save(); }
  drawMarks(n, at);
  toast(t('recording.marked', { time: fmtTimer(shown) }), 'success', 1500);
}
/** Mốc giờ tự đặt có thể tới lúc người dùng đang xem ghi chú khác */
function drawMarks(n, at = -1) {
  const row = $('#marks-row'); if (row && route().name === 'note' && route().arg.split('?')[0] === n.id) { const t = document.createElement('template'); t.innerHTML = marksHtml(n); const next = t.content.firstElementChild as HTMLElement; row.hidden = next.hidden; morph(row, next.innerHTML); showMark(row, n.marks.findIndex(m => m.t === at)); }
}
/** Mốc giờ một cuộc họp khác bắt đầu trong lúc đang ghi ghi chú này (#398). Mỗi cuộc họp một mốc: ghé qua rồi về, lần sau mới vào thật thì mốc dời tới lần đó */
export function markNext(n: Note, at: number, b: Note) {
  n.marks = (n.marks || []).filter(m => m.next !== b.id);
  n.marks.push({ t: at, label: t('recording.markNext', { title: b.title }), next: b.id }); n.marks.sort((x, y) => x.t - y.t); save(); drawMarks(n, at);
}
/** Người dùng chọn Ghi tiếp: phần sau mốc vẫn thuộc ghi chú này. */
export function dropNextMarks(n: Note) {
  if (!n.marks?.some(m => m.next)) return;
  n.marks = n.marks.filter(m => !m.next); save(); drawMarks(n);
}
