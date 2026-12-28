import { $, $$, esc, setText } from '../core/dom';
import { fmtTimer } from '../core/format';
import { rec, state, ui } from '../core/state';
import { isTextField } from '../core/morph';
import { setEditorPane } from '../core/pane';
import { toast } from '../core/toast';
import { copyText } from '../core/files';
import { noteById } from '../data/query';
import { save } from '../data/save';
import type { Note, TranscriptLine } from '../data/types';
import { comp, liveVoice } from '../detect/companion';
import { Hold, HOLD_MS, IDLE_MS, VoiceMeter, type VoiceNow } from '../detect/voices';
import { onWindowShown, windowHidden } from '../desktop/window-shown';
import { whisperModelMissingNow } from '../desktop/model-status';
import { t } from '../i18n';
import { overlayState } from '../overlays/focus';
import type { Who } from '../platform/bridge';
import { route } from '../router';
import { focusTLine } from '../screens/editor';
import { armMotion, beforeDraw } from '../screens/strip-motion';
import { lineTr } from '../transcript/translate';
import { usesBundled } from '../transcript/whisper';
import { lineTime } from '../transcript/times';
import { ensureLine, followTail, measureWindow, winMode } from '../transcript/window';
import { media } from './capture';
import { liveOn } from './live-tap';
import { translating } from './live-translate';
import { isRecorded, pushMark } from './live';
import { lineName, type LineVoice, lineVoice, twoVoices, twoVoicesAt, voiceLabel } from './line-voice';
import { Wave } from './wave';

/* =====================================================================
   PHẦN CHẠY CỦA MÀN ĐANG GHI (#329; HTML ở screens/rec-live.ts)
   1. Câu lớn: câu mới nhất theo giờ nói, đứng ít nhất STAY_MS (detect/voices.ts Hold, dùng chung với cửa sổ nổi).
      Màu và tên là của người nói câu đó (line-voice.ts), chỉ đổi cùng lúc với chữ. Lượt chưa có chữ là một hàng chấm dưới câu lớn.
      Có dịch (#287): câu gốc hiện to trước, bản dịch tới thì câu gốc lên trên hàng chấm (cỡ nhỏ) và bản dịch vào chỗ đó.
   2. Nhịp đo TICK_MS: nhãn và sóng theo mức âm, không chờ chữ. Im lặng, tạm dừng, cửa sổ ẩn, Giảm chuyển động: không vẽ khung nào.
   3. Đọc lại: cuộn lên, Page Up, ↑ mở cả lời thoại; bấm dải, Esc, End hay cuộn tới cuối thì về.
   4. Mép ghi chú: kéo hoặc ←/→.
   Mọi cập nhật ở đây không gỡ node nào (setText, class, hidden): gỡ node cắt nhóm hoàn tác của ô đang gõ (#233).
   ===================================================================== */
export const TICK_MS = 100;
/** Cửa sổ chính không ở trước: tối đa 5 khung mỗi giây */
export const SLOW_MS = 200;
/** Bề rộng ghi chú: mặc định, nhỏ nhất, một lần bấm ←/→; từ WIDE_NOTES trở lên câu lớn dùng cỡ nhỏ hơn một bậc */
const NOTES = { def: 340, min: 280, step: 24, wide: 480 };
/** Độ dài câu cho từng bậc cỡ chữ (CSS fit-a, fit-b, fit-c); dài hơn thì bậc cuối */
const FITS: [cls: string, chars: number][] = [['fit-a', 60], ['fit-b', 125], ['fit-c', Infinity]];
const END_PX = 2;
/** Số hàng chấm tối đa dưới câu lớn */
export const MAX_TURNS = 2;
/** Chiều cao một hàng chấm (CSS .rl-turn, khổ hẹp thấp hơn), và khoảng trống dưới câu lớn */
const turnH = () => (innerWidth < 768 ? 18 : 22);
const FOOT = 8;

