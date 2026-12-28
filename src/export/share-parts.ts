import { folderOf } from '../data/query';
import type { Note } from '../data/types';
import { mediaRefs } from '../media/store';
import type { ShareOptions } from './share-page';

/* ---------- Phần nào ra ngoài (#350) ----------
   Vùng sáng trong ghi chú và file gửi đi cùng tính từ một ShareOptions. shareParts nói các phần mà sharePage sẽ ghi với lựa chọn đó;
   tests/unit/share-parts.test.ts so hai bên ở mọi tổ hợp công tắc. */

/** Phần của ghi chú trên màn (thuộc tính data-part): head là tên và ngày giờ; pics là ảnh trong Ghi chú của tôi; shots là ảnh chụp màn hình */
export type SharePartName = 'head' | 'people' | 'folder' | 'tags' | 'summary' | 'notes' | 'pics' | 'shots' | 'audio' | 'transcript';

/** Mỗi lần mở đều bắt đầu từ đây, không nhớ lựa chọn lần trước: chỉ bản tóm tắt */
export const shareDefaults = (n: Note): ShareOptions => ({ summary: !!n.enhanced, transcript: false, notes: false, images: false, audio: false, filed: false, redact: false });

export function shareParts(n: Note, o: ShareOptions): SharePartName[] {
  const notes = o.notes && !!n.raw.trim();
  const on: Record<SharePartName, boolean> = {
    head: true,
    people: !!(n.attendees || []).length,
    folder: o.filed && !!(n.folder && folderOf(n.folder)),
    // Ẩn tên thì trang bỏ nhãn (share-page.ts)
    tags: o.filed && !o.redact && (n.tags || []).some(x => String(x || '').trim()),
    summary: o.summary && !!n.enhanced,
    notes,
    pics: notes && o.images && !!mediaRefs(n.raw).length,
    shots: o.images && !!(n.shots || []).length,
    audio: o.audio && !!n.audio,
    transcript: o.transcript && !!n.transcript.length,
  };
  return (Object.keys(on) as SharePartName[]).filter(k => on[k]);
}

/** Các mục của bản tóm tắt có nội dung, theo thứ tự câu VoiceOver đọc */
export type SumSection = 'decisions' | 'actions' | 'summary' | 'points' | 'questions';
export function sumSections(e: Note['enhanced']): SumSection[] {
  const has = (arr: unknown) => Array.isArray(arr) && arr.some(x => String(x || '').trim());
  if (!e) return [];
  return (['decisions', 'actions', 'summary', 'points', 'questions'] as const).filter(k => (k === 'summary' ? !!String(e.summary || '').trim() : k === 'actions' ? !!e.actions?.length : has(e[k])));
}
