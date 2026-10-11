import { detectCfg } from '../config/detect';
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
import { listMics, micLabel, perm, realMics, refreshMicSelects } from '../recording/devices';
import { pre } from '../recording/precheck';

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

/* ---------- Tự phát hiện cuộc họp: lịch (thật, trên lịch mẫu) và app họp (mô phỏng) ---------- */
export const DETECT_APPS = ['Zoom', 'Google Meet', 'Microsoft Teams'];
export const det: Record<string, any> = { card: null, seen: new Set() };
/* Cuộc họp đã Bỏ qua (hoặc Esc) được lưu theo ngày, tải lại trang không nhắc lại. */
export function detectDismissed() { const d = detectCfg(); const today = todayISO(); if (!d.dismissed || d.dismissed.date !== today) d.dismissed = { date: today, ids: [] }; return d.dismissed; }
function nowMin() { return nowMinutes(); }
export function detectCheck() {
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
  if (rec.active) det.card = null; // đã ghi thì thẻ hết việc
  const c = det.card;
  if (!c || !state.settings.onboarded || proc.noteId) { morph(root, ''); document.body.classList.remove('has-detect'); return; } // đang xử lý: tạm ẩn, giữ thẻ để hiện lại sau
  let title, sub, ic, extra = '';
  if (c.kind === 'cal') {
    const n = noteById(c.noteId); if (!n) { det.card = null; renderDetect(); return; }
    const left = minutesOf(n.start) - nowMin();
    title = 'Sắp họp: ' + esc(n.title); sub = `Bắt đầu lúc ${n.start}${left > 0 ? ` · còn ${left} phút` : ''}`; ic = 'calendar';
    extra = `<button class="btn btn-sm" data-action="detect-open">${icon('edit', 'icon icon-sm')}Mở ghi chú<span class="sr-only"> ${esc(n.title)} để chuẩn bị</span></button>`;
  } else {
    title = `${esc(c.app)} đang dùng micro`; sub = 'Có vẻ bạn đang vào họp'; ic = 'mic';
    extra = `<button class="btn btn-sm btn-ghost" data-action="detect-mute">Không hỏi với ${esc(c.app)}</button>`;
  }
  morph(root, `<aside class="detect-card" role="region" aria-labelledby="detect-title">
    <div class="od-row-top" style="--od-gap:12px"><span class="detect-icon" aria-hidden="true">${icon(ic)}</span><div class="od-field od-fill"><strong id="detect-title">${title}</strong><span class="small muted">${sub}</span></div>${c.kind === 'app' ? '<span class="badge badge-later od-fixed">Mô phỏng</span>' : ''}</div>
    ${recCfg().consentAsk ? `<p class="small detect-consent">${icon('info', 'icon icon-sm')}<span>Nhớ báo mọi người trước khi ghi.</span></p>` : ''}
    <div class="detect-actions"><button class="btn btn-sm btn-ghost" data-action="detect-dismiss">Bỏ qua</button>${extra}<button class="btn btn-sm btn-primary" data-action="detect-rec">${icon('mic', 'icon icon-sm')}Ghi âm</button></div>
  </aside>`);
  document.body.classList.add('has-detect'); document.documentElement.style.setProperty('--detect-h', (root.firstElementChild as HTMLElement).offsetHeight + 'px');
}
export function dismissDetect() { const c = det.card; if (c && c.kind === 'cal') { const dd = detectDismissed(); if (!dd.ids.includes(c.noteId)) dd.ids.push(c.noteId); save(); } closeDetect(); }
export function closeDetect() { const had = $('#detect-root').contains(document.activeElement); det.card = null; renderDetect(); if (had) focusBack(null); }
export function detectRec() {
  const c = det.card; if (!c) return; closeDetect();
  let id = c.noteId;
  if (c.kind === 'app') { const nn = blankNote(`Họp ${c.app} ${nowHM()}`); state.notes.unshift(nn); save(); id = nn.id; }
  rec.fromCard = true; go('note/' + id + '?rec=1');
}
