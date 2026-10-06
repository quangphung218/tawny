import { pad } from '../core/format';
import { rec, state } from '../core/state';
import { DEMO_NOW, TODAY, YESTERDAY } from './demo-time';
import { FOLDERS, PEOPLE } from './sample';

/* ---------- Tra cứu và sắp xếp dữ liệu ---------- */
export function personName(id) { return (PEOPLE[id] && PEOPLE[id].name) || id; }
export function folderOf(id) { return FOLDERS.find(f => f.id === id); }
export function templateOf(id) { return state.templates.find(t => t.id === id); }
export function noteById(id) { return state.notes.find(n => n.id === id); }
export function uid(prefix) { return prefix + '-' + Math.random().toString(36).slice(2, 8); }
export function minutesOf(t) { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + m; }
export function dateGroup(iso) {
  if (iso === TODAY) return 'Hôm nay'; if (iso === YESTERDAY) return 'Hôm qua';
  const diff = ((new Date(TODAY) as any) - (new Date(iso) as any)) / 86400000;
  if (diff <= 7) return 'Tuần này'; if (diff <= 30) return 'Tháng này'; return 'Trước đó';
}
export function meetingStatus(n) {
  if (!n.calendar || n.date !== TODAY) return n.enhanced ? 'done' : (n.raw || n.transcript.length ? 'raw' : 'empty');
  const now = DEMO_NOW.getHours() * 60 + DEMO_NOW.getMinutes();
  if (rec.active && rec.noteId === n.id) return 'live';
  if (minutesOf(n.end) <= now) return n.enhanced ? 'done' : 'raw';
  if (minutesOf(n.start) - now <= 20) return 'soon';
  return 'later';
}
export function sortedNotes() { return [...state.notes].sort((a, b) => (b.date + (b.start || '00:00')).localeCompare(a.date + (a.start || '00:00'))); }
export function allActions() { const out = []; sortedNotes().forEach(n => (n.enhanced ? n.enhanced.actions : []).forEach((a, i) => out.push({ note: n, action: a, index: i }))); return out; }
export function openActions() { return allActions().filter(x => !x.action.done); }
export function greeting() { const h = DEMO_NOW.getHours(); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; }
export function whoName(n, id) { return (n && n.speakers && n.speakers[id]) || personName(id); }

/* ---------- Ghi chú trống cho ghi âm mới, file tải lên, bản khôi phục ---------- */
export function blankNote(title) {
  const tpl = templateOf(state.settings.defaultTemplate);
  return { id: uid('n'), title, date: TODAY, start: pad(DEMO_NOW.getHours()) + ':' + pad(DEMO_NOW.getMinutes()), end: '', calendar: false, attendees: ['me'], folder: 'ca-nhan', tags: [], template: tpl ? tpl.id : 'general', duration: 0, raw: '', transcript: [], enhanced: null };
}
