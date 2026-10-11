import { FOLDER_NAME_MAX, folders, resolveFolderSuggest } from '../data/folders';
import type { Folder, FolderSuggest, Note } from '../data/types';

/* ---------- Gợi ý thư mục đi kèm lần gọi tóm tắt (trường thu_muc trong SUM_SCHEMA) ----------
   Trường tuỳ chọn: thiếu, sai kiểu hay quá dài thì coi như không có gợi ý, bản tóm tắt vẫn dùng bình thường. */
export const FOLDER_PROMPT_MAX = 30;

/** Câu thêm vào system prompt: danh sách thư mục hiện có (tối đa FOLDER_PROMPT_MAX tên) và cách điền thu_muc. */
export function folderPromptRule(list: Folder[]) {
  const names = list.slice(0, FOLDER_PROMPT_MAX).map(f => `"${f.name}"`).join(', ');
  return `Trường thu_muc: ${names ? `các thư mục hiện có là ${names}. Ghi đúng tên một thư mục có sẵn nếu cuộc họp hợp với thư mục đó, nếu không cái nào hợp thì ghi tên một thư mục mới ngắn gọn` : 'chưa có thư mục nào. Ghi tên một thư mục mới ngắn gọn'} (tối đa ${FOLDER_NAME_MAX} ký tự) cho cuộc họp, không chắc thì để chuỗi rỗng.`;
}

/** Gợi ý từ JSON model trả về; null khi ghi chú đã có thư mục hoặc thu_muc không dùng được. */
export function suggestionFrom(j: any, n: Note, use: { provider: string; model: string }): FolderSuggest | null {
  if (n.folder) return null;
  const hit = resolveFolderSuggest(j && j.thu_muc, folders());
  return hit ? { ...hit, by: { provider: use.provider, model: use.model }, at: Date.now() } : null;
}