export const stage = {
  hold: new Hold<TranscriptLine>(), reading: false, meter: new VoiceMeter(),
  wave: new Wave({ step: 10, dot: 5, height: 56 }), mini: new Wave({ step: 6, dot: 3, height: 24 }),
  landing: false, timer: null as ReturnType<typeof setTimeout> | null, next: null as ReturnType<typeof setTimeout> | null,
  /** Người dùng vừa cuộn: chỉ lúc đó cuộn mới mở hay đóng đọc lại, code tự cuộn (focus dòng, tìm, bù khoảng trống) thì không */
  hand: 0, held: false,
  look: '' as Who, top: 0, drawn: '',
  /** Số hàng chấm còn đủ chỗ dưới câu đang hiện (fit) */
  rows: MAX_TURNS,
  /** fresh: bản ghi mới, chưa vào màn này lần nào. typing: lúc bắt đầu ghi đang gõ ở một ô không có trên màn này */
  fresh: false, typing: false,
};
const root = () => $('.editor.rl') as HTMLElement | null;
const body = () => $('.rl #transcript-body') as HTMLElement | null;
const list = () => $('.rl #transcript-list') as HTMLElement | null;
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Đang mở đúng ghi chú đang ghi */
export function stageOn(): boolean {
  const r = route(); return !!rec.active && !!state.settings.onboarded && r.name === 'note' && r.arg.split('?')[0] === rec.noteId && !!noteById(rec.noteId);
}
/** Hỏi về cuộc họp chỉ có sau khi dừng ghi: đang ở màn đang ghi thì báo vậy. Trả true khi chưa hỏi được */
export function askLater(): boolean { if (!stageOn()) return false; toast(t('editor.rec.after'), 'info', 3000); return true; }
/** Ô đang gõ chỉ có ở màn ghi chú thường (câu hỏi, bản tóm tắt, tài liệu, nhãn, tên thư mục…). Ô ghi chú, ô tên và thanh tìm có ở cả hai màn */
const KEPT = '#notes-area, #note-title-input, [data-tfind]';
function lostField(): HTMLElement | null {
  const el = document.activeElement as HTMLElement | null; if (!el?.closest('#view, #sidebar') || el.matches(KEPT)) return null;
  return isTextField(el) || el.isContentEditable || el.hasAttribute('contenteditable') ? el : null;
}
/** Bản ghi mới của ghi chú id (recording/capture.ts beginRec) */
export function stageStart(id: string) {
  stage.hold.take(null); stage.meter = new VoiceMeter(); stage.look = ''; stage.landing = true; setReading(false);
  if (stage.next) { clearTimeout(stage.next); stage.next = null; }
  stage.fresh = true;
  const r = route(); if (r.name !== 'note' || r.arg.split('?')[0] !== id) { stage.typing = false; return; }
  // Màn này không vẽ ô đang gõ: rời ô để chữ được lưu như khi bấm ra ngoài, rồi gõ tiếp ở ô ghi chú (syncStage). Mất focus thì m, n, r thành phím tắt
  const el = lostField(); if (el) { stage.typing = true; el.blur(); }
}
/** Người dùng bấm Dừng ghi (recording/capture.ts recStop, trước khi rec đổi): đang mở màn này thì nó chuyển dần sang dải cuộc họp */
export function stageStopped() { if (stageOn() && root()) armMotion(rec.noteId); }
/** Trước khi vẽ (router/index.ts): dải biểu tượng thay thanh bên, cửa sổ dòng bám cuối */
export function stageBefore() {
  const on = stageOn(); const r = route(); beforeDraw(!on && r.name === 'note' ? r.arg.split('?')[0]! : ''); document.documentElement.classList.toggle('is-rec-live', on); winMode.tail = on;
  if (!on) { setReading(false); stopTick(); return; }
  // Dừng ghi (kể cả tự dừng) lúc đang gõ thì vẫn ở tab Ghi chú của tôi, ô đang gõ còn nguyên
  ui.noteTab = 'mine'; ui.tabNote = rec.noteId; ui.chatOpen = false;
  // Cửa sổ hẹp: bắt đầu ở tab Lời thoại, trừ khi đang gõ
  if (stage.fresh) { stage.fresh = false; ui.editorPane = stage.typing || document.activeElement?.closest('.pane-notes') ? 'notes' : 'side'; }
}
/** Sau mỗi lần vẽ */
export function syncStage() {
  const el = root(); if (!el || !stageOn()) { stopTick(); return; }
  watchSize(el);
  const n = noteById(rec.noteId) as Note;
  // Đang tìm hay đang sửa một dòng: cần cả lời thoại, và không tự về khi có câu mới
  if (inUse(n)) enterReading(0);
  stageLines(); redraw(); label(null); land(); tick();
  if (stage.typing) { stage.typing = false; const a = $('#notes-area') as HTMLTextAreaElement; a.focus({ preventScroll: true }); a.setSelectionRange(a.value.length, a.value.length); }
}
const inUse = (n: Note) => ui.tBar?.id === n.id || ui.tEdit?.id === n.id;

