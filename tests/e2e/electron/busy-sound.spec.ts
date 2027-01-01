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
    // Đọc sai một nốt rồi về đúng nốt kế tiếp của nốt trước đó: không mất gì, bỏ lần đọc sai. Mất thật thì không quay lại được
    const was = seen.at(-2); if (was && (k - seen.at(-1)!.k % 100 + 100) % 100 > 1 && (k - was.k % 100 + 100) % 100 <= 1) seen.pop();
    const now = seen.at(-1)!.k; const step = (k - now % 100 + 100) % 100; if (step) seen.push({ k: now + step, at: i * 10 });
  });
  const lag = (x: { k: number; at: number }) => x.at - x.k * 100;
  // Chỗ thiếu nốt và chỗ im lặng, tính bằng mili giây từ đầu file: trước 2000 là lúc mới ghi, sau đó là lúc app đứng
  const holes = seen.flatMap((x, i) => i && x.k - seen[i - 1]!.k > 1 ? [`${x.at}: ${x.k - seen[i - 1]!.k - 1} nốt`] : []);
  const quiet: string[] = []; heard.forEach((k, i) => { if (k < 0 && (i === 0 || heard[i - 1]! >= 0)) { let n = i; while (heard[n] === -1) n++; quiet.push(`${i * 10}: ${(n - i) * 10} ms`); } });
  // Nốt đầu có thể bị cắt ở đầu file
  return { gone: seen.at(-1)!.k - seen[0]!.k + 1 - seen.length, late: lag(seen.at(-1)!) - lag(seen[1]!), silent: heard.filter(k => k < 0).length * 10, span: (seen.at(-1)!.k - seen[0]!.k + 1) * 100, holes, quiet, length: heard.length * 10 };
}

/** Mở app với helper giả và bắt đầu ghi; trả id ghi chú. __from: lúc recorder bắt đầu, theo đồng hồ của trang */
async function record(skipped: string) {
  run = await launchApp({ defaultSource: true, args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: path.join(import.meta.dirname, 'fake-helper.mjs'), FAKE_HELPER_MODE: 'steps', FAKE_SKIPPED_FILE: skipped } }); const { app, page } = run;
  await app.evaluate(({ dialog, session }) => { session.defaultSession.setPermissionRequestHandler((_wc, p, cb) => cb(p === 'media')); session.defaultSession.setPermissionCheckHandler((_wc, p) => p === 'media'); dialog.showMessageBoxSync = () => 1; });
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.autoEnhance = false; s.settings.recording = { ...(s.settings.recording || {}), countdown: true, precheck: false }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
  await page.evaluate(() => { const w = window as any; const start = MediaRecorder.prototype.start; MediaRecorder.prototype.start = function (...a: any[]) { w.__from = Date.now(); return start.apply(this, a as any); }; });
  await page.locator('[data-action="new-rec"]').first().click(); await waitRecording(page); const id = await currentNoteId(page); await recordFor(page, 2);
  return { app, page, id };
}
const timer = (page: Page) => page.locator('[data-rec-timer]').first().textContent().then(t => Number(t!.split(':')[1]));
async function stopAndMeasure(page: Page, id: string, saving?: () => Promise<void>) {
  await page.locator('[data-action="rec-stop"]').first().click(); await saving?.(); await expect.poll(async () => (await noteOf(page, id)).audio?.size || 0, { timeout: 15_000 }).toBeGreaterThan(0);
  return measure(await notes(page, (await noteOf(page, id)).audio.id));
}

const MS = 5000;
for (const who of ['tiến trình chính', 'trang', 'cả hai'] as const) {
  test(`${who} đứng 5 giây lúc đang ghi: tiếng của người khác còn đủ và đúng giờ`, async () => {
    test.setTimeout(90_000);
    const skipped = path.join(tmp, 'skipped'); writeFileSync(skipped, '0');
    const { app, page, id } = await record(skipped);
    const before = Number(readFileSync(skipped, 'utf8'));
    await Promise.all([who !== 'trang' && app.evaluate((_e, n) => { const t = Date.now(); while (Date.now() - t < n); }, MS), who !== 'tiến trình chính' && page.evaluate(n => { const t = Date.now(); while (Date.now() - t < n); }, MS)]);
    await recordFor(page, await timer(page) + 4);
    const m = await stopAndMeasure(page, id); const atHelper = Math.round((Number(readFileSync(skipped, 'utf8')) - before) / 48);
    console.log(`${who}: ${JSON.stringify(m)}, mất ở helper ${atHelper} ms`);
    expect(m.gone, 'số nốt bị mất').toBe(0);
    // Trễ hơn 0,5 giây thì app đang phát nhanh để khớp lại; runner chậm có thể vừa trễ thêm một lần ngay trước khi dừng
    expect(Math.abs(m.late), 'mili giây lệch').toBeLessThan(1000);
  });
}

