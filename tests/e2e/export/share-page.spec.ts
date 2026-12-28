import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page, type Request, type TestInfo } from '@playwright/test';
import { openApp, openNote, STORE_KEY } from '../ai/helpers';

/* #158, #350: trang web của biên bản. Lưu file từ bảng Chọn phần đưa vào rồi mở bằng file:// trong một trình duyệt đã ngắt mạng, như người nhận mở. */
const ID = 'n-share-e2e';
const EVIL = `"'><img src=x onerror="window.__xss=1"></script><script>window.__xss=2</script>`;
const LINES: [string, string, number][] = [['me', 'Chốt ngân sách quý sau', 2], ['spk2', 'Đồng ý phương án hai', 9], ['me', 'Gửi biên bản trước thứ Tư', 15.5]];
type Sound = { seconds?: number; junk?: number };

/** Ghi chú có lời thoại và file ghi âm trong IndexedDB. seconds: WAV thật; junk: số byte không phải âm thanh */
async function seed(page: Page, over: Record<string, unknown>, sound: Sound = { seconds: 20 }) {
  await openApp(page);
  await page.evaluate(async ({ id, key, over, lines, sound }) => {
    let blob: Blob;
    if (sound.junk) blob = new Blob([new Uint8Array(sound.junk).fill(65)], { type: 'audio/webm;codecs=opus' });
    else {
      const rate = 8000, n = rate * (sound.seconds || 1); const v = new DataView(new ArrayBuffer(44 + n * 2));
      const tag = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
      tag(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); tag(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, n * 2, true);
      blob = new Blob([v.buffer], { type: 'audio/wav' });
    }
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open('tawny-audio', 1); r.onupgradeneeded = () => r.result.createObjectStore('clips'); r.onerror = () => rej(r.error);
      r.onsuccess = () => { const tx = r.result.transaction('clips', 'readwrite'); tx.objectStore('clips').put(blob, 'a-share'); tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error); };
    });
    const s = JSON.parse(localStorage.getItem(key)!);
    s.notes.unshift({ id, title: 'Họp ngân sách', date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 1, raw: 'Ghi chú riêng của tôi',
      speakers: { spk2: 'Chị Hà' }, transcript: lines, tsource: 'whisper-local', audio: { id: 'a-share', mime: blob.type, size: blob.size, duration: 20, createdAt: 1 },
      enhanced: { summary: 'Chốt phương án hai.', points: [], decisions: [], actions: [{ text: 'Gửi biên bản', owner: 'spk2', done: false }], questions: [] }, ...over });
    localStorage.setItem(key, JSON.stringify(s));
  }, { id: ID, key: STORE_KEY, over, lines: LINES, sound });
  await page.reload();
  await openNote(page, ID);
}
const panel = (page: Page) => page.locator('#send-panel');
const option = (page: Page, name: string) => panel(page).locator(`[name="${name}"]`);
const turnOn = (page: Page, name: string) => panel(page).locator('label.switch', { has: page.locator(`[name="${name}"]`) }).click();
async function openDialog(page: Page) {
  await page.locator('.toolbar [data-action="open-share"]').click();
  await page.getByRole('menuitem', { name: 'Choose the parts…' }).click();
  await expect(panel(page)).toBeVisible();
}
async function savePage(page: Page, info: TestInfo) {
  const [dl] = await Promise.all([page.waitForEvent('download'), panel(page).locator('[data-save="html"]').click()]);
  const path = info.outputPath(dl.suggestedFilename()); await dl.saveAs(path);
  await expect(panel(page)).toHaveCount(0);
  return { path, name: dl.suggestedFilename() };
}
/** Mở file như người nhận: không mạng. Trả mọi request không phải chính file hay data:, và mọi dòng lỗi ở console */
async function openSaved(browser: Browser, path: string) {
  const ctx = await browser.newContext({ offline: true }); const page = await ctx.newPage();
  const requests: string[] = []; const errors: string[] = []; const url = pathToFileURL(path).href;
  // Playwright báo cả request đã bị CSP chặn trước khi ra mạng (lỗi 'csp'): ghi kèm lý do
  const other = (r: Request) => r.url() !== url && !r.url().startsWith('data:');
  page.on('requestfinished', r => { if (other(r)) requests.push(r.url()); });
  page.on('requestfailed', r => { if (other(r)) requests.push(`${r.url()} ${r.failure()?.errorText}`); });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => { errors.push(String(e)); });
  await page.goto(url);
  return { page, requests, errors, close: () => ctx.close() };
}

