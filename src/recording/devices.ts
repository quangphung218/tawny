import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { refreshPermUI } from '../screens/settings';

/* ---------- Quyền micro và thiết bị ---------- */
export const perm: Record<string, any> = { state: 'unknown', devices: [], watched: false };
export async function micPermState() {
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return (perm.state = 'unsupported');
  try {
    if (navigator.permissions && navigator.permissions.query) {
      const p = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (!perm.watched) { perm.watched = true; p.onchange = () => { perm.state = p.state; refreshPermUI(); }; }
      return (perm.state = p.state);
    }
  } catch (e) { /* Firefox cũ chưa hỗ trợ truy vấn quyền micro */ }
  return perm.state === 'unknown' ? 'prompt' : perm.state;
}
export async function listMics() { try { perm.devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch (e) { perm.devices = []; } return perm.devices; }
export function micOptions(sel) {
  const list = perm.devices.filter(d => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  return `<option value="default" ${sel === 'default' ? 'selected' : ''}>Mặc định của máy</option>` + list.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === sel ? 'selected' : ''}>${esc(d.label || 'Micro ' + (i + 1))}</option>`).join('');
}
const PERM_TEXT = { granted: ['badge-done', 'check', 'Đã cho phép'], prompt: ['badge-soon', 'info', 'Chưa cho phép'], denied: ['badge-raw', 'alert', 'Đang bị chặn'], unsupported: ['badge-raw', 'alert', 'Không dùng được'], unknown: ['badge-later', 'clock', 'Đang kiểm tra'] };
export function permBadge(st) { const [c, ic, t] = PERM_TEXT[st] || PERM_TEXT.unknown; return `<span class="badge ${c}">${icon(ic, 'icon icon-sm')}${t}</span>`; }
export function browserGuide() {
  if (isDesktop()) return 'Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Micro, bật Cú Nốt rồi mở lại app.';
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return 'Edge: bấm biểu tượng ổ khoá cạnh thanh địa chỉ › Quyền cho trang này › Micro › Cho phép, rồi tải lại trang.';
  if (/Chrome\//.test(ua)) return 'Chrome: bấm biểu tượng cạnh thanh địa chỉ › Cài đặt trang web › Micro › Cho phép, rồi tải lại trang.';
  if (/Firefox\//.test(ua)) return 'Firefox: bấm biểu tượng micro gạch chéo trên thanh địa chỉ › Bỏ chặn, rồi thử lại.';
  if (/Safari\//.test(ua)) return 'Safari: menu Safari › Cài đặt cho trang web này › Micro › Cho phép.';
  return 'Mở cài đặt trang web của trình duyệt, cho phép Micro rồi tải lại trang.';
}
export function micConstraints() { const c = recCfg(); const a: Record<string, any> = { echoCancellation: c.echo, noiseSuppression: c.noise, autoGainControl: c.agc }; if (c.micId && c.micId !== 'default') a.deviceId = { exact: c.micId }; return { audio: a }; }
export async function getMic() {
  try { return await navigator.mediaDevices.getUserMedia(micConstraints()); }
  catch (err) {
    if (err && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError') && recCfg().micId !== 'default') { recCfg().micId = 'default'; save(); toast('Không thấy micro đã chọn. Mình chuyển sang micro mặc định.', 'info', 3500); return navigator.mediaDevices.getUserMedia(micConstraints()); }
    throw err;
  }
}
export function micErrKind(err) { const n = err && err.name; return n === 'NotFoundError' || n === 'OverconstrainedError' ? 'nomic' : n === 'NotReadableError' || n === 'AbortError' ? 'busy' : 'denied'; }
export function stopStream(s) { if (s) s.getTracks().forEach(t => { t.onended = null; t.stop(); }); }

export function refreshMicSelects() { const sel = $('#mic-select'); if (sel) sel.innerHTML = micOptions(recCfg().micId); const ps = $('#pc-mic'); if (ps) ps.innerHTML = micOptions(recCfg().micId); }
export function realMics() { return perm.devices.filter(d => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); }
export function micLabel(id) { return id === 'default' ? 'Mặc định của máy' : ((perm.devices.find(d => d.deviceId === id) || {}).label || 'micro đã chọn'); }

/* Micro im lặng hoàn toàn (tắt tiếng phần cứng, hỏng) thì thử các micro khác đang có tiếng.
   Ngưỡng thấp vì micro còn sống luôn có tiếng nền, kể cả trong phòng yên tĩnh. */
async function streamLevel(stream, ms = 900) {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext; const ctx = new AC(); if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize); let peak = 0; const end = Date.now() + ms;
    while (Date.now() < end) { await new Promise(r => setTimeout(r, 100)); an.getFloatTimeDomainData(buf); let sum = 0; for (const v of buf) sum += v * v; peak = Math.max(peak, Math.sqrt(sum / buf.length)); }
    const ran = ctx.state === 'running'; ctx.close().catch(() => {}); return ran ? peak : 1;
  } catch (e) { return 1; } // không đo được thì coi như micro ổn, không đổi bừa
}
export async function ensureLiveMic(stream) {
  if (await streamLevel(stream) > 0.0015) return stream;
  const c = recCfg(); const track = stream.getAudioTracks()[0]; const cur = track && track.getSettings ? track.getSettings().deviceId : c.micId;
  for (const dev of realMics().filter(d => d.deviceId !== cur).slice(0, 3)) {
    let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: { ...micConstraints().audio, deviceId: { exact: dev.deviceId } } }); } catch (e) { continue; }
    if (await streamLevel(s) > 0.01) { const was = micLabel(c.micId); stopStream(stream); c.micId = dev.deviceId; c.lastOk = { micId: c.micId, source: c.source, at: Date.now() }; save(); toast(`“${esc(was)}” không thu được tiếng. Mình đã chuyển sang “${esc(dev.label || 'micro khác')}”.`, 'info', 5000); return s; }
    stopStream(s);
  }
  return stream;
}
export function needCheck() {
  const c = recCfg(); const last = c.lastOk;
  if (!last || last.micId !== c.micId || last.source !== c.source) return true;
  return c.micId !== 'default' && !realMics().some(d => d.deviceId === c.micId);
}
