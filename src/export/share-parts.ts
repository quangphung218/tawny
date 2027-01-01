import { isLocalSummary } from '../ai/local-summary';
import { fmtTimer } from '../core/format';
import { folderOf } from '../data/query';
import type { Note } from '../data/types';
import { mediaRefs } from '../media/store';
import { clip, hasTimes, quoteOf } from '../transcript/quotes';
import type { ShareOptions } from './share-page';

/* ---------- Phần nào ra ngoài (#350) ----------
   Vùng sáng trong ghi chú và file gửi đi cùng tính từ một ShareOptions. shareParts nói các phần mà sharePage sẽ ghi với lựa chọn đó;
   tests/unit/share-page.test.ts so hai bên ở mọi tổ hợp công tắc. */

/** Phần của ghi chú trên màn (thuộc tính data-part): head là tên và ngày giờ; pics là ảnh trong Ghi chú của tôi; shots là ảnh chụp màn hình */
export type SharePartName = 'head' | 'people' | 'folder' | 'tags' | 'summary' | 'quotes' | 'notes' | 'pics' | 'shots' | 'audio' | 'transcript';

/** Mỗi lần mở đều bắt đầu từ đây, không nhớ lựa chọn lần trước: chỉ bản tóm tắt */
export const shareDefaults = (n: Note): ShareOptions => ({ summary: !!n.enhanced, quotes: false, transcript: false, notes: false, images: false, audio: false, filed: false, redact: false });

/** Có câu gốc để gửi không. Tóm tắt nhanh chép nguyên câu, nên không có câu gốc riêng */
export const hasQuotes = (n: Note) => { const e = n.enhanced; return !!e && !isLocalSummary(e) && (e.decisions || []).some((d, i) => String(d || '').trim() && quoteOf(n, e, i).q); };
export interface QuoteOut { who: string; /** rỗng khi lời thoại không có giờ */ time: string; text: string }
/** Câu gốc đưa ra ngoài của quyết định thứ i, đúng câu đang thấy trên màn; null khi công tắc tắt hay không có câu gốc */
export function quotesOut(n: Note, o: ShareOptions, who: (id: string) => string, text: (s: string) => string): (i: number) => QuoteOut | null {
  if (!o.quotes || !o.summary || !hasQuotes(n)) return () => null;
  return i => {
    const { q } = quoteOf(n, n.enhanced!, i); if (!q) return null;
    // Ẩn tên trên cả câu rồi mới cắt: cắt trước thì có thể còn lại nửa tên
    const said = clip({ text: text(q.text), c: text(q.text.slice(0, q.c)).length }).text;
    return { who: who(q.who), time: hasTimes(n) ? fmtTimer(q.at) : '', text: said.replace(/\s+/g, ' ') };
  };
}

export function shareParts(n: Note, o: ShareOptions): SharePartName[] {
  const notes = o.notes && !!n.raw.trim();
  const on: Record<SharePartName, boolean> = {
    head: true,
    people: !!(n.attendees || []).length,
    folder: o.filed && !!(n.folder && folderOf(n.folder)),
    // Ẩn tên thì trang bỏ nhãn (share-page.ts)
    tags: o.filed && !o.redact && (n.tags || []).some(x => String(x || '').trim()),
    summary: o.summary && !!n.enhanced,
    quotes: o.quotes && o.summary && hasQuotes(n),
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
