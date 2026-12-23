import { foldVi } from '../core/fold';
import { state } from '../core/state';
import { minutesPastStart, sortedNotes, whoName } from './query';
import { cleanName, isSpeakerId, placeholderTest } from './speaker-names';
import type { ActionItem, Note } from './types';

/* =====================================================================
   Người dự họp (#313): mỗi người có một trang gồm việc còn mở, quyết định và các cuộc họp chung (screens/person.ts).
   Mọi thứ tính từ state.notes mỗi lần vẽ, không lưu bản sao: đổi tên hay gộp người nói thì trang đúng ngay.
   Cùng một người: tên giống nhau sau khi gấp dấu, chữ hoa và khoảng trắng ("Phạm Lan", "pham  lan"). Tên chỉ gần giống
   ("Lan", "Phạm Lan") là hai người. Lịch chỉ đưa tên người dự (người không có tên thì tên là email), không có email riêng.
   ===================================================================== */

/** Khoá của một người; cũng là phần sau #/person/ (đã encodeURIComponent) */
export const personKey = (name: string) => foldVi(cleanName(name));
export const personPath = (key: string) => 'person/' + encodeURIComponent(key);

interface Named { key: string; name: string }
type Resolve = (raw: string) => Named | null;
/** Tên → người; null là nhãn chung ("Người nói 1", "Người khác") hoặc chính người dùng. Nhớ theo tên trong một lượt tính. */
function resolver(): Resolve {
  const generic = placeholderTest(); const seen = new Map<string, Named | null>();
  return raw => {
    let p = seen.get(raw);
    if (p === undefined) { const name = cleanName(raw); const key = foldVi(name); p = key && !generic(name.toLowerCase()) ? { key, name } : null; seen.set(raw, p); }
    return p;
  };
}

/** Những người có mặt ở ghi chú n: id → người. Tên trong danh sách người dự luôn tính. Người nói (id do app đặt, hoặc chỉ có trong
    n.speakers) phải còn dòng trong lời thoại: gộp hết dòng sang người khác thì id cũ vẫn nằm trong n.speakers. Lời thoại đã xoá thì giữ.
    'me' đặt tên khác ở riêng ghi chú này (n.speakers.me) là người khác nói vào micro: tính theo tên đó. */
function present(n: Note, who: Resolve): Map<string, Named> {
  const out = new Map<string, Named>(); const lines = n.transcript || []; const listed = new Set(n.attendees || []);
  for (const id of new Set([...listed, ...Object.keys(n.speakers || {})])) {
    const raw = whoName(n, id); if (raw === id && isSpeakerId(id)) continue;
    const p = who(String(raw)); if (!p) continue;
    if ((isSpeakerId(id) || !listed.has(id)) && lines.length && !lines.some(l => l[0] === id)) continue;
    out.set(id, p);
  }
  return out;
}
/** Cuộc họp trong lịch chưa tới giờ và chưa có nội dung: chưa họp */
const upcoming = (n: Note) => n.calendar && !n.enhanced && !(n.transcript || []).length && minutesPastStart(n) < 0;

/** Người làm của một việc. Model giao cho người không có trong danh sách người dự thì owner là 'me' và tên nằm ở otherOwner. */
function ownerOf(n: Note, a: ActionItem, who: Resolve): Named | null {
  const id = a.owner || 'me';
  return who(id === 'me' && a.otherOwner ? a.otherOwner : String(whoName(n, id)));
}

/** Cách viết tên hay dùng nhất; bằng nhau thì lấy cách có nhiều dấu hơn */
function bestName(spellings: Map<string, number>): string {
  const marks = (s: string) => s.normalize('NFD').length;
  return [...spellings].sort((a, b) => b[1] - a[1] || marks(b[0]) - marks(a[0]))[0][0];
}
const count = (m: Map<string, number>, name: string) => m.set(name, (m.get(name) || 0) + 1);

export interface PersonHit { key: string; name: string; /** mọi cách viết tên, để tìm */ names: string[]; meetings: number }
/** Mọi người đã họp chung, người họp nhiều trước (bảng lệnh ⌘K) */
export function allPeople(): PersonHit[] {
  const who = resolver(); const all = new Map<string, { names: Map<string, number>; meetings: number }>();
  for (const n of state.notes) {
    if (upcoming(n)) continue;
    const here = new Set<string>();
    for (const p of present(n, who).values()) {
      let e = all.get(p.key); if (!e) { e = { names: new Map(), meetings: 0 }; all.set(p.key, e); }
      count(e.names, p.name); if (!here.has(p.key)) { here.add(p.key); e.meetings++; }
    }
  }
  return [...all].map(([key, e]) => ({ key, name: bestName(e.names), names: [...e.names.keys()], meetings: e.meetings })).sort((a, b) => b.meetings - a.meetings);
}

