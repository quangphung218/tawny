import { expect, test } from '@playwright/test';
import { meeting, openNote, soundReady, sourcesAt, tab, transcript } from './meeting';

/* #351 "Performance": cuộc họp 2 giờ, từ 1.000 dòng. Dải có ngay ở khung hình đầu của ghi chú; đang phát chỉ kim đổi; dừng thì không vẽ gì. */
test.use({ viewport: { width: 1280, height: 820 } });
const long = () => { const t = transcript(2.665); const out: any[] = []; for (const [w, x, a, b] of t) for (let k = 0; k < 5; k++) { const d = (b! - a!) / 5; out.push([w, x.split(' ').slice(k * 6, k * 6 + 6).join(' ') || 'vâng ạ', a! + d * k, a! + d * (k + 1)]); } return meeting({ transcript: out, audio: { ...meeting().audio, duration: 7200 }, enhanced: { ...meeting().enhanced, sources: sourcesAt([2000, 3860, 6100], out) } }); };

test('2 giờ, trên 1.000 dòng: dải ở khung hình đầu; phát chỉ đổi kim và chữ; dừng thì 0 khung hình', async ({ page }) => {
  const n = long(); expect(n.transcript.length).toBeGreaterThan(1000); await openNote(page, n, { hash: '#/notes', motion: 'no-preference' });
  const first = await page.evaluate(id => new Promise<{ strip: boolean; bars: number; frame: number }>(res => {
    let frame = 0; const tick = () => { if (!document.querySelector('.is-meet')) return void requestAnimationFrame(tick); frame++; res({ frame, strip: !!document.querySelector('#strip-box svg.strip-wave'), bars: document.querySelectorAll('#strip-box .strip-wave path').length }); };
    requestAnimationFrame(tick); location.hash = `#/note/${id}`;
  }), n.id);
  expect(first).toMatchObject({ strip: true, frame: 1 }); expect(first.bars).toBeGreaterThan(3);
  await soundReady(page); await page.waitForTimeout(800);
  // Mọi thay đổi trên trang trong 2 giây phát, giữa một câu dài: chỉ kim, giờ và nhãn của thanh trượt
  await tab(page, 'side'); await page.locator('.strip-flag').first().click(); await page.mouse.move(2, 400); await expect(page.locator('.t-line.is-playing')).toBeVisible();
  await page.waitForFunction(() => document.querySelector<HTMLAudioElement>('#note-audio')!.currentTime > +document.querySelector<HTMLElement>('.strip-flag')!.dataset.t! + 1); await page.waitForTimeout(700); // tiếng đã chạy, khung đã cuộn xong; máy bận thì bắt đầu chậm
  const watch = (ms: number) => page.evaluate(ms => new Promise<string[]>(res => { const seen = new Set<string>(); const o = new MutationObserver(l => l.forEach(m => { const e = (m.target.nodeType === 1 ? m.target : m.target.parentElement) as Element; const at = e.closest('.strip-needle') ? 'needle' : e.closest('.strip-total') ? 'time' : e.closest('#strip-hit') ? 'slider' : e.closest('.t-line') || m.attributeName === 'data-playing' ? 'line' : e.closest('#strip-now') ? 'now' : `${m.type}:${e.tagName}.${e.getAttribute('class')}`; seen.add(at); })); o.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); setTimeout(() => { o.disconnect(); res([...seen].sort()); }, ms); }), ms);
  const during = await watch(2000); expect(during).toContain('needle'); expect(during.filter(x => !['needle', 'time', 'slider', 'line', 'now'].includes(x))).toEqual([]);
  await page.locator('#strip-box .strip-play').click(); await page.mouse.move(2, 400); await page.waitForTimeout(800); expect(await watch(1500)).toEqual([]);
  // Khung hình trình duyệt thật sự vẽ khi dừng, đọc từ trace của Chromium; không có chuyển động lặp nào đang chạy
  expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0);
  const cdp = await page.context().newCDPSession(page); const ev: any[] = []; cdp.on('Tracing.dataCollected', d => ev.push(...d.value)); const painted = async (ms: number) => { ev.length = 0; await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] } } as any); await page.waitForTimeout(ms); const end = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await end; return ev.filter(e => e.name === 'Paint').length; };
  const idle = await painted(1500); await page.locator('#strip-box .strip-play').click(); const play = await painted(1500); console.log(`#351 đo: ${n.transcript.length} dòng, khung hình đầu ${first.frame}, Paint khi dừng 1,5 s: ${idle}, khi phát 1,5 s: ${play}`); expect(idle).toBe(0); expect(play).toBeGreaterThan(0);
});