test('lưu trang có ghi âm: cỡ khớp, mở được khi mất mạng, bấm mốc giờ thì phát từ đó, tìm không dấu', async ({ page, browser }, info) => {
  await seed(page, {});
  await openDialog(page);
  for (const [name, on] of [['summary', true], ['transcript', false], ['notes', false], ['images', false], ['audio', false], ['filed', false], ['redact', false]] as const) expect(await option(page, name).isChecked(), name).toBe(on);
  await expect(option(page, 'images')).toBeDisabled();
  const size = panel(page).locator('#share-size'); const small = await size.textContent();
  await turnOn(page, 'transcript'); await turnOn(page, 'audio');
  await expect(size).not.toHaveText(small!);
  const shown = (await size.textContent())!;
  const { path, name } = await savePage(page, info);
  expect(name).toBe('hop-ngan-sach.html');
  const bytes = statSync(path).size;
  expect(Math.abs(Number(/([\d.]+) KB/.exec(shown.replace(/,/g, ''))![1]) * 1024 - bytes) / bytes).toBeLessThan(0.05);
  expect(readFileSync(path, 'utf8')).not.toContain('Ghi chú riêng của tôi');

  const got = await openSaved(browser, path); const p = got.page;
  await expect(p.locator('h1')).toHaveText('Họp ngân sách');
  await expect(p.locator('#lines > li')).toHaveCount(3);
  await p.getByRole('button', { name: 'Play from 00:09' }).click();
  await expect.poll(() => p.evaluate(() => { const a = document.querySelector('audio')!; return !a.paused && a.currentTime >= 9 && a.currentTime < 14; })).toBe(true);
  await expect(p.locator('#noplay')).toBeHidden();
  await p.getByRole('searchbox').fill('dong y');
  await expect(p.locator('#lines > li:visible')).toHaveText(['[00:09]Chị Hà: Đồng ý phương án hai']);
  await expect(p.locator('#hits')).toHaveText('1 / 3');
  await p.getByRole('searchbox').fill('đông');
  await expect(p.locator('#lines > li:visible')).toHaveCount(0);
  await p.getByRole('searchbox').fill('');
  await expect(p.locator('#lines > li:visible')).toHaveCount(3);
  expect(got.requests).toEqual([]); expect(got.errors).toEqual([]);
  await got.close();
});

test('chữ độc hiện thành chữ; script chèn thêm vào file cũng bị CSP chặn', async ({ page, browser }, info) => {
  await seed(page, { title: EVIL, raw: EVIL, tags: [EVIL], speakers: { spk2: EVIL }, transcript: [['spk2', EVIL, 1]], enhanced: { summary: EVIL, points: [EVIL], decisions: [], actions: [{ text: EVIL, owner: 'spk2', done: false }], questions: [] } });
  await openDialog(page); await turnOn(page, 'notes'); await turnOn(page, 'transcript'); await turnOn(page, 'filed');
  const { path } = await savePage(page, info);
  const got = await openSaved(browser, path); const p = got.page;
  await expect(p).toHaveTitle(EVIL); await expect(p.locator('h1')).toHaveText(EVIL);
  await expect(p.locator('img')).toHaveCount(0); await expect(p.locator('script')).toHaveCount(1);
  expect(await p.evaluate(() => (window as any).__xss)).toBeUndefined();
  // Lớp chặn thứ hai: kể cả khi có thẻ lọt vào trang, CSP không cho chạy hay gọi mạng
  await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = '<img src="https://example.com/x.png" onerror="window.__xss=3">'; document.body.append(d); const s = document.createElement('script'); s.textContent = 'window.__xss=4'; document.body.append(s); });
  await expect.poll(() => got.errors.filter(e => /Content Security Policy/.test(e)).length).toBeGreaterThanOrEqual(2);
  expect(await p.evaluate(() => (window as any).__xss)).toBeUndefined();
  expect(got.requests).toEqual(['https://example.com/x.png csp']);
  await got.close();
});

test('trình duyệt không phát được file ghi âm: trang báo rõ, khoá mốc giờ, ô tìm vẫn dùng được', async ({ page, browser }, info) => {
  await seed(page, {}, { junk: 5000 });
  await openDialog(page); await turnOn(page, 'transcript'); await turnOn(page, 'audio');
  const { path } = await savePage(page, info);
  const got = await openSaved(browser, path); const p = got.page;
  await expect(p.locator('#noplay')).toHaveText('This browser can’t play the recording. To listen, open this file in Chrome or Firefox.');
  await expect(p.locator('audio')).toBeHidden();
  await expect(p.locator('#lines button').first()).toBeDisabled();
  await p.getByRole('searchbox').fill('phương án');
  await expect(p.locator('#lines > li:visible')).toHaveCount(1);
  await got.close();
});

