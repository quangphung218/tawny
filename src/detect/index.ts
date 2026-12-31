import { appChoice, BROWSERS, CALENDAR_CHOICE, detectCfg, meetChoice, setMeetChoice } from '../config/detect';
import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { announce } from '../core/announce';
import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { nowHM, nowMinutes, todayISO } from '../core/clock';
import { rec, recOpening, state } from '../core/state';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { blankNote, isLongEvent, minutesOf, minutesPastEnd, minutesPastStart, noteById } from '../data/query';
import { isSampleNote } from '../data/sample';
import { save } from '../data/save';
import { hasRecording } from '../data/unsaved';
import type { Note } from '../data/types';
import { focusBack } from '../overlays/focus';
import { proc } from '../processing';
import { go, render, route, settingsHome } from '../router';
import { startCalendarSync } from '../calendar/sync';
import { startRemindersSync } from '../reminders/sync';
import { bridge, type MeetingWatchEvent, type MeetingWatchStatus, type PopupAction } from '../platform/bridge';
import { listMics, micLabel, perm, realMics, refreshMicSelects } from '../recording/devices';
import { pre } from '../recording/precheck';
import { media, micBack, recStart, recStop, stopSettled } from '../recording/capture';
import { addMark } from '../recording/live';
import { currentPath, markDraft } from '../recording/draft';
import { comp, companionAction, initCompanion, syncCompanion } from './companion';

/* Cắm hoặc rút micro: tự chuyển sang micro mới (hoàn tác được), rút micro đang chọn thì về micro mặc định.
   Trình duyệt chỉ cho biết tên thiết bị sau khi đã cấp quyền micro, nên trước đó chỉ cập nhật danh sách. */
