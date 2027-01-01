import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome } from '../recording/helpers';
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

/** Micro giả do test bật tắt. __talk(true): mỗi câu 1,2 giây, nghỉ 1,4 giây, hẹn sẵn trên đồng hồ của AudioContext nên renderer bận vẫn đúng nhịp.
    __talk(false): im ngay. */
async function talkingMic(page: Page) {
  await page.evaluate(() => {
    const w = window as any; const mics: { ctx: AudioContext; gain: GainNode }[] = []; let on = true;
    const apply = ({ ctx, gain }: (typeof mics)[number]) => {
      const t = ctx.currentTime; gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(0, t);
      if (on) for (let i = 0; i < 100; i++) { gain.gain.setValueAtTime(0.3, t + 0.2 + i * 2.6); gain.gain.setValueAtTime(0, t + 1.4 + i * 2.6); }
    };
    w.__talk = (x: boolean) => { on = x; mics.forEach(apply); };
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
      osc.frequency.value = 220; osc.connect(gain); gain.connect(dest); osc.start(); const mic = { ctx, gain }; mics.push(mic); apply(mic);
      return dest.stream;
    };
  });
}
const talk = (page: Page, on: boolean) => page.evaluate(x => (window as any).__talk(x), on);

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
  const page = run!.page; await talkingMic(page);
  const t0 = Date.now(); const id = await recordFromHome(page);
  const list = page.locator('#transcript-list .t-line');
  await expect(list.filter({ hasText: 'ggml-small.bin' }).nth(2)).toBeVisible({ timeout: 60_000 });
  expect(lines(MODELS).map(f => path.basename(f))).toEqual(['ggml-big.bin', 'ggml-small.bin']);

  // Sửa một dòng do model nhỏ chép, trong lúc đang ghi
  const EDITED = 'Câu này em đã sửa tay.';
  await list.filter({ hasText: 'ggml-small.bin' }).first().locator('.t-text').dblclick();
  await page.locator('[data-tedit]').fill(EDITED); await page.keyboard.press('Enter');

  /* Chép lại cả file chia file thành đoạn 22–30 giây, cắt ở chỗ im (whisper-chunks.ts). Đoạn có dòng đã sửa giữ lời thoại trực tiếp, đoạn khác thì
     không. Chỗ cắt tuỳ lúc nào có tiếng, tức tuỳ máy nhanh hay chậm, nên test tạo một khoảng im chắc chắn chứa một chỗ cắt: chỗ cắt thứ k nằm trong
     giây 22k tới 30k của file. Ngừng nói trước giây 22k, nói lại sau giây 30k.
     File không dài hơn thời gian thật từ lúc bấm ghi, và không ngắn hơn đồng hồ ghi. */
  await talk(page, false);
  const k = Math.floor((Date.now() - t0) / 1000 / 22) + 1; const border = 22 * k;
  await recordFor(page, 30 * k + 1); await talk(page, true);
  const saved = async () => (await noteOf(page, id)).transcript as any[][]; const late = async () => (await saved()).filter(l => l[2] >= border).map(l => l[1] as string);
  await expect.poll(async () => (await late()).length, { timeout: 30_000 }).toBeGreaterThan(1);
  expect((await late()).filter(t => !t.includes('ggml-small.bin'))).toEqual([]);
  await page.locator('[data-action="rec-stop"]').first().click();

  await expect.poll(async () => { const n = await noteOf(page, id); return !!n.enhanced && !n.whisperQueue && !n.whisper?.live; }, { timeout: 90_000 }).toBe(true);
  // Đoạn có dòng đã sửa: dòng đó và lời thoại trực tiếp bên cạnh còn nguyên. Đoạn sau khoảng im: mọi dòng từ model đang chọn
  const all = await saved(); expect(all.filter(l => l[1] === EDITED)).toHaveLength(1);
  expect(all.some(l => l[2] < border && l[1].includes('ggml-small.bin'))).toBe(true);
  expect((await late()).length).toBeGreaterThan(0); expect((await late()).filter(t => !t.includes('ggml-big.bin'))).toEqual([]);

  const pids = lines(PIDS).map(Number); expect(pids).toHaveLength(2); expect(pids.every(alive)).toBe(true);
  await closeApp(run!.app); run = null;
  await expect.poll(() => pids.some(alive), { timeout: 10_000 }).toBe(false);
});
