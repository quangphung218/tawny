import { aiCfg } from '../config/ai';
import { LLM_PROVIDERS, STT_PROVIDERS } from '../config/defaults';
import { bridge, type AiChatRequest, type AiChatResult, type AiConnectResult } from '../platform/bridge';
import { getWebKey, keysInKeychain } from '../platform/secrets';
import { t } from '../i18n';

/* =====================================================================
   Nhà cung cấp đám mây: tiến trình chính gọi API liệt kê model (cu-not:ai-connect, electron/cloud-models.ts)
   và API tóm tắt/hỏi đáp (cu-not:ai-chat, electron/cloud-chat.ts). Renderer chỉ gửi key mới một lần lúc bấm Kết nối,
   không nhận lại key; lỗi là loại lỗi, đổi thành câu tiếng Việt ở đây.
   ===================================================================== */
export type CloudConnect =
  | { ok: true; models: string[]; stored: boolean }
  | { ok: false; kind: string; error: string };

const nameOf = (pid: string) => ([...STT_PROVIDERS, ...LLM_PROVIDERS].find(p => p.id === pid) || { name: pid }).name;
// Model nhẹ hơn của từng nhà, gợi ý khi máy chủ quá tải (tên dòng model, giống nhau ở mọi ngôn ngữ)
const LIGHT_MODEL: Record<string, string> = { gemini: 'Flash', openai: 'mini', anthropic: 'Haiku' };

export function cloudError(pid: string, kind: string, status?: number, model = '', received = 0): string {
  // Chữ thường, không phải HTML: người hiện (chat.ts, providers.ts llmErrorHtml) tự esc()
  const provider = nameOf(pid); const modelId = model;
  const code = status ? t('ai.cloud.code', { status }) : '';
  switch (kind) {
    case 'auth': return t('ai.cloud.auth');
    case 'quota': return t('ai.cloud.quota');
    case 'net': return t('ai.cloud.net', { provider });
    case 'server': return t('ai.cloud.server', { provider, code });
    // Tiến trình chính đã tự thử lại vài lần (electron/cloud-chat.ts) mà máy chủ vẫn quá tải
    case 'busy': return t('ai.cloud.busy', { provider, code, example: LIGHT_MODEL[pid] ? t('ai.cloud.lightExample', { variant: LIGHT_MODEL[pid] }) : '' });
    case 'nokey': return t('ai.cloud.nokey', { provider });
    case 'ipc': return t('ai.cloud.ipc', { provider });
    case 'web': return t('ai.cloud.web', { provider });
    // Máy chủ im lặng quá ngưỡng (electron/cloud-chat.ts): đường mạng vẫn thông nên không bảo kiểm tra mạng (#84)
    case 'timeout': return t('ai.cloud.timeout', { provider, after: received ? t('ai.cloud.after', { count: received }) : '' });
    case 'incomplete': return t('ai.err.incomplete', { provider });
    case 'length': return t('ai.err.length');
    case 'filtered': return t('ai.err.filtered', { provider });
    case 'ctx': return t('ai.cloud.ctx', { provider });
    case 'model': return modelId ? t('ai.cloud.modelMissing', { provider, modelId }) : t('ai.cloud.modelMissingSelected', { provider });
    default: return t('ai.cloud.unsupported', { provider });
  }
}

/** newKey: key vừa dán (main chỉ lưu khi kết nối thành công); bỏ trống thì main dùng key đã lưu.
    stored=false: kết nối được nhưng main không mã hoá để lưu được, người gọi tự giữ key. */
export async function connectCloud(pid: string, newKey?: string): Promise<CloudConnect> {
  const ai = bridge()?.ai;
  if (!ai) return { ok: false, kind: 'web', error: cloudError(pid, 'web') };
  let r: AiConnectResult;
  try {
    r = await ai.connect(pid, newKey || undefined);
  } catch {
    // IPC bị từ chối hoặc handler ở tiến trình chính ném lỗi (thường do main cũ chưa có handler): không phải lỗi mạng
    return { ok: false, kind: 'ipc', error: cloudError(pid, 'ipc') };
  }
  // Thu hẹp bằng 'kind' in r: tsconfig không bật strict nên không thu hẹp theo ok
  if ('kind' in r) return { ok: false, kind: r.kind, error: cloudError(pid, r.kind, r.status) };
  return { ok: true, models: r.models, stored: r.stored };
}

/* ---------- Tóm tắt và hỏi đáp ---------- */
let chatSeq = 0;
const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

/** Gọi model đám mây qua tiến trình chính, trả văn bản đầy đủ. Lỗi ném ra có kind, status, cloud=true và message tiếng Việt;
    huỷ bằng signal thì ném AbortError như fetch. Tiến trình chính tự thử lại khi máy chủ quá tải, mỗi lần báo onRetry. Không bao giờ trả kết quả mẫu. */
export async function chatCloud(req: AiChatRequest, { signal, onToken, onRetry }: { signal?: AbortSignal; onToken?: (piece: string, all: string) => void; onRetry?: (attempt: number, max: number) => void } = {}): Promise<string> {
  const pid = req.provider;
  const fail = (kind: string, status?: number, received = 0) => Object.assign(new Error(cloudError(pid, kind, status, req.model, received)), { kind, status, cloud: true });
  const ai = bridge()?.ai;
  if (!ai) throw fail('web');
  if (!ai.chat) throw fail('ipc');
  if (signal?.aborted) throw abortError();
  // Không mã hoá được thì main không giữ key nào: gửi key đang nằm trong hồ sơ như bản web
  const key = keysInKeychain() ? '' : getWebKey(aiCfg().profiles, pid);
  const id = ++chatSeq; let all = '';
  const onAbort = () => ai.abortChat?.(id);
  signal?.addEventListener('abort', onAbort, { once: true });
  let r: AiChatResult;
  try {
    r = await ai.chat(id, req, piece => { if (signal?.aborted) return; all += piece; if (onToken) onToken(piece, all); }, key || undefined, onRetry && ((attempt, max) => { if (!signal?.aborted) onRetry(attempt, max); }));
  } catch {
    if (signal?.aborted) throw abortError();
    throw fail('ipc');
  } finally { signal?.removeEventListener('abort', onAbort); }
  if (signal?.aborted) throw abortError();
  if ('kind' in r) throw fail(r.kind, r.status, r.received);
  return r.text;
}
