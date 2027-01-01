import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome } from '../recording/helpers';
import { launchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* #404: Chromium mất âm thanh trong lúc ghi. Test tạm dừng tiến trình âm thanh của chính app này 3 giây (SIGSTOP), như khi máy quá bận: các mẫu của
   khoảng đó mất hẳn. Micro giả im, rồi kêu ở một giây biết trước sau chỗ mất; dòng lời thoại phải mang đúng giây đó, lúc ghi và sau khi chép lại.
   Từ lúc trang bật tiếng tới lúc tiếng vào bản ghi có độ trễ của đồ thị âm thanh: thường 0,1 giây, runner macOS chậm từng mất 0,67 giây. Thiếu phần bù thì lệch 3 giây,
   nên ngưỡng 1 giây tách được hai trường hợp. Phần lệch nhỏ do unit test kiểm (lost-sound.test.ts, webm-gaps.test.ts). */
const LOST_S = 3; const NEAR_S = 1;
test.skip(process.platform !== 'darwin', 'SIGSTOP tiến trình âm thanh: kiểm trên macOS');
let run: Launched | null = null; const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-lost-')); const PIDS = path.join(tmp, 'pids');
test.afterAll(async () => {
  await run?.close().catch(() => {});
  for (const pid of (() => { try { return readFileSync(PIDS, 'utf8').split('\n').filter(Boolean).map(Number); } catch { return []; } })()) { try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ } }
  removeTempDir(tmp);
});

test('mất 3 giây âm thanh: câu nói sau đó vẫn đúng giờ, cả khi chép lại', async () => {
  test.setTimeout(120_000);
  const bin = path.join(tmp, 'whisper-server'); writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  const model = path.join(tmp, 'ggml-test.bin'); writeFileSync(model, 'fake model');
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_PIDS: PIDS } }); const { app, page } = run;
  await app.evaluate(({ session }) => { session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media')); session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media'); });
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.recording = { ...(s.settings.recording || {}), noise: false, echo: false, agc: false }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
  // Nhớ lúc MediaRecorder bắt đầu và lúc micro giả kêu, theo đồng hồ của trang
  await page.evaluate(() => {
    const w = window as any; const start = MediaRecorder.prototype.start; MediaRecorder.prototype.start = function (...a: any[]) { this.addEventListener('start', () => { w.__from ??= performance.now(); }); return start.apply(this, a as any); };
    navigator.mediaDevices.getUserMedia = async () => { const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain); const dest = ctx.createMediaStreamDestination(); gain.connect(dest); osc.start(); w.__beep = (ms: number) => { gain.gain.value = 0.3; w.__beepAt = (performance.now() - w.__from) / 1000; setTimeout(() => { gain.gain.value = 0; }, ms); }; return dest.stream; };
  });
  const id = await recordFromHome(page); await recordFor(page, 2);
  const pid = await app.evaluate(({ app: a }) => a.getAppMetrics().find(m => /audio/i.test(m.serviceName || m.name || ''))?.pid);
  expect(pid, 'app có tiến trình âm thanh riêng').toBeTruthy();
  process.kill(pid!, 'SIGSTOP'); try { await new Promise(r => setTimeout(r, LOST_S * 1000)); } finally { process.kill(pid!, 'SIGCONT'); }
  await page.waitForTimeout(1500); await page.evaluate(() => (window as any).__beep(1500)); const at: number = await page.evaluate(() => (window as any).__beepAt); await page.waitForTimeout(3000);
  await page.locator('[data-action="rec-stop"]').first().click(); await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 30_000 }).toBe('whisper-local');
  const first = async () => (await noteOf(page, id)).transcript[0]?.[2] as number;
  const live = await first(); console.log(`tiếng ở ${at.toFixed(2)} s, dòng trực tiếp ở ${live} s`); expect(Math.abs(live - at)).toBeLessThan(NEAR_S);
  // File ghi: số mẫu sau khi app chèn im lặng phải bằng thời lượng thật. Đọc bằng đúng WAV mà app gửi cho whisper-server khi chép lại
  const sent = await page.evaluate(async () => { const w = window as any; w.__wav = []; const f = FormData.prototype.append; FormData.prototype.append = function (k: string, v: any, ...r: any[]) { if (k === 'file' && v instanceof Blob) w.__wav.push(v); return (f as any).call(this, k, v, ...r); }; return true; }); expect(sent).toBe(true);
  await page.evaluate(id => { const b = document.createElement('button'); b.dataset.action = 'whisper-run'; b.dataset.note = id; document.querySelector('#view')!.append(b); b.click(); b.remove(); }, id);
  await page.locator('.modal [data-action="confirm-ok"]').click();
  await expect.poll(() => page.evaluate(() => (window as any).__wav.length), { timeout: 20_000 }).toBeGreaterThan(0);
  const heard = await page.evaluate(async () => { const v = new Int16Array(await (window as any).__wav[0].slice(44).arrayBuffer()); return v.findIndex(x => Math.abs(x) > 2000) / 16000; });
  console.log(`tiếng trong file đã giải mã ở ${heard.toFixed(2)} s`); expect(Math.abs(heard - at)).toBeLessThan(NEAR_S);
});
