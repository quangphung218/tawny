import { realDecisions } from '../ai/local-summary';
import { foldVi, hasDiacritics } from '../core/fold';
import { state } from '../core/state';
import { cutOwner, type Known, otherSex, type OwnerPart, personKey, splitOwner } from './owner-names';
import { minutesPastStart, sortedNotes, whoName } from './query';
import { cleanName, isSpeakerId, placeholderTest } from './speaker-names';
import type { ActionItem, Note } from './types';

/* =====================================================================
   Người dự họp (#313): mỗi người có một trang gồm việc còn mở, quyết định và các cuộc họp chung (screens/person.ts).
   Mọi thứ tính từ state.notes mỗi lần vẽ, không lưu bản sao: đổi tên hay gộp người nói thì trang đúng ngay.
   Cùng một người: tên giống nhau, không kể chữ hoa và khoảng trắng. Khác dấu là hai người ("Thúy", "Thùy"). Tên viết không dấu ("pham lan",
   hay gặp trong lịch) tính cho người có dấu khi chỉ có một người khớp. Tên chỉ gần giống ("Lan", "Phạm Lan") là hai người. Lịch chỉ đưa tên người dự (người không có tên thì tên là email), không có email riêng.
   ===================================================================== */

export { personKey };
/** Tên viết không dấu → khoá của người có dấu, khi mọi ghi chú chỉ có một người như vậy */
function unmarked(): (key: string) => string {
  const raw = new Set<string>();
  for (const n of state.notes) { for (const x of n.attendees || []) raw.add(String(x)); for (const x of Object.values(n.speakers || {})) raw.add(String(x)); for (const a of n.enhanced?.actions || []) if (a.otherOwner) { raw.add(a.otherOwner); splitOwner(a.otherOwner, []).forEach(p => raw.add(p.text)); } }
  const marked = new Map<string, Set<string>>();
  for (const x of raw) if (hasDiacritics(x)) { const f = foldVi(cleanName(x)); marked.set(f, (marked.get(f) || new Set()).add(personKey(x))); }
  return key => { const m = hasDiacritics(key) ? null : marked.get(key); return m?.size === 1 ? [...m][0] : key; };
}
/** Tên → khoá của người đó, như trang của một người tính ("pham lan" là "Phạm Lan"). Dùng khi gom nhiều tên trong một lượt. */
export function personKeys(): (name: string) => string { const same = unmarked(); return name => same(personKey(name)); }
export const personPath = (key: string) => 'person/' + encodeURIComponent(key);

