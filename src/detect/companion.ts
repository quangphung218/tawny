import { BROWSERS, detectCfg } from '../config/detect';
import { recCfg } from '../config/recording';
import { $ } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { noteById } from '../data/query';
import { saved, saving } from '../data/save';
import { diskWarn, noteUnsaved, onUnsaved } from '../data/unsaved';
import type { Note } from '../data/types';
import { enhance } from '../ai/summary';
import { isLocalSummary } from '../ai/local-summary';
import type { DoneKind } from '../desktop/notify';
import { closeModal } from '../overlays/modal';
import { type AfterState, bridge, type PopupLine, type PopupView, type StopState, type TrayCompanion, type WindowFront } from '../platform/bridge';
import { proc } from '../processing';
import { media, micGoneClose, recLevels } from '../recording/capture';
import { lineName, lineVoice } from '../recording/line-voice';
import { translating } from '../recording/live-translate';
import { openNote } from '../router';
import { t } from '../i18n';
import { liveTailBusy } from '../transcript/live';
import { lineTr } from '../transcript/translate';
import { whisperRunning, whisperTranscribe } from '../transcript/whisper';
import { cardFloats, det, nextMeeting, popupAction } from './index';
import { VoiceMeter } from './voices';

/* =====================================================================
   CỬA SỔ NỔI TRONG VÀ SAU KHI GHI (#328). Thẻ hỏi ghi vẫn ở detect/index.ts; từ lúc bắt đầu ghi thì file này quyết:
   1. Đang ghi, cửa sổ chính mất focus FRONT_MS hoặc ẩn: hiện lời thoại trực tiếp. Quay lại cửa sổ chính: ẩn.
   2. App họp nhả micro (det.end): hiện câu hỏi kết thúc, kể cả khi cửa sổ chính ở trước hay người dùng đã ẩn.
   3. Micro bị ngắt mà vẫn ghi người khác (rec.micGone, #361): báo tới khi người dùng đóng hoặc micro ghi lại được. Hết cả nguồn âm thanh thì
      bản ghi dừng. Mọi lần tự dừng (#366): nói lý do (STOP_STATE) thay cho "Đang viết biên bản", ở lại tới khi người dùng bấm.
   4. Dừng ghi lúc cửa sổ này đang hiện: đi tiếp với "Đang viết biên bản" rồi kết quả, thay cho thông báo macOS của notifyDone.
   5. Chưa lưu được xuống đĩa (#405): báo trong lúc ghi, kể cả khi người dùng đã ẩn cửa sổ này. Sau khi dừng, 'unsaved' thay mọi kết quả
      tới khi ghi chú và file ghi âm đã ở trên đĩa.
   Mức âm đo bằng hẹn giờ TICK_MS (không theo requestAnimationFrame), chỉ khi cửa sổ đang hiện.
   ===================================================================== */
/** Cửa sổ chính mất focus lâu hơn chừng này thì hiện: đổi app rồi quay lại ngay thì không nháy */
export const FRONT_MS = 800;
export const TICK_MS = 100;
/** Nhắc báo mọi người trong chừng này giây đầu */
const REMIND_SEC = 10;
/** Không còn bước nào chạy trong chừng này mà chưa ai báo kết quả: tự kết luận theo ghi chú */
const SETTLE_MS = 2000;
const MAX_LINES = 200;

/** Vì sao bản ghi dừng (recStop). 'user': người dùng bấm dừng, bỏ ghi chú vào thùng rác hay xoá dữ liệu; còn lại là app tự dừng */
export type StopReason = 'user' | 'mic-lost' | 'both-lost' | 'recorder-error' | 'max-length' | 'silence' | 'calendar' | 'sleep';
const STOP_STATE: Record<Exclude<StopReason, 'user'>, StopState> = {
  'mic-lost': 'lost-mic', 'both-lost': 'lost-both', 'recorder-error': 'stop-error', 'max-length': 'stop-max', silence: 'stop-silence', calendar: 'stop-calendar', sleep: 'stop-sleep',
};
const selfStopped = (a: After) => (Object.values(STOP_STATE) as AfterState[]).includes(a.state);

