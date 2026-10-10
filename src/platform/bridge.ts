/* =====================================================================
   window.cuNot: cầu nối preload của bản desktop (electron/preload.ts). Bản web không có.
   ===================================================================== */

/** Request gửi sang tiến trình chính: body đã đọc thành byte (chuỗi JSON hoặc form có file WAV). */
export interface BridgeHttpRequest { url: string; method: string; headers: [string, string][]; body?: Uint8Array }
export interface BridgeHttpHead { status: number; statusText: string; headers: [string, string][] }
/** Phần thân trả về từng mẩu, để chat hiện dần từng chữ (HD-05). */
export type BridgeHttpBody = { chunk: Uint8Array } | { done: true } | { error: string };

/** Kết quả cu-not:ai-connect (electron/main.ts, lỗi lấy từ electron/cloud-models.ts). Không bao giờ chứa key.
    stored=false: kết nối được bằng key mới nhưng không mã hoá để lưu được. */
export type AiConnectResult =
  | { ok: true; models: string[]; hint: string; stored: boolean }
  | { ok: false; kind: 'nokey' | 'auth' | 'quota' | 'net' | 'server' | 'unsupported'; status?: number; hint: string };

/** Request tóm tắt/hỏi đáp gửi sang tiến trình chính (electron/cloud-chat.ts). Không có key: main dùng key đã lưu. */
export interface AiChatRequest { provider: string; model: string; messages: { role: string; content: string }[]; json?: boolean; temperature?: number }
/** Kết quả cu-not:ai-chat. Không bao giờ chứa key hay body thô của nhà cung cấp. */
export type AiChatResult =
  | { ok: true; text: string }
  | { ok: false; kind: 'nokey' | 'auth' | 'quota' | 'net' | 'server' | 'busy' | 'ctx' | 'model' | 'unsupported'; status?: number };

export interface CuNotBridge {
  platform: string;
  askMicrophone(): Promise<boolean>;
  http?: {
    /** Gọi bằng net.fetch ở tiến trình chính. `id` do renderer đặt, dùng để huỷ và nhận thân trả về. */
    fetch: (id: number, req: BridgeHttpRequest, onBody: (ev: BridgeHttpBody) => void) => Promise<BridgeHttpHead>;
    abort(id: number): void;
  };
  ai?: {
    /** Tiến trình chính gọi API liệt kê model bằng `key` (mới) hoặc key đã lưu. Key mới chỉ được lưu khi thành công. */
    connect(provider: string, key?: string): Promise<AiConnectResult>;
    /** Tiến trình chính gọi API tóm tắt/hỏi đáp; từng mẩu văn bản về qua onText. `key` chỉ gửi khi máy không mã hoá được (key nằm trong hồ sơ).
        Máy chủ quá tải thì tiến trình chính tự gọi lại, mỗi lần báo onRetry(lần thứ, tối đa) để hiện "Đang thử lại…". */
    chat?(id: number, req: AiChatRequest, onText: (piece: string) => void, key?: string, onRetry?: (attempt: number, max: number) => void): Promise<AiChatResult>;
    abortChat?(id: number): void;
  };
  secrets?: {
    /** safeStorage dùng được (Keychain trên macOS) */
    available(): boolean;
    /** Đã có key trong Keychain chưa; hint là '••••' + 4 ký tự cuối. Renderer không đọc được key. */
    has(id: string): { has: boolean; hint: string };
    /** Trả false khi không mã hoá được */
    set(id: string, value: string): boolean;
    delete(id: string): void;
  };
}

export function bridge(): CuNotBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as any).cuNot;
}
