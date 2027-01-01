import type { ElectronApplication } from '@playwright/test';

/* Điều khiển tiến trình chính từ test: cửa sổ chính, và các hẹn giờ dài của app.
   Spec chờ hẹn giờ theo giờ thật (rảnh 3 giây thì tắt server, quá 10 giây thì buộc thoát) đỏ khi máy chậm, vì các bước khác của test cũng
   mất chừng ấy thời gian. Ở đây test đọc được hẹn giờ nào đang chờ, và tự cho nó chạy khi cần. */

/** Tải lại trang của cửa sổ chính, như menu Reload. Không dùng getAllWindows()[0]: dữ liệu mẫu có cuộc họp lúc 14:00,
    chạy test lúc đó thì cửa sổ nổi hiện ra và đứng trước cửa sổ chính. */
export async function reloadMain(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.webContents.reload(); });
}

/** Từ giờ ghi lại mọi setTimeout dài đúng `ms` mili giây mà file `from` của tiến trình chính đặt (tên file không đuôi, trong electron/).
    Chỉ số mili giây thì chưa đủ: thẻ hỏi ghi cũng tự ẩn sau 10 giây như hạn chót thoát app. Hẹn giờ vẫn chạy như thường. */
export async function watchTimers(app: ElectronApplication, from: string, ms: number) {
  await app.evaluate((_e, { from, want }) => {
    const g = globalThis as any; const set = g.setTimeout; const clear = g.clearTimeout; const waiting: Map<unknown, () => void> = g.__waiting = new Map(); g.__timersSet = 0;
    const next = (fn: (...a: unknown[]) => void, d?: number, ...a: unknown[]) => {
      if (d !== want || !new Error().stack!.includes(`/${from}.js`)) return set(fn, d, ...a);
      g.__timersSet++;
      const run = () => { waiting.delete(h); fn(...a); }; const h = set(run, d); waiting.set(h, run); return h;
    };
    // util.promisify(setTimeout) đọc bản promise từ một symbol của hàm
    for (const k of Object.getOwnPropertySymbols(set)) Object.defineProperty(next, k, Object.getOwnPropertyDescriptor(set, k)!);
    g.setTimeout = next; g.clearTimeout = (h: unknown) => { waiting.delete(h); clear(h); };
  }, { from, want: ms });
}
/** Số hẹn giờ đang chờ trong các hẹn giờ của watchTimers */
export const waitingTimers = (app: ElectronApplication): Promise<number> => app.evaluate(() => (globalThis as any).__waiting.size);
/** Số hẹn giờ đã được đặt từ lúc gọi watchTimers, kể cả cái đã bỏ. Kiểm "không còn hẹn giờ" thì kiểm thêm là nó từng được đặt */
export const timersSet = (app: ElectronApplication): Promise<number> => app.evaluate(() => (globalThis as any).__timersSet);
/** Cho các hẹn giờ đang chờ chạy ngay, như khi đã hết giờ */
export async function fireTimers(app: ElectronApplication) {
  await app.evaluate(() => { for (const [h, run] of [...(globalThis as any).__waiting]) { clearTimeout(h); run(); } });
}