interface Named { key: string; name: string }
type Resolve = (raw: string) => Named | null;
/** Tên → người; null là nhãn chung ("Người nói 1", "Người khác") hoặc chính người dùng. Nhớ theo tên trong một lượt tính. */
function resolver(): Resolve {
  const generic = placeholderTest(); const same = unmarked(); const seen = new Map<string, Named | null>();
  return raw => {
    let p = seen.get(raw);
    if (p === undefined) { const name = cleanName(raw); const key = same(personKey(name)); p = key && !generic(name.toLowerCase()) ? { key, name } : null; seen.set(raw, p); }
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

/** Model giao việc cho người không có trong danh sách người dự (#349): owner là 'me' và tên nằm ở otherOwner. Trả tên đó, không thì ''. */
export const outsideOwner = (a: ActionItem): string => ((a.owner || 'me') === 'me' && a.otherOwner) || '';
/** Chưa giao cho ai (#350): model không trả tên và chưa có ai được chọn. Cờ còn sót ở việc đã có người làm thì không tính. */
export const unassigned = (a: ActionItem): boolean => !!a.noOwner && (a.owner || 'me') === 'me' && !a.otherOwner;
/** Tên người làm để hiện, xuất hay gửi; '' khi việc không gán ai (cả khi model không trả tên, #350). Đừng đọc thẳng a.owner: việc của người khác sẽ mang tên người dùng.
    who: id → tên; outside: tên ngoài danh sách người dự → tên (trang chia sẻ ẩn tên, export/share-page.ts) */
export function ownerName(n: Note, a: ActionItem, who: (id: string) => string = id => String(whoName(n, id)), outside: (name: string) => string = s => s): string {
  if (unassigned(a)) return '';
  const other = outsideOwner(a);
  return other ? outside(other) : a.owner ? who(a.owner) : '';
}
/** Người làm từ chữ model trả (#355, #356). Gán cho người dự (hay người dùng) chỉ khi cả chuỗi là đúng một người đó. Người khác, nhiều
    người, hay hai người dự cùng hợp với một tên gọi: owner là 'me' và giữ nguyên chữ ở otherOwner. Model không trả tên: noOwner (#350). */
export function ownerFor(n: Note, raw: unknown): Pick<ActionItem, 'owner' | 'otherOwner' | 'noOwner'> {
  const text = String(raw || '').trim(); if (!/[\p{L}\p{N}]/u.test(text)) return { owner: 'me', noOwner: true };
  const people: Known[] = [...new Set([...(n.attendees || []), 'me'])].map(id => ({ id, name: String(whoName(n, id)) }));
  const same = people.find(p => personKey(p.name) === personKey(text)); if (same) return { owner: same.id };
  const parts = splitOwner(text, people); const ids = new Set(parts.map(p => p.id)); const [id] = ids;
  return ids.size === 1 && id && !parts.some(p => parts.some(x => otherSex(p, x))) ? { owner: id } : { owner: 'me', otherOwner: text };
}
/** Người đã biết trong ghi chú: người dự, người nói, người dùng */
const knownIn = (n: Note): Known[] => [...new Set([...(n.attendees || []), 'me', ...Object.keys(n.speakers || {})])].map(id => ({ id, name: String(whoName(n, id)) }));
/** Từng người của một việc giao cho nhiều người, hay cho một người đã biết và một nhãn ("Hoa và khách hàng"); việc của đúng một người thì rỗng */
function sharedBy(n: Note, a: ActionItem, people?: Known[]): OwnerPart[] {
  const raw = outsideOwner(a); const parts = raw ? splitOwner(raw, people || knownIn(n)) : []; const [one] = parts;
  const more = parts.length === 1 && !!one!.id && one!.within && /[\p{L}\p{N}]/u.test(raw.normalize('NFC').slice(0, one!.from) + raw.normalize('NFC').slice(one!.end));
  return parts.length > 1 || more ? parts : [];
}
/** Việc của riêng người khác, không có người dùng trong đó */
export const onlyOthers = (n: Note, a: ActionItem): boolean => !!outsideOwner(a) && !sharedBy(n, a).some(p => p.id === 'me');
/** Mọi người làm của việc a có trang riêng */
function ownersOf(n: Note, a: ActionItem, who: Resolve): Named[] {
  if (unassigned(a)) return []; // chưa giao ai (#350), kể cả khi micro của ghi chú này mang tên người khác
  const parts = sharedBy(n, a);
  const names = parts.length ? parts.map(p => (p.id ? String(whoName(n, p.id)) : p.text)) : [outsideOwner(a) || String(whoName(n, a.owner || 'me'))];
  return names.flatMap(x => who(x) || []);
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
export function personPage(at: string): PersonPage | null {
  const key = unmarked()(at);
  const who = resolver(); const names = new Map<string, number>();
  const tasks: PersonPage['tasks'] = []; const decisions: PersonPage['decisions'] = []; const meetings: Note[] = [];
  for (const note of sortedNotes()) {
    if (upcoming(note)) continue;
    let met = false;
    for (const p of present(note, who).values()) if (p.key === key) { met = true; count(names, p.name); }
    const e = note.enhanced;
    if (met) { meetings.push(note); for (const text of realDecisions(e)) if (text.trim()) decisions.push({ note, text }); }
    (e?.actions || []).forEach((action, index) => {
      const p = ownersOf(note, action, who).find(x => x.key === key); if (!p) return;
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
type Move = { from: Who; to: Who };
/** Chủ mới của việc a, undefined khi a không thuộc ai trong `moves` */
function newOwner(n: Note, moves: Move[], byId: boolean): (a: ActionItem) => Move | undefined {
  const byName = new Map(moves.map(m => [personKey(m.from.name), m])); const ids = speaking(n);
  return a => {
    if (unassigned(a)) return undefined; // chưa giao cho ai: không đi theo người nói nào
    const other = outsideOwner(a); if (other) return byName.get(personKey(other));
    const id = a.owner || 'me';
    return (byId ? moves.find(x => x.from.id === id) : undefined) || (id !== 'me' && !ids.has(id) ? byName.get(personKey(String(whoName(n, id)))) : undefined);
  };
}
/** Việc của nhiều người có ai trong `moves` thì trả chuỗi người làm mới: chỉ thay tên người đó, phần còn lại giữ nguyên chữ. Sau khi đổi mà
    người đó đã có trong chuỗi thì bỏ lần ghi sau; chuỗi không còn chữ nào khác thì chỉ còn người đó (one). */
function newShared(n: Note, moves: Move[]): (a: ActionItem) => { text: string; one?: Who } | undefined {
  const byName = new Map(moves.map(m => [personKey(m.from.name), m]));
  // Nhận người theo tên trước khi đổi: hàm này chạy sau khi n.speakers đã có tên mới. "chị Lan" là người nói Nguyễn Lan
  const moved = new Set(moves.map(m => m.from.id)); const people = [...moves.map(m => m.from), ...knownIn(n).filter(k => !moved.has(k.id))];
  // Chỉ ghi đè chữ là tên cũ hay dạng ngắn của tên cũ. "John Carter" không phải người nói "John" vừa đổi tên: giữ nguyên
  const nameOf = (p: OwnerPart) => (p.within && people.find(k => k.id === p.id)?.name) || p.text;
  return a => {
    const hits = sharedBy(n, a, people).map(p => ({ p, whole: byName.get(personKey(p.text)), m: byName.get(personKey(p.text)) || byName.get(personKey(p.main)) || byName.get(personKey(nameOf(p))) }));
    if (!hits.some(h => h.m)) return undefined;
    const keys = hits.map(h => personKey(h.m ? h.m.to.name : nameOf(h.p)));
    const again = hits.map((h, i) => hits.some((x, j) => j < i && keys[j] === keys[i] && (h.m || x.m) && !otherSex(h.p, x.p)));
    // Từ phải sang trái, nên vị trí của các phần chưa xét vẫn đúng. rest: chữ không thuộc tên nào
    let text = outsideOwner(a).normalize('NFC'); let rest = text;
    hits.map((h, i) => ({ ...h, i })).reverse().forEach(({ p, whole, m, i }) => {
      if (again[i]) { text = cutOwner(text, p.from, p.end); rest = cutOwner(rest, p.from, p.end); return; }
      if (m) text = text.slice(0, whole ? p.from : p.at) + m.to.name + text.slice(p.end);
      rest = rest.slice(0, p.from) + rest.slice(p.end);
    });
    if (again.filter(x => !x).length === 1 && !/[\p{L}\p{N}]/u.test(rest)) return { text, one: hits.find(h => h.m)!.m!.to };
    return { text };
  };
}
/** Số việc trong bản tóm tắt đang dùng của người nói vừa hết dòng, kể cả việc chung */
export function tasksLeft(n: Note, from: Who): number {
  const moves = [{ from, to: from }]; const one = newOwner(n, moves, true); const shared = newShared(n, moves);
  return (n.enhanced?.actions || []).filter(a => shared(a) || one(a)).length;
}
/** Chuyển việc của `from` sang `to` ở mọi bản tóm tắt của ghi chú; gọi sau khi đã đổi tên hay chuyển dòng. Chuyển một lượt nên đổi
    chéo tên hai người vẫn đúng. byId: người nói cũ không còn dòng nào và người dùng đã đồng ý chuyển, nên cả việc ghi theo id cũng chuyển.
    Trả hàm hoàn tác. */
export function moveTasks(n: Note, moves: Move[], byId = false): () => void {
  if (!moves.length) return () => {};
  const find = newOwner(n, moves, byId); const shared = newShared(n, moves); const undo: (() => void)[] = [];
  const lists = new Set([n.enhanced, ...(n.versions || []).map(v => v.data)].map(e => e?.actions).filter(Array.isArray)) as Set<ActionItem[]>;
  for (const a of [...lists].flat()) {
    const both = shared(a); const to = both ? both.one : find(a)?.to; if (!both && !to) continue;
    const { owner, otherOwner } = a;
    if (!to) a.otherOwner = both!.text; else if (outsideOwner(a) && to.id !== 'me') a.otherOwner = to.name; else { a.owner = to.id; delete a.otherOwner; }
    undo.push(() => { a.owner = owner; if (otherOwner === undefined) delete a.otherOwner; else a.otherOwner = otherOwner; });
  }
  return () => undo.forEach(f => f());
}
