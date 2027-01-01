import { LLM_PROVIDERS } from '../config/ai';
import { esc, icon } from '../core/dom';
import { fmtTimeDate } from '../core/format';
import { ui } from '../core/state';
import { uid } from '../data/query';
import { openModal } from '../overlays/modal';
import { t } from '../i18n';
import { isLocalSummary, LOCAL_PROVIDER } from './local-summary';
import { carryReminders, linkNew } from '../reminders/link';

/* ---------- Phiên bản tóm tắt: lưu, xem, dùng, so sánh ---------- */
export const MAX_VERSIONS = 10;
export function versionsOf(n) {
  if (!n.versions) {
    n.versions = [];
    if (n.enhanced) { const by = n.enhanced.by; const id = uid('v'); n.versions.push({ id, at: by ? by.at : 0, provider: by ? by.provider : null, model: by ? by.model : '', seconds: 0, sample: !by, edited: false, data: null }); n.vActive = id; }
  }
  return n.versions;
}
export function versionData(n, v) { return v && v.id === n.vActive ? n.enhanced : (v && v.data) || null; }
function carryDone(n, from, to) { if (!from || !from.actions || !to || !to.actions) return; to.actions.forEach(a => { const old = from.actions.find(o => o.text.trim().toLowerCase() === a.text.trim().toLowerCase()); if (old) a.done = old.done; }); carryReminders(n, from.actions, to.actions); }
export function pushVersion(n, e, meta) {
  versionsOf(n); const cur = n.versions.find(v => v.id === n.vActive);
  if (cur) cur.data = n.enhanced; carryDone(n, n.enhanced, e);
  const id = uid('v'); n.versions.push({ id, at: Date.now(), edited: false, data: null, ...meta });
  n.enhanced = e; n.vActive = id; linkNew(n, e.actions, Date.now());
  // Giữ cả bản vừa thay ra (bản đang dùng trước đó), chỉ xoá bản cũ nhất còn lại (TT-11)
  while (n.versions.length > MAX_VERSIONS) { const i = n.versions.findIndex(v => v.id !== id && v !== cur); if (i < 0) break; n.versions.splice(i, 1); }
  ui.viewVer = { ...(ui.viewVer || {}), [n.id]: null };
}
export function addVersion(n, e, meta) {
  versionsOf(n); carryDone(n, n.enhanced, e);
  const id = uid('v'); n.versions.push({ id, at: Date.now(), edited: false, data: e, ...meta });
  while (n.versions.length > MAX_VERSIONS) { const i = n.versions.findIndex(v => v.id !== n.vActive && v.id !== id); if (i < 0) break; n.versions.splice(i, 1); }
  return id;
}
export function useVersion(n, id) {
  const cur = n.versions.find(v => v.id === n.vActive); const tv = n.versions.find(v => v.id === id); if (!tv || tv === cur) return;
  if (cur) cur.data = n.enhanced; carryDone(n, n.enhanced, tv.data);
  n.enhanced = tv.data; tv.data = null; n.vActive = id; linkNew(n, n.enhanced?.actions, tv.at || 0); ui.viewVer = { ...(ui.viewVer || {}), [n.id]: null };
}
export function verMeta(v) {
  const prov = (LLM_PROVIDERS.find(x => x.id === v.provider) || {} as any).name;
  const when = v.at ? new Date(v.at) : null;
  return { who: v.sample ? t('ai.ver.sample') : v.provider === LOCAL_PROVIDER ? t('ai.local.ver') : `${prov || ''} · ${v.model || ''}`, when: when ? fmtTimeDate(when) : t('ai.ver.builtIn'), secs: v.seconds ? t('common.seconds', { count: v.seconds }) : '' };
}
function cmpList(arr, other, key?) {
  const norm = s => String(s).trim().toLowerCase(); const set = new Set((other || []).map(x => norm(key ? x[key] : x)));
  if (!arr || !arr.length) return `<p class="muted small">${t('ai.cmp.empty')}</p>`;
  return `<ul class="cmp-list">${arr.map(x => { const txt = key ? x[key] : x; const only = !set.has(norm(txt)); return `<li class="${only ? 'is-only' : ''}"><span>${esc(txt)}</span>${only ? `<span class="cmp-tag">${t('ai.cmp.onlyHere')}</span>` : ''}</li>`; }).join('')}</ul>`;
}
export function compareBody(n, aId, bId) {
  const vs = versionsOf(n); const A = vs.find(v => v.id === aId); const B = vs.find(v => v.id === bId);
  const ea = versionData(n, A) || {}; const eb = versionData(n, B) || {};
  const label = (v, i) => t(v.id === n.vActive ? 'ai.cmp.versionActive' : 'ai.cmp.version', { n: i + 1, who: esc(verMeta(v).who) });
  // title: tên model dài bị rút gọn bằng … trong ô chọn (ô chọn tự vẽ chép title từ select), rê chuột thấy đủ
  const sel = (name, cur) => `<label class="sr-only" for="cmp-${esc(name)}">${name === 'a' ? t('ai.cmp.left') : t('ai.cmp.right')}</label><select class="input" id="cmp-${esc(name)}" data-action="cmp-sel" data-note="${esc(n.id)}" title="${esc(label(vs.find(v => v.id === cur) || vs[0], Math.max(0, vs.findIndex(v => v.id === cur))))}">${vs.map((v, i) => `<option value="${esc(v.id)}" ${v.id === cur ? 'selected' : ''}>${label(v, i)}</option>`).join('')}</select>`;
  const useBtn = cur => cur === n.vActive ? `<span class="badge badge-done cmp-active">${icon('check', 'icon icon-sm')}${t('ai.cmp.active')}</span>` : `<button class="btn btn-sm btn-primary" data-action="cmp-use" data-note="${esc(n.id)}" data-id="${esc(cur)}">${icon('check', 'icon icon-sm')}${t('ai.cmp.use')}</button>`;
  const col = (e, o, name, cur) => `<div class="cmp-col">${sel(name, cur)}<div class="cmp-head">${useBtn(cur)}<span class="small muted">${(vs.find(v => v.id === cur) || {}).seconds ? t('common.seconds', { count: vs.find(v => v.id === cur).seconds }) : ''}</span></div>
    <section><h4>${t('ai.cmp.overview')}</h4><p>${esc(e.summary || '')}</p></section>
    <section><h4>${t(isLocalSummary(e) ? 'editor.quote.maybeTitle' : 'ai.cmp.decisions')} <span class="chip-count">${(e.decisions || []).length}</span></h4>${cmpList(e.decisions, o.decisions)}</section>
    <section><h4>${t('ai.cmp.tasks')} <span class="chip-count">${(e.actions || []).length}</span></h4>${cmpList(e.actions, o.actions, 'text')}</section>
    <section><h4>${t('ai.cmp.questions')} <span class="chip-count">${(e.questions || []).length}</span></h4>${cmpList(e.questions, o.questions)}</section></div>`;
  return `<div class="cmp-grid">${col(ea, eb, 'a', aId)}${col(eb, ea, 'b', bId)}</div>`;
}
export function openCompare(n, aId?, bId?) {
  const vs = versionsOf(n); const ai = vs.findIndex(v => v.id === n.vActive); const a = aId ? vs.find(v => v.id === aId) : vs[ai >= 0 ? ai : vs.length - 1]; const b = bId ? vs.find(v => v.id === bId) : vs[ai > 0 ? ai - 1 : (ai + 1) % vs.length];
  openModal({ title: t('ai.cmp.title'), size: 'modal-lg', body: `<div id="cmp-body">${compareBody(n, a.id, b.id)}</div>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.close')}</button>` });
}
