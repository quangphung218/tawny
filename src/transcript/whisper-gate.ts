/* =====================================================================
   XẾP LƯỢT REQUEST WHISPER (#61): whisper-server xử lý một request một lúc. Renderer gửi lần lượt từng request,
   đoạn của lời thoại trực tiếp ('live') được gửi trước đoạn của lượt chép cả file ('file'). Lượt chép cả file chia thành
   đoạn ≤ 30 giây (whisper.ts), nên đoạn live chờ nhiều nhất một đoạn file, không phải cả file.
   Chữ xem trước của live chỉ chạy khi không ai giữ và không ai chờ (tryRun): không làm đoạn live chờ, không làm job file chậm.
   Thuần, không DOM, không gọi mạng.
   ===================================================================== */
export type GatePrio = 'live' | 'file';

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

export class WhisperGate {
  private held = false;
  private waiting: { prio: GatePrio; grant: () => void }[] = [];

  /** Có request đang gửi hoặc đang chờ */
  get busy() { return this.held || this.waiting.length > 0; }

  /** Chờ tới lượt; trả hàm nhả lượt (gọi nhiều lần cũng chỉ nhả một lần). signal huỷ lúc đang chờ thì rời hàng và ném AbortError. */
  acquire(prio: GatePrio, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (!this.held) { this.held = true; return Promise.resolve(this.releaser(prio)); }
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const i = this.waiting.indexOf(w);
        if (i >= 0) { this.waiting.splice(i, 1); reject(abortError()); }
      };
      const w = { prio, grant: () => { signal?.removeEventListener('abort', onAbort); resolve(this.releaser(prio)); } };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiting.push(w);
    });
  }
  /** Lấy lượt ngay nếu không ai giữ và không ai chờ; không thì null */
  tryAcquire(): (() => void) | null {
    if (this.busy) return null;
    this.held = true;
    return this.releaser();
  }
  /** Chạy fn trong một lượt; nhả lượt khi fn xong hay lỗi */
  async run<T>(prio: GatePrio, signal: AbortSignal | undefined, fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire(prio, signal);
    try { return await fn(); } finally { release(); }
  }
  /** Như run nhưng chỉ khi lấy được lượt ngay (tryAcquire); không thì trả null, không gọi fn */
  async tryRun<T>(fn: () => Promise<T>): Promise<T | null> {
    const release = this.tryAcquire();
    if (!release) return null;
    try { return await fn(); } finally { release(); }
  }

  private releaser(prio: GatePrio = 'file') {
    let done = false;
    return () => {
      if (done) return; done = true;
      // Đoạn live vừa xong: LiveSession gửi đoạn kế (nếu còn trong hàng) ngay sau khi nhận kết quả, chỉ qua vài microtask.
      // Chưa trao lượt cho đoạn file đang chờ tới hết lượt macrotask này, để đoạn live kế kịp xếp hàng và đi trước;
      // không thì đoạn live và đoạn file xen nhau một-một, hàng đợi live dồn dần khi đang chép cả file.
      if (prio === 'live' && this.waiting.length && !this.waiting.some(w => w.prio === 'live')) setTimeout(() => this.next(), 0);
      else this.next();
    };
  }
  /** Trao lượt: 'live' chờ lâu nhất trước, không có thì người chờ lâu nhất */
  private next() {
    const live = this.waiting.findIndex(w => w.prio === 'live');
    const i = live >= 0 ? live : this.waiting.length ? 0 : -1;
    if (i < 0) { this.held = false; return; }
    const [w] = this.waiting.splice(i, 1);
    w.grant();
  }
}

/** Lượt dùng chung cho mọi request /inference của renderer (whisper.ts) */
export const whisperGate = new WhisperGate();
/** Lượt riêng của whisper-server chạy model nhanh (#330): server đó chỉ nhận lời thoại trực tiếp, không chờ lượt chép cả file */
export const liveModelGate = new WhisperGate();
