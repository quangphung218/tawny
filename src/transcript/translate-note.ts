import { joinText } from '../core/cjk';
import { $ } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { usedTrackLang } from '../data/meeting-lang';
import { keepWords, namesIn, wordsFor } from '../data/terms';
import { noteById } from '../data/query';
import { onSaved, save } from '../data/save';
import type { Note, TranscriptLine } from '../data/types';
import { models, onModels, setList } from '../desktop/model-status';
import { modelErrText, sizeText } from '../desktop/model-text';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { bridge, type WModelRow } from '../platform/bridge';
import { proc } from '../processing';
import { patchTrBar, patchTrLine } from '../screens/transcript-tr';
import { trackOf } from './channels';
import { diarizeRunning } from './diarize';
import { liveTailBusy } from './live';
import { gaveUp, willRun } from './queue';
import { BEFORE, newAskId } from './translate';
import { differsFromCaption, forModel, lineTranslation, needsTranslation, pieces, targetOf, trReady } from './translated';
import { whisperBusy, whisperRunning } from './whisper';
import { langCode } from './whisper-lang';

/* =====================================================================
   DỊCH LỜI THOẠI SAU CUỘC HỌP (#287 mục 3). Chạy nền, một ghi chú một lúc, một câu mỗi request.
   1. Ghi chú có n.tr.on và còn dòng chưa có bản dịch đúng với chữ hiện tại thì được dịch: lần đầu là mọi dòng, về sau là đúng các dòng đã đổi.
      Bản dịch lưu theo lô vào từng dòng, nên app thoát giữa chừng thì lần mở sau dịch tiếp từ chỗ đã lưu.
   2. Chờ khi đang ghi, đang chép lời, tách người nói hay tóm tắt (một GPU), và khi lời thoại của ghi chú còn sắp được chép lại. Bản ghi mới bắt đầu
      thì câu đang dịch bị huỷ ngay (yieldTranslate), hết ghi thì dịch lại câu đó.
   3. Trước khi ghi kết quả thì kiểm ghi chú còn trong state và dòng còn đúng chữ đã gửi: ghi chú có thể vừa bị xoá, chép lại hay thay bằng bản
      sao lưu trong lúc chờ model.
   ===================================================================== */
const WAIT_MS = 2000;
/** Lưu mỗi chừng này trong lúc dịch: app thoát đột ngột thì mất tối đa từng này công dịch */
const SAVE_MS = 5000;
/** Chờ sau lần lưu cuối rồi mới xem có dòng nào cần dịch: các bước sau dừng ghi lưu nhiều lần liên tiếp */
const SETTLE_MS = 1200;
/** Một dòng không có câu trả lời chừng này lần thì bỏ qua trong phiên, hiện bản gốc, và dịch dòng sau */
const MAX_MISS = 3;
/** Chừng này dòng khác nhau bị bỏ qua liên tiếp thì lỗi ở server hay máy, không ở dòng: thôi ghi chú này trong phiên */
const MAX_SKIP = 3;
const RETRY_MS = 500;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const row = (): WModelRow | null => models.list?.translate || null;
/** Máy này dịch được: bản desktop có llama-server. Chưa đọc danh sách model thì coi như có */
export const canTranslateNotes = () => !!bridge()?.translate && (!models.list || !!models.list.translate);
/** Lượt tải model đang mất mạng: tiến trình chính tự tải tiếp khi có mạng */
const retrying = (r: WModelRow | null) => r?.error === 'network' || r?.error === 'stalled';
const ready = () => !!bridge()?.translate && row()?.state === 'ready';
const alive = (n: Note) => noteById(n.id) === n;
/** Số lần dòng không có câu trả lời, tính theo chữ của dòng: sửa dòng thì thử lại */
const tries = new WeakMap<TranscriptLine, { s: string; k: number }>();
/** Dòng đã bị bỏ qua ở lần trước: lần này dịch sau cùng, để ba dòng hỏng liền nhau không chặn các dòng phía sau mãi */
const late = new WeakSet<TranscriptLine>();
const todo = (l: TranscriptLine) => { const x = tries.get(l); return needsTranslation(l) && !(x && x.s === l[1] && x.k >= MAX_MISS); };
const pending = (n: Note) => n.transcript.filter(todo);

