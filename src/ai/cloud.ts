import { LLM_PROVIDERS, STT_PROVIDERS } from '../config/defaults';
import { bridge, type AiConnectResult } from '../platform/bridge';

/* =====================================================================
   Kết nối nhà cung cấp đám mây: tiến trình chính gọi API liệt kê model (electron/main.ts, cu-not:ai-connect).
   Renderer chỉ gửi key mới một lần lúc bấm Kết nối, không nhận lại key; lỗi là loại lỗi, đổi thành câu tiếng Việt ở đây.
   ===================================================================== */
export type CloudConnect =
  | { ok: true; models: string[]; stored: boolean }
  | { ok: false; kind: string; error: string };

const nameOf = (pid: string) => ([...STT_PROVIDERS, ...LLM_PROVIDERS].find(p => p.id === pid) || { name: pid }).name;

export function cloudError(pid: string, kind: string, status?: number): string {
  const name = nameOf(pid);
  switch (kind) {
    case 'auth': return 'Key không hợp lệ hoặc đã bị thu hồi.';
    case 'quota': return 'Hết hạn mức hoặc gọi quá nhanh. Thử lại sau.';
    case 'net': return `Không tới được ${name}. Kiểm tra mạng rồi thử lại.`;
    case 'server': return `Máy chủ ${name} đang lỗi${status ? ` (mã ${status})` : ''}.`;
    case 'nokey': return `Cần API key của ${name}.`;
    case 'ipc': return `Chưa kết nối được ${name}. Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.`;
    default: return `Bản này chưa kết nối được ${name}.`;
  }
}

/** newKey: key vừa dán (main chỉ lưu khi kết nối thành công); bỏ trống thì main dùng key đã lưu.
    stored=false: kết nối được nhưng main không mã hoá để lưu được, người gọi tự giữ key. */
export async function connectCloud(pid: string, newKey?: string): Promise<CloudConnect> {
  const ai = bridge()?.ai;
  if (!ai) return { ok: false, kind: 'web', error: `Kết nối ${nameOf(pid)} cần bản desktop Cú Nốt.` };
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
