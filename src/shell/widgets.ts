import { $, $$, esc, icon } from '../core/dom';
import { fmtDate } from '../core/format';
import { folderOf, meetingStatus, myName } from '../data/query';
import { PEOPLE } from '../data/sample';
import { state } from '../core/state';
import { isSampleNote } from '../screens/first-run';
import { t } from '../i18n';

/* ---------- Thành phần dùng chung giữa các màn ---------- */
export function mascot(mode = 'idle', cls = '') { const t = $('#tpl-mascot').content.firstElementChild.cloneNode(true); t.classList.add('mascot--' + mode); if (cls) t.classList.add(cls); return t.outerHTML; }
/* Chữ viết tắt: chữ đầu của 2 từ cuối ("Quang Phùng" → "QP", "Nguyễn Văn An" → "VA"); NFC để chữ có dấu gõ kiểu tổ hợp không bị tách */
export function initials(name) { return String(name).normalize('NFC').trim().split(/\s+/).filter(Boolean).slice(-2).map(w => Array.from(w)[0]).join('').toLocaleUpperCase('vi'); }
export function avatar(id, size = '') { const p = id === 'me' ? { ...PEOPLE.me, name: myName(), short: initials(myName()) } : PEOPLE[id] || { short: '?', color: '#ECE5F2', name: id }; return `<span class="avatar ${size}" style="background:${p.color}" title="${esc(p.name)}" aria-label="${esc(p.name)}">${esc(p.short)}</span>`; }
export function avatars(ids, max = 4) { const list = ids.slice(0, max).map(id => avatar(id)).join(''); const more = ids.length > max ? `<span class="avatar" style="background:#EAE5F1">+${ids.length - max}</span>` : ''; return `<span class="avatar-stack">${list}${more}</span>`; }
/* status: trạng thái nơi gọi đã tự tính (thẻ ghi chú tự ghi ở Trang chủ) để nhãn khớp nút; bỏ trống thì theo meetingStatus */
export function statusBadge(n, status?: string) {
  const s = status || meetingStatus(n);
  const map = { done: ['badge-done', 'check', t('shell.status.done')], raw: ['badge-raw', 'edit', t('shell.status.raw')], live: ['badge-live', 'mic', t('shell.status.live')], soon: ['badge-soon', 'clock', t('shell.status.soon')], later: ['badge-later', 'calendar', t('shell.status.later', { time: n.start })], empty: ['badge-later', 'notes', t('shell.status.empty')] };
  const [cls, ic, label] = map[s]; return `<span class="badge ${cls}">${icon(ic, 'icon icon-sm')}${label}</span>`;
}
/* Gắn mascot vào chỗ trống; chỗ đã có mascot đúng trạng thái thì để yên cho chuyển động chạy tiếp */
export function mountMascots(root) { $$('.mascot-slot', root).forEach(s => { const mode = s.dataset.mascot || 'idle'; if (s.firstElementChild && s.firstElementChild.classList.contains('mascot--' + mode)) return; s.innerHTML = mascot(mode); }); }
/* Nhãn "Mẫu" chỉ khi đã qua ob-finish (có firstRun): dữ liệu cũ và fixture parity giữ nguyên HTML */
export function sampleBadge(n) { return state.settings.firstRun && isSampleNote(n.id) ? `<span class="badge badge-sample">${t('shell.sampleBadge')}</span>` : ''; }
export function noteRow(n) {
  const f = folderOf(n.folder);
  const sample = sampleBadge(n);
  return `<a class="list-row note-row" href="#/note/${n.id}">
    <span class="row-icon" style="background:${f ? f.color : '#EAE5F1'}" aria-hidden="true">${icon(n.calendar ? 'calendar' : 'notes', 'icon icon-sm')}</span>
    <span class="od-field od-fill"><strong class="od-truncate">${esc(n.title)}</strong><span class="od-truncate">${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''} · ${f ? esc(f.name) : t('shell.noFolder')} · ${t('shell.people', { count: n.attendees.length })}</span></span>
    ${sample ? `<span class="od-fixed row-badges">${sample}${statusBadge(n)}</span>` : `<span class="od-fixed">${statusBadge(n)}</span>`}
  </a>`;
}
