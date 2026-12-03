import { aiCfg } from '../config/ai';
import { LLM_PROVIDERS, STT_PROVIDERS } from '../config/defaults';
import { bridge, type AiChatRequest, type AiChatResult, type AiConnectResult } from '../platform/bridge';
import { getWebKey, keysInKeychain } from '../platform/secrets';

/* =====================================================================
   Nhà cung cấp đám mây: tiến trình chính gọi API liệt kê model (cu-not:ai-connect, electron/cloud-models.ts)
   và API tóm tắt/hỏi đáp (cu-not:ai-chat, electron/cloud-chat.ts). Renderer chỉ gửi key mới một lần lúc bấm Kết nối,
   không nhận lại key; lỗi là loại lỗi, đổi thành câu tiếng Việt ở đây.
   ===================================================================== */
export type CloudConnect =
  | { ok: true; models: string[]; stored: boolean }
  | { ok: false; kind: string; error: string };

const nameOf = (pid: string) => ([...STT_PROVIDERS, ...LLM_PROVIDERS].find(p => p.id === pid) || { name: pid }).name;
// Model nhẹ hơn của từng nhà, gợi ý khi máy chủ quá tải
const LIGHT_MODEL: Record<string, string> = { gemini: 'bản Flash', openai: 'bản mini', anthropic: 'bản Haiku' };

export function cloudError(pid: string, kind: string, status?: number, model = '', received = 0): string {
  const name = nameOf(pid);
  switch (kind) {
    case 'auth': return 'Key không hợp lệ hoặc đã bị thu hồi.';
    case 'quota': return 'Hết hạn mức hoặc gọi quá nhanh. Thử lại sau.';
    case 'net': return `Không tới được ${name}. Kiểm tra mạng rồi thử lại.`;
    case 'server': return `Máy chủ ${name} đang lỗi${status ? ` (mã ${status})` : ''}.`;
    // Tiến trình chính đã tự thử lại vài lần (electron/cloud-chat.ts) mà máy chủ vẫn quá tải
    case 'busy': return `Máy chủ ${name} đang quá tải${status ? ` (mã ${status})` : ''}, đã tự thử lại nhưng chưa được. Đợi vài phút rồi thử lại, hoặc đổi sang model khác${LIGHT_MODEL[pid] ? ` (ví dụ ${LIGHT_MODEL[pid]})` : ''}.`;
    case 'nokey': return `Cần API key của ${name}.`;
    case 'ipc': return `Chưa kết nối được ${name}. Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.`;
    case 'web': return `Kết nối ${name} cần bản desktop Cú Nốt.`;
    // Máy chủ im lặng quá ngưỡng (electron/cloud-chat.ts): đường mạng vẫn thông nên không bảo kiểm tra mạng (#84)
    case 'timeout': return `Máy chủ ${name} không trả lời${received ? ` sau khi gửi ${received} ký tự` : ''}, câu trả lời chưa xong nên chưa lưu. Thử lại, hoặc chọn model khác trong Model AI.`;
    case 'incomplete': return `${name} dừng giữa chừng, câu trả lời chưa xong nên chưa lưu. Thử lại.`;
    case 'length': return `Câu trả lời dài quá giới hạn của model nên bị cắt, chưa lưu. Chọn model khác trong Model AI rồi thử lại.`;
    case 'filtered': return `${name} dừng câu trả lời vì bộ lọc nội dung, chưa lưu. Đổi câu hỏi, hoặc chọn model khác trong Model AI.`;
    case 'ctx': return `Nội dung gửi ${name} dài quá giới hạn của model. Rút gọn Ghi chú tay của cuộc họp rồi thử lại.`;
    case 'model': return `${name} không có model${model ? ` ${model}` : ' đã chọn'}. Bấm Kết nối lại rồi chọn model khác trong Model AI.`;
    default: return `Bản này chưa kết nối được ${name}.`;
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
