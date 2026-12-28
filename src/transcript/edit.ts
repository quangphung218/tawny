import { recCfg } from '../config/recording';
import { announce } from '../core/announce';
import { $, esc } from '../core/dom';
import { foldVi } from '../core/fold';
import { ui } from '../core/state';
import { toast } from '../core/toast';
import { moveTasks, onlyHolder, personOf, tasksLeft } from '../data/people';
import { noteById, uid, whoName } from '../data/query';
import { speakerNameList } from '../data/speaker-names';
import { save } from '../data/save';
import { findAll, queryTerms, searchQuery, type SearchQuery } from '../data/search';
import type { Note, TranscriptLine } from '../data/types';
import { versionsOf } from '../ai/versions';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { focusWith, usingKeyboard } from '../overlays/focus';
import { openMenu, type MenuItem } from '../overlays/menu';
import { render } from '../router';
import { focusTLine } from '../screens/editor';
import { t } from '../i18n';
import { trackOf } from './channels';
import { lineTranslation, trView } from './translated';
import { diarizeRunning } from './diarize';
import { liveTailBusy, needsRedo } from './live';
import { whisperRunning } from './whisper';
import { isGuess, splitOf } from './voice-names';
import { linesMoved, namesChanged } from './voices';
import { ensureLine } from './window';

/* =====================================================================
   SỬA LỜI THOẠI (#153): sửa chữ một dòng, đổi người nói từng dòng, tìm và thay, học từ vựng từ chỗ sửa.
   Dòng sửa tại chỗ (đổi chính mảng dòng), nên mọi tham chiếu tới dòng (ô đang sửa, Hoàn tác) vẫn đúng khi có dòng mới nối thêm.
   Lời thoại bị dựng lại (gộp dòng lúc dừng ghi, chép lại bằng whisper, tách người nói) thì tham chiếu cũ không còn:
   lưu và Hoàn tác báo lỗi chứ không ghi nhầm chỗ.
   Phần tử thứ 5 của dòng là cờ: EDIT_TEXT chữ đã sửa tay, EDIT_SPK người nói đã đổi tay (tách người nói bỏ qua dòng đó).
   ===================================================================== */
export const EDIT_TEXT = 1;
export const EDIT_SPK = 2;
/** Sửa hơn chừng này dòng sau bản tóm tắt thì tab Tóm tắt nhắc tóm tắt lại */
export const STALE_LINES = 2;
/** Từ vựng chỉ được gợi ý khi Thay tất cả đổi ít nhất chừng này chỗ */
export const VOCAB_MIN = 2;

type Line = TranscriptLine;
const flags = (l: Line) => (typeof l[4] === 'number' ? l[4] : 0);
function mark(l: Line, f: number) { l[4] = flags(l) | f; }
/** Chữ một dòng: mọi khoảng trắng (kể cả xuống dòng khi dán) thành một dấu cách, bỏ đầu cuối */
export function cleanText(s: string) { return String(s ?? '').replace(/\s+/g, ' ').trim(); }
/** Số dòng đã sửa tay (chữ hoặc người nói) */
export function editedCount(n: Pick<Note, 'transcript'>) { return (n.transcript || []).filter(l => flags(l)).length; }
export const lineEdited = (l: Line) => (flags(l) & EDIT_TEXT) !== 0;

/** Khoá của bản tóm tắt đang dùng: bản mới thì khoá khác, nên gợi ý tóm tắt lại tự hết */
function staleKey(n: any) { versionsOf(n); return String(n.vActive || ''); }
/** Lời thoại vừa đổi: bỏ bộ nhớ tạm tóm tắt từng phần (ai/summary.ts khoá theo số dòng, không theo chữ) và đếm dòng đã đổi sau bản tóm tắt */
export function touched(n: any, lines: number) {
  delete n.chunkCache;
  if (!n.enhanced || lines <= 0) return;
  const v = staleKey(n);
  n.tStale = n.tStale && n.tStale.v === v ? { v, lines: n.tStale.lines + lines } : { v, lines };
}
export function summaryStale(n: any) { return !!(n.enhanced && n.tStale && n.tStale.v === staleKey(n) && n.tStale.lines > STALE_LINES); }

