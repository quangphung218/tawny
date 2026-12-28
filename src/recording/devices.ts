import { isDesktop } from '../config/platform';
import { recCfg } from '../config/recording';
import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { refreshPermUI } from '../screens/settings';
import { t } from '../i18n';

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
  return `<option value="default" ${sel === 'default' ? 'selected' : ''}>${t('recording.mic.systemDefault')}</option>` + list.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === sel ? 'selected' : ''}>${esc(d.label || t('recording.mic.n', { n: i + 1 }))}</option>`).join('');
}
const PERM_TEXT = () => ({ granted: ['badge-done', 'check', t('recording.perm.granted')], prompt: ['badge-soon', 'info', t('recording.perm.prompt')], denied: ['badge-raw', 'alert', t('recording.perm.denied')], unsupported: ['badge-raw', 'alert', t('recording.perm.unsupported')], unknown: ['badge-later', 'clock', t('recording.perm.unknown')] });
export function permBadge(st) { const texts = PERM_TEXT(); const [c, ic, label] = texts[st] || texts.unknown; return `<span class="badge ${esc(c)}">${icon(ic, 'icon icon-sm')}${label}</span>`; }
export function browserGuide() {
  if (isDesktop()) return t('recording.guide.desktop');
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return t('recording.guide.edge');
  if (/Chrome\//.test(ua)) return t('recording.guide.chrome');
  if (/Firefox\//.test(ua)) return t('recording.guide.firefox');
  if (/Safari\//.test(ua)) return t('recording.guide.safari');
  return t('recording.guide.other');
}
export function micConstraints() { const c = recCfg(); const a: Record<string, any> = { echoCancellation: c.echo, noiseSuppression: c.noise, autoGainControl: c.agc }; if (c.micId && c.micId !== 'default') a.deviceId = { exact: c.micId }; return { audio: a }; }
export async function getMic() {
  try { return await navigator.mediaDevices.getUserMedia(micConstraints()); }
  catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if ((name === 'OverconstrainedError' || name === 'NotFoundError') && recCfg().micId !== 'default') { recCfg().micId = 'default'; save(); toast(t('recording.mic.fallbackDefault'), 'info', 3500); return navigator.mediaDevices.getUserMedia(micConstraints()); }
    throw err;
  }
}
/** Thiết bị thật đứng sau một luồng micro, để nhận ra đúng nó khi cắm lại (#361). Gọi ngay khi vừa mở luồng, lúc danh sách còn thiết bị đó.
    "Mặc định" chỉ là tên gọi: khi micro bị rút, nó trỏ sang micro khác, nên tìm thiết bị có tên nằm ở cuối tên của track
    ("Default - Tai nghe USB"). Không tìm được thì null: không nối lại, còn hơn nối nhầm. */
export function micDevice(stream: MediaStream | null): MediaDeviceInfo | null {
  const track = stream?.getAudioTracks()[0]; if (!track) return null;
  const id = track.getSettings?.().deviceId; const real: MediaDeviceInfo[] = realMics(); const own = (perm.devices as MediaDeviceInfo[]).find(d => d.deviceId === id);
  if (own && real.includes(own)) return own;
  const name = track.label || own?.label || '';
  const named = real.filter(d => d.label && name.endsWith(d.label)).sort((a, b) => b.label.length - a.label.length);
  return named.find(d => d.groupId === own?.groupId) || named[0] || null;
}
/** Thiết bị đó đang có trong danh sách (listMics vừa đọc) */
export const micPlugged = (dev: MediaDeviceInfo) => (perm.devices as MediaDeviceInfo[]).some(d => d.deviceId === dev.deviceId);
export function micErrKind(err) { const n = err && err.name; return n === 'NotFoundError' || n === 'OverconstrainedError' ? 'nomic' : n === 'NotReadableError' || n === 'AbortError' ? 'busy' : 'denied'; }
export function stopStream(s) { if (s) s.getTracks().forEach(t => { t.onended = null; t.stop(); }); }

export function refreshMicSelects() { const sel = $('#mic-select'); if (sel) sel.innerHTML = micOptions(recCfg().micId); const ps = $('#pc-mic'); if (ps) ps.innerHTML = micOptions(recCfg().micId); }
export function realMics() { return perm.devices.filter(d => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); }
export function micLabel(id) { return id === 'default' ? t('recording.mic.systemDefault') : ((perm.devices.find(d => d.deviceId === id) || {}).label || t('recording.mic.selected')); }

/* Micro im lặng hoàn toàn (tắt tiếng phần cứng, hỏng) thì thử các micro khác đang có tiếng.
   Ngưỡng thấp vì micro còn sống luôn có tiếng nền, kể cả trong phòng yên tĩnh. */
/** enough: nghe thấy tiếng to hơn mức này thì thôi chờ, để bấm Ghi lại trên thẻ nổi là ghi trong 2 giây (#288) */
async function streamLevel(stream, enough = Infinity, ms = 900) {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext; const ctx = new AC(); if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize); let peak = 0; const end = Date.now() + ms;
    while (Date.now() < end && peak <= enough) { await new Promise(r => setTimeout(r, 100)); an.getFloatTimeDomainData(buf); let sum = 0; for (const v of buf) sum += v * v; peak = Math.max(peak, Math.sqrt(sum / buf.length)); }
    const ran = ctx.state === 'running'; ctx.close().catch(() => {}); return ran ? peak : 1;
  } catch (e) { return 1; } // không đo được thì coi như micro ổn, không đổi bừa
}
/** Micro im lặng thì đổi sang micro khác đang có tiếng, thử tối đa 3 cái. quick (#288): đã bấm Ghi lại trên thẻ nổi, phải ghi trong
    2 giây, nên nghe ngắn hơn và nghe các micro khác cùng lúc thay vì lần lượt. */
export async function ensureLiveMic(stream, quick = false) {
  const ms = quick ? 450 : 900;
  if (await streamLevel(stream, 0.0015, ms) > 0.0015) return stream;
  const c = recCfg(); const track = stream.getAudioTracks()[0]; const cur = track && track.getSettings ? track.getSettings().deviceId : c.micId;
  const listen = async dev => {
    let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: { ...micConstraints().audio, deviceId: { exact: dev.deviceId } } }); } catch (e) { return null; }
    if (await streamLevel(s, 0.01, ms) > 0.01) return s;
    stopStream(s); return null;
  };
  const others = realMics().filter(d => d.deviceId !== cur).slice(0, 3); const all = quick ? others.map(listen) : [];
  for (let i = 0; i < others.length; i++) {
    const dev = others[i]; const s = await (all[i] || listen(dev)); if (!s) continue;
    all.slice(i + 1).forEach(p => p.then(x => { if (x) stopStream(x); }));
    const was = micLabel(c.micId); stopStream(stream); c.micId = dev.deviceId; c.lastOk = { micId: c.micId, source: c.source, at: Date.now() }; save(); toast(t('recording.mic.switched', { from: esc(was), to: esc(dev.label || t('recording.mic.other')) }), 'info', 5000); return s;
  }
  return stream;
}
export function needCheck() {
  const c = recCfg(); const last = c.lastOk;
  if (!last || last.micId !== c.micId || last.source !== c.source) return true;
  return c.micId !== 'default' && !realMics().some(d => d.deviceId === c.micId);
}
