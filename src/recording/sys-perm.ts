import { desktopOs, isDesktop, noSystemAudio } from '../config/platform';
import { recCfg } from '../config/recording';
import { todayISO } from '../core/clock';
import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { rec } from '../core/state';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { t } from '../i18n';
import { closeModal, openModal } from '../overlays/modal';
import { bridge, type SysAudioProbe } from '../platform/bridge';
import { render, settingsHome } from '../router';
import { refreshPermUI } from '../screens/settings';
import { recStart } from './capture';
import { testOn } from './sound-test';
import { startSysAudio, stopSysAudio, type SysAudioFail, type SysAudioSession } from './sysaudio';

/* =====================================================================
   Quyền thu âm thanh hệ thống (#284): một nơi giữ trạng thái cho tờ xin quyền, thanh ghi và Cài đặt.
   macOS không có API công khai để đọc quyền này: tawny-helper thử bằng `audio-tap --probe`, mỗi lần là một tiến trình mới
   nên đọc được quyền vừa bật mà không phải mở lại app.
   ===================================================================== */
/** prompt: chưa hỏi hoặc không đọc được, không bao giờ báo "Đã bật" khi chưa chắc. older: macOS dưới 14.2, thu bằng getDisplayMedia.
    none: máy không thu được (Linux). */
export type SysPerm = 'checking' | 'on' | 'prompt' | 'denied' | 'older' | 'none';
const PROBE_TTL_MS = 30_000;
/** Chờ probe tối đa chừng này trước khi ghi: helper chậm hay hỏng không được giữ việc ghi */
const PROBE_WAIT_MS = 1500;
/** Trong lúc chờ người dùng bật quyền thì hỏi lại mỗi chừng này */
const POLL_MS = 2000;
/** Hộp hỏi của macOS không ai trả lời thì thôi giữ helper sau chừng này */
const ASK_MAX_MS = 60_000;

export const sysProbe: { res: SysAudioProbe | null; at: number; pending: Promise<void> | null } = { res: null, at: 0, pending: null };
const probeKind = () => (sysProbe.res && 'kind' in sysProbe.res ? sysProbe.res.kind : '');

export function sysPermState(): SysPerm {
  if (!isDesktop() || noSystemAudio()) return 'none';
  // Windows: loopback không cần quyền
  if (desktopOs() !== 'darwin') return 'on';
  if (!bridge()?.sysAudio) return 'prompt';
  const res = sysProbe.res; if (!res) return 'checking';
  if (res.ok) return res.permission === 'granted' ? 'on' : 'prompt';
  const kind = probeKind();
  return kind === 'permission' ? 'denied' : kind === 'unsupported' ? 'older' : 'prompt';
}

/** Hỏi lại helper. force: bỏ qua kết quả đã nhớ. Trạng thái đổi thì cập nhật tờ xin quyền, Cài đặt và thanh ghi. */
export function refreshSysPerm(force = false): Promise<void> {
  const api = bridge()?.sysAudio;
  if (!api?.probe) return Promise.resolve();
  if (sysProbe.pending) return sysProbe.pending;
  if (!force && sysProbe.res && Date.now() - sysProbe.at < PROBE_TTL_MS) return Promise.resolve();
  const was = sysPermState();
  const job = Promise.resolve().then(() => api.probe()).catch((): SysAudioProbe => ({ ok: false, kind: 'error' })).then(res => {
    Object.assign(sysProbe, { res, at: Date.now(), pending: null });
    if (sysPermState() !== was) changed(was);
  });
  sysProbe.pending = job;
  return job;
}
/** Trước khi ghi: trạng thái mới nhất, nhưng không chờ quá PROBE_WAIT_MS */
export async function freshSysPerm(): Promise<void> {
  let timer = 0;
  await Promise.race([refreshSysPerm(true), new Promise<void>(r => { timer = window.setTimeout(r, PROBE_WAIT_MS); })]);
  clearTimeout(timer);
}
function changed(was: SysPerm) {
  // Bật quyền giữa bản ghi một kênh: nút Bật mất mà thanh vẫn báo chỉ giọng bạn, nên nói rõ quyền dùng từ bản ghi sau
  if (sysPermState() === 'on' && (was === 'prompt' || was === 'denied') && rec.active && rec.other === 'off' && recCfg().source === 'mic-tab') toast(t('recording.other.nextRec'), 'success', 4000);
  if (sysPermState() !== 'prompt') void endAsk();
  patchSheet();
  if (settingsHome() || rec.active) render();
}