/** Đang chép lời, chép phần cuối của lời thoại trực tiếp hay tách người nói: lời thoại sắp bị thay, chưa cho sửa */
export function editBlocked(noteId: string) { return whisperRunning(noteId) || liveTailBusy(noteId) || diarizeRunning(noteId); }
function blockedToast() { toast(t('transcript.edit.busy'), 'info', 3000); }

/* ---------- Hoàn tác ----------
   Mỗi thay đổi ghi lại bản cũ của từng dòng. Hoàn tác chỉ chạy khi mọi dòng còn trong lời thoại, không thì báo lỗi. */
type Change = { ref: Line; before: Line };
function snapshot(l: Line): Line { return [...l] as Line; }
function restore(ref: Line, before: Line) { (ref as unknown[]).length = 0; before.forEach((v, k) => { (ref as unknown[])[k] = v; }); }
function undoChanges(noteId: string, changes: Change[], more?: () => void) {
  const n = noteById(noteId); if (!n) return;
  if (!changes.every(c => n.transcript.includes(c.ref))) { toast(t('transcript.edit.undoLost'), 'error', 5000); return; }
  changes.forEach(c => restore(c.ref, c.before)); more?.();
  touched(n, changes.length); save(); render(); announce(t('transcript.edit.undone'));
}

/* ---------- Sửa chữ một dòng ---------- */
/** Dòng đang sửa: ui.tEdit = { id, line } (tham chiếu tới mảng dòng). tLine vẽ ô sửa cho dòng này. */
export function editingLine(n: any, line: Line) { return !!(ui.tEdit && n && ui.tEdit.id === n.id && ui.tEdit.line === line); }
let closing = false; // đang lưu hay huỷ: focusout do chính lần vẽ lại không lưu lần nữa

export function startEdit(noteId: string, i: number) {
  const n = noteById(noteId); const line = n && n.transcript[i]; if (!line) return;
  if (editBlocked(n.id)) { blockedToast(); return; }
  if (ui.tEdit) finishEdit(true);
  ui.tEdit = { id: n.id, line };
  render();
  const el = editField();
  if (!el) { ui.tEdit = null; return; }
  el.focus();
  const sel = window.getSelection(); if (sel) { sel.selectAllChildren(el); sel.collapseToEnd(); }
  announce(t('transcript.edit.announce'));
}
export function editField() { return $('#transcript-list [data-tedit]') as HTMLElement | null; }

