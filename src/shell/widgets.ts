import { $, $$, esc, icon } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { highlight, noteHit, snippetParts, type Hit, type SearchQuery } from '../data/search';
import { attendeesOf } from '../data/attendees';
import { folderOf, meetingStatus, myName, whoName } from '../data/query';
import { PEOPLE } from '../data/sample';
import { t } from '../i18n';
import { textState } from '../transcript/wait';

/* ---------- Thành phần dùng chung giữa các màn ---------- */
/** Dòng chỗ khớp dưới kết quả tìm (#74): nhãn mục (Ghi chú, Tóm tắt, Lời thoại…), mốc giờ nếu là lời thoại, đoạn trích có tô đậm. */
export function searchHitHtml(hit: Hit) {
  const { pre, match, post } = snippetParts(hit);
  return `<span class="search-hit od-truncate"><span class="badge search-field">${t(('notes.hit.' + hit.field) as any)}</span>${hit.t != null ? `<span class="search-time">${fmtTimer(hit.t)}</span>` : ''}<span class="search-snippet">${esc(pre)}<mark>${esc(match)}</mark>${esc(post)}</span></span>`;
}
export function mascot(mode = 'idle', cls = '') { const t = $('#tpl-mascot').content.firstElementChild.cloneNode(true); t.classList.add('mascot--' + mode); if (cls) t.classList.add(cls); return t.outerHTML; }
/* Chữ viết tắt: chữ đầu của 2 từ cuối ("Quang Phùng" → "QP", "Nguyễn Văn An" → "VA"); NFC để chữ có dấu gõ kiểu tổ hợp không bị tách */
export function initials(name) { return String(name).normalize('NFC').trim().split(/\s+/).filter(Boolean).slice(-2).map(w => Array.from(w)[0]).join('').toLocaleUpperCase('vi'); }
/** n: tên theo ghi chú, như trong lời thoại (người nói đã đặt tên, "Người bên kia") */
export function avatar(id, size = '', n?) {
  const p = id === 'me' ? { ...PEOPLE.me, name: myName(), short: initials(myName()) } : PEOPLE[id] || { short: '?', color: '#ECE5F2', name: id };
  const own = n ? String(whoName(n, id)) : p.name; const short = own === p.name ? p.short : initials(own);
  return `<span class="avatar ${esc(size)}" style="background:${esc(p.color)}" title="${esc(own)}" aria-label="${esc(own)}">${esc(short)}</span>`;
}
export function avatars(ids, max = 4, n?) { const list = ids.slice(0, max).map(id => avatar(id, '', n)).join(''); const more = ids.length > max ? `<span class="avatar" style="background:#EAE5F1">+${ids.length - max}</span>` : ''; return `<span class="avatar-stack">${list}${more}</span>`; }
/* status: trạng thái nơi gọi đã tự tính (thẻ ghi chú tự ghi ở Trang chủ) để nhãn khớp nút; bỏ trống thì theo meetingStatus */
export function statusBadge(n, status?: string) {
  const s0 = status || meetingStatus(n);
  // Có bản ghi mà chưa có lời thoại (#321, #358): không báo Trống, Chưa tóm tắt hay giờ họp
  const text = s0 === 'live' || s0 === 'done' || n.transcript.length ? '' : textState(n);
  const s = !text ? s0 : text === 'busy' || text === 'waiting' ? 'waiting' : s0 === 'empty' || n.tsource === 'whisper-pending' ? 'noText' : s0;
  const map = { done: ['badge-done', 'check', t('shell.status.done')], raw: ['badge-raw', 'edit', t('shell.status.raw')], live: ['badge-live', 'mic', t('shell.status.live')], soon: ['badge-soon', 'clock', t('shell.status.soon')], ongoing: ['badge-brand', 'clock', t('shell.status.ongoing')], later: ['badge-later', 'calendar', t('shell.status.later', { time: n.start })], empty: ['badge-later', 'notes', t('shell.status.empty')], waiting: ['badge-soon', 'clock', t('shell.status.waiting')], noText: ['badge-later', 'mic', t('shell.status.noText')] };
  const [cls, ic, label] = map[s]; return `<span class="badge ${esc(cls)}">${icon(ic, 'icon icon-sm')}${label}</span>`;
}
/* Gắn mascot vào chỗ trống; chỗ đã có mascot đúng trạng thái thì để yên cho chuyển động chạy tiếp */
export function mountMascots(root) { $$('.mascot-slot', root).forEach(s => { const mode = s.dataset.mascot || 'idle'; if (s.firstElementChild && s.firstElementChild.classList.contains('mascot--' + mode)) return; s.innerHTML = mascot(mode); }); }
/** q: từ khoá đang tìm ở màn Ghi chú (#74): dòng kèm chỗ khớp (mục, đoạn trích có tô đậm) và mở ghi chú ở dòng lời thoại khớp.
    Gọi qua Array.map thì tham số thứ hai là số thứ tự, bỏ qua. */
export function noteRow(n, q?: SearchQuery | null | number) {
  const f = folderOf(n.folder);
  const sq = q && typeof q === 'object' ? q : null; const hit = sq ? noteHit(n, sq) : null;
  const href = `#/note/${n.id}${sq ? '?q=' + encodeURIComponent(sq.text) : ''}`;
  // has-hit: dòng có đoạn trích cao hơn dòng thường, màn Ghi chú vẽ nó dù ngoài màn hình (states.css, content-visibility)
  const snippet = hit && hit.field !== 'title';
  return `<a class="list-row note-row${snippet ? ' has-hit' : ''}" href="${esc(href)}">
    <span class="row-icon" style="background:${esc(f ? f.color : '#EAE5F1')}" aria-hidden="true">${icon(n.calendar ? 'calendar' : 'notes', 'icon icon-sm')}</span>
    <span class="od-field od-fill"><strong class="od-truncate">${hit && hit.field === 'title' ? highlight(n.title, sq) : esc(n.title)}</strong><span class="od-truncate">${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''} · ${f ? esc(f.name) : t('shell.noFolder')} · ${t('shell.people', { count: attendeesOf(n).length })}</span>${snippet ? searchHitHtml(hit) : ''}</span>
    <span class="od-fixed">${statusBadge(n)}</span>
  </a>`;
}