export async function onDeviceChange() {
  const before = perm.known || new Set(perm.devices.map(d => d.deviceId));
  await listMics(); perm.known = new Set(perm.devices.map(d => d.deviceId)); refreshMicSelects();
  // Đang ghi mà mất micro (#361): đúng micro đó cắm lại thì ghi tiếp vào bản ghi này, không phải micro mới cho lần ghi sau
  const lost = rec.active && rec.micGone ? media.micDev?.deviceId : ''; void micBack();
  const mics = realMics(); if (!mics.length || !mics[0].label) return;
  const c = recCfg();
  if (c.micId !== 'default' && !mics.some(d => d.deviceId === c.micId)) {
    if (rec.active || pre.stream) return; // đang ghi: micLost() lo; đang kiểm tra: người dùng tự chọn trong hộp
    c.micId = 'default'; save(); refreshMicSelects(); toast(t('detect.mic.unplugged'), 'info', 4000); return;
  }
  const added = mics.filter(d => !before.has(d.deviceId) && d.deviceId !== lost);
  if (!added.length || !detectCfg().micSwitch || pre.stream) return;
  const dev = added[added.length - 1]; const prev = c.micId;
  c.micId = dev.deviceId; save(); refreshMicSelects();
  if (rec.active) { toast(t('detect.mic.nextRecording', { label: esc(dev.label) }), 'info', 4500); return; }
  toast(t('detect.mic.switched', { label: esc(dev.label) }), 'info', 4000, () => { c.micId = prev; save(); refreshMicSelects(); toast(t('detect.mic.restored', { label: esc(micLabel(prev)) }), 'info', 1800); });
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
// Lịch trên máy Mac (bản desktop): sự kiện thành ghi chú calendar:true, vẽ lại khi có thay đổi
startCalendarSync(calendarChanged);
startRemindersSync(() => { render(); });

export function detectSim(app) {
  if (rec.active) { toast(t('detect.sim.recording'), 'info', 2500); return; }
  if (!detectCfg().on) { toast(t('detect.sim.off'), 'error', 3500); return; }
  if (meetChoice(app) === 'never') { toast(t('detect.sim.muted', { app: esc(app) }), 'error', 3000); return; }
  showDetect({ kind: 'app', app });
}

/* ---------- App họp thật (bản desktop): tawny-helper mic-users --watch qua electron/meeting-detect.ts ---------- */
/** on: đã bật theo dõi; apps: app họp đang dùng micro theo tin gần nhất, để mỗi phiên dùng micro chỉ nhắc một lần;
    left: lúc app nhả micro lần gần nhất */
export const meet: { on: boolean; status: MeetingWatchStatus; apps: Set<string>; left: Map<string, number> } = { on: false, status: 'off', apps: new Set(), left: new Map() };
/** App nhả rồi lấy lại micro trong chừng này thì vẫn là cuộc họp đó (đổi tai nghe, vào phòng từ màn chờ): không hỏi lại */
export const REJOIN_MS = 2 * 60_000;

/** Có app họp (không bị chọn Không ghi) đang dùng micro */
export function meetingAppOn() { return [...meet.apps].some(a => appChoice(a) !== 'never'); }

/** Từ 10 phút trước giờ bắt đầu tới late phút sau giờ kết thúc, tính cả ngày (#304). Sự kiện dài từ 24 giờ không phải cuộc họp hiện tại */
const meetingNow = (x: Note, late = 0) => minutesPastStart(x) >= -10 && minutesPastEnd(x) <= late && !isLongEvent(x);
const fitsApp = (x: Note, source: string) => !x.meetApp || BROWSERS.has(source) || x.meetApp === source;
/** Cuộc họp trong lịch khớp với app vừa bật micro: từ 10 phút trước giờ bắt đầu tới giờ kết thúc. Sự kiện có link của app họp khác
    thì không khớp; trình duyệt mở được mọi link. Gần giờ bắt đầu nhất đứng đầu; gồm cả cuộc họp đã ghi. */
function calMeetingsFor(source: string): Note[] {
  return calNotes().filter(x => fitsApp(x, source) && meetingNow(x))
    .sort((a, b) => Number(!a.meetApp) - Number(!b.meetApp) || Math.abs(minutesPastStart(a)) - Math.abs(minutesPastStart(b)));
}
export function calMeetingFor(source: string): Note | null { return calMeetingsFor(source)[0] || null; }
/** Đã có bản ghi, kể cả bản vừa dừng đang được lưu (#405) */
const recorded = (n: Note) => hasRecording(n) || media.savingId === n.id;
/** Cuộc họp đã xong: đã có bản ghi, hoặc đã Bỏ qua */
const calDone = (n: Note) => recorded(n) || detectDismissed().ids.includes(n.id);
/** Tên hiện cho người dùng. Trình duyệt chỉ mang tên app họp khi link trong lịch cho biết. */
const appLabel = (source: string, n?: Note | null) => (n?.meetApp && BROWSERS.has(source) ? n.meetApp : source);

/** Danh sách app họp đang dùng micro vừa đổi: app mới bật micro thì hỏi hoặc ghi theo lựa chọn của app.
    Đang ghi thì theo dõi kết thúc: xem meetingEndCheck. */
export function onMicApps(apps: string[]) {
  const prev = meet.apps;
  const started = apps.filter(a => !prev.has(a));
  const back = new Set(started.filter(a => Date.now() - (meet.left.get(a) ?? -Infinity) < REJOIN_MS));
  for (const a of prev) if (!apps.includes(a)) meet.left.set(a, Date.now());
  meet.apps = new Set(apps);
  for (const a of started) if (!back.has(a)) det.loose.delete(a);
  if (!detectCfg().on || !state.settings.onboarded || det.hold) return;
  if (rec.active) { noteNextMeeting(started, back); meetingEndCheck(prev, apps); return; }
  for (const a of started) if (meetingStarted(a, back.has(a))) return;
}
/** Một app họp vừa bật micro. back: app quay lại trong REJOIN_MS, vẫn là cuộc họp gần giờ nhất, đã xong thì thôi. Không phải back thì là
    cuộc gọi mới: bỏ qua cuộc họp đã xong, lấy cuộc họp chưa ghi hoặc coi là cuộc gọi ngoài lịch (khung lịch dài có thể có nhiều cuộc gọi).
    from: ghi chú vừa dừng ghi, có thể chưa kịp có audio. Trả true khi đã hỏi hoặc bắt đầu ghi. */
function meetingStarted(source: string, back: boolean, from = ''): boolean {
  const all = calMeetingsFor(source);
  // Vừa Bỏ qua thẻ theo lịch rồi mới vào họp: đây là cuộc họp đó, chỉ tính cho lần vào đầu tiên
  const skipped = all[0] && det.skip.get(all[0].id);
  if (skipped !== undefined) { det.skip.delete(all[0].id); if (Date.now() - skipped < CAL_LATE_MIN * 60_000) return false; }
  const n = (back ? all[0] : all.find(x => x.id !== from && !calDone(x))) || null; const app = appLabel(source, n);
  let choice = appChoice(source, app);
  if (choice === 'never') return false;
  // Luôn ghi cuộc họp trong lịch: chỉ khi app họp đã bật micro, và biết chắc đó là app họp
  if (choice === 'ask' && n && !BROWSERS.has(app) && meetChoice(CALENDAR_CHOICE) === 'always') choice = 'always';
  if (back && (!n || det.loose.has(source))) return false;
  if (n) {
    // Mỗi cuộc họp một thẻ: đã ghi, đã Bỏ qua, hoặc đã hỏi. Luôn ghi thì vẫn ghi dù thẻ theo lịch đã hiện, một lần
    if (calDone(n)) return false;
    if (choice === 'always' ? det.auto.has(n.id) : det.seen.has(n.id) && !calUnanswered(n.id)) return false;
    det.calAt.delete(n.id);
  } else det.loose.add(source);
  const card = { kind: 'app', app, noteId: n?.id };
  if (choice === 'always' && autoRecord(card)) return true;
  showDetect(card);
  return true;
}
/** Thẻ theo lịch đã hết giờ mà chưa ai trả lời: không tính là đã hỏi, app họp bật micro thì hỏi thêm một lần */
function calUnanswered(id: string): boolean {
  const at = det.calAt.get(id);
  return at !== undefined && Date.now() - at >= CARD_MS && !(popupOn() && det.card?.noteId === id);
}
/** Luôn ghi: bắt đầu ghi không cần thẻ. Đang có hộp thoại mở (người dùng có thể đang gõ trong đó) hay đang chuẩn bị ghi thì trả false
    để hỏi bằng thẻ, vì bước quyền có thể phải mở hộp khác. */
function autoRecord(card): boolean {
  if (!floating() || recOpening() || $('#modal-root')?.firstElementChild) return false;
  if (card.noteId) { det.auto.add(card.noteId); det.seen.add(card.noteId); }
  det.card = card;
  detectRec();
  return true;
}

/** Đang hỏi "Cuộc họp đã kết thúc?" mà app họp bật micro cho cuộc họp khác: nhớ lại để giữ câu hỏi (không ghi cuộc họp mới vào ghi chú cũ)
    và hỏi hoặc tự ghi cuộc họp mới khi bản ghi này dừng. Cuộc họp khác: app không quay lại trong REJOIN_MS, hoặc lịch cho ra ghi chú khác.
    Rời cuộc họp mới rồi vào lại thì vẫn nhớ; lúc dừng mới xét app còn giữ micro không.
    Đã bấm Ghi tiếp khi chưa vào cuộc họp nào (det.kept): câu hỏi hiện lại khi vào cuộc họp khác. */
function noteNextMeeting(started: string[], back: Set<string>) {
  const kept = !det.end && !!rec.noteId && det.kept === rec.noteId;
  if (!det.end && !kept) return;
  const own = noteById(rec.noteId);
  for (const a of started) {
    const n = calMeetingFor(a);
    if (appChoice(a, appLabel(a, n)) === 'never' || (back.has(a) && (!n || n.id === rec.noteId))) continue;
    // Rớt mạng lúc cuối cuộc họp rồi vào lại: cuộc họp sau đã gần giờ hơn nhưng chưa bắt đầu
    if (back.has(a) && own?.calendar && minutesPastEnd(own) < 0 && minutesPastStart(n!) < 0) continue;
    // Đã chọn Ghi tiếp và vẫn trong khung giờ của chính cuộc họp đó: không hỏi lại
    if (kept && n?.id === rec.noteId) continue;
    if (kept && !det.end) askEnd(appLabel(a, own));
    det.next = det.next || { from: rec.noteId, apps: new Set(), busy: false }; det.next.apps.add(a);
  }
}
/** Bản ghi cũ đã dừng và lưu xong: app vẫn giữ micro thì hỏi hoặc tự ghi cuộc họp mới */
async function startNextMeeting() {
  const x = det.next; if (!x || x.busy) return;
  x.busy = true; await stopSettled();
  if (det.next !== x) return;
  det.next = null;
  if (rec.active || recOpening() || !detectCfg().on) return;
  for (const a of x.apps) if (meet.apps.has(a) && meetingStarted(a, false, x.from)) return;
}

/** Số mili giây chờ sau khi app họp nhả micro rồi mới hỏi, để bỏ qua lần nhả micro chớp nhoáng */
export const END_ASK_MS = 3000;
/* Đang ghi: app họp đã dùng micro (lúc bắt đầu ghi hay trong lúc ghi) vừa nhả micro và không còn app họp nào giữ micro thì hẹn hỏi
   "Cuộc họp đã kết thúc?" ở cửa sổ nổi. Không tự dừng (#288). App họp lấy lại micro thì huỷ hẹn và bỏ câu hỏi,
   trừ khi đó là cuộc họp khác (noteNextMeeting): câu hỏi ở lại tới khi người dùng trả lời.
   App đã chọn Không ghi thì không tính. */
function meetingEndCheck(prev: Set<string>, apps: string[]) {
  const n = noteById(rec.noteId);
  const tracked = (a: string) => appChoice(a, appLabel(a, n)) !== 'never';
  if (apps.some(tracked)) { if (!det.next) cancelEndAsk(); return; }
  const ended = [...prev].find(a => !apps.includes(a) && tracked(a));
  if (ended && !det.endTimer) det.endTimer = setTimeout(() => askEnd(appLabel(ended, n)), END_ASK_MS);
}
// Hỏi cả khi đang tạm dừng ghi. Không ai trả lời thì bản ghi chạy tiếp, tự dừng khi im lặng (silenceMin) vẫn áp dụng
function askEnd(app: string) {
  det.endTimer = null;
  if (!rec.active) return;
  det.end = app; syncCompanion();
  announce(`${t('popup.end.title')} ${t('popup.end.sub')}`);
}
/** Huỷ hẹn và bỏ câu hỏi đang hiện */
function cancelEndAsk() { clearTimeout(det.endTimer); det.endTimer = null; if (det.end) { det.end = ''; syncCompanion(); } }

/** Tên ngắn cho nhãn nút: bỏ tên hãng, “Google Chrome” → “Chrome”. */
export function shortApp(app: string) { return app.replace(/^(Google|Microsoft) /, ''); }

/** Bật theo dõi khi “Hỏi khi có cuộc họp” bật và đã qua onboarding, tắt khi không. Gọi mỗi lần vẽ, chỉ gửi lệnh khi đổi. */
export function syncMeetingWatch() {
  const api = bridge()?.meetingDetect; if (!api) return;
  const want = !!(detectCfg().on && state.settings.onboarded);
  if (want === meet.on) return;
  meet.on = want; meet.apps = new Set(); meet.left.clear(); det.next = null;
  if (!want) { meet.status = 'off'; void api.watch(false); cancelEndAsk(); return; }
  const apply = (ev: MeetingWatchEvent) => {
    if (!meet.on) return;
    const changed = ev.status !== meet.status; meet.status = ev.status;
    // Mất theo dõi giữa cuộc họp rồi có lại ngay: vẫn là cuộc họp đó
    if (ev.status === 'watching') onMicApps(ev.apps); else { for (const a of meet.apps) meet.left.set(a, Date.now()); meet.apps = new Set(); }
    if (changed) render();
  };
  api.watch(true, apply).then(apply, () => apply({ status: 'error', apps: [] }));
}

/** Cuộc họp trong lịch. Người dùng đi qua ob-finish (có firstRun) thấy ghi chú mẫu là dữ liệu mẫu, không phải cuộc họp thật
    của họ. Dữ liệu cũ và fixture parity không có firstRun nên giữ hành vi của prototype. */
function calNotes(): Note[] {
  const skipSample = !!state.settings.firstRun;
  return state.notes.filter(x => x.calendar && !(skipSample && isSampleNote(x.id)));
}
/** Cuộc họp trong lịch đang diễn ra (từ 10 phút trước giờ bắt đầu tới 10 phút sau giờ kết thúc), chưa ghi; gần giờ bắt đầu nhất. Bỏ qua sự kiện dài từ 24 giờ. */
export function ongoingCalNote() {
  return calNotes().filter(x => !recorded(x) && meetingNow(x, 10))
    .sort((a, b) => Math.abs(minutesPastStart(a)) - Math.abs(minutesPastStart(b)))[0] || null;
}

/** Lịch vừa đổi ghi chú. moved: ghi chú đã dời giờ, giữ id (#309): bỏ thẻ của giờ cũ, giờ mới được hỏi lại. Đã Bỏ qua thì vẫn bỏ qua.
    Thẻ của app đang giữ micro thì ở lại, vì cuộc gọi vẫn đang diễn ra; ghi chú dời khỏi bây giờ thì thẻ thành cuộc gọi ngoài lịch. */
export function calendarChanged(moved: string[]) {
  for (const id of moved) {
    const c = det.card?.noteId === id ? det.card : null; const n = noteById(id);
    if (c?.kind === 'app' && n && meetingNow(n)) continue;
    det.seen.delete(id); det.auto.delete(id); det.calAt.delete(id);
    if (c?.kind === 'app') { det.card = { kind: 'app', app: c.app }; showCard(); } else if (c) det.card = null;
  }
  render();
}

/* ---------- Tự phát hiện cuộc họp: lịch (thật, trên lịch mẫu) và app họp (mô phỏng trên web) ---------- */
export const DETECT_APPS = ['Zoom', 'Google Meet', 'Microsoft Teams'];
/** seen: cuộc họp trong lịch đã hỏi; auto: đã tự ghi (Luôn ghi). popup: cửa sổ nổi hay thông báo đang hiện, để hết việc thì ẩn theo.
    loose: app đã hỏi khi không khớp cuộc họp nào trong lịch. calAt: lúc hiện thẻ theo lịch chưa ai trả lời.
    hold: đã bấm Ghi lại, chờ bắt đầu ghi, thẻ đứng yên để đổi tại chỗ thành lời thoại (detect/companion.ts).
    forced: thông báo macOS của thẻ này không hiện được nên hỏi trên cửa sổ nổi.
    end: app họp đã nhả micro, đang hỏi "Cuộc họp đã kết thúc?". next: cuộc họp mới bắt đầu trong lúc hỏi { from, apps }.
    kept: ghi chú đang ghi mà người dùng đã chọn Ghi tiếp khi chưa vào cuộc họp khác.
    skip: lúc Bỏ qua thẻ theo lịch khi chưa vào họp. */
export const det: Record<string, any> = { card: null, seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), skip: new Map(), next: null, kept: '', endTimer: null, popup: false, notice: false, hold: false, forced: false, end: '' };
/* Cuộc họp đã Bỏ qua (hoặc Esc) được lưu theo ngày, tải lại trang không nhắc lại. */
export function detectDismissed() { const d = detectCfg(); const today = todayISO(); if (!d.dismissed || d.dismissed.date !== today) d.dismissed = { date: today, ids: [] }; return d.dismissed; }
function nowMin() { return nowMinutes(); }
/** Theo lịch: bản desktop hỏi khi cuộc họp bắt đầu (trễ tối đa 10 phút, lúc máy vừa thức dậy); bản web nhắc trước `lead` phút như prototype */
const CAL_LATE_MIN = 10;
/** Thời gian thẻ nổi hiện trước khi tự ẩn: AUTO_HIDE_MS của electron/meeting-popup.ts */
const CARD_MS = 10_000;
export function detectCheck() {
  syncMeetingWatch();
  if (rec.active || det.hold || !state.settings.onboarded) return;
  if (det.next) { void startNextMeeting(); return; }
  // Thông báo macOS không cho biết khi nào nó hết hiện, nên không chờ thẻ trước đóng
  if (det.card && !(floating() && !popupOn())) return;
  const d = detectCfg(); const cal = state.settings.calendars;
  if (!d.on || meetChoice(CALENDAR_CHOICE) === 'never' || !(cal.google || cal.outlook || cal.macos)) return;
  const due = (left: number) => (floating() ? left <= 0 && left > -CAL_LATE_MIN : left >= 0 && left <= d.lead);
  // Link họp của app đã chọn Không ghi: không hỏi. Luôn ghi: chờ app bật micro rồi ghi, nếu đang theo dõi được
  const byApp = (x: Note) => { const c = x.meetApp ? meetChoice(x.meetApp) : 'ask'; return c === 'never' || (c === 'always' && meet.status === 'watching'); };
  // Vào họp sớm hơn 10 phút: app đang giữ micro đã được hỏi rồi thì không hỏi lại theo lịch
  const asked = (x: Note) => [...meet.apps].some(a => det.loose.has(a) && fitsApp(x, a));
  // Bản web nhắc như prototype: chỉ cuộc họp của hôm nay
  const next = calNotes().filter(x => (floating() || x.date === todayISO()) && !det.seen.has(x.id) && !detectDismissed().ids.includes(x.id) && !recorded(x) && !byApp(x) && !asked(x))
    .map(x => ({ x, left: -minutesPastStart(x) })).filter(o => due(o.left)).sort((a, b) => a.left - b.left)[0];
  if (!next) return;
  // Luôn ghi với cuộc họp trong lịch cũng hỏi ở đây: tới giờ mà chưa có app họp nào bật micro thì chưa chắc người dùng đã vào họp
  if (floating()) det.calAt.set(next.x.id, Date.now());
  showDetect({ kind: 'cal', noteId: next.x.id });
}
/** Bản desktop: cửa sổ ẩn thì không có lần vẽ nào, nên tự xem lịch mỗi 15 giây */
export function initDetect() {
  if (!floating()) return;
  initCompanion();
  // Trang vừa tải lại (sau crash): cửa sổ nổi của lần trước không còn bản ghi nào. Lần vẽ đầu đã hiện thẻ mới thì để nguyên
  if (!det.popup) { bridge()?.popup?.notify(null); bridge()?.popup?.hide(); }
  setInterval(detectCheck, 15_000);
}

