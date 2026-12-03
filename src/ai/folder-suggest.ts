import { FOLDER_NAME_MAX, folders, resolveFolderSuggest } from '../data/folders';
import type { Folder, FolderSuggest, Note } from '../data/types';
import { tIn, type Locale } from '../i18n';

/* ---------- Gợi ý thư mục đi kèm lần gọi tóm tắt (trường thu_muc trong SUM_SCHEMA) ----------
   Trường tuỳ chọn: thiếu, sai kiểu hay quá dài thì coi như không có gợi ý, bản tóm tắt vẫn dùng bình thường. */
export const FOLDER_PROMPT_MAX = 30;

/** Câu thêm vào system prompt: danh sách thư mục hiện có (tối đa FOLDER_PROMPT_MAX tên) và cách điền thu_muc. */
export function folderPromptRule(list: Folder[], l: Locale = 'vi') {
  const names = list.slice(0, FOLDER_PROMPT_MAX).map(f => `"${f.name}"`).join(', ');
  return names ? tIn(l, 'prompts.folderRuleSome', { names, max: FOLDER_NAME_MAX }) : tIn(l, 'prompts.folderRuleNone', { max: FOLDER_NAME_MAX });
}

/** Gợi ý từ JSON model trả về; null khi ghi chú đã có thư mục hoặc thu_muc không dùng được. */
export function suggestionFrom(j: any, n: Note, use: { provider: string; model: string }): FolderSuggest | null {
  if (n.folder) return null;
  const hit = resolveFolderSuggest(j && j.thu_muc, folders());
  return hit ? { ...hit, by: { provider: use.provider, model: use.model }, at: Date.now() } : null;
}