interface After { id: string; state: AfterState; line: string; kept: '' | 'audio' | 'all'; step: number; redo: '' | 'summary' | 'transcript'; idle: number; sure?: boolean }
/** front: cửa sổ chính đang ở trước. hidden: ghi chú mà người dùng đã ẩn cửa sổ này. stopped: ghi chú vừa dừng ghi, người dùng chưa đóng kết quả. on: cửa sổ đang hiện do file này.
    app: tên app của bản ghi bắt đầu từ thẻ. last: kết quả gần nhất, mở lại được từ menu biểu tượng. */
export const comp = {
  front: true, hidden: '', stopped: '', disk: '' as ReturnType<typeof diskWarn>, on: false, app: { id: '', name: '' }, after: null as After | null, last: null as { id: string; state: AfterState; redo: After['redo'] } | null,
  view: '', live: '', lines: '', meter: new VoiceMeter(), timer: null as ReturnType<typeof setInterval> | null, every: 0, blur: null as ReturnType<typeof setTimeout> | null,
};
const api = () => bridge()?.popup;
const theme = (): 'light' | 'dark' => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/** Tiến trình chính báo cửa sổ chính có focus, mất focus hay ẩn */
export function setFront(s: WindowFront) {
  if (comp.blur) { clearTimeout(comp.blur); comp.blur = null; }
  const set = (front: boolean) => { comp.front = front; syncCompanion(); };
  if (s === 'blur' && comp.front) comp.blur = setTimeout(() => { comp.blur = null; set(false); }, FRONT_MS); else if (s !== 'blur') set(s === 'front');
}
// Dừng ở cửa sổ chính rồi sang app khác mà bản ghi chưa lưu được: cửa sổ nổi vẫn phải nói
onUnsaved(() => {
  const id = comp.stopped;
  if (api() && !rec.active && !comp.after && id && noteUnsaved(id)) comp.after = { id, state: 'busy', line: '', kept: '', step: 0, redo: '', idle: 0 };
  syncCompanion();
});
export function initCompanion() { bridge()?.window?.onFront?.(setFront); }

/** Đang hỏi ghi trên cửa sổ nổi hay vừa bấm Ghi lại: thẻ giữ cửa sổ. Hỏi bằng thông báo macOS thì không */
const asking = () => cardFloats() || !!det.hold;
/** Nội dung cần hiện lúc này; null là ẩn */
function wanted(): PopupView | null {
  if (rec.active) {
    const disk = diskWarn(); if (!disk) comp.disk = '';
    // comp.disk: cảnh báo đĩa mà người dùng đã thấy lúc bấm Ẩn
    if (!det.end && (comp.front || (comp.hidden === rec.noteId && rec.micGone !== 'warn' && disk === comp.disk))) return null;
    const n = noteById(rec.noteId); const mine = comp.app.id === rec.noteId; const app = mine ? comp.app.name : ''; const next = nextMeeting()?.title;
    return {
      kind: 'bar', title: (n?.calendar ? [app || n.meetApp, n.title].filter(Boolean).join(' · ') : n?.title) || '',
      // Chưa có model, hay chép trực tiếp vừa lỗi: chữ chỉ có sau khi dừng, không báo "Đang nghe…"
      live: n?.tsource !== 'whisper-pending' || !!media.live?.session.ok, other: rec.micGone ? 'them' : rec.other || '', quiet: !!rec.otherWarn && !rec.paused, end: det.end || '', note: rec.noteId || '', ...(next ? { next } : {}),
      // Cửa sổ chính có thể đang ẩn: cảnh báo micro im lặng (recording/mic-warn.ts) phải hiện cả ở đây
      warn: rec.micGone === 'warn' ? 'lost' : rec.mode === 'real' && !rec.paused ? rec.micWarn || '' : '', remind: mine && recCfg().consentAsk && rec.seconds < REMIND_SEC, ...(translating() ? { tr: true } : {}), ...(disk ? { disk } : {}), theme: theme(),
    };
  }
  const a = comp.after; const n = a && noteById(a.id);
  if (!a || !n || comp.front) return null;
  const s = shownState(a);
  return { kind: 'after', state: s, title: n.title || '', line: a.line, kept: a.kept, step: a.step, ...(s === 'unsaved' && selfStopped(a) ? { why: a.state as StopState } : {}), theme: theme() };
}

