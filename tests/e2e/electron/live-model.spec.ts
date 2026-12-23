import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFromHome } from '../recording/helpers';
import { closeApp, launchApp, STORE_KEY, type Launched, removeTempDir } from './launch';

/* #330: model đang chọn (ggml-big.bin) mất 5 giây mỗi request, model nhỏ đã tải (ggml-small.bin) trả lời ngay. Lời thoại trực tiếp
   chuyển sang server thứ hai chạy model nhỏ; dừng ghi thì file được chép lại bằng model đang chọn, trừ đoạn (tối đa 30 giây) có dòng người dùng đã sửa.
   Server giả kèm tên model vào câu trả về. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-live-model-'));
const userData = path.join(tmp, 'user'); const DIR = path.join(userData, 'models', 'whisper');
const PIDS = path.join(tmp, 'pids'); const MODELS = path.join(tmp, 'models.log');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
let run: Launched | null = null;

async function burstMic(page: Page) {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain);
      const dest = ctx.createMediaStreamDestination(); gain.connect(dest); osc.start();
      let on = false; const flip = () => { on = !on; gain.gain.setValueAtTime(on ? 0.3 : 0, ctx.currentTime); setTimeout(flip, on ? 1200 : 1400); };
      flip();
      return dest.stream;
    };
  });
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  mkdirSync(DIR, { recursive: true });
  writeFileSync(path.join(DIR, 'ggml-big.bin'), 'x'.repeat(500)); writeFileSync(path.join(DIR, 'ggml-small.bin'), 'small');
  writeFileSync(path.join(userData, 'whisper-model.json'), JSON.stringify({ file: 'ggml-big.bin' }));
  const row = (id: string, more = {}) => ({ id, file: `ggml-${id}.bin`, sizeMB: 1, quality: 3, speed: 3, sha256: '0'.repeat(64), url: 'http://127.0.0.1:9/x', ...more });
  writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([row('small', { recommended: true }), row('big')]));
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_USER_DATA: userData, TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_CATALOG: path.join(tmp, 'catalog.json'), FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_MODELS: MODELS, FAKE_WHISPER_SERIAL: '1', FAKE_WHISPER_MS_PER_S: '20', FAKE_WHISPER_SLOW: 'ggml-big.bin:5000' } });
  await run.app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  await run.page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.language = 'vi'; s.settings.autoEnhance = true; s.settings.recording = { ...(s.settings.recording || {}), noise: false, echo: false, agc: false }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await run.page.reload();
  await expect(run.page.locator('#view h1').first()).toBeVisible();
});
test.afterAll(async () => {
  await run?.close().catch(() => {});
  for (const pid of lines(PIDS).map(Number)) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
  removeTempDir(tmp);
});

test('LIVE-03 model đang chọn chậm: dòng trực tiếp từ model nhỏ, sau khi dừng đoạn khác có lời thoại từ model đang chọn, đoạn có dòng đã sửa còn nguyên; thoát app thì cả hai server dừng', async () => {
  test.setTimeout(240_000);
  const page = run!.page; await burstMic(page);
  const id = await recordFromHome(page);
  const list = page.locator('#transcript-list .t-line:not(.t-live)');
  await expect(list.filter({ hasText: 'ggml-small.bin' }).nth(3)).toBeVisible({ timeout: 60_000 });
  expect(lines(MODELS).map(f => path.basename(f))).toEqual(['ggml-big.bin', 'ggml-small.bin']);

  // Sửa một dòng do model nhỏ chép, trong lúc đang ghi
  const line = list.filter({ hasText: 'ggml-small.bin' }).first();
  await line.locator('.t-text').dblclick();
  await page.locator('[data-tedit]').fill('Câu này em đã sửa tay.'); await page.keyboard.press('Enter');
  // Ghi tiếp tới khi có dòng cách dòng đã sửa hơn 30 giây: hai dòng chắc chắn ở hai đoạn khác nhau
  const EDITED = 'Câu này em đã sửa tay.'; const saved = async () => (await noteOf(page, id)).transcript as any[][];
  const at = async () => (await saved()).find(l => l[1] === EDITED)?.[2] ?? Infinity;
  await expect.poll(async () => ((await saved()).at(-1)?.[2] ?? 0) - await at(), { timeout: 90_000 }).toBeGreaterThan(33);
  await page.locator('[data-action="rec-stop"]').first().click();

  await expect.poll(async () => { const n = await noteOf(page, id); return !!n.enhanced && !n.whisperQueue && !n.whisper?.live; }, { timeout: 90_000 }).toBe(true);
  const all = await saved(); const from = await at(); const far = all.filter(l => l[2] > from + 30).map(l => l[1]);
  expect(all.filter(l => l[1] === EDITED)).toHaveLength(1);
  expect(far.length).toBeGreaterThan(0); expect(far.filter(t => !t.includes('ggml-big.bin'))).toEqual([]);

  const pids = lines(PIDS).map(Number); expect(pids).toHaveLength(2); expect(pids.every(alive)).toBe(true);
  await closeApp(run!.app); run = null;
  await expect.poll(() => pids.some(alive), { timeout: 10_000 }).toBe(false);
});
