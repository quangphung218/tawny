import type { ListFail, ListResult } from './cloud-models.js';

/* Quy tắc kết nối nhà cung cấp đám mây (handler cu-not:ai-connect ở main.ts).
   Module thuần, không import 'electron': Keychain và API truyền vào qua deps để test bằng mock. */

export interface ConnectDeps {
  listModels: (provider: string, key: string) => Promise<ListResult>;
  /** Key đã lưu (giải mã), rỗng nếu chưa có */
  readKey: (provider: string) => string;
  saveKey: (provider: string, key: string) => void;
  canEncrypt: () => boolean;
}

export type ConnectResult =
  | { ok: true; models: string[]; hint: string; stored: boolean }
  | ({ hint: string } & (ListFail | { ok: false; kind: 'nokey' }));

// Key không bao giờ quay lại renderer: chỉ trả 4 ký tự cuối để màn Model AI nhận ra key nào đang lưu.
// Key quá ngắn thì không lộ ký tự nào.
export const keyHint = (key: string) => (key ? '••••' + (key.length >= 8 ? key.slice(-4) : '') : '');

/** Dùng key mới (nếu có) hoặc key đã lưu. Key mới chỉ được lưu khi kết nối thành công; thất bại thì giữ nguyên key cũ. */
export async function connect(provider: unknown, newKey: unknown, deps: ConnectDeps): Promise<ConnectResult> {
  if (typeof provider !== 'string' || !provider) return { ok: false, kind: 'unsupported', hint: '' };
  const fresh = typeof newKey === 'string' ? newKey.trim() : '';
  const saved = deps.readKey(provider);
  const key = fresh || saved;
  if (!key) return { ok: false, kind: 'nokey', hint: '' };
  const r = await deps.listModels(provider, key);
  if (!r.ok) return { ...(r as ListFail), hint: keyHint(saved) };
  let stored = !fresh;
  if (fresh && deps.canEncrypt()) {
    try { deps.saveKey(provider, fresh); stored = true; } catch { /* không mã hoá được: báo stored=false, renderer tự giữ key */ }
  }
  return { ok: true, models: r.models, hint: keyHint(stored ? key : saved), stored };
}
