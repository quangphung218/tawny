// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { truncateLogs, WIPE_STORAGES, wipeUserData } from '../../electron/wipe';

/* #93: Xoá toàn bộ ở tiến trình chính. Bằng chứng chữ không còn trong LevelDB nằm ở tests/e2e/electron/wipe.spec.ts (Electron thật). */
let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'tawny-wipe-test-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('wipeUserData (electron/wipe.ts)', () => {
  it('dừng việc đang chạy, xoá localStorage, IndexedDB, bộ nhớ đệm, rồi cắt log về 0 byte (không xoá file log)', async () => {
    mkdirSync(path.join(dir, 'logs'));
    writeFileSync(path.join(dir, 'logs', 'whisper-server.log'), 'segment: Luong cua Lan la 4242 trieu\n');
    writeFileSync(path.join(dir, 'logs', 'diarize.log'), 'xong 60 s audio\n');
    const order: string[] = [];
    const clearStorageData = vi.fn(async (_o: { storages: string[] }) => { order.push('storage'); });
    await wipeUserData({ stopJobs: () => order.push('stop'), clearStorageData, clearCache: async () => { order.push('cache'); }, userData: dir });
    expect(order).toEqual(['stop', 'storage', 'cache']);
    const storages = clearStorageData.mock.calls[0][0].storages;
    expect(storages).toEqual(expect.arrayContaining(['localstorage', 'indexdb', 'cachestorage', 'serviceworkers']));
    expect(storages).toEqual([...WIPE_STORAGES]);
    expect(statSync(path.join(dir, 'logs', 'whisper-server.log')).size).toBe(0);
    expect(readFileSync(path.join(dir, 'logs', 'diarize.log'), 'utf8')).toBe('');
  });
  it('không có thư mục logs: không lỗi', () => {
    expect(() => truncateLogs(path.join(dir, 'khong-co'))).not.toThrow();
  });
});