/* ---------- Mở Cài đặt hệ thống ---------- */
/** Nút "Bật" và "Mở Cài đặt" có tác dụng: macOS và quyền chưa bật */
export function canOpenSysAudio(): boolean { const st = sysPermState(); return !!bridge()?.openSysAudioSettings && desktopOs() === 'darwin' && st !== 'on' && st !== 'checking'; }

/** Nguồn thu đang là Chỉ micro mà máy này thu được âm thanh hệ thống */
export function canUseBoth(): boolean { return recCfg().source === 'mic' && sysPermState() !== 'none'; }
/** Nút Bật khi nguồn là Chỉ micro: đổi nguồn thu cho các bản ghi sau, rồi mở mục quyền nếu chưa có quyền */
export async function useBothSources() {
  recCfg().source = 'mic-tab'; save(); render();
  toast(t('recording.other.nextRec'), 'success', 4000);
  // Nguồn là Chỉ micro thì lúc ghi chưa đọc quyền lần nào
  await freshSysPerm();
  if (canOpenSysAudio()) openSysAudioAccess();
}

let asking: Promise<SysAudioSession | SysAudioFail> | null = null;
let releasing: Promise<void> = Promise.resolve();
let askedAt = 0;
/** Helper xin quyền chưa trả kết quả (hộp hỏi của macOS còn mở) */
let askOpen = false;
let poll = 0;
/** macOS chỉ liệt kê Tawny ở mục quyền sau khi app đã xin một lần: chạy helper để macOS hiện hộp hỏi.
    Mỗi cửa sổ có một phiên helper (electron/system-audio.ts), nên không xin khi bản ghi hay lần ghi thử đang dùng phiên đó. */
function ask() {
  const busy = rec.starting || (rec.active && rec.other !== 'off') || testOn();
  if (asking || busy || sysPermState() !== 'prompt' || !bridge()?.sysAudio) return;
  const a = startSysAudio(undefined, undefined, true); asking = a; askOpen = true; askedAt = Date.now();
  void a.then(() => { if (asking === a) askOpen = false; });
}
/** Trả phiên helper đã mở để xin quyền. Phải xong trước khi bản ghi hay lần ghi thử mở phiên của nó. */
export function endAsk(): Promise<void> {
  const a = asking;
  // Chưa có kết quả thì dừng ngay ở tiến trình chính, không chờ hết giờ: bản ghi có thể đang đợi
  if (a) { asking = null; if (askOpen) { askOpen = false; void bridge()?.sysAudio?.stop().catch(() => {}); } releasing = a.then(s => { if ('api' in s) stopSysAudio(s); }); }
  return releasing;
}
export function openSysAudioAccess() {
  ask(); startPoll();
  void bridge()?.openSysAudioSettings?.();
}
function startPoll() {
  if (poll) return;
  poll = window.setInterval(() => {
    if (asking && Date.now() - askedAt > ASK_MAX_MS) void endAsk();
    if (!asking && !sheet) { clearInterval(poll); poll = 0; return; }
    if (document.hasFocus()) void refreshSysPerm(true);
  }, POLL_MS);
}
/* Quay lại Tawny từ Cài đặt hệ thống: hỏi lại ngay, không phải mở lại app */
window.addEventListener('focus', () => {
  const home = settingsHome();
  if (sheet || asking || home || (rec.active && (rec.other === 'off' || rec.other === 'wait'))) void refreshSysPerm(true);
  if (home) void refreshPermUI();
});

