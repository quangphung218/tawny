import { createServer } from 'node:net';
import { HOST, PREFERRED_PORT } from '../../../electron/whisper-port';

/* globalSetup của playwright.electron.config.ts: giữ cổng ưu tiên của whisper-server suốt lượt chạy.
   App giữ cổng đã chọn nhưng thả nó trước khi chạy whisper-server (electron/whisper.ts releasePort); server mở lại cổng sau 0,1–0,4 giây trên
   runner CI. App do worker khác mở trong khoảng đó có thể lấy mất cổng 17821, và server không mở được cổng. Cổng ưu tiên bận thì mỗi app
   lấy một cổng trống do hệ điều hành cấp, nên hai app không dùng chung cổng.
   Người dùng không gặp: app chỉ chạy một instance. Cổng đã có tiến trình khác giữ (app Tawny đang mở, lượt test khác) thì không cần làm gì. */
export default async function holdPort(): Promise<() => Promise<void>> {
  const srv = createServer(s => s.destroy());
  const held = await new Promise<boolean>(res => { srv.once('error', () => res(false)); srv.listen(PREFERRED_PORT, HOST, () => res(true)); });
  return () => new Promise(res => { if (held) srv.close(() => res()); else res(); });
}