function showDetect(card) {
  det.card = card; det.forced = false; if (card.noteId) det.seen.add(card.noteId); renderDetect();
  const n = card.noteId ? noteById(card.noteId) : null;
  if (floating()) announce(t('detect.announce.card', { title: cardTitle(card, n) }));
  else announce(card.kind === 'cal' && n ? t('detect.announce.cal', { title: n.title, time: n.start }) : t('detect.announce.app', { app: card.app }));
  showCard();
}
const cardTitle = (c, n?: Note | null) => [c.app || n?.meetApp, n?.title].filter(Boolean).join(' · ');

/* ---------- Cửa sổ nổi (bản desktop, electron/meeting-popup.ts): thẻ hỏi ghi. Từ lúc bắt đầu ghi: detect/companion.ts ---------- */
/** Có cửa sổ nổi thì không vẽ thẻ trong trang. Bản web không có cửa sổ nổi. */
const floating = () => !!bridge()?.popup;
/** false: hỏi bằng thông báo macOS thay cho thẻ nổi. Dữ liệu cũ không có popup thì coi như bật */
export function popupOn() { return detectCfg().popup !== false; }
/** Thẻ đang hỏi nằm trên cửa sổ nổi; false khi hỏi bằng thông báo macOS */
export const cardFloats = () => !!det.card && (popupOn() || det.forced);
const theme = (): 'light' | 'dark' => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
function showCard(forceCard = false) {
  const api = bridge()?.popup; const c = det.card; if (!api || !c || rec.active) return;
  const n = c.noteId ? noteById(c.noteId) : null; const app = c.app || n?.meetApp || '';
  api.onAction(popupAction); det.popup = true;
  if (forceCard) det.forced = true;
  det.notice = !cardFloats();
  if (det.notice) { api.notify({ title: cardTitle(c, n), body: t('popup.ask.title'), record: t('popup.record'), dismiss: t('popup.dismiss') }); return; }
  // Đã chọn Luôn ghi mà vẫn phải hỏi (đang có hộp thoại mở): không mời chọn lại
  api.show({ kind: 'card', app, title: n?.title || '', always: !!app && !BROWSERS.has(app) && meetChoice(app) !== 'always', theme: theme() });
}
function hidePopup() { closeNotice(); if (!det.popup) return; det.popup = false; bridge()?.popup?.hide(); }
/** Gỡ thông báo macOS đang hỏi ghi. Tách khỏi hide(): cửa sổ nổi có thể đang hiện kết quả của cuộc họp trước */
function closeNotice() { if (!det.notice) return; det.notice = false; bridge()?.popup?.notify(null); }