test('ẩn tên: tên không còn trong file và tên file', async ({ page }, info) => {
  await seed(page, { title: 'Họp với Chị Hà', attendees: ['me', 'spk2'] });
  await openDialog(page); await turnOn(page, 'transcript'); await turnOn(page, 'redact');
  const { path, name } = await savePage(page, info);
  const html = readFileSync(path, 'utf8');
  expect(name).toMatch(/^meeting-\d{4}-\d\d-\d\d\.html$/);
  for (const s of ['Chị Hà', 'Alex Morgan']) expect(html).not.toContain(s);
  expect(html).toContain('<b>Person 2:</b> Đồng ý phương án hai');
});

test('ẩn tên: tên người dự, người nói, người dùng trong câu chữ thành Person N, cả trang (#357); việc chung ghi đủ người (#356)', async ({ page }, info) => {
  const all = 'Alex Morgan, Nguyễn Lan, John Smith, Phạm Thu Hoa, Carlos Vega';
  await seed(page, { title: `Họp với ${all}`, attendees: ['me', 'Nguyễn Lan', 'John Smith'], raw: `Ghi: ${all}`, speakers: { spk2: 'Phạm Thu Hoa' }, transcript: [['me', 'Lan gửi báo giá', 2], ['spk2', all, 9]],
    enhanced: { summary: 'Nguyễn Lan trình bày tiến độ. John Smith đồng ý với kế hoạch. Hai bên thanh toán đủ.', points: [all], decisions: ['John Smith duyệt ngân sách'], questions: [all],
      actions: [{ text: 'Nhắc Nguyễn Lan', owner: 'John Smith', done: false }, { text: 'Đặt phòng họp', owner: 'me', otherOwner: 'Carlos Vega và Nguyễn Lan', done: false }] } });
  await openDialog(page); const plain = readFileSync((await savePage(page, info)).path, 'utf8'); expect(plain).toContain('Đặt phòng họp (Carlos Vega và Nguyễn Lan)');
  await openDialog(page); for (const x of ['transcript', 'notes', 'redact']) await turnOn(page, x);
  const html = readFileSync((await savePage(page, info)).path, 'utf8');
  for (const s of all.split(', ')) expect(html, s).not.toContain(s);
  expect(html).toContain('Person 3 trình bày tiến độ. Person 4 đồng ý với kế hoạch. Hai bên thanh toán đủ.');
  expect(html).toContain('Nhắc Person 3 (Person 4)'); expect(html).toContain('Đặt phòng họp (Person 5, Person 3)'); expect(html).toContain('</b> Person 3 gửi báo giá');
});

test('cuộc họp một giờ, ghi âm 64 kbps: cỡ hiện đúng, giao diện vẫn chạy trong lúc tạo file', async ({ page }, info) => {
  const lines = Array.from({ length: 1200 }, (_, i) => [i % 2 ? 'spk2' : 'me', `Câu ${i}: phần này bàn về kế hoạch phát hành và việc của từng người trong tuần tới.`, i * 3]);
  await seed(page, { transcript: lines }, { junk: 28_800_000 });
  await openDialog(page); await turnOn(page, 'transcript'); await turnOn(page, 'audio');
  const shown = Number(/([\d.]+) MB/.exec((await panel(page).locator('#share-size').textContent())!)![1]) * 1024 * 1024;
  // Khoảng nghỉ dài nhất giữa hai nhịp hẹn giờ trong lúc tạo file
  await page.evaluate(() => { const w = window as any; w.__gap = 0; let last = performance.now(); w.__tick = setInterval(() => { const now = performance.now(); w.__gap = Math.max(w.__gap, now - last); last = now; }, 5); });
  const { path } = await savePage(page, info);
  const gap = await page.evaluate(() => { clearInterval((window as any).__tick); return (window as any).__gap as number; });
  const bytes = statSync(path).size;
  info.annotations.push({ type: 'đo', description: `file ${(bytes / 1e6).toFixed(1)} MB, khoảng nghỉ dài nhất ${Math.round(gap)} ms` });
  console.log(`share 1h: ${(bytes / 1e6).toFixed(1)} MB, gap ${Math.round(gap)} ms`);
  expect(Math.abs(shown - bytes) / bytes).toBeLessThan(0.05);
  expect(gap).toBeLessThan(500);
});
