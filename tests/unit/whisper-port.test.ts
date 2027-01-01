// @vitest-environment node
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

  it('17821 trống lại: quay về 17821 dù lần trước dùng cổng khác', async () => {
    const isFree = freeExcept();
    expect(await choosePort({ last: 40001, isFree })).toBe(17821);
    expect(isFree.mock.calls.map(c => c[0])).toEqual([17821]);
  });

  it('17821 bận, cổng đã lưu còn trống: dùng lại cổng đã lưu', async () => {
    const log = vi.fn();
    const isFree = freeExcept(17821);
    expect(await choosePort({ last: 40001, isFree, log })).toBe(40001);
    expect(isFree.mock.calls.map(c => c[0])).toEqual([17821, 40001]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`preferred port ${PREFERRED_PORT} is busy`));
  });

  it('17821 và cổng đã lưu đều bận: lấy cổng trống bất kỳ và ghi log', async () => {
    const log = vi.fn();
    const isFree = freeExcept(17821, 40001);
    expect(await choosePort({ last: 40001, isFree, log })).toBe(54321);
    expect(isFree.mock.calls.map(c => c[0])).toEqual([17821, 40001, 0]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('40001 is busy'));
    expect(log).toHaveBeenLastCalledWith('using port 54321');
  });

  it('mọi cổng đều bận: trả 0 và log ghi rõ đã thử những cổng nào', async () => {
    const log = vi.fn();
    const isFree = vi.fn(async (_p: number) => 0);
    expect(await choosePort({ last: 40001, isFree, log })).toBe(0);
    expect(isFree.mock.calls.map(c => c[0])).toEqual([17821, 40001, 0]);
    expect(log).toHaveBeenLastCalledWith('all ports busy on 127.0.0.1 (tried 17821, 40001 and any free port), not starting whisper-server');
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
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`preferred port ${busy} is busy`));
    expect(log).toHaveBeenLastCalledWith(`using port ${port}`);
  });
});
