import { esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { recCfg } from '../config/recording';
import { intlLocale, t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { bridge, type VoiceState } from '../platform/bridge';

/* =====================================================================
   MẪU GIỌNG (#154): công tắc và danh sách ở Cài đặt › Quyền riêng tư. Tiến trình chính giữ trạng thái thật (có voices.json là đang bật),
   nên công tắc này không nằm trong settings, không theo file sao lưu sang máy khác. Đổi trạng thái chỉ vá #voices-box, không render
   lại màn Cài đặt: người dùng có thể đang gõ câu thông báo ngay phía trên.
   ===================================================================== */
let st: VoiceState | null = null; let asked = 0;

function set(next: VoiceState) { st = next; patch(); }
/** Đọc lại từ tiến trình chính; chỉ lần đọc mới nhất được dùng */
async function refresh() {
  const api = bridge()?.voices; if (!api) return; const id = ++asked;
  const next = await api.state().catch(() => null); if (next && id === asked) set(next);
}
/** Mẫu giọng vừa đổi ở chỗ khác (đặt tên người nói, Xoá toàn bộ) */
export function voicesChanged() { st = null; if (typeof document !== 'undefined' && document.getElementById('voices-box')) void refresh(); }
const day = (ms: number) => new Date(ms).toLocaleDateString(intlLocale());

function inner(s: VoiceState): string {
  const head = `<div class="settings-row"><label class="switch"><input type="checkbox" id="voices-on" data-action="voices-toggle" ${s.on ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>${t('settings.voices.title')}</strong><span>${t('settings.voices.hint')}</span></span></label></div>`;
  if (!s.on) return head;
  const note = (text: string, btn = '') => `<div class="od-cluster small muted voice-note" style="--od-gap:8px"><span>${text}</span>${btn}</div>`;
  if (s.broken) return head + note(t('settings.voices.broken'), `<button type="button" class="btn btn-sm" data-action="voices-clear">${t('settings.voices.reset')}</button>`);
  const need = recCfg().diarizeLocal ? '' : note(t('settings.voices.needSplit'));
  if (!s.profiles.length) return head + need + note(t('settings.voices.empty'));
  return `${head}${need}<ul class="voice-list" aria-label="${t('settings.voices.list')}">${s.profiles.map(p => `<li class="od-row" style="--od-gap:8px"><span class="od-field od-fill"><strong>${esc(p.name)}</strong><span class="small muted">${t('settings.voices.row', { count: p.count, date: day(p.updatedAt) })}</span></span><button type="button" class="btn btn-sm btn-ghost" data-action="voice-remove" data-value="${esc(p.id)}" aria-label="${t('settings.voices.removeOne', { name: esc(p.name) })}">${icon('trash', 'icon icon-sm')}${t('common.delete')}</button></li>`).join('')}</ul>
    <div class="od-cluster"><button type="button" class="btn btn-sm btn-ghost" data-action="voices-clear">${icon('trash', 'icon icon-sm')}${t('settings.voices.clear')}</button></div>`;
}
/** Phần trong Cài đặt › Quyền riêng tư; bản web và bản cũ không có. Chưa đọc được trạng thái thì để trống, đọc xong vá vào */
export function voicesHtml() {
  if (!bridge()?.voices) return '';
  if (!st) void refresh();
  return `<div id="voices-box">${st ? inner(st) : ''}</div>`;
}
function patch() {
  const el = typeof document === 'undefined' ? null : document.getElementById('voices-box'); if (!el || !st) return;
  const was = el.contains(document.activeElement); el.innerHTML = inner(st);
  if (was) document.getElementById('voices-on')?.focus();
}

const act = async (p: Promise<VoiceState> | undefined, done: () => string) => {
  asked++;
  try { const next = await p; if (next) { set(next); toast(done(), 'info', 2500); } } catch { toast(t('settings.voices.failed'), 'error', 5000); voicesChanged(); }
};
export function voicesToggle(on: boolean) {
  const count = st?.profiles.length || 0;
  const go = () => void act(bridge()?.voices?.enable(on), () => t(on ? 'settings.voices.turnedOn' : 'settings.voices.turnedOff'));
  if (on || (!count && !st?.broken)) { go(); return; }
  // Hỏi trước: công tắc trở lại vị trí bật, chỉ đổi khi người dùng đồng ý
  patch();
  confirmModal({ title: t('settings.voices.offTitle'), text: t('settings.voices.offText', { count }), okLabel: t('settings.voices.offOk'), danger: true, onOk: go });
}
export function voiceRemove(id: string) {
  const p = st?.profiles.find(x => x.id === id); if (!p) return;
  confirmModal({ title: t('settings.voices.removeTitle', { name: esc(p.name) }), text: t('settings.voices.removeText'), okLabel: t('common.delete'), danger: true, onOk: () => void act(bridge()?.voices?.remove(id), () => t('settings.voices.removed')) });
}
export function voicesClear() {
  confirmModal({ title: t('settings.voices.clearTitle'), text: t('settings.voices.clearText'), okLabel: t('common.delete'), danger: true, onOk: () => void act(bridge()?.voices?.clear(), () => t('settings.voices.cleared')) });
}
