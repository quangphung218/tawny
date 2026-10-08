import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { choosePort, portFree, PREFERRED_PORT } from '../../electron/whisper-port';

/* Chọn cổng whisper-server: chỉ mở cổng trên 127.0.0.1, không gọi mạng ra ngoài. */

const freeExcept = (...busy: number[]) => vi.fn(async (p: number) => (busy.includes(p) ? 0 : p === 0 ? 54321 : p));

describe('choosePort (electron/whisper-port.ts)', () => {
  let held: Server | null = null;
  afterEach(async () => { await new Promise<void>(r => (held ? held.close(() => r()) : r())); held = null; });

  it('lần đầu: dùng cổng mặc định 17821', async () => {
    const log = vi.fn();
    expect(PREFERRED_PORT).toBe(17821);
    expect(await choosePort({ last: 0, isFree: freeExcept(), log })).toBe(17821);
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('bận'));
  });

  it('cổng đã lưu còn trống: dùng lại', async () => {
    const isFree = freeExcept();
    expect(await choosePort({ last: 40001, isFree })).toBe(40001);
    expect(isFree).toHaveBeenCalledTimes(1);
  });

  it('cổng đã lưu bận: về 17821 và ghi log', async () => {
    const log = vi.fn();
    expect(await choosePort({ last: 40001, isFree: freeExcept(40001), log })).toBe(17821);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('40001 đang bận'));
  });

  it('17821 bận (giả): lấy cổng trống bất kỳ và ghi log', async () => {
    const log = vi.fn();
    const isFree = freeExcept(17821);
    expect(await choosePort({ last: 0, isFree, log })).toBe(54321);
    expect(isFree).toHaveBeenLastCalledWith(0);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`cổng ưu tiên ${PREFERRED_PORT} đang bận`));
  });

  it('cổng đã lưu là 17821 và đang bận: không thử lại 17821', async () => {
    const isFree = freeExcept(17821);
    expect(await choosePort({ last: 17821, isFree })).toBe(54321);
    expect(isFree.mock.calls.map(c => c[0])).toEqual([17821, 0]);
  });

  it('cổng ưu tiên bị chiếm thật trên 127.0.0.1: chọn cổng khác và ghi log', async () => {
    // Chiếm một cổng do hệ điều hành cấp rồi dùng nó làm cổng ưu tiên, tránh đụng app đang chạy ở 17821
    held = createServer();
    await new Promise<void>(r => held!.listen(0, '127.0.0.1', () => r()));
    const busy = (held.address() as { port: number }).port;
    expect(await portFree(busy)).toBe(0);
    const log = vi.fn();
    const port = await choosePort({ last: 0, preferred: busy, log });
    expect(port).toBeGreaterThan(0);
    expect(port).not.toBe(busy);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`cổng ưu tiên ${busy} đang bận`));
    expect(log).toHaveBeenLastCalledWith(`chọn cổng ${port}`);
  });
});
