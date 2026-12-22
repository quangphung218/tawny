import { detectCfg } from '../config/detect';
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
import { focusBack } from '../overlays/focus';
import { proc } from '../processing';
import { go, render, route, settingsHome } from '../router';
import { startCalendarSync } from '../calendar/sync';
import { startRemindersSync } from '../reminders/sync';
import { bridge, type MeetingWatchEvent, type MeetingWatchStatus, type PopupAction } from '../platform/bridge';
import { listMics, micLabel, perm, realMics, refreshMicSelects } from '../recording/devices';
import { pre } from '../recording/precheck';
import { recStop } from '../recording/capture';
import { currentPath, markDraft } from '../recording/draft';

/* Cắm hoặc rút micro: tự chuyển sang micro mới (hoàn tác được), rút micro đang chọn thì về micro mặc định.
   Trình duyệt chỉ cho biết tên thiết bị sau khi đã cấp quyền micro, nên trước đó chỉ cập nhật danh sách. */
export async function onDeviceChange() {
  const before = perm.known || new Set(perm.devices.map(d => d.deviceId));
  await listMics(); perm.known = new Set(perm.devices.map(d => d.deviceId)); refreshMicSelects();
  const mics = realMics(); if (!mics.length || !mics[0].label) return;
  const c = recCfg();
  if (c.micId !== 'default' && !mics.some(d => d.deviceId === c.micId)) {
    if (rec.active || pre.stream) return; // đang ghi: micLost() dừng và lưu; đang kiểm tra: người dùng tự chọn trong hộp
    c.micId = 'default'; save(); refreshMicSelects(); toast(t('detect.mic.unplugged'), 'info', 4000); return;
  }
  const added = mics.filter(d => !before.has(d.deviceId));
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
  const d = detectCfg();
  if (rec.active) { toast(t('detect.sim.recording'), 'info', 2500); return; }
  if (!d.apps) { toast(t('detect.sim.off'), 'error', 3500); return; }
  if (d.muted.includes(app)) { toast(t('detect.sim.muted', { app: esc(app) }), 'error', 3000); return; }
  showDetect({ kind: 'app', app });
}

/* ---------- App họp thật (bản desktop): tawny-helper mic-users --watch qua electron/meeting-detect.ts ---------- */
/** on: đã bật theo dõi; apps: app họp đang dùng micro theo tin gần nhất, để mỗi phiên dùng micro chỉ nhắc một lần */
export const meet: { on: boolean; status: MeetingWatchStatus; apps: Set<string> } = { on: false, status: 'off', apps: new Set() };

/** Có app họp (không bị tắt nhắc) đang dùng micro */
export function meetingAppOn() { const muted = detectCfg().muted; return [...meet.apps].some(a => !muted.includes(a)); }

/** Danh sách app họp đang dùng micro vừa đổi: app mới bật micro thì nhắc, trừ khi đang ghi, đã tắt, chưa qua onboarding hay nằm trong muted.
    Đang ghi thì theo dõi kết thúc: xem meetingEndCheck. */
export function onMicApps(apps: string[]) {
  const prev = meet.apps;
  const started = apps.filter(a => !prev.has(a));
  meet.apps = new Set(apps);
  const d = detectCfg();
  if (!d.apps || !state.settings.onboarded) return;
  if (rec.active) { meetingEndCheck(prev, apps, d.muted); return; }
  const app = started.find(a => !d.muted.includes(a));
  if (app) showDetect({ kind: 'app', app });
}

/** Số mili giây chờ sau khi app họp nhả micro rồi mới tự dừng ghi, để bỏ qua lần nhả micro chớp nhoáng */
export const END_STOP_MS = 3000;
/* Đang ghi: app họp đã dùng micro (lúc bắt đầu ghi hay trong lúc ghi) vừa nhả micro và không còn app họp nào giữ micro thì hẹn tự dừng.
   App họp lấy lại micro trong lúc chờ thì huỷ hẹn. App trong muted không tính. */
function meetingEndCheck(prev: Set<string>, apps: string[], muted: string[]) {
  const tracked = (a: string) => !muted.includes(a);
  if (apps.some(tracked)) { cancelEndStop(); return; }
  const ended = [...prev].find(a => !apps.includes(a) && tracked(a));
  if (ended && !det.endTimer) { const id = rec.noteId; det.endTimer = setTimeout(() => endStop(ended, id), END_STOP_MS); }
}
// Chờ cả khi đang tạm dừng ghi; hết giờ mà vẫn đang ghi đúng bản ghi đó thì dừng như bấm Dừng ghi
function endStop(app: string, noteId: string) {
  det.endTimer = null;
  if (!rec.active || rec.noteId !== noteId) return;
  recStop();
  toast(t('detect.endStop', { app: esc(app) }), 'info', 4500);
  announce(t('detect.endStop', { app }));
}
function cancelEndStop() { clearTimeout(det.endTimer); det.endTimer = null; }

