import { foldVi, hasDiacritics } from '../core/fold';
import { personKey } from './owner-names';
import { whoName } from './query';
import { cleanName, isSpeakerId, placeholderTest } from './speaker-names';
import type { Note } from './types';

/* Hai cách viết một tên: lịch hay viết không dấu ("Pham Lan"), người dùng đặt tên có dấu ("Phạm Lan") */
const sameName = (a: string, b: string) => a === b || ((!hasDiacritics(a) || !hasDiacritics(b)) && foldVi(a) === foldVi(b));

/** Người dự để đếm, hiện, xuất và gửi (#391). n.attendees còn giữ id người nói mà lần ghi trực tiếp thêm vào ("spk2" là cả kênh máy).
    Lịch đã cho danh sách người dự thì "Người bên kia", "Người nói 2" không phải một người nữa: bỏ. Người nói đã có tên thật thì tính,
    trừ khi tên đó đã có trong danh sách. Không có danh sách (ghi nhanh) thì giữ nguyên. Lọc lúc đọc nên ghi chú cũ cũng đúng. */
export function attendeesOf(n: Pick<Note, 'attendees' | 'speakers'>): string[] {
  const ids = n.attendees || []; const listed = ids.filter(id => !isSpeakerId(id));
  if (!listed.length || !ids.some(id => id !== 'me' && isSpeakerId(id))) return ids;
  const isGeneric = placeholderTest(); const nameOf = (id: string) => cleanName(String(whoName(n, id))); const generic = (id: string) => isGeneric(nameOf(id).toLowerCase());
  const seen = listed.filter(id => !generic(id)).map(id => personKey(nameOf(id))); if (!seen.length) return ids;
  return ids.filter(id => {
    if (id === 'me' || !isSpeakerId(id)) return true;
    const k = personKey(nameOf(id)); if (whoName(n, id) === id || generic(id) || seen.some(x => sameName(x, k))) return false;
    seen.push(k); return true;
  });
}