/** Ghi chú đang dịch, và số dòng đã xong trên tổng số dòng có chữ */
let now: { n: Note; ask: number; cut: boolean } | null = null;
let running = false; let timer: ReturnType<typeof setTimeout> | null = null;
/** Server không chạy được: không tự thử lại ghi chú này trong phiên, người dùng bấm Dịch thì thử lại */
const failed = new WeakSet<Note>();
/** Số dòng vừa bị bỏ qua liên tiếp */
const skips = new WeakMap<Note, number>();

const wants = (n: Note) => !!n.tr?.on && !n.tr.stopped && !failed.has(n) && n.transcript.some(todo);
/** Lời thoại của ghi chú còn sắp đổi: đang ở hàng chờ chép lời, hay hộp Xem lại đang mở */
const unsettled = (n: Note) => (!!n.whisperQueue && willRun(n) && !gaveUp(n)) || whisperRunning(n.id) || liveTailBusy(n.id) || diarizeRunning(n.id) || ui.reviewing?.id === n.id;
/** GPU hay lời thoại đang bận việc khác */
const busy = () => rec.active || rec.starting || whisperBusy() || !!proc.noteId || state.notes.some(x => whisperRunning(x.id) || liveTailBusy(x.id) || diarizeRunning(x.id));

/** wait: còn dòng cần dịch nhưng đang nhường việc khác */
export type TrState = 'none' | 'loading' | 'wait' | 'work' | 'stopped';
/** Việc dịch của ghi chú, để vẽ dòng trạng thái và mục trong menu */
export function trState(n: Note): { state: TrState; done: number; total: number; pct: number; /** lỗi mạng của lượt tải model */ offline?: string } {
  const all = n.transcript.filter(l => /\p{L}/u.test(l[1])); const left = pending(n).length; const r = row();
  const base = { done: all.length - left, total: all.length, pct: r?.sizeMB ? Math.min(100, Math.floor(r.have / (r.total || r.sizeMB * 1e6) * 100)) : 0 };
  // Đã thôi giữa chừng: phần đã dịch xem được, kèm nút Dịch tiếp. Dòng bị bỏ qua không tính là đã dịch
  if (left && n.tr?.on && failed.has(n) && trReady(n)) return { state: 'stopped', ...base, done: all.filter(l => !needsTranslation(l)).length };
  if (!left || !n.tr?.on || failed.has(n)) return { state: 'none', ...base };
  if (n.tr.stopped) return { state: 'stopped', ...base };
  if (ready()) return { state: now?.n === n ? 'work' : 'wait', ...base };
  return retrying(r) ? { state: 'loading', ...base, offline: r!.error! } : { state: r?.state === 'downloading' ? 'loading' : 'none', ...base };
}

/** Xem lại có gì để dịch không. Gọi sau mỗi lần lưu, khi model đổi trạng thái, và lúc mở app */
export function kickTranslate(ms = SETTLE_MS) {
  if (running || !bridge()?.translate) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; if (ready() && state.notes.some(wants)) void run(); }, ms);
}
/** Bản ghi mới bắt đầu: huỷ câu đang dịch ngay và trả server */
export function yieldTranslate() { cut(); if (running) bridge()?.translate?.stop('note'); }
function cut() { if (now && now.ask) { now.cut = true; bridge()?.translate?.abort(now.ask); } }

async function run() {
  running = true; const api = bridge()!.translate!; let held = false;
  const release = () => { if (held) { held = false; api.stop('note'); } };
  try {
    while (ready()) {
      const n = state.notes.find(x => wants(x) && !unsettled(x));
      if (!n) { if (!state.notes.some(wants)) return; release(); await sleep(WAIT_MS); continue; }
      if (busy()) { release(); await sleep(WAIT_MS); continue; }
      held = true;
      if (!(await api.start('note').catch(() => false))) {
        // Vừa có bản ghi mới hay vừa hết việc thì server dừng theo yêu cầu, không phải lỗi
        await sleep(RETRY_MS);
        if (busy() || !alive(n) || !wants(n) || !ready() || (await api.start('note').catch(() => false))) continue;
        giveUp(n); patchTrBar(n); continue;
      }
      await runNote(n);
    }
  } finally { now = null; running = false; release(); }
}