/** Esc: huỷ */
export function cancelEdit() { finishEdit(false); }
/** Enter: lưu; chữ rỗng thì xoá dòng */
export function commitEdit() { finishEdit(true, true); }
/** Rời ô: cửa sổ mất focus (đổi app) thì giữ ô sửa; chữ rỗng thì huỷ chứ không xoá dòng */
export function editFocusOut() {
  if (closing || !ui.tEdit) return;
  if (!document.hasFocus()) return;
  finishEdit(true, false);
}
/** Lời thoại sắp được thay bằng bản chép lại: lưu chữ đang gõ trong ô sửa của ghi chú này */
export function saveOpenEdit(noteId: string) { if (ui.tEdit?.id === noteId) finishEdit(true); }
function focusLineOf(n: any, ref: Line) {
  const i = n.transcript.indexOf(ref); if (i < 0) return;
  const { line } = ensureLine(n, i); if (line) focusTLine(line, false);
}
function finishEdit(keep: boolean, enter = false) {
  const cur = ui.tEdit; if (!cur) return;
  const el = editField(); const text = el ? cleanText(el.textContent || '') : null;
  ui.tEdit = null; closing = true;
  // Bỏ focus khỏi ô trước khi vẽ lại: core/morph.ts giữ nguyên node đang gõ, ô sửa sẽ còn lại nếu vẫn focus
  if (el && el === document.activeElement) el.blur();
  try {
    const n = noteById(cur.id);
    if (!n) return;
    const ref: Line = cur.line;
    if (!keep || text === null || text === cleanText(ref[1])) { render(); focusLineOf(n, ref); announce(t('transcript.edit.cancelled')); return; }
    if (!text) {
      if (!enter) { render(); focusLineOf(n, ref); announce(t('transcript.edit.cancelled')); return; }
      removeLine(n, ref); return;
    }
    let target = ref; let from = -1;
    if (!n.transcript.includes(ref)) {
      // Lời thoại vừa được dựng lại (gộp dòng lúc dừng ghi): tìm dòng mới chứa nguyên chữ cũ, cùng người nói
      const old = cleanText(ref[1]);
      const hit = old ? n.transcript.find(l => l[0] === ref[0] && cleanText(l[1]).includes(old)) : null;
      if (!hit) { render(); toast(t('transcript.edit.lost', { text: esc(text) }), 'error', 8000); return; }
      target = hit; from = cleanText(hit[1]).indexOf(old);
    }
    const before = snapshot(target);
    const cur1 = cleanText(target[1]);
    target[1] = from >= 0 ? cleanText(cur1.slice(0, from) + text + cur1.slice(from + cleanText(ref[1]).length)) : text;
    mark(target, EDIT_TEXT); touched(n, 1); save(); render(); focusLineOf(n, target);
    toast(t('transcript.edit.saved'), 'success', 3200, () => undoChanges(n.id, [{ ref: target, before }]));
  } finally { closing = false; }
}
function removeLine(n: any, ref: Line) {
  const i = n.transcript.indexOf(ref); if (i < 0) { render(); toast(t('transcript.edit.lost', { text: '' }), 'error', 5000); return; }
  const prev = i > 0 ? n.transcript[i - 1] : null; const next = n.transcript[i + 1] || null;
  n.transcript.splice(i, 1); touched(n, 1);
  // Bản ghi còn chờ chép lại cả file (whisper.ts): nhớ khoảng thời gian của dòng đã xoá để lượt đó không đưa nó trở lại
  const gone = (n.tsource === 'whisper-pending' || needsRedo(n)) && typeof ref[2] === 'number' ? [ref[2], ref[3] ?? ref[2], ...(trackOf(ref) ? [ref[0]] : [])] as [number, number, string?] : null;
  if (gone) n.tGone = [...(n.tGone || []), gone];
  save(); render();
  const near = next || prev; if (near) focusLineOf(n, near);
  toast(t('transcript.edit.removed'), 'info', 3200, () => {
    const cur = noteById(n.id); if (!cur) return;
    if (cur.transcript.includes(ref)) return;
    // Chèn lại sau dòng đứng trước (hoặc trước dòng đứng sau); cả hai không còn thì báo lỗi, không chèn sai chỗ
    let at = -1;
    if (prev) { const p = cur.transcript.indexOf(prev); if (p >= 0) at = p + 1; }
    else if (next) { const q = cur.transcript.indexOf(next); if (q >= 0) at = q; }
    else if (!cur.transcript.length) at = 0;
    if (at < 0) { toast(t('transcript.edit.undoLost'), 'error', 5000); return; }
    cur.transcript.splice(at, 0, ref); touched(cur, 1); if (gone && cur.tGone) cur.tGone = cur.tGone.filter(x => x[0] !== gone[0] || x[1] !== gone[1]); save(); render(); focusLineOf(cur, ref); announce(t('transcript.edit.undone'));
  });
}

