import { detectCfg } from '../config/detect';
import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { announce } from '../core/announce';
import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { nowHM, nowMinutes, todayISO } from '../core/clock';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { blankNote, minutesOf, noteById } from '../data/query';
import { isSampleNote } from '../data/sample';
import { save } from '../data/save';
import { focusBack } from '../overlays/focus';
import { proc } from '../processing';
import { go, render } from '../router';
import { startCalendarSync } from '../calendar/sync';
import { bridge, type MeetingWatchEvent, type MeetingWatchStatus } from '../platform/bridge';
import { listMics, micLabel, perm, realMics, refreshMicSelects } from '../recording/devices';
import { pre } from '../recording/precheck';
import { recStop } from '../recording/capture';

/* Cắm hoặc rút micro: tự chuyển sang micro mới (hoàn tác được), rút micro đang chọn thì về micro mặc định.
   Trình duyệt chỉ cho biết tên thiết bị sau khi đã cấp quyền micro, nên trước đó chỉ cập nhật danh sách. */
export async function onDeviceChange() {
  const before = perm.known || new Set(perm.devices.map(d => d.deviceId));
  await listMics(); perm.known = new Set(perm.devices.map(d => d.deviceId)); refreshMicSelects();
  const mics = realMics(); if (!mics.length || !mics[0].label) return;
  const c = recCfg();
  if (c.micId !== 'default' && !mics.some(d => d.deviceId === c.micId)) {
    if (rec.active || pre.stream) return; // đang ghi: micLost() dừng và lưu; đang kiểm tra: người dùng tự chọn trong hộp
    c.micId = 'default'; save(); refreshMicSelects(); toast('Micro đang dùng vừa được rút ra. Mình về micro mặc định của máy.', 'info', 4000); return;
  }
  const added = mics.filter(d => !before.has(d.deviceId));
  if (!added.length || !detectCfg().micSwitch || pre.stream) return;
  const dev = added[added.length - 1]; const prev = c.micId;
  c.micId = dev.deviceId; save(); refreshMicSelects();
  if (rec.active) { toast(`Đã nhận “${esc(dev.label)}”. Micro này dùng từ lần ghi sau.`, 'info', 4500); return; }
  toast(`Đã chuyển sang micro mới: “${esc(dev.label)}”.`, 'info', 4000, () => { c.micId = prev; save(); refreshMicSelects(); toast(`Đã dùng lại “${esc(micLabel(prev))}”.`, 'info', 1800); });
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
// Lịch trên máy Mac (bản desktop): sự kiện thành ghi chú calendar:true, vẽ lại khi có thay đổi
startCalendarSync(() => { render(); });

export function detectSim(app) {
  const d = detectCfg();
  if (rec.active) { toast('Đang ghi rồi, mình không nhắc thêm.', 'info', 2500); return; }
  if (!d.apps) { toast('Bật “App họp dùng micro” trong Cài đặt › Tự phát hiện trước đã.', 'error', 3500); return; }
  if (d.muted.includes(app)) { toast(`${esc(app)} đang nằm trong danh sách không hỏi.`, 'error', 3000); return; }
  showDetect({ kind: 'app', app });
}

/* ---------- App họp thật (bản desktop): cunot-helper mic-users --watch qua electron/meeting-detect.ts ---------- */
/** on: đã bật theo dõi; apps: app họp đang dùng micro theo tin gần nhất, để mỗi phiên dùng micro chỉ nhắc một lần */
export const meet: { on: boolean; status: MeetingWatchStatus; apps: Set<string> } = { on: false, status: 'off', apps: new Set() };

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

/** Số giây chờ trên thẻ “Cuộc họp có vẻ đã kết thúc” trước khi tự dừng ghi */
export const END_WAIT_S = 30;
/* Đang ghi: app họp đã dùng micro (lúc bắt đầu ghi hay trong lúc ghi) vừa nhả micro và không còn app họp nào giữ micro thì hỏi dừng.
   App họp lấy lại micro trong lúc đếm thì đóng thẻ, ghi tiếp. App trong muted không tính. */
function meetingEndCheck(prev: Set<string>, apps: string[], muted: string[]) {
  const tracked = (a: string) => !muted.includes(a);
  const live = apps.some(tracked);
  if (det.card?.kind === 'end') { if (live) closeDetect(); return; }
  const ended = [...prev].find(a => !apps.includes(a) && tracked(a));
  if (ended && !live) showEnd(ended);
}
function showEnd(app: string) {
  det.card = { kind: 'end', app, left: END_WAIT_S };
  clearInterval(det.endTimer); det.endTimer = setInterval(endTick, 1000);
  renderDetect();
  announce(`${app} đã tắt micro, cuộc họp có vẻ đã kết thúc. Mình sẽ tự dừng ghi sau ${END_WAIT_S} giây. Có nút Ghi tiếp ở góc màn hình.`);
}
// Đếm cả khi đang tạm dừng ghi; hết giờ thì dừng như bấm Dừng ghi
function endTick() {
  const c = det.card;
  if (c?.kind !== 'end' || !rec.active) { clearInterval(det.endTimer); return; }
  c.left--; const el = $('#detect-left'); if (el) el.textContent = String(c.left);
  if (c.left > 0) return;
  closeDetect(); recStop();
  toast(`Mình đã tự dừng ghi vì ${esc(c.app)} đã tắt micro.`, 'info', 4500);
}

/** Tên ngắn cho nhãn nút: bỏ phần đoán trong ngoặc và tên hãng, “Google Chrome (có thể là Google Meet)” → “Chrome”. */
export function shortApp(app: string) { return app.replace(/\s*\(.*\)$/, '').replace(/^(Google|Microsoft) /, ''); }

/** Bật theo dõi khi “App họp dùng micro” bật và đã qua onboarding, tắt khi không. Gọi mỗi lần vẽ, chỉ gửi lệnh khi đổi. */
export function syncMeetingWatch() {
  const api = bridge()?.meetingDetect; if (!api) return;
  const want = !!(detectCfg().apps && state.settings.onboarded);
  if (want === meet.on) return;
  meet.on = want; meet.apps = new Set();
  if (!want) { meet.status = 'off'; void api.watch(false); if (det.card?.kind === 'end') closeDetect(); return; }
  const apply = (ev: MeetingWatchEvent) => {
    if (!meet.on) return;
    const changed = ev.status !== meet.status; meet.status = ev.status;
    if (ev.status === 'watching') onMicApps(ev.apps); else meet.apps = new Set();
    if (changed) render();
  };
  api.watch(true, apply).then(apply, () => apply({ status: 'error', apps: [] }));
}

/** Cuộc họp trong lịch hôm nay đang diễn ra (từ 10 phút trước giờ bắt đầu tới 10 phút sau giờ kết thúc), chưa ghi; gần giờ bắt đầu nhất. */
export function ongoingCalNote() {
  const cur = nowMin(); const skipSample = !!state.settings.firstRun;
  return state.notes.filter(x => x.calendar && !(skipSample && isSampleNote(x.id)) && x.date === todayISO() && !x.audio && !x.transcript.length
    && minutesOf(x.start) - 10 <= cur && cur <= minutesOf(x.end || x.start) + 10)
    .sort((a, b) => Math.abs(minutesOf(a.start) - cur) - Math.abs(minutesOf(b.start) - cur))[0] || null;
}

/* ---------- Tự phát hiện cuộc họp: lịch (thật, trên lịch mẫu) và app họp (mô phỏng trên web) ---------- */
export const DETECT_APPS = ['Zoom', 'Google Meet', 'Microsoft Teams'];
export const det: Record<string, any> = { card: null, seen: new Set(), endTimer: null };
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
  announce(n ? `Sắp họp: ${n.title}, lúc ${n.start}. Có nút Ghi âm ở góc màn hình.` : `${card.app} đang dùng micro. Có nút Ghi âm ở góc màn hình.`);
}
export function renderDetect() {
  const root = $('#detect-root'); if (!root) return;
  // Thẻ Sắp họp và app họp hết việc khi đã ghi; thẻ kết thúc hết việc khi đã dừng ghi
  if (det.card && (det.card.kind === 'end') !== !!rec.active) det.card = null;
  const c = det.card;
  if (c?.kind !== 'end') clearInterval(det.endTimer);
  // Đang xử lý ghi chú khác: tạm ẩn thẻ Sắp họp và app họp, giữ thẻ để hiện lại sau. Thẻ kết thúc đang đếm nên luôn hiện.
  if (!c || !state.settings.onboarded || (proc.noteId && c.kind !== 'end')) { morph(root, ''); document.body.classList.remove('has-detect'); return; }
  let title, sub, ic, extra = '';
  if (c.kind === 'end') {
    title = 'Cuộc họp có vẻ đã kết thúc'; sub = `${esc(c.app)} đã tắt micro. Tự dừng ghi sau <span id="detect-left">${c.left}</span> giây.`; ic = 'stop';
  } else if (c.kind === 'cal') {
    const n = noteById(c.noteId); if (!n) { det.card = null; renderDetect(); return; }
    const left = minutesOf(n.start) - nowMin();
    title = 'Sắp họp: ' + esc(n.title); sub = `Bắt đầu lúc ${n.start}${left > 0 ? ` · còn ${left} phút` : ''}`; ic = 'calendar';
    extra = `<button class="btn btn-sm" data-action="detect-open">${icon('edit', 'icon icon-sm')}Mở ghi chú<span class="sr-only"> ${esc(n.title)} để chuẩn bị</span></button>`;
  } else {
    title = `${esc(c.app)} đang dùng micro`; sub = 'Có vẻ bạn đang vào họp'; ic = 'mic';
    extra = `<button class="btn btn-sm btn-ghost" data-action="detect-mute">Không hỏi với ${esc(shortApp(c.app))}</button>`;
  }
  // Ghi tiếp dùng detect-dismiss (Esc cũng vậy), Dừng ghi dùng chung rec-stop với thanh ghi
  const actions = c.kind === 'end'
    ? `<button class="btn btn-sm" data-action="detect-dismiss">Ghi tiếp</button><button class="btn btn-sm btn-danger" data-action="rec-stop">${icon('stop', 'icon icon-sm')}Dừng ghi</button>`
    : `<button class="btn btn-sm btn-ghost" data-action="detect-dismiss">Bỏ qua</button>${extra}<button class="btn btn-sm btn-primary" data-action="detect-rec">${icon('mic', 'icon icon-sm')}Ghi âm</button>`;
  morph(root, `<aside class="detect-card" role="region" aria-labelledby="detect-title">
    <div class="od-row-top" style="--od-gap:12px"><span class="detect-icon" aria-hidden="true">${icon(ic)}</span><div class="od-field od-fill"><strong id="detect-title">${title}</strong><span class="small muted">${sub}</span></div>${c.kind === 'app' && !isDesktop() ? '<span class="badge badge-later od-fixed">Mô phỏng</span>' : ''}</div>
    ${c.kind !== 'end' && recCfg().consentAsk ? `<p class="small detect-consent">${icon('info', 'icon icon-sm')}<span>Nhớ báo mọi người trước khi ghi.</span></p>` : ''}
    <div class="detect-actions">${actions}</div>
  </aside>`);
  document.body.classList.add('has-detect'); document.documentElement.style.setProperty('--detect-h', (root.firstElementChild as HTMLElement).offsetHeight + 'px');
}
export function dismissDetect() { const c = det.card; if (c && c.kind === 'end') { closeDetect(); toast('Mình ghi tiếp nhé.', 'info', 1500); return; } if (c && c.kind === 'cal') { const dd = detectDismissed(); if (!dd.ids.includes(c.noteId)) dd.ids.push(c.noteId); save(); } closeDetect(); }
export function closeDetect() { const had = $('#detect-root').contains(document.activeElement); det.card = null; renderDetect(); if (had) focusBack(null); }
export function detectRec() {
  const c = det.card; if (!c) return; closeDetect();
  let id = c.noteId;
  // Đang có cuộc họp trong lịch thì ghi vào ghi chú của cuộc họp đó
  if (c.kind === 'app') id = ongoingCalNote()?.id;
  if (!id) { const nn = blankNote(`Họp ${c.app} ${nowHM()}`); state.notes.unshift(nn); save(); id = nn.id; }
  rec.fromCard = true; go('note/' + id + '?rec=1');
}