async function runNote(n: Note) {
  // Lời thoại vừa được thay gần hết (chép lại): tới khi dịch xong lần này thì chưa có công tắc cách xem
  if (n.tr!.done && pending(n).filter(l => !lineTranslation(l)).length > n.transcript.length / 2) delete n.tr!.done;
  now = { n, ask: 0, cut: false }; let last = Date.now(); let dirty = false; patchTrBar(n);
  const store = () => { if (dirty && alive(n)) save(); dirty = false; last = Date.now(); };
  while (alive(n) && wants(n) && !busy() && !unsettled(n) && ready()) {
    const line = n.transcript.find(l => todo(l) && !late.has(l)) || n.transcript.find(todo)!; const text = line[1];
    const names = () => JSON.stringify(wordsFor(text, keepWords(n))); const was = names();
    now.cut = false; const tr = await translateLine(n, line);
    // Chưa có câu trả lời thì không ghi gì, và về run() để xin lại server: một bản ghi ngắn vừa xen vào thì server đã dừng (yieldTranslate).
    // Bị huỷ không phải lỗi
    if (tr === null) { if (!now.cut) missed(n, line, text); if (!failed.has(n)) await sleep(RETRY_MS); break; }
    skips.delete(n);
    if (!alive(n) || !n.transcript.includes(line)) continue; // chữ vừa đổi thì bản dịch này không khớp nữa, dòng được dịch lại
    setTr(line, text, tr, n); if (names() !== was) redo(line); // danh sách tên đổi trong lúc chờ: câu này dịch theo danh sách cũ
    dirty = true; patchTrLine(n, line); patchTrBar(n, true);
    if (Date.now() - last >= SAVE_MS) store();
  }
  now = null;
  // Phụ đề chỉ để đánh dấu dòng khác: dịch hết rồi thì bỏ, vì phần này nằm trong file nhỏ được ghi lại mỗi lần gõ (data/notes-store.ts)
  if (alive(n) && n.tr && !failed.has(n) && !n.transcript.some(todo) && !n.tr.done) { n.tr.done = true; delete n.tr.open; delete n.captions; dirty = true; }
  store(); if (alive(n)) patchTrBar(n);
}
/** Dòng này không có câu trả lời. Còn dòng khác dịch được thì chỉ bỏ qua dòng này */
function missed(n: Note, l: TranscriptLine, s: string) {
  const was = tries.get(l); const k = (was?.s === s ? was.k : 0) + 1; tries.set(l, { s, k }); if (k < MAX_MISS) return;
  const row = (skips.get(n) || 0) + 1; skips.set(n, row);
  if (n.transcript.some(todo) ? row >= MAX_SKIP : !n.transcript.some(lineTranslation)) giveUp(n);
}
function giveUp(n: Note) {
  failed.add(n); if (n.tr && !n.tr.done && n.transcript.some(l => lineTranslation(l)?.t)) { n.tr.open = true; save(); }
  toast(t('transcript.tr.failed'), 'error', 6000);
}
/** Dịch lại dòng này. Bản cũ vẫn hiện tới khi có bản mới, vì có thể chưa dịch lại được: model đã xoá, đang ghi, mất mạng */
function redo(l: TranscriptLine) { l[5] = { ...l[5]!, old: 1 }; }
/** Ghi bản dịch vào phần tử thứ 6; các phần tử thiếu ở giữa là null, như JSON đọc lại */
function setTr(l: TranscriptLine, s: string, tr: string, n: Note) {
  const was = !n.captions && l[5]?.c; // phụ đề đã bỏ: dòng được dịch lại giữ dấu cũ
  const a = l as unknown[]; while (a.length < 5) a.push(null);
  a[5] = { s, t: tr, ...(was || differsFromCaption(l, tr, n.captions) ? { c: 1 } : {}) };
}

