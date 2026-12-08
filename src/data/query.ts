import { dayOffsetISO, now, nowHM, nowMinutes, todayISO } from '../core/clock';
import { rec, state } from '../core/state';
import { PEOPLE } from './sample';
import type { ActionItem, Note } from './types';
import { allLocales, t } from '../i18n';
import { pickTemplate } from '../docs/templates';

/* ---------- Tra cứu và sắp xếp dữ liệu ---------- */
/* 'me' là người dùng máy này (whisper gán mọi câu cho 'me'), nên lấy Tên hiển thị trong Cài đặt thay vì tên mẫu.
   Tên trống (ob-finish lưu '' khi người dùng bỏ trống) hay tên tạm cũ 'bạn' của dữ liệu cũ (common.you ở mọi ngôn ngữ)
   không hợp để ghi vào lời thoại hay file xuất: dùng common.me ("Me"/"Tôi") theo ngôn ngữ giao diện. */
export function myName() { const v = String(state.settings?.name || '').trim(); return !v || allLocales('common.you').includes(v.toLowerCase()) ? t('common.me') : v; }
/** Tên dùng để chào (Trang chủ): bỏ trống tên ở phần làm quen thì gọi "you" / "bạn" theo ngôn ngữ đang dùng */
export function greetName() { const v = String(state.settings?.name || '').trim(); return !v || allLocales('common.you').includes(v.toLowerCase()) ? t('common.you') : v; }
export function personName(id) { if (id === 'me') return myName(); return (PEOPLE[id] && PEOPLE[id].name) || id; }
/** Thư mục của người dùng theo id; id rỗng hoặc đã xoá thì undefined (không thư mục). */
export function folderOf(id) { return (state.folders || []).find(f => f.id === id); }
export function templateOf(id) { return state.templates.find(tp => tp.id === id); }
export function noteById(id) { return state.notes.find(n => n.id === id); }
export function uid(prefix) { return prefix + '-' + Math.random().toString(36).slice(2, 8); }
export function minutesOf(hm) { if (!hm) return 0; const [h, m] = hm.split(':').map(Number); return h * 60 + m; }
export function dateGroup(iso) {
  const today = todayISO();
  if (iso === today) return t('data.date.today'); if (iso === dayOffsetISO(-1)) return t('data.date.yesterday');
  const diff = ((new Date(today) as any) - (new Date(iso) as any)) / 86400000;
  if (diff <= 7) return t('data.date.thisWeek'); if (diff <= 30) return t('data.date.thisMonth'); return t('data.date.earlier');
}
export function meetingStatus(n) {
  if (!n.calendar || n.date !== todayISO()) return n.enhanced ? 'done' : (n.raw || n.transcript.length ? 'raw' : 'empty');
  const cur = nowMinutes();
  if (rec.active && rec.noteId === n.id) return 'live';
  if (minutesOf(n.end) <= cur) return n.enhanced ? 'done' : 'raw';
  /* Đã tới giờ bắt đầu, chưa tới giờ kết thúc, chưa ghi: 'ongoing' (#168), để "Sắp bắt đầu" không đếm ngược ra số âm */
  if (minutesOf(n.start) <= cur) return 'ongoing';
  if (minutesOf(n.start) - cur <= 20) return 'soon';
  return 'later';
}
export function sortedNotes() { return [...state.notes].sort((a, b) => (b.date + (b.start || '00:00')).localeCompare(a.date + (a.start || '00:00'))); }
export function allActions() { const out: { note: Note; action: ActionItem; index: number }[] = []; sortedNotes().forEach(n => (n.enhanced ? n.enhanced.actions : []).forEach((a, i) => out.push({ note: n, action: a, index: i }))); return out; }
export function openActions() { return allActions().filter(x => !x.action.done); }
/** Số việc đang mở, không sắp xếp ghi chú: thanh bên, Trang chủ và màn Việc cần làm gọi mỗi lần vẽ (#138). */
export function openActionCount() { let c = 0; for (const n of state.notes) if (n.enhanced) for (const a of n.enhanced.actions) if (!a.done) c++; return c; }
export function greeting() { const h = now().getHours(); return h < 11 ? t('data.greet.morning') : h < 14 ? t('data.greet.noon') : h < 18 ? t('data.greet.afternoon') : t('data.greet.evening'); }
export function whoName(n, id) { return (n && n.speakers && n.speakers[id]) || personName(id); }
/* Chuỗi để tìm ghi chú (ô tìm ở Ghi chú và bảng lệnh ⌘K). Lời thoại có thể dài nên chỉ gọi khi đã có từ khoá. */
export function noteSearchText(n) {
  const e = n.enhanced || {};
  return [n.title, n.raw, e.summary, ...(e.points || []), ...(e.decisions || []), ...(e.actions || []).map(a => a.text), ...(e.questions || []),
    n.tags.join(' '), n.attendees.map(id => whoName(n, id)).join(' '), ...(n.transcript || []).map(l => l[1])].filter(Boolean).join(' ').toLowerCase();
}

/* ---------- Ghi chú trống cho ghi âm mới, file tải lên, bản khôi phục ---------- */
export function blankNote(title) {
  // Mẫu theo luật của mẫu, cuộc họp lặp, rồi mặc định (#159)
  const tpl = pickTemplate(title);
  return { id: uid('n'), title, date: todayISO(), start: nowHM(), end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: tpl.id, tplBy: tpl.by, duration: 0, raw: '', transcript: [], enhanced: null };
}