/** Tiến trình âm thanh của app đứng 3 giây (SIGSTOP), như khi máy quá bận: tiếng của người khác dồn trong hàng chờ của worklet. Một giây sau thì hàng chờ vẫn còn gần 3 giây */
async function fallBehind(app: Launched['app'], page: Page) {
  const pid = await app.evaluate(({ app: a }) => a.getAppMetrics().find(m => /audio/i.test(m.serviceName || m.name || ''))?.pid); expect(pid, 'app có tiến trình âm thanh riêng').toBeTruthy();
  process.kill(pid!, 'SIGSTOP'); try { await recordFor(page, await timer(page) + 3); } finally { process.kill(pid!, 'SIGCONT'); }
  await recordFor(page, await timer(page) + 1);
}
test('tạm dừng lúc tiếng đang trễ: file chỉ thiếu phần thu trong lúc tạm dừng', async () => {
  test.setTimeout(90_000); const { app, page, id } = await record(path.join(tmp, 'skipped-pause')); await fallBehind(app, page);
  const toggle = () => page.evaluate(() => { document.querySelector<HTMLElement>('[data-action="rec-toggle-pause"]')!.click(); return Date.now(); });
  const from = await toggle(); await page.waitForFunction(t => Date.now() - t >= 1500, from); const paused = await toggle() - from; await recordFor(page, await timer(page) + 5);
  const m = await stopAndMeasure(page, id); console.log(`tạm dừng ${paused} ms: ${JSON.stringify(m)}`);
  // Nốt ở hai đầu lúc tạm dừng bị cắt dở nên có thể không đọc được
  expect(m.holes, 'một chỗ thiếu: lúc tạm dừng').toHaveLength(1); expect(Math.abs(m.gone * 100 - paused), 'mili giây thiếu, trừ lúc tạm dừng').toBeLessThan(300);
});
test('dừng ghi lúc tiếng đang trễ: file có đủ tiếng tới lúc bấm dừng, không có tiếng sau đó', async () => {
  test.setTimeout(90_000); const { app, page, id } = await record(path.join(tmp, 'skipped-stop')); await fallBehind(app, page);
  await page.evaluate(() => { document.addEventListener('click', e => { if ((e.target as Element).closest('[data-action="rec-stop"]')) (window as any).__ms = Date.now() - (window as any).__from; }, true); });
  // Đang phát nốt: ghi chú báo đang lưu, thoát thì hỏi đúng lý do. Chọn Ở lại thì bản ghi lưu tiếp
  await app.evaluate(({ dialog }) => { const g = globalThis as any; g.__said = []; dialog.showMessageBoxSync = ((_w: unknown, o: { message: string }) => { g.__said.push(o.message); return 0; }) as unknown as typeof dialog.showMessageBoxSync; });
  const m = await stopAndMeasure(page, id, async () => {
    await expect(page.locator('[data-rec-saving]')).toBeVisible(); await app.evaluate(({ app: a }) => { a.quit(); });
    await expect.poll(() => app.evaluate(() => (globalThis as any).__said)).toEqual(['Tawny is saving your recording']);
  });
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; });
  const ms: number = await page.evaluate(() => (window as any).__ms); console.log(`bấm dừng sau ${ms} ms: ${JSON.stringify(m)}`);
  expect(m.gone, 'số nốt bị mất').toBe(0); expect(Math.abs(m.span - ms), 'mili giây tiếng thiếu hay thừa ở cuối').toBeLessThan(500);
  // Phần phát nốt nằm sau lúc bấm dừng nên thời lượng dài hơn. m.length không dùng được: giải mã bỏ qua khoảng 3 giây mà tiến trình âm thanh đứng
  expect((await noteOf(page, id)).audio.duration * 1000).toBeGreaterThan(ms + 1000);
});