/** Tên ngắn cho nhãn nút: bỏ phần đoán trong ngoặc và tên hãng, “Google Chrome (có thể là Google Meet)” → “Chrome”. */
export function shortApp(app: string) { return app.replace(/\s*\(.*\)$/, '').replace(/^(Google|Microsoft) /, ''); }

/** Bật theo dõi khi “App họp dùng micro” bật và đã qua onboarding, tắt khi không. Gọi mỗi lần vẽ, chỉ gửi lệnh khi đổi. */
export function syncMeetingWatch() {
  const api = bridge()?.meetingDetect; if (!api) return;
  const want = !!(detectCfg().apps && state.settings.onboarded);
  if (want === meet.on) return;
  meet.on = want; meet.apps = new Set();
  if (!want) { meet.status = 'off'; void api.watch(false); cancelEndStop(); return; }
  const apply = (ev: MeetingWatchEvent) => {
    if (!meet.on) return;
    const changed = ev.status !== meet.status; meet.status = ev.status;
    if (ev.status === 'watching') onMicApps(ev.apps); else meet.apps = new Set();
    if (changed) render();
  };
  api.watch(true, apply).then(apply, () => apply({ status: 'error', apps: [] }));
}

/** Cuộc họp trong lịch đang diễn ra (từ 10 phút trước giờ bắt đầu tới 10 phút sau giờ kết thúc), chưa ghi; gần giờ bắt đầu nhất. Bỏ qua sự kiện dài từ 24 giờ. */
export function ongoingCalNote() {
  const skipSample = !!state.settings.firstRun;
  return state.notes.filter(x => x.calendar && !(skipSample && isSampleNote(x.id)) && !x.audio && !x.transcript.length
    && minutesPastStart(x) >= -10 && minutesPastEnd(x) <= 10 && !isLongEvent(x))
    .sort((a, b) => Math.abs(minutesPastStart(a)) - Math.abs(minutesPastStart(b)))[0] || null;
}

/** Lịch vừa đổi ghi chú. moved: ghi chú đã dời giờ, giữ id (#309): bỏ thẻ của giờ cũ, giờ mới được nhắc lại. Đã Bỏ qua thì vẫn bỏ qua. */
export function calendarChanged(moved: string[]) {
  for (const id of moved) { det.seen.delete(id); if (det.card?.noteId === id) det.card = null; }
  render();
}

/* ---------- Tự phát hiện cuộc họp: lịch (thật, trên lịch mẫu) và app họp (mô phỏng trên web) ---------- */
export const DETECT_APPS = ['Zoom', 'Google Meet', 'Microsoft Teams'];
/** popup: đã gửi popup nổi cho thẻ đang hiện, để thẻ đóng thì ẩn theo */
export const det: Record<string, any> = { card: null, seen: new Set(), endTimer: null, popup: false };
/* Cuộc họp đã Bỏ qua (hoặc Esc) được lưu theo ngày, tải lại trang không nhắc lại. */
export function detectDismissed() { const d = detectCfg(); const today = todayISO(); if (!d.dismissed || d.dismissed.date !== today) d.dismissed = { date: today, ids: [] }; return d.dismissed; }
function nowMin() { return nowMinutes(); }
export function detectCheck() {
  syncMeetingWatch();
  if (det.card || rec.active || !state.settings.onboarded) return;
  const d = detectCfg(); const cal = state.settings.calendars;
  if (!d.calendar || !(cal.google || cal.outlook || cal.macos)) return;
  // Người dùng đi qua ob-finish (có firstRun) thấy ghi chú mẫu là dữ liệu mẫu, không phải cuộc họp thật của họ.
  // Dữ liệu cũ và fixture parity không có firstRun nên giữ hành vi của prototype.
  const skipSample = !!state.settings.firstRun;
  const next = state.notes.filter(x => x.calendar && !(skipSample && isSampleNote(x.id)) && x.date === todayISO() && !det.seen.has(x.id) && !detectDismissed().ids.includes(x.id) && !x.audio && !x.transcript.length)
    .map(x => ({ x, left: minutesOf(x.start) - nowMin() })).filter(o => o.left >= 0 && o.left <= d.lead).sort((a, b) => a.left - b.left)[0];
  if (next) showDetect({ kind: 'cal', noteId: next.x.id });
}
function showDetect(card) {
  det.card = card; if (card.noteId) det.seen.add(card.noteId); renderDetect();
  const n = card.noteId ? noteById(card.noteId) : null;
  announce(n ? t('detect.announce.cal', { title: n.title, time: n.start }) : t('detect.announce.app', { app: card.app }));
  showPopup();
}