/** Kết quả chỉ được báo khi ghi chú đã ở trên đĩa: chưa lưu được thì nói vậy, đang ghi xuống đĩa thì chờ biết kết quả */
function shownState(a: After): AfterState {
  if (noteUnsaved(a.id)) return 'unsaved';
  if (!a.sure && a.state !== 'failed' && !selfStopped(a) && saving()) return 'busy';
  a.sure = true; return a.state;
}
/** Gọi sau mỗi lần vẽ, mỗi lần đổi focus và theo nhịp khi đang hiện: chỉ gửi phần đã đổi */
export function syncCompanion() {
  const p = api(); if (!p) return;
  if (rec.active) comp.after = null; else if (comp.after && !noteById(comp.after.id)) comp.after = null;
  // Người dùng đã về cửa sổ chính: kết quả coi như đã xem, rời đi lần sau không hiện lại
  if (comp.front && comp.after && comp.after.state !== 'busy' && !noteUnsaved(comp.after.id)) comp.after = null;
  if (!rec.active && asking()) { quiet(); comp.on = false; return; }
  const v = wanted();
  if (!v) {
    // Đang viết mà cửa sổ chính ở trước: vẫn theo dõi, việc xong hay bị huỷ ở đó thì bỏ
    if (comp.after) every(500); else quiet();
    if (comp.on) { comp.on = false; det.popup = false; p.hide(); } return;
  }
  const key = JSON.stringify(v);
  if (!comp.on) { comp.on = true; det.popup = true; comp.view = comp.live = comp.lines = ''; comp.meter = new VoiceMeter(); }
  if (key !== comp.view) { comp.view = key; p.onAction(popupAction); p.show(v); }
  if (v.kind === 'bar') { sendLines(); sendLive(); every(TICK_MS); } else every(500);
}
function every(ms: number) { if (comp.timer && comp.every === ms) return; quiet(); comp.every = ms; comp.timer = setInterval(tick, ms); }
function quiet() { if (comp.timer) { clearInterval(comp.timer); comp.timer = null; } }
function tick() { if (!rec.active) settle(); syncCompanion(); }

/** Một nhịp đo của bản ghi đang chạy (dùng cả ở recording/live-stage.ts) */
export function liveVoice(meter: VoiceMeter, now = Date.now()) {
  return meter.step(recLevels(), { both: rec.other === 'on', paused: !!rec.paused, pending: !!media.live?.session.pending }, now);
}
function sendLive() {
  const v = { seconds: rec.seconds, paused: !!rec.paused, ...liveVoice(comp.meter) };
  const key = JSON.stringify(v); if (key === comp.live) return;
  comp.live = key; api()!.live(v);
}
/** Chỉ câu đã chép xong, không có chữ xem trước. Đổi tên, đổi người nói hay có bản dịch thì gửi lại */
function sendLines() {
  const n = noteById(rec.noteId); const all = n?.transcript || []; const last = all[all.length - 1]; const from = Math.max(0, all.length - MAX_LINES);
  const by = all.slice(from).map(l => { const x = lineTr(l); return { voice: lineVoice(l), who: lineName(n!, l), tr: x?.tr || '', ...(x?.wait ? { wait: true } : {}) }; });
  const key = `${rec.noteId}|${all.length}|${last ? last[1] : ''}|${by.map(b => b.voice + b.who + b.tr + (b.wait ? '…' : '')).join('|')}`; if (key === comp.lines) return;
  comp.lines = key;
  api()!.lines?.(all.slice(from).map((l, i): PopupLine => ({ id: from + i, text: l[1], t: Math.floor(l[2] || 0), ...by[i]!, note: rec.noteId || '' })));
}