/** Nút trên cửa sổ nổi và trên thông báo macOS. timeout: thẻ tự ẩn sau 10 giây, không tính là Bỏ qua. */
export function popupAction(a: PopupAction) {
  switch (a) {
    case 'rec':
      // Thẻ vừa hết việc, hay đang chuẩn bị một bản ghi khác: ẩn cửa sổ nổi vì tiến trình chính đã dừng hẹn tự ẩn
      if (!det.card || recOpening()) { closeDetect(); bridge()?.popup?.hide(); } else detectRec();
      break;
    // Thông báo macOS không hiện được: dùng thẻ nổi
    case 'fallback': if (det.card) showCard(true); break;
    case 'dismiss': dismissDetect(); break;
    // App đang đặt Luôn ghi mà phải hỏi vì có hộp thoại mở: hết giờ thì ghi, hộp còn mở thì hiện lại thẻ
    case 'timeout': if (!det.card) break; if (!alwaysNow(det.card)) closeDetect(); else if (!autoRecord(det.card)) showCard(); break;
    // Luôn ghi: đặt cho app rồi ghi cuộc họp này
    case 'always': { const c = det.card; const app = c && (c.app || noteById(c.noteId)?.meetApp); if (app) { setMeetChoice(app, a); if (settingsHome()) render(); } popupAction('rec'); break; }
    case 'keep': keepRecording(); break;
    // Không mở cửa sổ chính: cửa sổ nổi đi tiếp với kết quả
    case 'stop': if (rec.active) recStop('user'); break;
    case 'mark': addMark(); break;
    // Ẩn lúc đang hỏi kết thúc: như Ghi tiếp, không thì câu hỏi còn đó
    case 'hide': if (rec.active && det.end) keepRecording(); companionAction(a); break;
    default: companionAction(a);
  }
}

