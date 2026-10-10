import { dayOffsetISO, now, nowHM, nowMinutes, todayISO } from '../core/clock';
import { rec, state } from '../core/state';
import { PEOPLE } from './sample';

/* ---------- Tra cứu và sắp xếp dữ liệu ---------- */
/* 'me' là người dùng máy này (whisper gán mọi câu cho 'me'), nên lấy Tên hiển thị trong Cài đặt thay vì tên mẫu.
   'bạn' là tên tạm của ob-finish khi người dùng bỏ trống, không hợp để ghi vào lời thoại hay file xuất. */
export function myName() { const v = String(state.settings?.name || '').trim(); return !v || v.toLowerCase() === 'bạn' ? 'Tôi' : v; }
export function personName(id) { if (id === 'me') return myName(); return (PEOPLE[id] && PEOPLE[id].name) || id; }
/** Thư mục của người dùng theo id; id rỗng hoặc đã xoá thì undefined (không thư mục). */
export function folderOf(id) { return (state.folders || []).find(f => f.id === id); }
export function templateOf(id) { return state.templates.find(t => t.id === id); }
export function noteById(id) { return state.notes.find(n => n.id === id); }
export function uid(prefix) { return prefix + '-' + Math.random().toString(36).slice(2, 8); }
export function minutesOf(t) { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + m; }
export function dateGroup(iso) {
  const today = todayISO();
  if (iso === today) return 'Hôm nay'; if (iso === dayOffsetISO(-1)) return 'Hôm qua';
  const diff = ((new Date(today) as any) - (new Date(iso) as any)) / 86400000;
  if (diff <= 7) return 'Tuần này'; if (diff <= 30) return 'Tháng này'; return 'Trước đó';
}
export function meetingStatus(n) {
  if (!n.calendar || n.date !== todayISO()) return n.enhanced ? 'done' : (n.raw || n.transcript.length ? 'raw' : 'empty');
  const cur = nowMinutes();
  if (rec.active && rec.noteId === n.id) return 'live';
  if (minutesOf(n.end) <= cur) return n.enhanced ? 'done' : 'raw';
  if (minutesOf(n.start) - cur <= 20) return 'soon';
  return 'later';
}
export function sortedNotes() { return [...state.notes].sort((a, b) => (b.date + (b.start || '00:00')).localeCompare(a.date + (a.start || '00:00'))); }
export function allActions() { const out = []; sortedNotes().forEach(n => (n.enhanced ? n.enhanced.actions : []).forEach((a, i) => out.push({ note: n, action: a, index: i }))); return out; }
export function openActions() { return allActions().filter(x => !x.action.done); }
export function greeting() { const h = now().getHours(); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; }
export function whoName(n, id) { return (n && n.speakers && n.speakers[id]) || personName(id); }
/* Chuỗi để tìm ghi chú (ô tìm ở Ghi chú và bảng lệnh ⌘K). Lời thoại có thể dài nên chỉ gọi khi đã có từ khoá. */
export function noteSearchText(n) {
  const e = n.enhanced || {};
  return [n.title, n.raw, e.summary, ...(e.points || []), ...(e.decisions || []), ...(e.actions || []).map(a => a.text), ...(e.questions || []),
    n.tags.join(' '), n.attendees.map(id => whoName(n, id)).join(' '), ...(n.transcript || []).map(l => l[1])].filter(Boolean).join(' ').toLowerCase();
}

/* ---------- Ghi chú trống cho ghi âm mới, file tải lên, bản khôi phục ---------- */
export function blankNote(title) {
  const tpl = templateOf(state.settings.defaultTemplate);
  return { id: uid('n'), title, date: todayISO(), start: nowHM(), end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: tpl ? tpl.id : 'general', duration: 0, raw: '', transcript: [], enhanced: null };
}