/* ---------- Sau khi dừng ghi ---------- */
/** recStop vừa dừng bản ghi thật của ghi chú này. Chỉ đi tiếp khi cửa sổ nổi đang hiện: người dùng dừng ở cửa sổ chính thì xem tiếp ở đó.
    Tự dừng (reason khác 'user'): báo cả khi người dùng đã ẩn cửa sổ nổi hay vừa rời cửa sổ chính chưa đủ FRONT_MS;
    đang ở cửa sổ chính thì hộp thoại hay thông báo ở đó đã nói, syncCompanion bỏ kết quả này. */
export function companionStopped(n: Note | null | undefined, reason: StopReason) {
  comp.after = null; det.end = ''; det.run = null; comp.stopped = n?.id || '';
  if (!n || !api()) return;
  const why = reason === 'user' ? null : STOP_STATE[reason];
  if (why && comp.blur) { clearTimeout(comp.blur); comp.blur = null; comp.front = false; }
  if (!why && !comp.on) return;
  comp.after = { id: n.id, state: why || 'busy', line: '', kept: '', step: 0, redo: '', idle: 0 };
  if (why) { comp.last = { id: n.id, state: 'saved', redo: '' }; syncCompanion(); }
}
/** Còn bước nào của ghi chú này đang chạy: lưu file, chép đoạn cuối, chép lời, tóm tắt */
const working = (id: string) => !!media.stopping || proc.noteId === id || liveTailBusy(id) || whisperRunning(id);
function settle() {
  const a = comp.after; const n = a && noteById(a.id); if (!a || !n) return;
  if (selfStopped(a)) { if (!a.idle && !media.stopping && n.audio) { a.idle = 1; sayKept(a, n, 'audio'); } return; }
  if (a.state !== 'busy') return;
  // Đang tóm tắt (thanh xử lý không phải lượt chép lời) nghĩa là lời thoại đã xong
  if (!a.step && proc.noteId === a.id && n.transcript.length && !liveTailBusy(a.id) && !whisperRunning(a.id)) a.step = 1;
  a.idle = working(a.id) ? 0 : a.idle + 1;
  // Hộp Xem lại đang mở ở cửa sổ chính, hay không còn bước nào mà không ai báo (chờ model, tự tóm tắt đang tắt)
  if (a.idle && (ui.reviewing?.id === a.id || a.idle * 500 >= SETTLE_MS)) finish(a, n, whole(n) ? 'transcript' : 'saved');
}
/** Lời thoại đủ cả bản ghi. whisper-pending: chép trực tiếp dừng giữa chừng, mới có phần đầu */
const whole = (n: Note) => n.transcript.length > 0 && n.tsource !== 'whisper-pending';
function finish(a: After, n: Note, s: AfterState, redo: After['redo'] = '') {
  a.state = s; a.redo = redo; a.sure = false; a.step = s === 'notes' || s === 'transcript' ? 2 : a.step;
  a.line = s === 'notes' ? firstLine(n.enhanced?.summary) : s === 'saved' && n.audio && n.noSpeech === n.audio.id ? t('editor.t.noSpeech') : ''; a.kept = '';
  comp.last = { id: a.id, state: s, redo };
  if (s === 'failed' || s === 'saved') sayKept(a, n, redo !== 'transcript' && whole(n) ? 'all' : 'audio');
}
/** Chỉ nói "đã lưu" khi ghi chú đã ở trên đĩa */
function sayKept(a: After, n: Note, kept: After['kept']) {
  const s = a.state; void saved().then(ok => { if (ok && n.audio && comp.after === a && a.state === s) { a.kept = kept; syncCompanion(); } });
}
const firstLine = (s?: string) => (s || '').split('\n').map(x => x.trim()).find(Boolean) || '';

