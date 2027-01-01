import { createServer } from 'node:net';
import { HOST, PREFERRED_PORT } from '../../../electron/whisper-port';

/* globalSetup của playwright.electron.config.ts: giữ cổng ưu tiên của whisper-server suốt lượt chạy.
   App thử cổng 17821, đóng lại, rồi whisper-server mới mở cổng đó. Hai worker mở app cùng lúc thì cả hai thấy cổng trống, server thứ hai không
   mở được cổng và lời thoại nằm mãi trong hàng chờ. Cổng ưu tiên bận thì mỗi app lấy một cổng trống do hệ điều hành cấp.
   Người dùng không gặp: app chỉ chạy một instance. Cổng đã có tiến trình khác giữ (app Tawny đang mở, lượt test khác) thì không cần làm gì. */
export default async function holdPort(): Promise<() => Promise<void>> {
  const srv = createServer(s => s.destroy());
  const held = await new Promise<boolean>(res => { srv.once('error', () => res(false)); srv.listen(PREFERRED_PORT, HOST, () => res(true)); });
  return () => new Promise(res => { if (held) srv.close(() => res()); else res(); });
}