/* ---------- Người nói của từng dòng ---------- */
/** Người nói của ghi chú: Tôi, người có trong lời thoại, người đã đặt tên; theo thứ tự xuất hiện */
export function noteSpeakers(n: any): string[] {
  return [...new Set(['me', ...n.transcript.map((l: Line) => l[0]), ...Object.keys(n.speakers || {})])];
}
/** Dòng i và dãy liền sau cùng người nói với dòng i */
function runOf(n: any, i: number): number[] {
  const who = n.transcript[i][0]; const out = [i];
  for (let k = i + 1; k < n.transcript.length && n.transcript[k][0] === who; k++) out.push(k);
  return out;
}
/** Đổi người nói: chỉ dòng i, hoặc (run) cả dãy liền sau cùng người nói cũ. Trả số dòng đã đổi. */
export function setSpeaker(noteId: string, i: number, who: string, run = false) {
  const n = noteById(noteId); const line = n && n.transcript[i]; if (!line) return 0;
  if (editBlocked(n.id)) { blockedToast(); return 0; }
  const idx = (run ? runOf(n, i) : [i]).filter(k => n.transcript[k][0] !== who);
  if (!idx.length) return 0;
  const changes = idx.map(k => ({ ref: n.transcript[k], before: snapshot(n.transcript[k]) }));
  const old = line[0]; const from = { id: old, name: whoName(n, old) }; const alone = (old !== 'me' || !!personOf(n, old)) && onlyHolder(n, old);
  idx.forEach(k => { n.transcript[k][0] = who; mark(n.transcript[k], EDIT_SPK); });
  touched(n, idx.length); save(); render(); focusLineOf(n, line); const undoVoices = linesMoved(n, old, who); let undoTasks = () => {}; const split = splitOf(n);
  toast(t('transcript.edit.speakerSet', { count: idx.length, name: esc(whoName(n, who)) }), 'success', 3200, () => {
    // Đã tách lại (transcript/voice-names.ts): người nói cũ giờ là id của người khác
    if (splitOf(n) !== split) { toast(t('transcript.edit.undoLost'), 'error', 5000); return; }
    undoChanges(n.id, changes, () => { undoTasks(); undoVoices(); });
  });
  if (alone) undoTasks = askMoveTasks(n, from, who);
  return idx.length;
}
/** Người nói cũ vừa hết dòng mà còn việc (#313): có thể là gộp hai người, cũng có thể chỉ là sửa một dòng nhận nhầm. App không đoán, hỏi
    trước khi chuyển việc. Trả hàm hoàn tác phần việc (chưa chuyển thì không làm gì). */