/* ---------- Tờ xin quyền ở lần Ghi âm đầu ---------- */
let sheet: { noteId: string; opts: Record<string, any> } | null = null;

/** Có phải hiện tờ xin quyền trước lần ghi này không. Mỗi ngày tối đa một lần; helper hỏng hay máy cũ thì không hiện. */
export function sysSheetDue(): boolean {
  const c = recCfg();
  if (c.source !== 'mic-tab' || !bridge()?.sysAudio || c.sysAskedOn === todayISO()) return false;
  const res = sysProbe.res;
  return !!res && (res.ok ? res.permission !== 'granted' : probeKind() === 'permission');
}
const bars = '<span class="lvl" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
function sheetBody() {
  const on = sysPermState() === 'on';
  return `<div class="sys-sheet"><div class="sys-sheet-pic" aria-hidden="true"><span class="rec-meter is-mic">${bars}${t('recording.other.you')}</span><span class="rec-meter is-sys ${on ? '' : 'is-quiet'}">${bars}${t('recording.other.others')}</span></div>
    <p>${t('recording.sheet.text')}</p>
    <div class="sys-sheet-row"><strong>${t('settings.sysAudio.title')}</strong><span role="status" data-sys-status>${sysBadge()}</span></div></div>`;
}
function sheetFoot() {
  return sysPermState() === 'on'
    ? `<button class="btn btn-primary" data-action="sys-sheet-start">${icon('mic', 'icon icon-sm')}${t('recording.pre.start')}</button>`
    : `<button class="btn btn-ghost" data-action="sys-sheet-mic">${t('recording.sheet.micOnly')}</button><button class="btn btn-primary" data-action="sys-open-settings">${icon('settings', 'icon icon-sm')}${t('recording.sheet.open')}</button>`;
}
export function sysSheet(noteId: string, opts: Record<string, any>) {
  recCfg().sysAskedOn = todayISO(); save();
  const mine = { noteId, opts };
  openModal({ title: t('recording.sheet.title'), size: 'is-sys-sheet', body: sheetBody(), foot: sheetFoot(), onClose() { if (sheet === mine) { sheet = null; void endAsk(); } } });
  sheet = mine;
  startPoll();
}
/** Đổi trạng thái tại chỗ: không mở lại hộp, không mất focus */
function patchSheet() {
  const root = $('#modal-root'); const body = $('.modal-body', root); const foot = $('.modal-foot', root);
  if (!sheet || !body?.querySelector('.sys-sheet') || !foot) return;
  morph(body, sheetBody()); morph(foot, sheetFoot());
  if (!root.contains(document.activeElement)) $('.modal', root)?.focus();
}
/** Bản ghi bắt đầu từ chỗ khác (phím tắt, menubar) khi tờ còn mở: đóng tờ */
export function closeSysSheet() { if (sheet) closeModal(true); }
/** Bắt đầu ghi từ tờ xin quyền. micOnly: Chỉ ghi giọng tôi, chỉ cho bản ghi này. */
export function sysSheetGo(micOnly: boolean) {
  const s = sheet; if (!s) return;
  closeModal(true);
  void recStart(s.noteId, { ...s.opts, confirmed: true, explained: true, skipCheck: true, sheetDone: true, micOnly });
}

/* ---------- Nhãn trạng thái ---------- */
export function sysBadge(): string {
  const b = (cls: string, txt: string) => `<span class="badge ${esc(cls)}">${txt}</span>`;
  switch (sysPermState()) {
    case 'on': return b('badge-done', t('settings.badge.on'));
    case 'older': return b('badge-later', t('settings.sysAudio.needsNewer'));
    case 'none': return b('badge-later', t('settings.badge.notSupported'));
    case 'checking': return b('badge-later', t('recording.perm.unknown'));
    default: return b('badge-soon', t('settings.badge.notOn'));
  }
}
