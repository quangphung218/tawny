import type { Page } from '@playwright/test';

/** Số ở giữa của các lần đo trong test @perf: một lần chậm vì máy không làm test đỏ. Đo bên trong app, không đo bằng expect.poll hay toBeVisible:
    chúng chỉ kiểm ở 0, 100, 350, 850, 1850 ms, nên số đo nhảy tới mốc kế tiếp. */
export const median = (ms: number[]) => [...ms].sort((a, b) => a - b)[ms.length >> 1]!;

/* Đếm việc app làm, thay cho đo mili giây: số lời gọi hàm của app (V8 precise coverage). Con số chỉ theo mã và dữ liệu, máy
   nhanh hay chậm cũng như nhau, nên test ở PR dùng nó; test đo mili giây gắn @perf (perf.yml). Việc nằm trong hàm của trình duyệt
   (JSON.stringify cả kho, dựng DOM) không có ở đây: đếm riêng ở test. Không đếm theo khối lệnh
   (detailed): hàm đã biên dịch trước khi bật đếm thì không có bộ đếm đó, nên số đổi theo thứ tự thao tác. Khi đang đếm, V8 không tối ưu mã: đừng đo mili giây cùng lúc.
   Ngưỡng trên phải đi kèm ngưỡng dưới (> 0): bản build đổi chỗ đặt mã thì bộ đếm trả 0. */
export async function countWork(page: Page): Promise<{ /** Số lời gọi hàm từ lúc gắn hay từ lần gọi trước */ take(): Promise<number>; stop(): Promise<void> }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  return {
    async take() {
      const { result } = await cdp.send('Profiler.takePreciseCoverage');
      // Chỉ mã của bản build: page.evaluate của test không có URL
      return result.filter(s => s.url.includes('/assets/')).reduce((n, s) => n + s.functions.reduce((a, f) => a + f.ranges[0]!.count, 0), 0);
    },
    async stop() { await cdp.detach(); },
  };
}
