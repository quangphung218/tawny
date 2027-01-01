import { createServer } from 'node:net';

/* Đọc PCM của tawny-helper từ một Unix socket và chia thành mẩu ~100 ms. Không dùng module electron: pcm-relay.ts chạy nó trong tiến trình riêng, unit test chạy thẳng. */

/** Mẩu PCM float32 mono. at: giờ hệ thống lúc đọc được mẩu này (mili giây) */
export interface PcmChunk { pcm: ArrayBuffer; at: number }
/** Helper luôn gửi 48000 mẫu mỗi giây (native/tawny-helper OUTPUT_RATE) */
const CHUNK_BYTES = 48000 / 10 * 4;

/** Nghe ở `file`, nhận đúng một kết nối (stdout của helper). Xong khi đã nghe được. onData: mẩu đầu tiên vừa được gửi; onEnd: helper đã đóng stdout. */
export function servePcm(file: string, post: (m: PcmChunk) => void, onData: () => void, onEnd: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const server = createServer(sock => {
      server.close();
      let pending: Buffer[] = []; let bytes = 0; let first = true;
      const send = () => {
        const all = Buffer.concat(pending, bytes); const whole = all.length - (all.length % 4);
        // Phần lẻ (< 1 mẫu) giữ lại cho lần sau, còn lại gửi xong là bỏ
        pending = whole < all.length ? [all.subarray(whole)] : []; bytes = all.length - whole;
        if (!whole) return;
        const pcm = new ArrayBuffer(whole); new Uint8Array(pcm).set(all.subarray(0, whole));
        post({ pcm, at: Date.now() });
        if (first) { first = false; onData(); }
      };
      sock.on('data', (b: Buffer) => { pending.push(b); bytes += b.length; if (bytes >= CHUNK_BYTES) send(); });
      sock.on('error', () => { /* helper bị buộc dừng: close chạy ngay sau */ });
      // Helper thoát trước khi có đủ một mẩu: coi như chưa có dữ liệu
      sock.on('close', () => { if (!first) send(); onEnd(); });
    });
    server.once('error', reject);
    server.listen(file, () => resolve());
  });
}
