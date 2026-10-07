/* =====================================================================
   window.cuNot: cầu nối preload của bản desktop (electron/preload.ts). Bản web không có.
   ===================================================================== */

/** Request gửi sang tiến trình chính: body đã đọc thành byte (chuỗi JSON hoặc form có file WAV). */
export interface BridgeHttpRequest { url: string; method: string; headers: [string, string][]; body?: Uint8Array }
export interface BridgeHttpHead { status: number; statusText: string; headers: [string, string][] }
/** Phần thân trả về từng mẩu, để chat hiện dần từng chữ (HD-05). */
export type BridgeHttpBody = { chunk: Uint8Array } | { done: true } | { error: string };

export interface CuNotBridge {
  platform: string;
  askMicrophone(): Promise<boolean>;
  http?: {
    /** Gọi bằng net.fetch ở tiến trình chính. `id` do renderer đặt, dùng để huỷ và nhận thân trả về. */
    fetch: (id: number, req: BridgeHttpRequest, onBody: (ev: BridgeHttpBody) => void) => Promise<BridgeHttpHead>;
    abort(id: number): void;
  };
  secrets?: {
    /** safeStorage dùng được (Keychain trên macOS) */
    available(): boolean;
    get(id: string): string;
    /** Trả false khi không mã hoá được */
    set(id: string, value: string): boolean;
    delete(id: string): void;
  };
}

export function bridge(): CuNotBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as any).cuNot;
}