/* ---------- Câu lớn ---------- */
/** Lời thoại vừa đổi (thêm, chen giữa, gỡ, sửa) */
export function stageLines() {
  if (!stageOn() || !root()) return;
  const n = noteById(rec.noteId) as Note; const lines = n.transcript; const h = stage.hold;
  // Câu đang hiện vừa bị gỡ (chỉ lặp lại lời người khác, #287, hay người dùng xoá): hiện ngay câu trước nó, vùng lớn không trống
  if (h.shown && lines.lastIndexOf(h.shown) < 0) h.take(null);
  const last = lines[lines.length - 1]; const want = last && isRecorded(n, last) ? last : null;
  let fresh = false;
  if (want && want !== h.shown) {
    const wait = h.shown ? h.wait() : 0;
    if (wait > 0) stage.next ??= setTimeout(() => { stage.next = null; stageLines(); }, wait);
    else { h.take(want); fresh = true; }
  }
  say(n, fresh); turns(); markRows(n); pin();
}
/** Bản dịch của một dòng vừa tới, hay dòng thôi chờ dịch (recording/live-translate.ts). Vá đúng dòng đó, không gỡ node và không dời chỗ đang đọc */
export function stageTranslated(line: TranscriptLine) {
  if (!stageOn() || !root()) return;
  const n = noteById(rec.noteId) as Note; const h = stage.hold;
  const el = list()?.querySelector(`.t-line[data-i="${esc(n.transcript.lastIndexOf(line))}"] .t-tr`); if (el) setText(el, lineTr(line)?.tr || '');
  // Bản dịch cũng đứng đủ STAY_MS trước khi câu sau thay
  if (h.shown === line) { const tr = !!lineTr(line)?.tr; if (tr) h.take(line); say(n, tr); }
  pin();
}
/** Bản dịch của dòng khi vẽ ra (tLine); null khi dòng không thuộc màn đang ghi */
export function rowTr(n: Note, line: TranscriptLine): string | null { return rec.active && rec.noteId === n.id && lineVoice(line) === 'them' ? lineTr(line)?.tr || '' : null; }
/** Người nói của câu đang hiện */
export const stageVoice = (): LineVoice => (stage.hold.shown ? lineVoice(stage.hold.shown) : '');
/** Bản ghi này không chép trực tiếp: màn nói lời thoại có lúc nào, thay vì "Đang nghe…". '' khi có chép trực tiếp */
export function wordsLater(n: Note): string { return n.tsource === 'whisper-pending' && !liveOn() ? t(usesBundled() && whisperModelMissingNow() ? 'editor.t.whisperNoModel' : 'editor.t.whisperAfter') : ''; }
function say(n: Note, fresh: boolean) {
  const el = root()!; const line = stage.hold.shown; const p = $('.rl-say', el) as HTMLElement; const text = p.firstElementChild as HTMLElement;
  paint(el, fresh && el.classList.contains('has-said')); el.classList.toggle('has-said', !!line);
  const tr = lineTr(line); el.classList.toggle('is-tr', translating()); p.classList.toggle('is-src', !!tr && !tr.tr);
  setText($('.rl-orig', el), tr?.tr ? line![1] : tr?.wait ? t('recording.translate.wait') : '');
  const words = line ? tr?.tr || line[1] : rec.paused ? t('editor.t.paused') : wordsLater(n) || t('editor.t.listeningNow'); const name = line ? lineName(n, line) : '';
  setText($('.rl-who', el), name); setText($('.rl-time', el), line ? fmtTimer(lineTime(line, n.transcript.lastIndexOf(line))) : '');
  setText($('.rl-strip-who', el), name && `${name}:`); setText($('.rl-strip-text', el), line ? words : '');
  // Kênh máy vừa có tiếng: phải chừa hàng chấm, đo lại dù chữ như cũ
  const two = `${twoVoices()}`;
  if (text.textContent === words && p.dataset.fit && p.dataset.two === two) return;
  const same = text.textContent === words; p.dataset.two = two; setText(text, words); fit(); if (same) return;
  if (fresh && !still()) text.animate?.([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' });
}
/** Nền theo người nói câu đang hiện. move: màu mới phủ dần từ hàng chấm xuống trên màu cũ (một lớp, một transform) */
function paint(el: HTMLElement, move: boolean) {
  const v = stageVoice(); const was = el.dataset.voice || ''; if (was === v) return; el.dataset.voice = v;
  const ground = $('.rl-ground', el) as HTMLElement; ground.style.setProperty('--rl-was', `var(--voice-${was || 'none'})`);
  if (move && !still()) (ground.firstElementChild as HTMLElement).animate?.([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: 250, easing: 'cubic-bezier(.2,.9,.3,1)' });
}
/** Các lượt chưa có chữ, lượt nói trước ở trên. Hết chỗ hay quá MAX_TURNS hàng thì phần còn lại là một con số. Node có sẵn, chỉ ẩn hiện */
function turns() {
  const box = $('.rl .rl-turns') as HTMLElement | null; if (!box) return;
  const all = (twoVoices() && media.live?.session.turns.filter(x => twoVoicesAt(x.from))) || []; const show = Math.min(all.length, stage.rows);
  const hide = (x: HTMLElement, on: boolean) => { if (x.hidden !== on) x.hidden = on; };
  ($$('.rl-turn', box) as HTMLElement[]).forEach((row, i) => {
    const x = i < show ? all[i] : undefined; hide(row, !x); if (!x) return;
    if (row.dataset.voice !== x.track) row.dataset.voice = x.track;
    setText($('strong', row), voiceLabel(x.track)); setText($('span', row), fmtTimer(x.from));
    // Hai chấm mỗi giây nói. Giảm chuyển động: hàng không dài ra
    const w = `${(still() ? 6 : Math.min(60, 3 + Math.floor((x.to - x.from) * 2))) * 8}px`; const dots = $('.rl-dots', row) as HTMLElement; if (dots.style.width !== w) dots.style.width = w;
  });
  const more = $('.rl-more', box) as HTMLElement; const left = all.length - show; hide(more, !left); if (left) setText(more, t('recording.live.moreTurns', { count: left }));
  hide(box, !all.length);
}
/** Chọn cỡ chữ một lần khi chữ tới (và khi khung đổi cỡ), rồi xem dưới câu còn chỗ cho mấy hàng chấm */
function fit() {
  fitSay(); const box = $('.rl .rl-now') as HTMLElement | null; const p = $('.rl .rl-say') as HTMLElement | null; if (!box?.clientHeight || !p) return;
  stage.rows = Math.max(1, Math.min(MAX_TURNS, Math.floor((box.getBoundingClientRect().bottom - p.getBoundingClientRect().bottom - FOOT) / turnH())));
}
/** Cỡ chữ theo độ dài, không vừa thì cỡ nhỏ hơn, cỡ nhỏ nhất vẫn không vừa thì hiện các dòng cuối */
function fitSay() {
  const el = root(); const box = el && $('.rl-now', el) as HTMLElement; const p = el && $('.rl-say', el) as HTMLElement; if (!el || !box || !p) return;
  const text = p.firstElementChild as HTMLElement; const len = (text.textContent || '').length;
  let i = stage.hold.shown ? FITS.findIndex(([, chars]) => len <= chars) : 1;
  if (innerWidth >= 1180 && notesWidth().now >= NOTES.wide) i = Math.min(i + 1, FITS.length - 1);
  p.classList.remove('is-long'); p.style.height = '';
  // Bản ghi hai bên luôn chừa một hàng chấm: có lượt đang chép thì câu đang hiện không phải đổi cỡ
  const foot = FOOT + (twoVoices() ? turnH() : 0);
  for (; ; i++) {
    p.dataset.fit = FITS[i]![0];
    // Một từ dài hơn cả dòng cũng tính là không vừa: chỉ cỡ nhỏ nhất mới được ngắt giữa từ
    const room = box.getBoundingClientRect().bottom - p.getBoundingClientRect().top - foot;
    if (p.scrollHeight <= room && p.scrollWidth <= p.clientWidth) return;
    if (i < FITS.length - 1) continue;
    if (p.scrollHeight > room) { const lh = parseFloat(getComputedStyle(p).lineHeight) || 1; p.classList.add('is-long'); p.style.height = `${Math.max(1, Math.floor(room / lh)) * lh}px`; }
    return;
  }
}
/** Câu đang hiện cỡ lớn (và câu đang chờ tới lượt) không hiện thêm lần nữa ở phần các câu trước. Câu đã đánh dấu có ngôi sao. */
const nowIndex = (n: Note) => (stage.hold.shown ? n.transcript.lastIndexOf(stage.hold.shown) : n.transcript.length);
const isMarked = (n: Note, i: number) => !!n.marks?.length && n.marks.some(m => m.t === markTime(n, i));
/** Lớp của dòng i khi vẽ ra (tLine): cửa sổ dòng render thêm dòng lúc cuộn, không qua markRows */
export function rowClass(n: Note, i: number): string {
  if (!rec.active || rec.noteId !== n.id) return '';
  const v = lineVoice(n.transcript[i]!); return (i >= nowIndex(n) ? ' is-now' : '') + (isMarked(n, i) ? ' is-marked' : '') + (v ? ` is-${v}` : '');
}
/** Tên trên một dòng lúc đang ghi, giống tên ở câu lớn; '' thì tLine dùng tên thường */
export function rowName(n: Note, line: TranscriptLine): string { return rec.active && rec.noteId === n.id ? lineName(n, line) : ''; }
function markRows(n: Note) {
  const box = list(); if (!box) return;
  const now = nowIndex(n);
  const rows = $$('.t-line[data-i]', box) as HTMLElement[]; const own = box.contains(document.activeElement);
  for (const row of rows) {
    const i = +row.dataset.i!; row.classList.toggle('is-now', i >= now);
    const on = isMarked(n, i); row.classList.toggle('is-marked', on);
    const b = row.querySelector('[data-action="rl-mark"]'); if (b && b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
    // Tab vào lời thoại thì tới câu gần nhất, không phải câu đầu cuộc họp
    if (!stage.reading && !own) row.tabIndex = i === Math.max(0, now - 1) ? 0 : -1;
  }
  if (!stage.reading && !own) box.dataset.cur = String(Math.max(0, now - 1));
}

/* ---------- Nhãn, sóng, cú ---------- */
function stopTick() { if (stage.timer) { clearTimeout(stage.timer); stage.timer = null; } }
function tick() {
  stopTick(); const el = root();
  if (!el || !stageOn() || windowHidden()) return;
  turns();
  // Tạm dừng: chỉ còn chờ chữ của các lượt đã nói
  if (rec.paused) { if (media.live?.session.pending) stage.timer = setTimeout(tick, SLOW_MS); return; }
  const v = liveVoice(stage.meter);
  if (v.mic || v.sys) media.lastVoice = Date.now();
  const cv = $(stage.reading ? '.rl-mini' : '.rl-wave', el) as HTMLCanvasElement;
  (stage.reading ? stage.mini : stage.wave).beat(cv, { ...v, paused: false }, still());
  label(v); owl(v);
  stage.timer = setTimeout(tick, comp.front ? TICK_MS : SLOW_MS);
}
/** v null: vừa vẽ lại, chưa có nhịp đo mới */
let voice: VoiceNow | null = null;
function label(v: VoiceNow | null) {
  if (v) voice = v; const el = $('#rl-label') as HTMLElement | null; if (!el) return;
  const quiet = !stage.meter.heard || Date.now() - stage.meter.heard >= HOLD_MS; const now = voice;
  const who = rec.paused || !now || now.writing || quiet ? '' : now.who;
  const text = rec.paused ? t('editor.t.paused') : now?.writing ? t('popup.live.writing')
    : who ? t(who === 'both' ? 'recording.live.both' : who === 'me' ? 'recording.live.you' : 'recording.live.others') : t('editor.t.listeningNow');
  if (el.textContent !== text) setText(el, text);
  if (el.dataset.who !== who) el.dataset.who = who;
  // Trước câu đầu, chữ lớn đã nói "Đang nghe…"
  const idle = !stage.hold.shown && !who && !now?.writing; if (el.classList.contains('is-idle') !== idle) el.classList.toggle('is-idle', idle);
}
function redraw() {
  const el = root()!; const key = [document.documentElement.dataset.theme, el.clientWidth, el.clientHeight, notesWidth().now, stage.reading, rec.paused].join('|');
  const wave = $('.rl-wave', el) as HTMLCanvasElement & { _drawn?: string }; if (wave._drawn === key) return;
  wave._drawn = key;
  stage.wave.rest(wave, '', true); stage.mini.rest($('.rl-mini', el), '', true);
}
function owl(v: VoiceNow) {
  const el = $('.rl-owl') as HTMLElement | null; if (!el) return;
  const asleep = !!stage.meter.heard && Date.now() - stage.meter.heard >= IDLE_MS; if (el.classList.contains('is-asleep') !== asleep) el.classList.toggle('is-asleep', asleep);
  if (!v.who || v.who === stage.look) return;
  const first = !stage.look; stage.look = v.who; if (first || still()) return;
  // Liếc một lần: người khác thì sang phải, bạn thì sang trái
  const x = v.who === 'me' ? -3 : 3;
  el.querySelectorAll('.m-eye').forEach(e => e.animate?.([{ transform: 'none' }, { transform: `translateX(${x}px)`, offset: .25 }, { transform: `translateX(${x}px)`, offset: .75 }, { transform: 'none' }], { duration: 900, easing: 'ease-in-out' }));
}
/** Cú bay tới đậu lên hàng chấm, một lần mỗi bản ghi */
function land() {
  if (!stage.landing) return; stage.landing = false; const el = $('.rl-owl') as HTMLElement | null; if (!el || still()) return;
  el.animate?.([{ transform: 'translate(120px, -260px) rotate(14deg)', opacity: 0 }, { transform: 'translate(36px, -70px) rotate(8deg)', opacity: 1, offset: .55 }, { transform: 'translateY(6px) scaleY(.94)', offset: .85 }, { transform: 'none' }], { duration: 900, easing: 'ease-out' });
}
onWindowShown(on => { if (on) syncStage(); else stopTick(); });

/* ---------- Đọc lại ---------- */
function setReading(on: boolean) { stage.reading = on; winMode.hold = on; }
const HAND_MS = 600;
const byHand = () => stage.held || Date.now() - stage.hand < HAND_MS;
const atEnd = (b: HTMLElement) => b.scrollHeight - b.scrollTop - b.clientHeight <= END_PX;
/** Ngoài lúc đọc lại, các câu trước luôn đứng ở cuối */
function pin() { const b = body(); if (!b || stage.reading) return; b.scrollTop = b.scrollHeight; stage.top = b.scrollTop; }
function show(on: boolean) {
  setReading(on); const el = root()!; el.classList.toggle('is-reading', on); ($('.rl-strip', el) as HTMLElement).hidden = !on;
  // Dòng đọc lại cao hơn dòng ở phần các câu trước: đo lại cho khoảng trống của phần chưa render
  const l = list(); if (l) delete l.dataset.h;
  redraw();
}
/** up: số px người dùng vừa cuộn lên */
export function enterReading(up: number): boolean {
  const n = stageOn() ? noteById(rec.noteId) : null; const b = body();
  if (stage.reading || !n || !b || !n.transcript.length) return stage.reading;
  show(true); measureWindow();
  // Lệch khỏi cuối một đoạn: đứng đúng cuối nghĩa là về câu đang nói
  b.scrollTop = b.scrollHeight - b.clientHeight - Math.max(48, up); stage.top = b.scrollTop;
  return true;
}
export function leaveReading() {
  const n = noteById(rec.noteId); const el = root(); if (!stage.reading || !n || !el) return;
  const inside = !!document.activeElement?.closest('.rl-lines, .rl-strip');
  show(false); followTail(n); markRows(n); pin(); fit();
  if (inside) ($('#rl-now') as HTMLElement).focus({ preventScroll: true });
}
/** Đang chọn chữ, đang tìm hay đang sửa thì cuộn tới cuối không đưa về câu đang nói */
function busy() {
  const s = getSelection(); const l = list(); const n = noteById(rec.noteId);
  return !!(n && inUse(n)) || !!(s && !s.isCollapsed && l && s.anchorNode && l.contains(s.anchorNode));
}
export function onStageScroll(e: Event) {
  const b = body(); if (!b || e.target !== b || !stageOn()) return;
  const top = b.scrollTop; const was = stage.top;
  if (stage.reading) { stage.top = top; if (top > was && byHand() && atEnd(b) && !busy()) leaveReading(); }
  // Kéo chọn chữ lên trên, kéo thanh cuộn
  else if (byHand() && top < was - 8 && !atEnd(b)) { show(true); measureWindow(); b.scrollTop = Math.min(top, b.scrollHeight - b.clientHeight - 48); stage.top = b.scrollTop; }
}
export function onStageWheel(e: WheelEvent) {
  const at = e.target as Element | null; if (!at?.closest?.('.rl .rl-talk') || e.ctrlKey || !stageOn()) return;
  const b = body()!; if (e.deltaY) stage.hand = Date.now();
  if (!stage.reading) { if (e.deltaY < 0) enterReading(-e.deltaY); return; }
  // Lời thoại ngắn hơn khung thì không có gì để cuộn: lăn xuống là về
  if (e.deltaY > 0 && atEnd(b) && !busy()) leaveReading();
}
export function onStageKey(e: KeyboardEvent) {
  if (!stageOn() || !root() || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const at = e.target as HTMLElement; const edge = at.closest?.('[data-rl-edge]');
  if (edge) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setNotesWidth(notesWidth().now + (e.key === 'ArrowLeft' ? NOTES.step : -NOTES.step)); save(); } return; }
  if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'End'].includes(e.key)) return;
  const ov = overlayState(); if (ov.modal || ov.drawer || ov.cd || $('#palette-root')?.firstElementChild) return;
  if (at.isContentEditable || at.closest?.('input, textarea, select, .sel-box, [role="menu"], [role="listbox"], .rl-notes, .segmented')) return;
  const n = noteById(rec.noteId)!; const b = body()!; const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  const row = at.closest?.('#transcript-list .t-line') as HTMLElement | null;
  if (!stage.reading) {
    if (e.key !== 'ArrowUp' && e.key !== 'PageUp') return;
    if (!enterReading(e.key === 'PageUp' ? b.clientHeight * .85 : 0)) return; stop();
    const last = n.transcript.length - 1;
    // Page Up: đứng ở câu cuối còn thấy đủ trong khung; ↑: câu cuối, hay câu trước câu đang đứng
    const low = b.getBoundingClientRect().bottom; const seen = e.key === 'PageUp' ? ($$('.t-line[data-i]', b) as HTMLElement[]).filter(l => l.getBoundingClientRect().bottom <= low).pop() : null;
    focusTLine(seen || ensureLine(n, row ? Math.max(0, +row.dataset.i! - 1) : last).line, e.key === 'ArrowUp'); return;
  }
  if (e.key === 'End' || (e.key === 'ArrowDown' && row && +row.dataset.i! >= n.transcript.length - 1)) { stop(); leaveReading(); }
  else if (e.key === 'PageUp' || e.key === 'PageDown') { stop(); stage.hand = Date.now(); b.scrollBy({ top: b.clientHeight * (e.key === 'PageUp' ? -.85 : .85) }); }
  else if (!row) { stop(); stage.hand = Date.now(); b.scrollBy({ top: e.key === 'ArrowUp' ? -60 : 60 }); }
}
/** Giờ bắt đầu của câu thứ i, làm tròn xuống giây như giờ hiện trên dòng */
const markTime = (n: Note, i: number) => Math.floor(lineTime(n.transcript[i], i));
/** Đánh dấu hay sao chép câu của dòng có nút btn */
export function lineAction(btn: HTMLElement, what: 'mark' | 'copy') {
  const row = btn.closest('.t-line') as HTMLElement | null; const n = noteById(rec.noteId); const i = row ? +row.dataset.i! : -1; if (!n || !n.transcript[i]) return;
  if (what === 'copy') { void copyText(n.transcript[i]![1]); return; }
  pushMark(n, markTime(n, i)); markRows(n);
}