function askMoveTasks(n: Note, from: { id: string; name: string }, who: string): () => void {
  const gone = () => !n.transcript.some(l => l[0] === from.id); const count = gone() ? tasksLeft(n, from) : 0; let undo = () => {};
  if (!count) return undo;
  const name = String(whoName(n, who));
  confirmModal({ title: t('transcript.edit.moveTasksTitle', { name: esc(name) }), text: t('transcript.edit.moveTasksText', { from: esc(from.name), count, name: esc(name) }), okLabel: t('transcript.edit.moveTasksOk', { count }), onOk() {
    // Hộp còn mở mà người dùng đã Hoàn tác, hay ghi chú đã bị xoá
    if (noteById(n.id) !== n || !gone()) return;
    undo = moveTasks(n, [{ from, to: { id: who, name } }], true); touched(n, 1); save(); render();
    toast(t('transcript.edit.moveTasksDone', { count, name: esc(name) }), 'success', 3200, () => { if (noteById(n.id) !== n) return; undo(); touched(n, 1); save(); render(); announce(t('transcript.edit.undone')); });
  } });
  return () => undo();
}
/** Người nói mới: id riêng 'u-…' (không trùng spk2, spk3… của tách người nói, transcript/diarize.ts) */
export function addSpeaker(noteId: string, name: string) {
  const n = noteById(noteId); const v = cleanText(name).slice(0, 40); if (!n || !v) return null;
  const id = uid('u'); n.speakers = { ...(n.speakers || {}), [id]: v };
  return id;
}
export function speakerMenu(noteId: string, i: number, btn: HTMLElement) {
  const n = noteById(noteId); const line = n && n.transcript[i]; if (!line) return;
  if (editBlocked(n.id)) { blockedToast(); return; }
  const data = { note: n.id, i: String(i) };
  const ids = noteSpeakers(n);
  const person = personOf(n, line[0]);
  const guess = isGuess(n, line[0]); const spk = { note: n.id, who: line[0] };
  const items: MenuItem[] = [
    // Tên do nhận giọng điền (#154): xác nhận hay bỏ
    ...(guess ? [{ label: t('transcript.voice.yes', { name: whoName(n, line[0]) }), icon: 'check', action: 'voice-yes', data: spk }, { label: t('transcript.voice.no', { name: whoName(n, line[0]) }), icon: 'x', action: 'voice-no', data: spk }] : []),
    ...(person ? [{ label: t('person.open', { name: whoName(n, line[0]) }), icon: 'user', action: 'open-person', data: { value: person }, sepBefore: guess }] : []),
    ...ids.map((id, k) => ({ label: whoName(n, id), checked: id === line[0], action: 't-spk-set', data: { ...data, who: id }, sepBefore: (!!person || guess) && !k })),
    { label: t('transcript.edit.newSpeaker'), icon: 'plus', action: 't-spk-new', data, dialog: true, sepBefore: true },
    { label: t('transcript.edit.applyRun'), icon: 'user', sub: () => ids.map(id => ({ label: whoName(n, id), icon: 'user', action: 't-spk-run', data: { ...data, i: String(n.transcript.indexOf(line)), who: id } })) },
  ];
  openMenu(btn, items, { label: t('transcript.edit.speakerMenu', { name: esc(whoName(n, line[0])) }), subLabel: t('transcript.edit.applyRun') });
}
/** Dòng lúc mở hộp Người nói mới: số thứ tự có thể đổi khi tách người nói xong trong lúc hộp mở */
let newFor: Line | null = null;
export function newSpeakerModal(noteId: string, i: number) {
  const n = noteById(noteId); if (!n || !n.transcript[i]) return;
  newFor = n.transcript[i];
  const names = speakerNameList(n);
  openModal({ title: t('transcript.edit.newSpeakerTitle'), body: `<form class="od-stack" style="--od-gap:12px" data-form="t-spk-new" data-note="${esc(n.id)}" data-i="${esc(i)}" id="t-spk-form">
      <div class="field"><label for="t-spk-name">${t('transcript.edit.newSpeakerName')}</label><input class="input" id="t-spk-name" name="name" maxlength="40" autocomplete="off" required${names.attr}>${names.html}</div>
      <label class="check"><input type="checkbox" name="run"><span class="box" aria-hidden="true"></span><span>${t('transcript.edit.applyRun')}</span></label>
    </form>`,
  foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" type="submit" form="t-spk-form">${t('common.save')}</button>`,
  onOpen() { ($('#t-spk-name') as HTMLInputElement | null)?.focus(); } });
}
export function newSpeakerSubmit(f: HTMLFormElement) {
  const name = (f.elements.namedItem('name') as HTMLInputElement).value; const run = (f.elements.namedItem('run') as HTMLInputElement).checked;
  if (!cleanText(name)) { (f.elements.namedItem('name') as HTMLInputElement).focus(); return; }
  const noteId = f.dataset.note!; const n = noteById(noteId); if (!n) { closeModal(true); return; }
  const i = newFor ? n.transcript.indexOf(newFor) : -1;
  if (i < 0) { closeModal(true); toast(t('transcript.edit.lost', { text: esc(cleanText(name)) }), 'error', 5000); return; }
  if (editBlocked(n.id)) { closeModal(true); blockedToast(); return; }
  const id = addSpeaker(noteId, name); closeModal(true);
  if (id && setSpeaker(noteId, i, id, run)) namesChanged(n, [id]);
}