/** Dữ liệu chữ của thẻ phát hiện, dùng chung cho thẻ trong app (renderDetect) và popup nổi (popupHtml của src/popup/main.ts).
    null khi ghi chú của cuộc họp trong lịch không còn. */
export function detectCardText(c): DetectCardText | null {
  if (c.kind === 'cal') {
    const n = noteById(c.noteId); if (!n) return null;
    return { kind: 'cal', title: n.title, start: n.start, left: minutesOf(n.start) - nowMin() };
  }
  return { kind: 'app', app: c.app, short: shortApp(c.app) };
}
type DetectCardText = { kind: 'app'; app: string; short: string } | { kind: 'cal'; title: string; start: string; left: number };

/* ---------- Popup nổi (bản desktop, electron/meeting-popup.ts): hiện kèm thẻ khi cửa sổ chính không ở trước mặt ---------- */
/** Bật trong Cài đặt › Tự phát hiện; dữ liệu cũ không có popup thì coi như bật */
export function popupOn() { return detectCfg().popup !== false; }
function showPopup() {
  const api = bridge()?.popup; const c = det.card;
  const t = api && c && popupOn() && !rec.active && (document.visibilityState !== 'visible' || !document.hasFocus()) ? detectCardText(c) : null;
  // Thẻ mới thay thẻ cũ mà không cần popup: ẩn popup của thẻ cũ
  if (!api || !t) { hidePopup(); return; }
  api.onAction(popupAction);
  api.show({ ...t, consent: !!recCfg().consentAsk, theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light' });
  det.popup = true;
}
// Popup tự ẩn sau 15 giây chỉ ẩn popup; thẻ trong app giữ nguyên
function hidePopup() { if (!det.popup) return; det.popup = false; bridge()?.popup?.hide(); }
/** Nút trên popup đi cùng luồng với nút của thẻ trong app */
export function popupAction(a: PopupAction) {
  if (a === 'rec') detectRec(); else if (a === 'dismiss') dismissDetect(); else if (a === 'mute') muteDetect();
}

export function renderDetect() {
  const root = $('#detect-root'); if (!root) return;
  // Thẻ Sắp họp và app họp hết việc khi đã ghi; đã dừng ghi thì huỷ hẹn tự dừng
  if (rec.active) det.card = null; else cancelEndStop();
  const c = det.card;
  if (!c) hidePopup();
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
export function dismissDetect() { const c = det.card; if (c && c.kind === 'cal') { const dd = detectDismissed(); if (!dd.ids.includes(c.noteId)) dd.ids.push(c.noteId); save(); } closeDetect(); }
export function closeDetect() { const had = $('#detect-root').contains(document.activeElement); det.card = null; renderDetect(); if (had) focusBack(null); }
/** Không hỏi với app họp của thẻ đang hiện (nút trên thẻ hoặc popup); hoàn tác được */
export function muteDetect() {
  const app = det.card && det.card.app; if (!app) return;
  const d = detectCfg(); if (!d.muted.includes(app)) d.muted.push(app); save(); closeDetect();
  toast(t('detect.muted', { app: esc(app) }), 'info', 4000, () => { d.muted = d.muted.filter(x => x !== app); save(); if (settingsHome()) render(); });
  if (settingsHome()) render();
}
/** Ghi chú để bắt đầu ghi ngay (thẻ app họp, popup, menubar): cuộc họp trong lịch đang diễn ra, không có thì tạo ghi chú mới tên label */
export function noteForQuickRec(label: string): string {
  const cal = ongoingCalNote(); if (cal) return cal.id;
  // Menubar, phím tắt, menu app, thẻ phát hiện: ghi chú mới là nháp như Ghi âm ngay (#232)
  const nn = blankNote(label); markDraft(nn, currentPath()); state.notes.unshift(nn); save(); return nn.id;
}
export function detectRec() {
  const c = det.card; if (!c) return;
  if (recOpening()) { toast(t('detect.recOpening'), 'info', 2500); return; }
  closeDetect();
  const id = c.kind === 'cal' && c.noteId ? c.noteId : noteForQuickRec(t('detect.quickTitle', { app: c.app, time: nowHM() }));
  rec.fromCard = true; go('note/' + id + '?rec=1');
}