/* ---------- Mép ghi chú ---------- */
export function notesWidth() {
  const max = Math.max(NOTES.min, Math.floor(innerWidth / 2)); const w = Number(state.settings.recNotesW);
  return { now: Math.min(max, Math.max(NOTES.min, Number.isFinite(w) && w > 0 ? Math.round(w) : NOTES.def)), min: NOTES.min, max };
}
function setNotesWidth(px: number) {
  const { max } = notesWidth(); state.settings.recNotesW = Math.min(max, Math.max(NOTES.min, Math.round(px)));
  const el = root(); if (!el) return; const now = String(notesWidth().now);
  el.style.setProperty('--rl-notes', `${now}px`); const edge = $('[data-rl-edge]', el) as HTMLElement; edge.setAttribute('aria-valuenow', now); edge.setAttribute('aria-valuemax', String(max));
}
export function onEdgeDown(e: PointerEvent) {
  // Giữ chuột trong lời thoại: kéo thanh cuộn hay kéo chọn chữ
  if ((e.target as Element | null)?.closest?.('.rl .rl-lines')) {
    stage.held = true; const up = () => { stage.held = false; stage.hand = Date.now(); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true); };
    addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true); return;
  }
  const edge = (e.target as Element | null)?.closest?.('[data-rl-edge]') as HTMLElement | null; if (!edge || e.button !== 0) return;
  e.preventDefault(); edge.focus({ preventScroll: true }); edge.setPointerCapture?.(e.pointerId);
  const from = e.clientX; const was = notesWidth().now; let moved = false;
  const move = (m: PointerEvent) => { moved = true; setNotesWidth(was + from - m.clientX); };
  const done = () => { edge.removeEventListener('pointermove', move); edge.removeEventListener('pointerup', done); edge.removeEventListener('pointercancel', done); if (moved) save(); };
  edge.addEventListener('pointermove', move); edge.addEventListener('pointerup', done); edge.addEventListener('pointercancel', done);
}