/** Người nói này có trang riêng thì trả khoá; người dùng và nhãn chung thì null */
export function personOf(n: Note, id: string): string | null {
  const raw = whoName(n, id); if (raw === id && isSpeakerId(id)) return null;
  return resolver()(String(raw))?.key || null;
}

export interface PersonPage {
  key: string; name: string;
  tasks: { note: Note; action: ActionItem; index: number }[];
  decisions: { note: Note; text: string }[];
  meetings: Note[];
}
/** Trang của một người, mới nhất trước. Không có cuộc họp hay việc nào của người này: null. */
export function personPage(key: string): PersonPage | null {
  const who = resolver(); const names = new Map<string, number>();
  const tasks: PersonPage['tasks'] = []; const decisions: PersonPage['decisions'] = []; const meetings: Note[] = [];
  for (const note of sortedNotes()) {
    if (upcoming(note)) continue;
    let met = false;
    for (const p of present(note, who).values()) if (p.key === key) { met = true; count(names, p.name); }
    const e = note.enhanced;
    if (met) { meetings.push(note); for (const text of e?.decisions || []) if (text.trim()) decisions.push({ note, text }); }
    (e?.actions || []).forEach((action, index) => {
      const p = ownerOf(note, action, who); if (!p || p.key !== key) return;
      if (!names.size) count(names, p.name);
      if (!action.done) tasks.push({ note, action, index });
    });
  }
  return names.size ? { key, name: bestName(names), tasks, decisions, meetings } : null;
}

/* ---------- Đổi tên, gộp người nói ----------
   Việc ghi theo id người nói tự theo tên mới. Việc ghi bằng chữ (otherOwner, hoặc owner là tên trong lịch) thì đổi cùng lúc với
   tên người nói; không thì việc ở lại tên cũ. Tên cũ có thể là nhãn chung: tóm tắt xong rồi mới đặt tên cho "Người bên kia". */
type Who = { id: string; name: string };
const speaking = (n: Note) => new Set((n.transcript || []).map(l => l[0]));
/** Chỉ một người nói mang tên này thì việc ghi theo tên đó chắc chắn là của người nói đó. Người dự theo lịch không có dòng nào thì
    không tính: tên của họ được gán cho chính người nói này. */
export function onlyHolder(n: Note, id: string): boolean {
  const ids = speaking(n); const key = personKey(String(whoName(n, id)));
  return ids.has(id) && [...ids].every(k => k === id || personKey(String(whoName(n, k))) !== key);
}
/** Chuyển việc của `from` sang `to` ở mọi bản tóm tắt của ghi chú; gọi sau khi đã đổi tên hay chuyển dòng. Chuyển một lượt nên đổi
    chéo tên hai người vẫn đúng. byId: người nói cũ không còn dòng nào (gộp), nên cả việc ghi theo id cũng chuyển. Trả hàm hoàn tác. */
export function moveTasks(n: Note, moves: { from: Who; to: Who }[], byId = false): () => void {
  if (!moves.length) return () => {};
  const byName = new Map(moves.map(m => [personKey(m.from.name), m])); const undo: (() => void)[] = []; const ids = speaking(n);
  const lists = new Set([n.enhanced, ...(n.versions || []).map(v => v.data)].map(e => e?.actions).filter(Array.isArray)) as Set<ActionItem[]>;
  for (const a of [...lists].flat()) {
    const { owner, otherOwner } = a; const id = owner || 'me';
    if (id === 'me' && otherOwner) {
      const m = byName.get(personKey(otherOwner)); if (!m) continue;
      if (m.to.id === 'me') delete a.otherOwner; else a.otherOwner = m.to.name;
    } else {
      const m = (byId && moves.find(x => x.from.id === id)) || (id !== 'me' && !ids.has(id) && byName.get(personKey(String(whoName(n, id))))); if (!m) continue;
      a.owner = m.to.id;
    }
    undo.push(() => { a.owner = owner; if (otherOwner === undefined) delete a.otherOwner; else a.otherOwner = otherOwner; });
  }
  return () => undo.forEach(f => f());
}