/** Bản dịch của dòng. '' khi model không dịch được; null khi chưa có câu trả lời (bị huỷ, server không chạy hay quá lâu) */
async function translateLine(n: Note, line: TranscriptLine): Promise<string | null> {
  const words = keepWords(n); const i = n.transcript.indexOf(line); const before = n.transcript.slice(Math.max(0, i - BEFORE), i).map(l => l[1]);
  const track = usedTrackLang(n, trackOf(line) || 'them', line[2] ?? 0) || langCode(n.whisper?.lang); const to = targetOf(line[1], namesIn(line[1], words), track);
  const out: string[] = [];
  for (const part of pieces(line[1])) {
    if (!/\p{L}/u.test(part)) { out.push(part); continue; }
    // Câu trước đôi khi làm model nhỏ dịch cả câu trước: hỏng thì thử lại một lần, không kèm câu trước
    let got = await ask(part, before, words, to); if (got === '' && before.length) got = await ask(part, [], words, to);
    if (!got) return got;
    out.push(got);
  }
  return out.reduce(joinText, '');
}
async function ask(text: string, before: string[], words: string[], to: 'vi' | 'en'): Promise<string | null> {
  if (now?.cut) return null;
  const id = newAskId(); if (now) now.ask = id; const { names, alias = [] } = wordsFor(text, words); const m = forModel(text, to);
  try { return await bridge()!.translate!.line({ id, text: m.text, before, to, names, ...(alias.length || m.days.length ? { alias: [...alias, ...m.days] } : {}), note: true }); } catch { return null; } finally { if (now?.ask === id) now.ask = 0; }
}

/* ---------- Người dùng bấm ---------- */
/** Menu của lời thoại: Dịch, Dịch tiếp. Chưa có model thì hỏi tải, như nút dịch lúc ghi */
export function translateNote(n: Note) {
  const r = row(); const api = bridge()?.whisperModels; if (!r || !api) return;
  const go = () => { failed.delete(n); skips.delete(n); const open = trReady(n) && !n.tr?.done; n.tr = { ...n.tr, on: true, ...(open ? { open: true as const } : {}) }; delete n.tr.stopped; for (const l of n.transcript) { if ((tries.get(l)?.k || 0) >= MAX_MISS) late.add(l); tries.delete(l); if (lineTranslation(l)?.t === '') redo(l); } save(); patchTrBar(n); kickTranslate(0); };
  if (r.state === 'ready') { go(); return; }
  const get = () => { getting = true; go(); void api.download(r.id).then(setList); };
  if (r.state !== 'none') { get(); return; }
  confirmModal({ title: t('recording.translate.getTitle'), text: t('transcript.tr.getText', { size: sizeText(r.sizeMB * 1e6) }), okLabel: t('transcript.tr.getOk'), onOk: get });
}
export function stopNoteTranslate(n: Note) {
  if (!n.tr?.on) return;
  n.tr.stopped = true; if (now?.n === n) cut();
  // Dừng khi model còn đang tải: phần đã tải còn nguyên, lần sau tải tiếp
  if (getting && (row()?.state === 'downloading' || retrying(row()))) { getting = false; void bridge()!.whisperModels!.pause(row()!.id).then(setList); }
  save(); patchTrBar(n);
}
/** Danh sách tên vừa đổi: các dòng có tên này mà bản dịch chưa giữ đúng thì dịch lại */
export function termChanged(n: Note, word: string) {
  for (const l of n.transcript) {
    const x = lineTranslation(l); if (!x) continue;
    const w = wordsFor(l[1], [word]); if ((w.names.length || w.alias?.length) && !namesIn(x.t, [word]).length) redo(l);
  }
}
/** Vừa bỏ một tên. was: keepWords trước khi bỏ. Bỏ "Trần Quốc Dũng" thì "Dũng" cũng thôi được giữ, nên dòng chỉ gọi "Dũng" cũng dịch lại */
export function termDropped(n: Note, was: string[]) {
  const now = new Set(keepWords(n)); const gone = was.filter(x => !now.has(x));
  for (const l of n.transcript) { if (!lineTranslation(l)) continue; const w = wordsFor(l[1], gone); if (w.names.length || w.alias?.length) redo(l); }
}

/** Lượt tải model do màn ghi chú bắt đầu */
let getting = false; let was = '';
onModels(() => {
  const r = row(); const s = `${r?.state}:${r?.error || ''}`;
  if (getting && r?.state === 'ready') getting = false;
  if (getting && r?.error && !retrying(r)) { getting = false; toast(modelErrText(r.error), 'error', 6000); }
  if (s !== was) { was = s; kickTranslate(0); const n = shownNote(); if (n) patchTrBar(n); return; }
  const el = $('#t-tr [data-tr-status]'); const n = el && shownNote(); if (n && trState(n).state === 'loading') patchTrBar(n, true);
});
const shownNote = (): Note | null => { const id = ($('#t-tr') as HTMLElement | null)?.dataset.note; return id ? (noteById(id) as Note) || null : null; };
export function initNoteTranslate() { onSaved(() => kickTranslate()); kickTranslate(); }