/** Cửa sổ thu hẹp thành hai tab thì mở đúng tab đang có focus */
export function onStageFocus(e: FocusEvent) {
  const at = e.target as Element | null; const pane = at?.closest?.('.rl .rl-notes') ? 'notes' : at?.closest?.('.rl .rl-talk') ? 'side' : ''; if (pane && ui.editorPane !== pane) setEditorPane(pane);
}

/* ---------- Đổi cỡ cửa sổ hay bề rộng ghi chú ---------- */
let watched: Element | null = null; let sizes: ResizeObserver | null = null;
function watchSize(el: HTMLElement) {
  if (watched === el || typeof ResizeObserver !== 'function') return;
  sizes?.disconnect(); watched = el; sizes = new ResizeObserver(() => { if (watched !== root() || !stageOn()) return; setMax(); fit(); pin(); redraw(); });
  sizes.observe(el); sizes.observe($('.rl-now', el));
}
function setMax() { const w = notesWidth(); const el = root()!; el.style.setProperty('--rl-notes', `${w.now}px`); const edge = $('[data-rl-edge]', el) as HTMLElement; edge.setAttribute('aria-valuemax', String(w.max)); edge.setAttribute('aria-valuenow', String(w.now)); }
// Font tải xong sau lần vẽ đầu làm chữ đổi cỡ
if (typeof document !== 'undefined') void document.fonts?.ready?.then(() => { if (stageOn()) fit(); });

/** Nút của một câu khi đang ghi (screens/editor.ts tLine) */
export function lineToolsHtml(n: Note, i: number) {
  if (!rec.active || rec.noteId !== n.id) return '';
  const b = (action: string, ic: string, label: string, more = '') => `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="${esc(action)}" aria-label="${esc(label)}" title="${esc(label)}"${more}><svg class="icon icon-sm" aria-hidden="true"><use href="#i-${esc(ic)}"/></svg></button>`;
  return `<span class="rl-tools">${b('rl-mark', 'star', t('recording.live.markLine'), ` aria-pressed="${esc(isMarked(n, i))}"`)}${b('rl-copy', 'copy', t('recording.live.copyLine'))}</span>`;
}