/* ---------- Tìm và thay ----------
   ui.tBar = { id, q, rep, cur, offer }: thanh tìm của khung lời thoại. Tô chỗ khớp dùng chung ui.tFind (#74) với
   cùng luật gấp dấu như ô tìm ghi chú (data/search.ts). */
/** tr: chỗ khớp nằm trong bản dịch (#287) */
export type TMatch = { line: number; start: number; end: number; tr?: true };
/** Mọi chỗ khớp trong lời thoại. Lọc dòng bằng chữ đã gấp trước (rẻ) rồi mới tính vị trí (đắt) */
export function transcriptMatches(lines: Line[], q: SearchQuery | null): TMatch[] {
  const out: TMatch[] = []; if (!q || !q.needle) return out;
  lines.forEach((l, i) => {
    const s = String(l[1] || ''); const hay = q.folded ? foldVi(s.normalize('NFC')) : s.normalize('NFC').toLowerCase();
    if (!hay.includes(q.needle)) return;
    for (const [start, end] of findAll(s, q)) out.push({ line: i, start, end });
  });
  return out;
}
/** Thay mọi chỗ khớp trong các dòng (tại chỗ). Dòng mà thay xong thành rỗng thì giữ nguyên. Trả các thay đổi và số chỗ đã thay. */
export function replaceIn(lines: Line[], q: SearchQuery, rep: string, only?: TMatch): { changes: Change[]; count: number } {
  const byLine = new Map<number, TMatch[]>();
  for (const m of only ? [only] : transcriptMatches(lines, q)) { const a = byLine.get(m.line) || []; a.push(m); byLine.set(m.line, a); }
  const changes: Change[] = []; let count = 0;
  for (const [i, ms] of byLine) {
    const l = lines[i]; const src = String(l[1] || '').normalize('NFC'); let out = ''; let at = 0;
    for (const m of ms) { out += src.slice(at, m.start) + rep; at = m.end; }
    const next = cleanText(out + src.slice(at)); if (!next || next === l[1]) continue;
    changes.push({ ref: l, before: snapshot(l) }); l[1] = next; mark(l, EDIT_TEXT); count += ms.length;
  }
  return { changes, count };
}
function bar(n: any) { return ui.tBar && ui.tBar.id === n.id ? ui.tBar : null; }
// Thanh Tìm/Thay tìm và thay theo cả cụm đã gõ, không tách từ như ô tìm ghi chú (#235)
/** Lời thoại sắp đổi số dòng khi đang ghi (#287): thanh tìm vẫn đứng ở chỗ khớp cũ */
export function keepMatch(n: any, change: () => void) {
  barMatches(n); change(); barMatches(n);
}
function barQuery() { return ui.tBar ? searchQuery(ui.tBar.q, true) : null; }
/** Mọi chỗ khớp của thanh tìm. Đang xem bản dịch thì tìm cả trong bản dịch (#287); trong một dòng, bản gốc đứng trước */
export function barMatches(n: any): TMatch[] {
  const b = bar(n); if (!b) return [];
  const orig: string[] = n.transcript.map((l: Line) => l[1]); const tr: string[] = trView(n) === 'orig' ? [] : n.transcript.map((l: Line) => lineTranslation(l)?.t || '');
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((s, i) => s === y[i]);
  const was = found && found.id === n.id && found.q === b.q ? found : null; if (was && same(was.orig, orig) && same(was.tr, tr)) return was.out;
  const q = searchQuery(b.q, true); const find = (x: string[]) => transcriptMatches(x.map(s => ['', s] as Line), q); const inTr = find(tr).map(m => ({ ...m, tr: true as const }));
  const out = inTr.length ? [...find(orig), ...inTr].sort((x, y) => x.line - y.line) : find(orig);
  found = { id: n.id, q: b.q, orig, tr, out, lines: [...n.transcript] }; if (was) b.cur = stay(was, b.cur, n.transcript, out); return out;
}
/** Danh sách vừa đổi (một dòng có bản dịch, thêm hay bỏ dòng, đổi cách xem): số thứ tự mới của chỗ khớp đang chọn. cur chỉ là số thứ tự, giữ nguyên thì nút Thay sửa
    nhầm dòng khác. Chỗ khớp đó không còn thì chọn chỗ khớp kế tiếp */
