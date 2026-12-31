import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, killApp, launchApp, relaunchApp, removeTempDir } from './launch';

/* #400: app bị tắt đột ngột (kill -9) thì whisper-server, server model nhanh (#330) và llama-server (#287) còn chạy. Lần mở sau dừng đúng
   ba tiến trình đó, không đụng server người dùng tự chạy bằng cùng binary. FAKE_SERVER_STAY: server giả ở lại như server thật. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-left-')); const at = (f: string) => path.join(tmp, f); const here = (f: string) => path.join(import.meta.dirname, f);
const PIDS = at('pids'); const LOG = at('llama.log'); const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const mine = () => [...new Set([...read(PIDS).map(Number), ...read(LOG).map(l => JSON.parse(l).pid as number)])].filter(p => p !== own?.pid && alive(p));
const userData = at('user'); const DIR = path.join(userData, 'models', 'whisper'); const FAKE = here('fake-whisper-server.mjs');
const env = { TAWNY_USER_DATA: userData, TAWNY_WHISPER_BIN: FAKE, TAWNY_WHISPER_CATALOG: at('catalog.json'), TAWNY_LLAMA_BIN: here('fake-llama-server.mjs'), TAWNY_LLAMA_MODEL: at('hy.gguf'), FAKE_WHISPER_PIDS: PIDS, FAKE_LLAMA_LOG: LOG, FAKE_SERVER_STAY: '1' };
let own: ChildProcess | null = null;

test.beforeAll(() => {
  mkdirSync(DIR, { recursive: true }); writeFileSync(at('hy.gguf'), 'fake');
  writeFileSync(path.join(DIR, 'ggml-big.bin'), 'x'.repeat(500)); writeFileSync(path.join(DIR, 'ggml-small.bin'), 'small');
  writeFileSync(path.join(userData, 'whisper-model.json'), JSON.stringify({ file: 'ggml-big.bin' }));
  const row = (id: string, more = {}) => ({ id, file: `ggml-${id}.bin`, sizeMB: 1, quality: 3, speed: 3, sha256: '0'.repeat(64), url: 'http://127.0.0.1:9/x', ...more });
  writeFileSync(at('catalog.json'), JSON.stringify([row('small', { recommended: true }), row('big')]));
});
test.afterAll(() => { for (const p of [...mine(), ...(own?.pid ? [own.pid] : [])]) try { process.kill(p, 'SIGKILL'); } catch { /* đã thoát */ } removeTempDir(tmp); });

const startAll = (page: Page) => page.evaluate(async () => {
  const w = (window as any).tawny; return [await w.whisperStart(), !!(await w.whisperLive()), await w.translate.start('live')];
});

test('kill -9 rồi mở lại: ba server cũ dừng, server của người dùng còn; mở lần nữa vẫn chỉ có server của lần này', async () => {
  test.setTimeout(180_000);
  own = spawn(FAKE, ['-m', path.join(DIR, 'ggml-big.bin'), '--host', '127.0.0.1', '--port', '0'], { env: { ...process.env, FAKE_WHISPER_PIDS: '' }, stdio: 'ignore' });
  let { app, page } = await launchApp({ env });
  for (let round = 0; round < 2; round++) {
    expect(await startAll(page)).toEqual([true, true, true]);
    await expect.poll(() => mine().length).toBe(3); const old = mine();
    await killApp(app); await new Promise(r => setTimeout(r, 1500)); expect(mine()).toEqual(old);
    ({ app, page } = await relaunchApp(userData, env));
    expect(mine()).toEqual([]);
  }
  expect(await startAll(page)).toEqual([true, true, true]); expect(mine()).toHaveLength(3);
  expect(alive(own.pid!)).toBe(true);
  await closeApp(app, { userData }); await expect.poll(mine).toEqual([]); expect(alive(own.pid!)).toBe(true);
});
