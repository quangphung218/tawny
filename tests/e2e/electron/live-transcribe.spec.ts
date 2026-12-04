import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome, watchProcBar } from '../recording/helpers';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #61 Lời thoại trực tiếp trên desktop: whisper-server giả (fake-whisper-server.mjs) nhận từng đoạn trong lúc ghi.
   Micro là sóng 220 Hz có 1,2 giây rồi im 1,4 giây, lặp lại (burstMic): mỗi lần "nói" thành một đoạn.
   Server giả không nghe tiếng, chỉ trả hai câu cố định cho mỗi request. */

test.describe.configure({ mode: 'serial' });

let run: Launched;
let app: ElectronApplication;
let page: Page;
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-live-'));
const CALLS = path.join(tmp, 'calls');
const PIDS = path.join(tmp, 'pids');
const calls = () => { try { return readFileSync(CALLS, 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };

/** Thay micro bằng tiếng sóng 220 Hz bật 1,2 giây, tắt 1,4 giây, lặp lại (chạy trong trang). Micro giả của Chromium phát tiếng bíp
    dày hơn 800 ms im nên đoạn chỉ đóng ở 25 giây; file WAV qua --use-file-for-fake-audio-capture thì Electron đọc ra im lặng. */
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
  const model = path.join(tmp, 'ggml-test.bin'); writeFileSync(model, 'fake model');
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_CALLS: CALLS, FAKE_WHISPER_PIDS: PIDS } });
  ({ app, page } = run);
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  // Lọc ồn của WebRTC coi sóng sin đều là tiếng ồn và xoá đi: tắt lọc ồn, khử vọng, tự chỉnh âm lượng cho micro giả
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.recording = { ...(s.settings.recording || {}), noise: false, echo: false, agc: false }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
});

test.afterAll(async () => {
  await run?.close().catch(() => {});
  for (const pid of (() => { try { return readFileSync(PIDS, 'utf8').split('\n').filter(Boolean).map(Number); } catch { return []; } })()) { try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ } }
  rmSync(tmp, { recursive: true, force: true });
});

test('LIVE-01 dòng lời thoại hiện trong lúc ghi; dừng thì chỉ chép đoạn cuối, không chạy lại cả file', async () => {
  test.setTimeout(120_000);
  await burstMic(page);
  // Ghi lại mọi chữ xem trước (dòng xám #t-interim) trong lúc ghi
  await page.evaluate(() => {
    const w = window as any; w.__interim = [];
    new MutationObserver(() => { const el = document.querySelector('#t-interim'); const v = el ? el.textContent || '' : ''; if (v && w.__interim[w.__interim.length - 1] !== v) w.__interim.push(v); })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const id = await recordFromHome(page);
  // Khung lời thoại nói lời thoại hiện ngay khi có người nói (không còn "tạo sau khi dừng ghi")
  await expect(page.locator('#side-pane .listen-state')).toContainText('appears here as soon as someone speaks');
  await recordFor(page, 4);
  // Dòng đầu có trước khi dừng: trong khung lời thoại và trong ghi chú đã lưu
  await expect(page.locator('#transcript-list .t-line:not(.t-live)').first()).toContainText('Xin chào mọi người', { timeout: 15_000 });
  const during = await noteOf(page, id);
  expect(during.transcript.length).toBeGreaterThan(0);
  expect(during.tsource).toBe('whisper-pending');
  expect(calls()).toBeGreaterThan(0);
  // Dòng xám xem trước hiện trong lúc nói, rồi được thay bằng dòng chính thức
  expect(await page.evaluate(() => (window as any).__interim)).toContain('Xin chào mọi người, mình bắt đầu nhé. Hôm nay mình chốt phương án hai.');
  // Mốc nằm trong thời gian đã ghi
  const sec = await page.evaluate(() => { const t = document.querySelector('[data-rec-timer]')!.textContent!.split(':').map(Number); return t[0] * 60 + t[1]; });
  for (const l of during.transcript) expect(l[2]).toBeLessThanOrEqual(sec + 1);

  await watchProcBar(page);
  await page.locator('[data-action="rec-stop"]').first().click();
  // Bản ghi dở (pending-*) xoá ngay khi file đã lưu, không chờ đoạn cuối
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tawny-pending-rec')), { timeout: 5_000 }).toBeNull();
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 30_000 }).toBe('whisper-local');
  const n = await noteOf(page, id);
  // Có n.whisper.live: không có lần chạy cả file nào (whisperTranscribe ghi n.whisper không có live)
  expect(n.whisper.live).toBe(true);
  expect(n.transcript.length).toBeGreaterThan(0);
  expect((await page.evaluate(() => (window as any).__stages))[0]).toBe('Creating transcript');
});