function keepRecording() { det.kept = det.next ? '' : rec.noteId || ''; det.next = null; cancelEndAsk(); }

/** App của thẻ đang đặt Luôn ghi và đang giữ micro */
function alwaysNow(c): boolean {
  const n = noteById(c.noteId); const app = c.app || n?.meetApp;
  return !!app && !BROWSERS.has(app) && meetChoice(app) === 'always' && [...meet.apps].some(a => appLabel(a, n) === app);
}

/** Dữ liệu chữ của thẻ trong trang (bản web). null khi ghi chú của cuộc họp trong lịch không còn. */
export function detectCardText(c): DetectCardText | null {
  if (c.kind === 'cal') {
    const n = noteById(c.noteId); if (!n) return null;
    return { kind: 'cal', title: n.title, start: n.start, left: minutesOf(n.start) - nowMin() };
  }
  return { kind: 'app', app: c.app, short: shortApp(c.app) };
}
type DetectCardText = { kind: 'app'; app: string; short: string } | { kind: 'cal'; title: string; start: string; left: number };

export function renderDetect() {
  const root = $('#detect-root'); if (!root) return;
  // Thẻ hết việc khi đã ghi hay khi ghi chú của nó không còn; đã dừng ghi thì bỏ câu hỏi kết thúc
  if (rec.active) { det.card = null; if (det.next && det.next.from !== rec.noteId) det.next = null; } else { cancelEndAsk(); det.kept = ''; }
  if (det.card?.kind === 'cal' && !noteById(det.card.noteId)) det.card = null;
  syncCompanion();
  const c = det.card;
  if (!c && !det.hold) { if (comp.on) closeNotice(); else hidePopup(); }
  // Bản desktop: cửa sổ nổi là chỗ duy nhất hiện thẻ, thẻ không che nội dung trang
  if (floating()) { if (root.firstElementChild) morph(root, ''); document.body.classList.remove('has-detect'); return; }
  // Đang xử lý ghi chú khác: tạm ẩn thẻ, giữ thẻ để hiện lại sau
  if (!c || !state.settings.onboarded || proc.noteId) { morph(root, ''); document.body.classList.remove('has-detect'); return; }
  const ct = detectCardText(c); if (!ct) { det.card = null; renderDetect(); return; }
  let title, sub, ic, extra = '';
  if (ct.kind === 'cal') {
    title = t('detect.card.calTitle', { title: esc(ct.title) }); sub = ct.left > 0 ? t('detect.card.calStartLeft', { time: ct.start, count: ct.left }) : t('detect.card.calStart', { time: ct.start }); ic = 'calendar';
    extra = `<button class="btn btn-sm" data-action="detect-open">${icon('edit', 'icon icon-sm')}${t('detect.card.openNote')}<span class="sr-only"> ${t('detect.card.openNoteSr', { title: esc(ct.title) })}</span></button>`;
  } else {
    title = t('detect.card.appTitle', { app: esc(ct.app) }); sub = t('detect.card.appSub'); ic = 'mic';
    extra = `<button class="btn btn-sm btn-ghost" data-action="detect-mute">${t('detect.card.mute', { app: esc(ct.short) })}</button>`;
  }
  const actions = `<button class="btn btn-sm btn-ghost" data-action="detect-dismiss">${t('detect.card.dismiss')}</button>${extra}<button class="btn btn-sm btn-primary" data-action="detect-rec">${icon('mic', 'icon icon-sm')}${t('detect.card.record')}</button>`;
  morph(root, `<aside class="detect-card" role="region" aria-labelledby="detect-title">
    <div class="od-row-top" style="--od-gap:12px"><span class="detect-icon" aria-hidden="true">${icon(ic)}</span><div class="od-field od-fill"><strong id="detect-title">${title}</strong><span class="small muted">${sub}</span></div>${c.kind === 'app' && !isDesktop() ? `<span class="badge badge-later od-fixed">${t('detect.card.simulated')}</span>` : ''}</div>
    ${recCfg().consentAsk ? `<p class="small detect-consent">${icon('info', 'icon icon-sm')}<span>${t('detect.card.consent')}</span></p>` : ''}
    <div class="detect-actions">${actions}</div>
  </aside>`);
  document.body.classList.add('has-detect'); trackDetectH(root);
}
/* --detect-h (overrides.css: chừa đáy .main, scroll-padding-bottom) theo chiều cao thật của thẻ. Đo một lần lúc vẽ thì sai khi
   font web tải xong sau đó: 14/12, Chromium 160 trên Linux đo thẻ 259px bằng font dự phòng, font xong thẻ còn 215px, Tab vào
   mục cuối thanh mục Cài đặt cuộn .main thêm 44px. Thẻ đổi cao vì cửa sổ đổi cỡ hay đổi ngôn ngữ cũng vậy. */