/** notifyDone gọi trước khi gửi thông báo macOS. Trả true khi cửa sổ nổi hiện kết quả này */
export function companionDone(n: Note, kind: DoneKind): boolean {
  // Tóm tắt nhanh khi chưa có AI (enhanceLocal) không phải biên bản do AI viết
  let s: AfterState = kind === 'summary' ? (isLocalSummary(n.enhanced) ? 'transcript' : 'notes') : kind === 'transcript' ? 'transcript' : 'failed';
  // Bản ghi không có lời nói: chép lại cùng file cũng cho cùng kết quả, nên không mời Thử lại
  if (kind === 'transcriptFail' && n.audio && n.noSpeech === n.audio.id) s = 'saved';
  const redo = s === 'saved' ? '' : kind === 'summaryFail' ? 'summary' : kind === 'transcriptFail' ? 'transcript' : '';
  comp.last = { id: n.id, state: s, redo };
  const a = comp.after; if (!a || a.id !== n.id || rec.active || !api()) return false;
  // Lý do dừng ở lại tới khi người dùng bấm; kết quả này báo bằng thông báo macOS. Bước sau bị lỗi thì lỗi và nút Thử lại thay lý do,
  // trừ khi mất micro (#361): đó vẫn là việc người dùng phải xử lý trước
  if (selfStopped(a) && (s !== 'failed' || a.state === STOP_STATE['mic-lost'] || a.state === STOP_STATE['both-lost'])) return false;
  // Người dùng đang ở cửa sổ chính thì thấy kết quả ở đó; đang có thẻ hỏi ghi cuộc họp sau thì để thông báo macOS báo
  if (comp.front || asking()) { if (!noteUnsaved(n.id)) comp.after = null; return false; }
  finish(a, n, s, redo); syncCompanion();
  return true;
}

function openResult(id: string) {
  comp.after = null; comp.stopped = ''; if (comp.last?.id === id) comp.last = null;
  const n = noteById(id); if (n) openNote(id, n.enhanced ? 'enhanced' : undefined);
  syncCompanion();
}
function retry(id: string, redo: After['redo']) {
  const n = noteById(id); if (!n || !redo) return;
  comp.last = null;
  // Hộp lỗi của chính lượt này còn mở ở cửa sổ chính: đóng, không để hai chỗ cùng mời thử lại
  if ($(`#modal-root [data-action="${redo === 'summary' ? 'ver-redo-run' : 'whisper-run'}"][data-note="${CSS.escape(id)}"]`)) closeModal(true);
  comp.after = { id, state: 'busy', line: '', kept: '', step: redo === 'summary' ? 1 : 0, redo: '', idle: 0 };
  if (redo === 'summary') enhance(id, { bg: true, auto: true });
  else void whisperTranscribe(id, { ...(state.settings.autoEnhance ? { then: 'enhance' } : {}), confirmed: true, bg: true });
  syncCompanion();
}

/** Nút của cửa sổ nổi và mục trong menu biểu tượng, trừ các nút của thẻ hỏi ghi. Trả true khi đã xử lý */
export function companionAction(a: string): boolean {
  const done = comp.after;
  switch (a) {
    case 'hide': if (rec.active) { comp.hidden = rec.noteId || ''; comp.disk = diskWarn(); micGoneClose(); } else { comp.after = null; comp.stopped = ''; } break;
    case 'warn-close': micGoneClose(); break;
    case 'show': comp.hidden = ''; break;
    case 'later': comp.after = null; comp.stopped = ''; break;
    case 'open': { const id = done?.id || comp.last?.id; if (id) openResult(id); return true; }
    case 'retry': { const r = done?.redo ? done : comp.last; if (r) retry(r.id, r.redo); return true; }
    default: return false;
  }
  syncCompanion(); return true;
}
/** Phần menu biểu tượng nói về cửa sổ nổi (desktop/menubar.ts) */
export function trayCompanion(): TrayCompanion {
  const c = det.card; const app = c && (c.app || noteById(c.noteId)?.meetApp); const l = comp.last && noteById(comp.last.id) ? comp.last : null;
  return {
    ask: rec.active ? (det.end ? 'end' : '') : c && detectCfg().on ? (app && !BROWSERS.has(app) ? 'always' : 'card') : '',
    hidden: rec.active && comp.hidden === rec.noteId,
    ...(nextMeeting() ? { next: nextMeeting()!.title } : {}),
    last: rec.active || !l ? '' : l.state === 'notes' ? 'notes' : l.state === 'failed' ? 'failed' : 'transcript',
  };
}
