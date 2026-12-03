import { LLM_PROVIDERS, STT_PROVIDERS } from '../config/defaults';
import { esc } from '../core/dom';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { unreadableKeys } from '../platform/secrets';

/* Báo một lần lúc mở app khi có API key đã lưu mà không đọc được nữa (đổi tên Cú Nốt → Tawny, electron/secret-read.ts).
   Không báo thì màn AI models hiện như chưa từng có key và tóm tắt báo "cần API key", người dùng không biết vì sao.
   Thông báo chỉ hiện khi còn key chưa nhập lại: lưu key mới thì main ghi đè mục cũ, lần mở sau hết báo. */

export const KEY_NOTICE_MS = 12000;

/** Tên nhà cung cấp của các id, bỏ trùng (OpenAI có ở cả lời thoại và tóm tắt), id lạ giữ nguyên */
export function providerNames(ids: string[]): string[] {
  const all = [...LLM_PROVIDERS, ...STT_PROVIDERS] as { id: string; name: string }[];
  return [...new Set(ids.map(id => all.find(p => p.id === id)?.name || id))];
}

export function initKeyNotice() {
  const ids = unreadableKeys();
  if (!ids.length) return;
  toast(t('platform.keysUnreadable', { providers: esc(providerNames(ids).join(', ')) }), 'error', KEY_NOTICE_MS);
}
