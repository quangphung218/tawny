import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { currentNoteId, FAKE_MEDIA_ARGS, noteOf, recordFor, waitRecording } from '../recording/helpers';
import { launchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* Tiến trình chính hoặc trang đứng trong lúc ghi: tiếng của người khác phải còn đủ trong file và đúng giờ. Helper giả phát mỗi 100 ms một cặp nốt riêng (fake-helper.mjs, steps). */
test.skip(process.platform !== 'darwin', 'đo trên macOS');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-busy-')); let run: Launched | null = null;
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

/** Nốt nghe được ở mỗi 10 ms của kênh người khác; -1 là im lặng */
const notes = (page: Page, id: string) => page.evaluate(async id => {
  const blob = await new Promise<Blob>((ok, no) => { const r = indexedDB.open('tawny-audio'); r.onerror = () => no(r.error); r.onsuccess = () => { const g = r.result.transaction('clips').objectStore('clips').get(id); g.onsuccess = () => ok(g.result?.blob || g.result); g.onerror = () => no(g.error); }; });
  const b = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await blob.arrayBuffer()); const d = b.getChannelData(1); const out: number[] = []; const N = 1920;
  for (let at = 0; at + N <= d.length; at += 480) {
    let sum = 0; for (let i = 0; i < N; i += 4) sum += d[at + i]! ** 2; if (Math.sqrt(sum / (N / 4)) < 0.05) { out.push(-1); continue; }
    // Hai nốt: hàng đơn vị và hàng chục của số thứ tự. Thử cả tần số lúc app phát nhanh 5%
    const digit = (base: number) => { let best = 0, n = 0; for (let c = 0; c < 10; c++) for (const fast of [1, 1.025, 1.05]) { const w = 2 * Math.cos(2 * Math.PI * base * 1.17 ** c * fast / 12000); let s1 = 0, s2 = 0; for (let i = 0; i < N; i += 4) { const s = d[at + i]! + w * s1 - s2; s2 = s1; s1 = s; } const p = s1 * s1 + s2 * s2 - w * s1 * s2; if (p > best) { best = p; n = c; } } return n; };
    const k = digit(300) + 10 * digit(1800);
    out.push(k);
  }
  return out;
}, id);
/** gone: số nốt không nghe thấy lần nào (mỗi nốt 100 ms); late: kênh người khác ở cuối file trễ hơn ở đầu file bao nhiêu mili giây; silent: số mili giây im lặng.
    Chỉ tính nốt nghe được liền 30 ms: cửa sổ đo nằm giữa hai nốt thì đọc ra hàng chục của nốt này và hàng đơn vị của nốt kia. */
function measure(heard: number[]) {
  const seen: { k: number; at: number }[] = [];
  heard.forEach((k, i) => {
    if (k < 0 || heard[i + 1] !== k || heard[i + 2] !== k) return;
    if (!seen.length) { seen.push({ k, at: i * 10 }); return; }
    const now = seen.at(-1)!.k; const step = (k - now % 100 + 100) % 100; if (step) seen.push({ k: now + step, at: i * 10 });
  });
  const lag = (x: { k: number; at: number }) => x.at - x.k * 100;
  // Chỗ thiếu nốt và chỗ im lặng, tính bằng mili giây từ đầu file: trước 2000 là lúc mới ghi, sau đó là lúc app đứng
  const holes = seen.flatMap((x, i) => i && x.k - seen[i - 1]!.k > 1 ? [`${x.at}: ${x.k - seen[i - 1]!.k - 1} nốt`] : []);
  const quiet: string[] = []; heard.forEach((k, i) => { if (k < 0 && (i === 0 || heard[i - 1]! >= 0)) { let n = i; while (heard[n] === -1) n++; quiet.push(`${i * 10}: ${(n - i) * 10} ms`); } });
  // Nốt đầu có thể bị cắt ở đầu file
  return { gone: seen.at(-1)!.k - seen[0]!.k + 1 - seen.length, late: lag(seen.at(-1)!) - lag(seen[1]!), silent: heard.filter(k => k < 0).length * 10, holes, quiet, length: heard.length * 10 };
}

const MS = 5000;
for (const who of ['tiến trình chính', 'trang', 'cả hai'] as const) {
  test(`${who} đứng 5 giây lúc đang ghi: tiếng của người khác còn đủ và đúng giờ`, async () => {
    test.setTimeout(90_000);
    const skipped = path.join(tmp, 'skipped'); writeFileSync(skipped, '0');
    run = await launchApp({ defaultSource: true, args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: path.join(import.meta.dirname, 'fake-helper.mjs'), FAKE_HELPER_MODE: 'steps', FAKE_SKIPPED_FILE: skipped } }); const { app, page } = run;
    await app.evaluate(({ dialog, session }) => { session.defaultSession.setPermissionRequestHandler((_wc, p, cb) => cb(p === 'media')); session.defaultSession.setPermissionCheckHandler((_wc, p) => p === 'media'); dialog.showMessageBoxSync = () => 1; });
    await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.autoEnhance = false; s.settings.recording = { ...(s.settings.recording || {}), countdown: true, precheck: false }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
    await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
    await page.locator('[data-action="new-rec"]').first().click(); await waitRecording(page); const id = await currentNoteId(page); await recordFor(page, 2);
    const before = Number(readFileSync(skipped, 'utf8'));
    await Promise.all([who !== 'trang' && app.evaluate((_e, n) => { const t = Date.now(); while (Date.now() - t < n); }, MS), who !== 'tiến trình chính' && page.evaluate(n => { const t = Date.now(); while (Date.now() - t < n); }, MS)]);
    const timer = () => page.locator('[data-rec-timer]').first().textContent().then(t => Number(t!.split(':')[1])); await recordFor(page, await timer() + 4);
    await page.locator('[data-action="rec-stop"]').first().click(); await expect.poll(async () => (await noteOf(page, id)).audio?.size || 0, { timeout: 15_000 }).toBeGreaterThan(0);
    const heard = await notes(page, (await noteOf(page, id)).audio.id); const m = measure(heard); const atHelper = Math.round((Number(readFileSync(skipped, 'utf8')) - before) / 48);
    console.log(`${who}: ${JSON.stringify(m)}, mất ở helper ${atHelper} ms`);
    expect(m.gone, 'số nốt bị mất').toBe(0);
    // Trễ hơn 0,5 giây thì app đang phát nhanh để khớp lại; runner chậm có thể vừa trễ thêm một lần ngay trước khi dừng
    expect(Math.abs(m.late), 'mili giây lệch').toBeLessThan(1000);
  });
}