let detectRO: ResizeObserver | null = null;
let detectMeasured: Element | null = null;
function trackDetectH(root: HTMLElement) {
  const set = () => { const card = root.firstElementChild as HTMLElement | null; if (card) document.documentElement.style.setProperty('--detect-h', card.offsetHeight + 'px'); };
  /* Đo ngay (ép layout) chỉ khi thẻ là node mới. Morph giữ node cũ thì ResizeObserver báo mọi lần thẻ đổi cao, trước khung hình
     kế tiếp: đọc offsetHeight ở mỗi lần vẽ ép layout cả trang giữa lúc vẽ màn (list-windowing.spec.ts, long task màn Ghi chú) */
  if (root.firstElementChild !== detectMeasured || !detectRO) { detectMeasured = root.firstElementChild; set(); }
  if (!detectRO && typeof ResizeObserver !== 'undefined') { detectRO = new ResizeObserver(set); detectRO.observe(root); }
}
export function dismissDetect() { const c = det.card; if (c && c.noteId) { if (c.kind === 'cal' && !meet.apps.size) det.skip.set(c.noteId, Date.now()); const dd = detectDismissed(); if (!dd.ids.includes(c.noteId)) dd.ids.push(c.noteId); save(); } closeDetect(); }
export function closeDetect() { const had = $('#detect-root').contains(document.activeElement); det.card = null; renderDetect(); if (had) focusBack(null); }
/** Không hỏi với app họp của thẻ đang hiện (nút trên thẻ của bản web); hoàn tác được */
export function muteDetect() {
  const app = det.card && det.card.app; if (!app) return;
  setMeetChoice(app, 'never'); closeDetect();
  toast(t('detect.muted', { app: esc(app) }), 'info', 4000, () => { setMeetChoice(app, 'ask'); if (settingsHome()) render(); });
  if (settingsHome()) render();
}
/** Ghi chú để bắt đầu ghi ngay (thẻ app họp, popup, menubar): cuộc họp trong lịch đang diễn ra, không có thì tạo ghi chú mới tên label */
export function noteForQuickRec(label: string): string {
  const cal = ongoingCalNote(); return cal ? cal.id : newQuickNote(label);
}
function newQuickNote(label: string): string {
  // Menubar, phím tắt, menu app, thẻ phát hiện: ghi chú mới là nháp như Ghi âm ngay (#232)
  const nn = blankNote(label); markDraft(nn, currentPath()); state.notes.unshift(nn); save(); return nn.id;
}
export function detectRec() {
  const c = det.card; if (!c) return;
  if (recOpening()) { toast(t('detect.recOpening'), 'info', 2500); return; }
  if (floating()) { void recordFromCard(c); return; }
  closeDetect();
  const id = c.kind === 'cal' && c.noteId ? c.noteId : noteForQuickRec(t('detect.quickTitle', { app: c.app, time: nowHM() }));
  rec.fromCard = true; go('note/' + id + '?rec=1');
}
/** Bấm Ghi lại ở cửa sổ nổi, ở thông báo, hoặc Luôn ghi: ghi ngay, cửa sổ chính không hiện và không đổi màn. Bước nào cần người dùng
    (quyền, kiểm tra trước khi ghi, lỗi micro, khôi phục bản ghi dở) thì mới mở cửa sổ chính; ghi được rồi thì cửa sổ nổi chuyển sang lời thoại. */
async function recordFromCard(c) {
  const app = c.app || noteById(c.noteId)?.meetApp || '';
  const id = noteById(c.noteId) ? c.noteId : newQuickNote(t('detect.quickTitle', { app, time: nowHM() }));
  const n = noteById(id)!;
  det.calAt.delete(id); comp.app = { id, name: app }; det.card = null; det.hold = true;
  // Hộp nào mở ra trong lúc chuẩn bị cũng cần người dùng trả lời: hiện cửa sổ chính ngay, không chờ recStart xong
  let opened = false;
  const openMain = () => { if (opened) return; opened = true; hidePopup(); bridge()?.popup?.openMain(); };
  const boxes = setInterval(() => { if ($('#modal-root')?.firstElementChild) openMain(); }, 150);
  try { await recStart(id, { quick: true, confirmed: !hasRecording(n) }); } finally { clearInterval(boxes); det.hold = false; }
  if (!rec.active) openMain();
  renderDetect();
}
