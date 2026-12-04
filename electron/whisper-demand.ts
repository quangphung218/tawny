/* whisper-server chạy theo nhu cầu (#88): không chạy lúc mở app, chạy khi có request đầu tiên, tắt sau idleMs không có request.
   Model nạp mất dưới 0,7 giây (M1) nên chạy lại lúc cần gần như không tốn gì, còn giữ model cả ngày tốn 289–627 MB.
   Module thuần, không import 'electron' hay child_process: whisper.ts truyền hàm chạy/dừng thật, unit test truyền hàm giả. */

/** Tắt whisper-server sau 10 phút không có request */
export const IDLE_MS = 10 * 60_000;

export interface DemandOpts {
  /** Chạy server và chờ nó trả lời; true khi sẵn sàng, false khi không chạy được (thiếu file, thoát ngay, quá hạn) */
  start(): Promise<boolean>;
  /** Dừng server đang chạy, xong khi tiến trình đã thoát hẳn */
  stop(): Promise<void>;
  /** Server đang chạy (tiến trình chưa thoát), kể cả lúc đang nạp model */
  running(): boolean;
  idleMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

export interface Demand {
  /** Giữ server cho một request: chạy nếu chưa chạy (chờ sẵn sàng), không tắt khi còn request đang giữ.
      Trả ok (server sẵn sàng) và release: gọi khi request xong (gọi thừa không sao), đếm idleMs lại từ lúc đó. */
  use(): Promise<{ ok: boolean; release: () => void }>;
  /** Bỏ hẹn tắt (app đang thoát, stopWhisper tự dừng server) */
  cancel(): void;
  /** Có hẹn tắt đang chờ (cho test) */
  idlePending(): boolean;
}

export function onDemand(o: DemandOpts): Demand {
  const idleMs = o.idleMs ?? IDLE_MS;
  const setTimer = o.setTimer ?? ((fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; });
  const clearTimer = o.clearTimer ?? (t => clearTimeout(t as ReturnType<typeof setTimeout>));
  let starting: Promise<boolean> | null = null;
  let stopping: Promise<void> | null = null;
  let busy = 0;
  let timer: unknown = null;
  let cancelled = false;

  const clear = () => { if (timer !== null) { clearTimer(timer); timer = null; } };
  const arm = () => {
    clear();
    if (cancelled || busy > 0 || !o.running()) return;
    timer = setTimer(() => {
      // use() và cancel() xoá hẹn giờ ngay (đồng bộ), nên tới đây không còn request nào đang giữ
      timer = null;
      stopping = o.stop().catch(() => {}).finally(() => { stopping = null; });
    }, idleMs);
  };
  async function ensure(): Promise<boolean> {
    // Đang tắt vì rảnh: chờ tiến trình cũ thoát (giải phóng cổng) rồi mới chạy lại
    while (stopping) await stopping;
    if (starting) return starting;
    if (o.running()) return true;
    starting = o.start().catch(() => false).finally(() => { starting = null; });
    return starting;
  }

  return {
    async use() {
      busy++; clear();
      let released = false;
      const release = () => { if (released) return; released = true; busy--; arm(); };
      let ok = false;
      try { ok = await ensure(); } catch { ok = false; }
      return { ok, release };
    },
    cancel() { cancelled = true; clear(); },
    idlePending: () => timer !== null,
  };
}