function stay(was: NonNullable<typeof found>, cur: number, lines: Line[], out: TMatch[]): number {
  const m = was.out[Math.min(cur, was.out.length - 1)]; if (!m) return cur;
  let line = lines.indexOf(was.lines[m.line]!); if (line < 0) line = m.line;
  const at = (x: TMatch) => [x.line, x.tr ? 1 : 0, x.start]; const mine = [line, m.tr ? 1 : 0, m.start];
  const k = out.findIndex(x => { const a = at(x); const i = a.findIndex((v, j) => v !== mine[j]); return i < 0 || a[i]! > mine[i]!; });
  return k < 0 ? Math.max(0, out.length - 1) : k;
}
/** Lượt tìm gần nhất. Mỗi dòng vẽ ra hỏi lại một lần (barCurLine), tìm lại cả lời thoại dài mỗi lần thì gõ ở ô Tìm bị chậm */
let found: { id: string; q: string; orig: string[]; tr: string[]; out: TMatch[]; lines: Line[] } | null = null;
/** Thay chỉ sửa bản gốc: bản dịch do model viết, sửa bản gốc thì app dịch lại */
const onlyOriginal = () => toast(t('transcript.find.origOnly'), 'info', 4000);
/** Dòng của chỗ khớp đang chọn (tLine tô nền), -1 nếu không có */
export function barCurLine(n: any) { const b = bar(n); if (!b) return -1; const ms = barMatches(n); return ms.length ? ms[Math.min(b.cur, ms.length - 1)].line : -1; }
function syncHighlight(n: any) {
  const q = barQuery(); ui.tFind = q ? { id: n.id, sq: q, line: -1 } : (ui.tFind && ui.tFind.id === n.id && ui.tBar ? null : ui.tFind);
}
/** Phần tử có focus trước khi mở thanh tìm */
let findFrom: HTMLElement | null = null;
export function openFindBar(noteId: string) {
  const n = noteById(noteId); if (!n) return;
  // Mở từ kết quả tìm (#/note/<id>?q=…): điền từ đầu tiên của từ khoá (cụm trong ngoặc kép là một từ). Cả câu nhiều từ
  // hiếm khi đứng liền nhau trong lời thoại, thanh tìm theo cụm sẽ báo 0 chỗ khớp (#235)
  if (!bar(n)) { const el = document.activeElement as HTMLElement | null; findFrom = el?.closest('#view') && el.id !== 'view' ? el : null; }
  if (!bar(n)) found = null;
  if (!bar(n)) ui.tBar = { id: n.id, q: ui.tFind && ui.tFind.id === n.id ? queryTerms(ui.tFind.sq.text)[0] : '', rep: '', cur: 0, offer: '' };
  ui.chatOpen = false; ui.editorPane = 'side';
  syncHighlight(n); render();
  const q = $('#t-find-q') as HTMLInputElement | null; if (q) { q.focus(); q.select(); }
}
export function closeFindBar() {
  if (!ui.tBar) return; const id = ui.tBar.id; ui.tBar = null;
  if (ui.tFind && ui.tFind.id === id) ui.tFind = null;
  const from = findFrom; findFrom = null;
  // Cửa sổ hẹp: mở thanh tìm đã chuyển sang tab Lời thoại, đang gõ ghi chú thì về lại tab ghi chú
  if (from?.isConnected && from.closest('.rl .pane-notes')) ui.editorPane = 'notes';
  render(); const b = $('.pane-head [data-action="t-find-open"]') as HTMLElement | null; if (b) { b.focus(); return; }
  // Màn đang ghi không có nút tìm (#329): về chỗ đứng trước đó, không còn thì về câu đang nói, hay dòng đang đứng khi đọc lại
  for (const el of [from?.isConnected ? from : null, $('#rl-now'), $('#transcript-list .t-line[tabindex="0"]')] as (HTMLElement | null)[]) { if (el) focusWith(el, usingKeyboard()); if (el && el === document.activeElement) return; }
}
/** Gõ ô Tìm hoặc ô Thay bằng */
export function findInput(el: HTMLInputElement) {
  const b = ui.tBar; if (!b) return; const n = noteById(b.id); if (!n) return;
  if (el.dataset.tfind === 'q') { b.q = el.value; b.cur = 0; b.offer = ''; syncHighlight(n); render(); revealCur(n, false); }
  else b.rep = el.value;
}
function revealCur(n: any, focusLine: boolean) {
  const ms = barMatches(n); if (!ms.length) return;
  const m = ms[Math.min(ui.tBar.cur, ms.length - 1)]; const { line } = ensureLine(n, m.line);
  if (line) { line.scrollIntoView({ block: 'nearest' }); if (focusLine) focusTLine(line, false); }
}
export function findStep(dir: 1 | -1) {
  const b = ui.tBar; if (!b) return; const n = noteById(b.id); if (!n) return;
  const ms = barMatches(n); if (!ms.length) return;
  b.cur = (Math.min(b.cur, ms.length - 1) + dir + ms.length) % ms.length; render(); revealCur(n, false);
}
export function replaceOne() {
  const b = ui.tBar; if (!b) return; const n = noteById(b.id); const q = barQuery(); if (!n || !q) return;
  if (editBlocked(n.id)) { blockedToast(); return; }
  const ms = barMatches(n); if (!ms.length) return;
  const m = ms[Math.min(b.cur, ms.length - 1)]!; if (m.tr) { onlyOriginal(); return; }
  const { changes, count } = replaceIn(n.transcript, q, b.rep, m);
  if (!count) { toast(t('transcript.find.emptyLine'), 'info', 3000); return; }
  touched(n, changes.length); save(); render(); revealCur(n, false);
  toast(t('transcript.find.replacedOne'), 'success', 3200, () => undoChanges(n.id, changes));
}
export function replaceAll() {
  const b = ui.tBar; if (!b) return; const n = noteById(b.id); const q = barQuery(); if (!n || !q) return;
  if (editBlocked(n.id)) { blockedToast(); return; }
  const { changes, count } = replaceIn(n.transcript, q, b.rep);
  if (!count) { if (barMatches(n).some(m => m.tr)) onlyOriginal(); else toast(t('transcript.find.none'), 'info', 2500); return; }
  touched(n, changes.length); save();
  const word = cleanText(b.rep);
  b.cur = 0; b.offer = count >= VOCAB_MIN && word && !inVocab(word) ? word : '';
  render();
  toast(t('transcript.find.replacedAll', { count, lines: changes.length }), 'success', 3200, () => undoChanges(n.id, changes));
}

/* ---------- Học từ chỗ sửa: thêm từ vào từ vựng của whisper (recording.vocab, gửi làm prompt) ---------- */
function vocabList() { return String(recCfg().vocab || '').split('\n').map(x => x.trim()).filter(Boolean); }
export function inVocab(word: string) { const w = word.toLowerCase(); return vocabList().some(x => x.toLowerCase() === w); }
export function addVocab(word: string) {
  const w = cleanText(word); if (!w) return false;
  if (ui.tBar) ui.tBar.offer = '';
  if (inVocab(w)) { render(); return false; }
  recCfg().vocab = [...vocabList(), w].join('\n'); save(); render();
  toast(t('transcript.find.vocabAdded', { word: esc(w), count: vocabList().length }), 'success', 3500);
  return true;
}
