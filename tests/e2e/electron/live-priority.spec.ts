import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFromHome } from '../recording/helpers';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #61 Lời thoại trực tiếp được ưu tiên khi đang chép cả file ghi chú khác.
   whisper-server giả xử lý một request một lúc như whisper.cpp thật (FAKE_WHISPER_SERIAL=1), mỗi giây âm thanh tốn MS_PER_S mili giây.
   Đang ghi (micro bật 1,2 giây, tắt 1,4 giây: mỗi ~2,6 giây một đoạn live) thì kéo thả 2 file FILE_S giây (thả nhiều file: chép nền
   lần lượt, recording/drop.ts). Gửi cả file một lần thì server bận FILE_S × MS_PER_S = 36 giây liền, đoạn live chờ chừng đó.
   Chia đoạn ≤ 30 giây thì một đoạn file tốn nhiều nhất 6 giây: giữa hai dòng live không quá một đoạn file + một đoạn live. */

test.describe.configure({ mode: 'serial' });

const FILE_S = 180; const MS_PER_S = 200;
let run: Launched;
let app: ElectronApplication;
let page: Page;
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-live-prio-'));
const CALLS = path.join(tmp, 'calls'); const TIMES = path.join(tmp, 'times'); const PIDS = path.join(tmp, 'pids');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };

/** Kéo thả các file WAV 16 kHz mono `seconds` giây (sóng 300 Hz 6 giây rồi im 1 giây, lặp lại) vào cửa sổ; tạo WAV ngay trong trang */
async function dropWavs(page: Page, names: string[], seconds: number) {
  await page.evaluate(({ names, seconds }) => {
    const n = seconds * 16000; const b = new ArrayBuffer(44 + n * 2); const v = new DataView(b);
    const w = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, (i / 16000) % 7 < 6 ? Math.round(0.2 * 32767 * Math.sin((2 * Math.PI * 300 * i) / 16000)) : 0, true);
    const dt = new DataTransfer();
    for (const name of names) dt.items.add(new File([b], name, { type: 'audio/wav' }));
    const fire = (type: string) => document.body.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    fire('dragenter'); fire('dragover'); fire('drop');
  }, { names, seconds });
}

/** Micro: sóng 220 Hz bật 1,2 giây, tắt 1,4 giây (như live-transcribe.spec.ts): mỗi lần "nói" thành một đoạn live */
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

const importedNote = (page: Page, name: string) => page.evaluate(([k, f]) => {
  const s = JSON.parse(localStorage.getItem(k) as string);
  return s.notes.find((n: any) => n.audio && n.audio.name === f) || null;
}, [STORE_KEY, name]);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  const model = path.join(tmp, 'ggml-test.bin'); writeFileSync(model, 'fake model');
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_CALLS: CALLS, FAKE_WHISPER_TIMES: TIMES, FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_SERIAL: '1', FAKE_WHISPER_MS_PER_S: String(MS_PER_S) } });
  ({ app, page } = run);
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  // Ngôn ngữ cố định (không có request dò); tắt lọc ồn để sóng sin của micro giả không bị xoá
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.language = 'vi'; s.settings.recording = { ...(s.settings.recording || {}), noise: false, echo: false, agc: false }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
});

test.afterAll(async () => {
  await run?.close().catch(() => {});
  for (const pid of lines(PIDS) as number[]) { try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ } }
  rmSync(tmp, { recursive: true, force: true });
});

test('LIVE-02 thả 2 file khi đang ghi: dòng live vẫn đều đặn trong lúc chép cả file; file chép xong đủ dòng', async () => {
  test.setTimeout(300_000);
  const FILES = ['hop-1.wav', 'hop-2.wav'];
  await burstMic(page);
  const id = await recordFromHome(page);
  const t0 = Date.now();
  await expect(page.locator('#transcript-list .t-line:not(.t-live)').first()).toContainText('Xin chào mọi người', { timeout: 30_000 });
  console.log(`LIVE-02: dòng live đầu (chưa có job file) sau ${Date.now() - t0} ms`);

  // Ở màn ghi chú đang ghi, thả file bị chặn (không gắn file vào ghi chú đang ghi); màn Bản ghi âm thì tạo ghi chú mới
  await page.evaluate(() => { location.hash = '#/recordings'; });
  await expect(page.locator('[data-action="import-audio"]').first()).toBeVisible();
  await dropWavs(page, FILES, FILE_S);
  // Ghi tiếp trong lúc job file chạy: đủ để server làm nhiều đoạn file
  const isFile = (x: any) => x.seconds > 8;
  await expect.poll(() => lines(TIMES).filter(isFile).length, { timeout: 90_000 }).toBeGreaterThanOrEqual(5);
  const stopAt = Date.now();
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 60_000 }).toBe('whisper-local');
  expect((await noteOf(page, id)).whisper.live).toBe(true);

  // Đoạn live đóng trong lúc job file chạy (tới lúc dừng ghi): khoảng cách giữa hai lần xong liên tiếp
  // không quá một đoạn file (≤ 6 giây) + một đoạn live; gửi cả file thì một khoảng dài ~36 giây
  const times = lines(TIMES);
  const jobStart = Math.min(...times.filter(isFile).map(x => x.started));
  const live = times.filter(x => !isFile(x) && x.started >= jobStart && x.done <= stopAt).map(x => x.done).sort((a, b) => a - b);
  const gaps = [live[0] - jobStart, ...live.slice(1).map((d, i) => d - live[i])];
  console.log('LIVE-02 khoảng giữa các dòng live trong lúc chép cả file (ms):', JSON.stringify(gaps));
  expect(live.length).toBeGreaterThanOrEqual(3);
  // Không lần chờ nào quá một đoạn file (≤ 6 giây) + vài đoạn live
  expect(Math.max(...gaps)).toBeLessThan(9_000);
  // Live theo kịp micro (mỗi ~2,6 giây một đoạn): số đoạn xong trong khoảng đó ít nhất 70 % số đoạn micro tạo ra.
  // Xen một-một (mỗi đoạn file một đoạn live) thì chỉ ~một đoạn mỗi 6 giây, hàng đợi live dồn dần
  const window = live[live.length - 1] - jobStart;
  expect(live.length).toBeGreaterThanOrEqual(Math.floor((0.7 * window) / 2600));

  // Lượt chép cả file vẫn xong đúng: mỗi đoạn file trả 2 câu; mốc tăng dần trong khoảng của file
  for (const f of FILES) await expect.poll(async () => (await importedNote(page, f))?.tsource, { timeout: 150_000 }).toBe('whisper-local');
  const file = lines(TIMES).filter(isFile);
  expect(Math.round(file.reduce((s, x) => s + x.seconds, 0))).toBe(FILE_S * FILES.length);
  let total = 0;
  for (const f of FILES) {
    const n = await importedNote(page, f);
    const starts = n.transcript.map((l: any[]) => l[2]);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts); expect(starts[starts.length - 1]).toBeLessThan(FILE_S);
    total += n.transcript.length;
  }
  expect(total).toBe(file.length * 2);
});
