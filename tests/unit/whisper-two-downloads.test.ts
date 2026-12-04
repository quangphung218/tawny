// @vitest-environment node
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

/* #56: chưa có model, hai lượt tải xong gần như cùng lúc: chỉ lượt xong trước được tự dùng, whisper-server không bị đổi model lần hai. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-two-'));
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp },
  ipcMain: { handle: () => {}, on: () => {} },
  net: { fetch: (u: string, i: any) => fetch(u, i) },
}));
// Các file test chạy song song cùng thử cổng ưu tiên 17821: file này luôn lấy một cổng trống bất kỳ, không giành cổng với
// tests/unit/whisper-server.test.ts hay whisper-models.test.ts (cách chọn cổng có test riêng ở whisper-port).
vi.mock('../../electron/whisper-port', async orig => {
  const m: any = await orig();
  return { ...m, choosePort: () => m.portFree(0) };
});
const dl = await import('../../electron/whisper-download');
const whisper = await import('../../electron/whisper');
const A = Buffer.alloc(50_000, 1); const B = Buffer.alloc(60_000, 2);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
let server: Server;
beforeAll(async () => {
  // b trả sau a 300 ms: a chắc chắn xong trước
  server = createServer((req, res) => { const b = req.url === '/a.bin' ? A : B; setTimeout(() => { res.writeHead(200, { 'Content-Length': b.length }); res.end(b); }, req.url === '/a.bin' ? 0 : 300); });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([
    { id: 'a', file: 'ggml-a.bin', sizeMB: 1, quality: 3, speed: 3, sha256: sha(A), url: base + '/a.bin' },
    { id: 'b', file: 'ggml-b.bin', sizeMB: 1, quality: 3, speed: 3, sha256: sha(B), url: base + '/b.bin' },
  ]));
  vi.stubEnv('TAWNY_WHISPER_CATALOG', path.join(tmp, 'catalog.json'));
  const fake = path.join(ROOT, 'tests/e2e/electron/fake-whisper-server.mjs'); chmodSync(fake, 0o755);
  writeFileSync(path.join(tmp, 'whisper-server'), `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  vi.stubEnv('TAWNY_WHISPER_BIN', path.join(tmp, 'whisper-server'));
});
afterAll(async () => { await whisper.stopWhisper(); server.close(); vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });

it.runIf(process.platform !== 'win32')('hai lượt tải khi chưa có model: chỉ model xong trước được dùng, lượt sau không đổi model', async () => {
  expect(await whisper.prepareWhisper()).not.toBe('');
  expect(whisper.whisperModelPath()).toBe('');
  const pa = dl.startDownload('a', fetch); const pb = dl.startDownload('b', fetch);
  await Promise.all([pa, pb]);
  const used = whisper.whisperModelPath();
  expect(used).toBe(path.join(whisper.userModelDir(), 'ggml-a.bin'));
  expect(whisper.selectedUserModel()).toBe(used);
  expect(dl.listModels().models.filter(r => r.active)).toHaveLength(1);
  // useModel ghi lựa chọn một lần: file lựa chọn trùng model đang dùng (lượt sau không ghi đè)
  expect(JSON.parse(readFileSync(path.join(tmp, 'whisper-model.json'), 'utf8')).file).toBe(path.basename(used));
});
