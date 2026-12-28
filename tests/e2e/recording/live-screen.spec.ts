import { expect, test, type Page } from '@playwright/test';
import { noteOf, settingsOf } from './helpers';
import { loud, say, startLive } from './live-helpers';

/* #329: màn đang ghi trên trình duyệt thật, theo các mục nghiệm thu của issue. Phần không cần layout: tests/unit/live-stage.test.ts.
   Lời thoại và âm thanh do test phát (live-helpers.ts). */
const STAY = 1700; // mỗi câu đứng ở vùng lớn 1,5 giây
const LONG = Array.from({ length: 300 }, (_, i) => `Câu số ${i + 1} của cuộc họp.`);
const big = (page: Page) => page.locator('.rl-say');
const reading = (page: Page) => page.locator('.editor.rl.is-reading');
const box = async (page: Page, sel: string) => { const b = (await page.locator(sel).boundingBox())!; return [b.x, b.y, b.width, b.height].map(Math.round); };
/** Lăn chuột giữa khung lời thoại */
async function wheel(page: Page, dy: number) { const b = (await page.locator('.rl-talk').boundingBox())!; await page.mouse.move(b.x + b.width / 3, b.y + b.height * .3); await page.mouse.wheel(0, dy); }
/** Dòng đầu tiên thấy được trong khung, và vị trí của nó */
const firstSeen = (page: Page) => page.evaluate(() => {
  const b = document.querySelector('#transcript-body')!.getBoundingClientRect(); const l = [...document.querySelectorAll('#transcript-list .t-line[data-i]')].find(x => x.getBoundingClientRect().bottom > b.top + 1)!;
  return { text: l.querySelector('.t-text')!.textContent, top: Math.round(l.getBoundingClientRect().top - b.top) };
});
/** Dòng có chữ `text` đang thấy đủ trong khung */
const seen = (page: Page, text: string) => page.evaluate(want => {
  const b = document.querySelector('#transcript-body')!.getBoundingClientRect(); const l = [...document.querySelectorAll('#transcript-list .t-line')].find(x => x.querySelector('.t-text')?.textContent === want); if (!l) return false;
  const r = l.getBoundingClientRect(); return r.height > 0 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
}, text);
/** Màu các vạch cao của sóng: số điểm ảnh theo màu gần nhất với hai màu giọng */
const waveInk = (page: Page) => page.evaluate(() => {
  const cv = document.querySelector<HTMLCanvasElement>('.rl-wave')!; const css = getComputedStyle(document.documentElement);
  const rgb = (v: string) => { const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = css.getPropertyValue(v).trim(); c.fillRect(0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data; };
  const me = rgb('--voice-me-line'); const them = rgb('--voice-them-line'); const g = cv.getContext('2d')!; const d = g.getImageData(0, 0, cv.width, cv.height).data; const out = { me: 0, them: 0 };
  const near = (i: number, c: Uint8ClampedArray) => Math.abs(d[i]! - c[0]!) + Math.abs(d[i + 1]! - c[1]!) + Math.abs(d[i + 2]! - c[2]!) < 24;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 200) { if (near(i, me)) out.me++; else if (near(i, them)) out.them++; }
  return out;
});
/** Ghi lại lúc nhãn đổi người (ms) */
const watchLabel = (page: Page) => page.evaluate(() => {
  const w = window as any; w.__who = []; const el = document.querySelector<HTMLElement>('#rl-label')!; const t0 = performance.now();
  new MutationObserver(() => { const v = el.dataset.who; if (v && w.__who.at(-1)?.[1] !== v) w.__who.push([performance.now() - t0, v]); }).observe(el, { attributes: true, attributeFilter: ['data-who'] });
});

test('nhãn và sóng theo tiếng, trước khi có chữ; câu cuối ở lại tới khi có câu mới (check 1, 2)', async ({ page }) => {
  await startLive(page, { both: true }); await expect(big(page)).toHaveText('Listening…');
  await watchLabel(page); await loud(page, 'sys', true);
  await expect(page.locator('#rl-label')).toHaveText('Others are speaking'); await expect(page.locator('#rl-label')).toBeVisible();
  // Luật là 0,3 giây tiếng (unit test của voices.ts); máy CI chậm nên ở đây chỉ chặn trên
  expect(await page.evaluate(() => (window as any).__who[0][0])).toBeLessThan(1500);
  await expect.poll(async () => { const w = await waveInk(page); return w.them > 0 && w.me === 0; }).toBe(true);
  await expect(big(page)).toHaveText('Listening…');
  await say(page, 'Tuần này mình chốt lịch nhé.'); await expect(big(page)).toHaveText('Tuần này mình chốt lịch nhé.');
  await loud(page, 'sys', false); await page.waitForTimeout(2500); await expect(big(page)).toHaveText('Tuần này mình chốt lịch nhé.');
  // Im lặng: không vẽ khung nào
  const shot = () => page.evaluate(() => document.querySelector<HTMLCanvasElement>('.rl-wave')!.toDataURL()); const a = await shot(); await page.waitForTimeout(1200); expect(await shot()).toBe(a);
  // Cả hai cùng nói: nửa trên là người khác, nửa dưới là bạn
  await loud(page, 'sys', true); await loud(page, 'mic', true); await expect(page.locator('#rl-label')).toHaveText('You and others are speaking'); await expect.poll(async () => { const w = await waveInk(page); return w.them > 0 && w.me > 0; }).toBe(true);
});

test('hai bên nói qua lại 0,5 giây một lần trong 20 giây: nhãn đổi nhiều nhất 1,2 giây một lần, vùng lớn không đổi (check 4)', async ({ page }) => {
  test.setTimeout(60_000);
  await startLive(page, { both: true }); await say(page, 'Câu đang đứng.'); await watchLabel(page);
  await page.evaluate(() => { const w = window as any; w.__big = 0; new MutationObserver(() => w.__big++).observe(document.querySelector('.rl-say')!, { childList: true, characterData: true, subtree: true }); });
  for (let i = 0; i < 40; i++) { await page.evaluate(k => { const w = window as any; w.__loud('mic', k % 2 === 0); w.__loud('sys', k % 2 === 1); }, i); await page.waitForTimeout(500); }
  const { who, changes } = await page.evaluate(() => ({ who: (window as any).__who as [number, string][], changes: (window as any).__big as number }));
  expect(who.length).toBeGreaterThan(3); expect(changes).toBe(0);
  const gaps = who.slice(1).map((x, i) => x[0] - who[i]![0]); expect(Math.min(...gaps)).toBeGreaterThan(1100);
});

for (const [w, h] of [[1280, 820], [900, 700], [360, 560]] as const) {
  test(`${w}×${h}: 300 câu, phần các câu trước bám cuối; đọc lại giữ chỗ khi có câu mới; bấm dải thì về (check 5)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await startLive(page); await say(page, ...LONG); await page.waitForTimeout(STAY);
    await expect(big(page)).toHaveText(LONG[299]!); expect(await seen(page, LONG[298]!)).toBe(true); expect(await seen(page, LONG[299]!)).toBe(false);
    await wheel(page, -300); await expect(reading(page)).toBeVisible(); await expect(big(page)).toBeHidden();
    await wheel(page, -900); await page.waitForTimeout(300);
    const was = await firstSeen(page); await say(page, ...Array.from({ length: 10 }, (_, i) => `Câu mới ${i + 1}.`)); await page.waitForTimeout(STAY);
    expect(await firstSeen(page)).toEqual(was); await expect(page.locator('.rl-strip-text')).toHaveText('Câu mới 10.');
    await page.locator('.rl-strip').click(); await expect(reading(page)).toHaveCount(0); await expect(big(page)).toHaveText('Câu mới 10.'); expect(await seen(page, 'Câu mới 9.')).toBe(true);
    // Cuộn lên rồi cuộn tới cuối cũng về
    await wheel(page, -400); await expect(reading(page)).toBeVisible(); await wheel(page, 4000); await expect(reading(page)).toHaveCount(0);
  });

  test(`${w}×${h}: đang đọc lại mà bản dịch tới cho các dòng phía trên khung: dòng đang nhìn không dời (#287)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await startLive(page); await say(page, ...LONG.slice(0, 60)); await page.waitForTimeout(STAY);
    // Ghi hai kênh cần bản desktop: thêm đúng phần tử mà tLine vẽ, rồi điền chữ như stageTranslated
    await page.evaluate(() => document.querySelectorAll('#transcript-list .t-line .t-text').forEach(x => { const s = document.createElement('span'); s.className = 't-tr'; x.after(s); }));
    await wheel(page, -300); await expect(reading(page)).toBeVisible(); await wheel(page, -500); await page.waitForTimeout(300); const was = await firstSeen(page);
    const filled = await page.evaluate(() => { const top = document.querySelector('#transcript-body')!.getBoundingClientRect().top; const l = [...document.querySelectorAll('#transcript-list .t-line')].filter(x => x.getBoundingClientRect().bottom < top && x.querySelector('.t-tr')); l.slice(-5).forEach(x => { x.querySelector('.t-tr')!.textContent = 'Bản dịch vừa tới của câu này.'; }); return l.slice(-5).map(x => (x.querySelector('.t-tr') as HTMLElement).offsetHeight); });
    expect(filled).toHaveLength(5); expect(Math.min(...filled)).toBeGreaterThan(10); await page.waitForTimeout(200); expect(await firstSeen(page)).toEqual(was);
  });

  test(`${w}×${h}: không cuộn ngang, không nút nào bị cắt; thông báo và thẻ họp không che nút Dừng`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await startLive(page, { both: true }); await say(page, 'Một câu.');
    await page.evaluate(() => { const d = document.querySelector('.detect-root')!; d.innerHTML = '<div class="detect-card"><strong>Meeting</strong><p>Zoom</p></div>'; });
    await page.keyboard.press('m'); await expect(page.locator('.toast').first()).toBeVisible();
    const bad = await page.evaluate(() => { const W = innerWidth; const H = innerHeight; const out = [...document.querySelectorAll<HTMLElement>('.rl button, .rl a, .rl select, .rl .sel-box, #sidebar a, #sidebar button')].filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden').filter(e => { const b = e.getBoundingClientRect(); return b.left < -.5 || b.right > W + .5 || b.top < -.5 || b.bottom > H + .5; }).map(e => e.outerHTML.slice(0, 90)); return { out, wide: document.documentElement.scrollWidth > W, tall: document.documentElement.scrollHeight > H }; });
    expect(bad).toEqual({ out: [], wide: false, tall: false });
    expect(await page.evaluate(() => { const b = document.querySelector('.rec-stop')!.getBoundingClientRect(); return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('.rec-stop'); })).toBe(true);
  });
}

test('3 câu, chưa có gì để cuộn: ↑ vẫn mở đọc lại và không tự đóng; ↓ qua câu cuối thì về', async ({ page }) => {
  await startLive(page); await say(page, 'Một.', 'Hai.', 'Ba.'); await page.waitForTimeout(STAY);
  await page.locator('.rl-now').focus(); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(700); await expect(reading(page)).toBeVisible();
  await expect(page.locator('.t-line:focus .t-text')).toHaveText('Ba.'); await page.keyboard.press('ArrowUp'); await expect(page.locator('.t-line:focus .t-text')).toHaveText('Hai.');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await expect(reading(page)).toHaveCount(0); await expect(page.locator('.rl-now')).toBeFocused();
});

for (const [w, h] of [[1280, 820], [360, 560]] as const) for (const i of [20, 60]) {
  test(`${w}×${h}: từ màn khác mở kết quả tìm vào ghi chú đang ghi: câu ${i}/60 trong khung, có focus, đứng yên khi có câu mới (#74)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); const id = await startLive(page); await say(page, ...LONG.slice(0, 60)); await page.waitForTimeout(STAY);
    await page.evaluate(() => { location.hash = '#/'; }); await expect(page.locator('.rl')).toHaveCount(0);
    await page.evaluate(([n, q]) => { location.hash = `#/note/${n}?q=${encodeURIComponent(q!)}`; }, [id, `số ${i} của`]);
    const want = LONG[i - 1]!; await expect(page.locator('.t-line:focus .t-text')).toHaveText(want); await page.waitForTimeout(700); expect(await seen(page, want)).toBe(true);
    await say(page, 'Câu mới.'); await page.waitForTimeout(STAY); expect(await seen(page, want)).toBe(true); await expect(page.locator('.t-line:focus .t-text')).toHaveText(want);
  });
}

test('chọn chữ qua hai câu còn nguyên khi có câu mới, ⌘C chép đúng; sao chép và đánh dấu một câu (check 6)', async ({ page }) => {
  await page.context().grantPermissions(['microphone', 'clipboard-read', 'clipboard-write']);
  await startLive(page); await page.context().grantPermissions(['microphone', 'clipboard-read', 'clipboard-write']);
  await say(page, ...LONG.slice(0, 40)); await page.waitForTimeout(STAY); await wheel(page, -500); await expect(reading(page)).toBeVisible(); await page.waitForTimeout(700);
  const mid = page.locator('.t-line .t-text', { hasText: 'Câu số 30 ' }); const next = page.locator('.t-line .t-text', { hasText: 'Câu số 31 ' }); await mid.scrollIntoViewIfNeeded();
  const a = (await mid.boundingBox())!; const b = (await next.boundingBox())!;
  await page.mouse.move(a.x + 1, a.y + 12); await page.mouse.down(); await page.mouse.move(b.x + b.width - 2, b.y + 14, { steps: 6 }); await page.mouse.up();
  const picked = () => page.evaluate(() => getSelection()!.toString()); const was = await picked(); expect(was).toContain('30'); expect(was).toContain('31');
  await say(page, 'Mới một.', 'Mới hai.'); await page.waitForTimeout(STAY); expect(await picked()).toBe(was); await expect(reading(page)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+c'); const clip = () => page.evaluate(() => navigator.clipboard.readText()); expect(await clip()).toContain('31');
  const row = page.locator('.t-line', { hasText: 'Câu số 30 ' }); await row.hover(); await row.locator('[data-action="rl-copy"]').click(); await expect.poll(clip).toBe(LONG[29]!);
  await row.hover(); await row.locator('[data-action="rl-mark"]').click(); await expect(row).toHaveClass(/is-marked/);
  const id = page.url().split('/note/')[1]!.split('?')[0]!; const n = await noteOf(page, id); expect(n.marks.map((m: any) => m.t)).toEqual([Math.floor(n.transcript[29][2])]);
});

const SENT = { 50: 'Ngày mai mình gửi lịch họp mới cho cả nhóm nhé.', 110: 'Tôi nghĩ mình nên chuyển ngày ra mắt sang thứ Ba tuần sau để đội kiểm thử có thêm thời gian chạy hết các ca.', 150: 'Nếu chuyển sang thứ Ba thì phần nghiêng của thiết kế, bản dịch tiếng Anh và trang hướng dẫn đều kịp xong, còn quảng cáo thì phải báo lại cho đối tác.' };
for (const theme of ['light', 'dark']) test(`câu 50, 110, 150 chữ ở ba cỡ cửa sổ, ${theme}: không cắt chữ, ghi chú và thanh ghi không dời; độ tương phản đủ (check 7, 12)`, async ({ page }) => {
  test.setTimeout(60_000); await startLive(page, { both: true, settings: { theme } }); const sizes: Record<string, number[]> = {};
  for (const [w, h] of [[1280, 820], [900, 700], [360, 560]] as const) {
    await page.setViewportSize({ width: w, height: h }); const still = [await box(page, '.rl-notes'), await box(page, '.rec-toolbar')]; sizes[w] = [];
    for (const text of Object.values(SENT)) {
      await say(page, text); await expect(big(page)).toHaveText(text); await page.waitForTimeout(400);
      const fit = await page.evaluate(() => { const p = document.querySelector<HTMLElement>('.rl-say')!; const s = p.firstElementChild!.getBoundingClientRect(); const n = document.querySelector('.rl-now')!.getBoundingClientRect(); const bar = document.querySelector('.rec-toolbar')!.getBoundingClientRect(); return { size: parseFloat(getComputedStyle(p).fontSize), cut: p.scrollWidth > p.clientWidth || s.right > n.right + 1 || s.bottom > Math.min(n.bottom, bar.top) + 1, long: p.classList.contains('is-long') }; });
      expect(fit).toMatchObject({ cut: false, long: false }); sizes[w]!.push(fit.size); expect([await box(page, '.rl-notes'), await box(page, '.rec-toolbar')]).toEqual(still); await page.waitForTimeout(1200);
    }
  }
  // Cỡ theo issue; câu không vừa thì xuống một bậc
  expect(sizes[1280]).toEqual([64, 46, 34]); expect(sizes[900]![0]).toBe(44); expect(sizes[360]![0]).toBe(34); for (const s of Object.values(sizes)) expect([...s].sort((a, b) => b - a)).toEqual(s);
  const ratios = await page.evaluate(() => {
    const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    const lum = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const [r, g, b] = [...cx.getImageData(0, 0, 1, 1).data].map(x => { const v = x / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r! + .7152 * g! + .0722 * b!; };
    const cr = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + .05) / (y! + .05); };
    const paper = getComputedStyle(document.querySelector('.editor.rl')!).backgroundColor; const ink2 = css('--ink-2');
    return { text: [cr(css('--ink'), css('--voice-none')), cr(css('--ink'), css('--voice-me')), cr(css('--ink'), css('--voice-them')), cr(ink2, paper), cr(ink2, css('--voice-me')), cr(ink2, css('--voice-them'))], wave: ['--voice-me-line', '--voice-them-line'].flatMap(v => [paper, css('--voice-none'), css('--voice-me'), css('--voice-them')].map(x => cr(css(v), x))) };
  });
  expect(Math.min(...ratios.text)).toBeGreaterThanOrEqual(4.5); expect(Math.min(...ratios.wave)).toBeGreaterThanOrEqual(3);
});

test('câu rất dài: cỡ nhỏ nhất, hiện các dòng cuối, không có nửa dòng', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 }); await startLive(page); await say(page, (SENT[150] + ' ').repeat(4) + 'Hết câu.'); await expect(big(page)).toHaveClass(/is-long/); await page.waitForTimeout(400);
  const r = await page.evaluate(() => { const p = document.querySelector<HTMLElement>('.rl-say')!; return { under: p.getBoundingClientRect().bottom - document.querySelector('.rl-now')!.getBoundingClientRect().bottom, lines: p.clientHeight / parseFloat(getComputedStyle(p).lineHeight), end: Math.abs(p.getBoundingClientRect().bottom - p.firstElementChild!.getBoundingClientRect().bottom) }; });
  expect(Math.abs(r.lines - Math.round(r.lines))).toBeLessThan(.05); expect(r.end).toBeLessThan(1.5); expect(r.under).toBeLessThanOrEqual(0);
});

test('kéo mép ghi chú tới 560 px, tải lại app vẫn 560; ←/→ đổi 24 px; câu lớn xuống một bậc (check 8)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 }); await startLive(page); await say(page, SENT[50]); await expect(big(page)).toHaveCSS('font-size', '64px');
  const e = (await page.locator('[data-rl-edge]').boundingBox())!; const x = e.x + e.width / 2; await page.mouse.move(x, e.y + 300); await page.mouse.down(); await page.mouse.move(x - 100, e.y + 300); await page.mouse.move(x - 220, e.y + 300, { steps: 4 }); await page.mouse.up();
  const edge = page.locator('[data-rl-edge]'); await expect(edge).toHaveAttribute('aria-valuenow', '560'); await expect(big(page)).toHaveCSS('font-size', '46px');
  await page.locator('[data-action="rec-stop"]').click(); await page.reload(); expect((await settingsOf(page)).recNotesW).toBe(560);
  await page.goto('/#/home'); await page.locator('[data-action="new-rec"]').first().click(); await expect(edge).toHaveAttribute('aria-valuenow', '560');
  await edge.focus(); await page.keyboard.press('ArrowRight'); await expect(edge).toHaveAttribute('aria-valuenow', '536'); await page.keyboard.press('ArrowLeft'); await expect(edge).toHaveAttribute('aria-valuenow', '560');
});

test('gõ 5 dòng trong lúc câu mới tới: không mất chữ, con trỏ không nhảy, ⌘Z bỏ cả cụm; bắt đầu và dừng ghi lúc đang gõ cũng vậy (check 9)', async ({ page }) => {
  test.setTimeout(60_000);
  await startLive(page); const area = page.locator('#notes-area'); const at = () => area.evaluate((e: HTMLTextAreaElement) => [e.value, e.selectionStart]); const typed = Array.from({ length: 5 }, (_, i) => `- Ý ${i + 1}`).join('\n');
  // Dừng, mở ghi chú mới, gõ dở ở màn thường, rồi bắt đầu ghi
  const saved = async () => { await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.locator('.modal')).toHaveCount(0); };
  await page.locator('[data-action="rec-stop"]').click(); await expect(page.locator('.editor.rl')).toHaveCount(0); await saved(); await page.goto('/#/home'); await page.goto('/#/new'); await expect(page.locator('[data-action="rec-start"]').first()).toBeAttached(); await area.click(); await page.keyboard.press('ControlOrMeta+End'); const head = await area.inputValue(); await area.pressSequentially('Trước khi ghi');
  await page.evaluate(() => { (document.querySelector('[data-action="rec-start"]') as HTMLElement).click(); }); await expect(page.locator('.editor.rl')).toBeVisible(); await expect(area).toBeFocused(); expect(await at()).toEqual([head + 'Trước khi ghi', head.length + 13]);
  // Thông báo biến mất lúc đang gõ có thể chia chữ thành nhiều nhóm hoàn tác: bấm tới khi hết
  for (let i = 0; i < 6 && (await area.inputValue()) !== head; i++) await page.keyboard.press('ControlOrMeta+z'); await expect(area).toHaveValue(head);
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace');
  const talk = (async () => { for (let i = 0; i < 8; i++) { await say(page, `Câu chen ${i + 1}.`); await page.waitForTimeout(250); } })();
  await area.pressSequentially(typed, { delay: 50 }); await talk; await page.waitForTimeout(STAY); expect(await at()).toEqual([typed, typed.length]);
  await page.evaluate(() => { (document.querySelector('[data-action="rec-stop"]') as HTMLElement).click(); }); await expect(page.locator('.editor.rl')).toHaveCount(0); expect(await area.inputValue()).toBe(typed); await saved(); await area.focus();
  for (let i = 0; i < 12 && (await area.inputValue()) === typed; i++) await page.keyboard.press('ControlOrMeta+z'); expect((await area.inputValue()).length).toBeLessThan(typed.length);
});

test('đang gõ ghi chú thì câu đầu tiên tới: bố cục và nhóm hoàn tác còn nguyên', async ({ page }) => {
  await startLive(page); const area = page.locator('#notes-area'); await area.click(); await area.pressSequentially('abc', { delay: 40 }); await say(page, 'Câu đầu.'); await area.pressSequentially('def', { delay: 40 });
  await expect(big(page)).toHaveText('Câu đầu.'); await expect(area).toHaveValue('abcdef'); await page.keyboard.press('ControlOrMeta+z'); await expect(area).toHaveValue('');
});

test('Giảm chuyển động: không sóng, không chuyển động, nhãn và chữ vẫn đổi ngay (check 10)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await startLive(page, { both: true }); const shot = () => page.evaluate(() => document.querySelector<HTMLCanvasElement>('.rl-wave')!.toDataURL());
  await loud(page, 'sys', true); await expect(page.locator('#rl-label')).toHaveText('Others are speaking'); await page.waitForTimeout(300); const a = await shot(); await page.waitForTimeout(1500); expect(await shot()).toBe(a);
  await say(page, 'Câu một.'); await expect(big(page)).toHaveText('Câu một.'); expect(await page.evaluate(() => document.querySelector('.editor.rl')!.getAnimations({ subtree: true }).filter(x => x.playState === 'running' && Number(x.effect!.getTiming().duration) > 1).length)).toBe(0);
});

test('vẽ lại giữa bản ghi, sang màn khác rồi về: câu lớn, hàng chấm còn; thanh nổi ở màn khác vẫn chạy', async ({ page }) => {
  await startLive(page, { both: true }); await say(page, 'Câu đang đứng.'); await page.waitForTimeout(400); const ink = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('.rl-wave')!; return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some(x => x > 0); });
  await page.locator('[data-action="rec-toggle-pause"]').click(); await expect(page.locator('#rl-label')).toHaveText('Paused'); expect(await ink()).toBe(true); await page.locator('[data-action="rec-toggle-pause"]').click(); await expect(big(page)).toHaveText('Câu đang đứng.'); expect(await ink()).toBe(true);
  await loud(page, 'mic', true); await page.locator('.rail-nav a').first().click(); await expect(page.locator('.editor.rl')).toHaveCount(0); await expect(page.locator('html')).not.toHaveClass(/is-rec-live/);
  const bar = () => page.locator('#recbar-root .lvl i').first().evaluate(e => (e as HTMLElement).style.transform); const a = await bar(); await expect.poll(bar).not.toBe(a); expect(await bar()).not.toBe('');
  await page.goBack(); await expect(big(page)).toHaveText('Câu đang đứng.'); expect(await ink()).toBe(true); await expect(page.locator('#rl-label')).toHaveText('You are speaking');
});

test('phím Tab: quay lại, tên, vùng câu, câu gần nhất, mép, ghi chú, thanh ghi; nút nào cũng có tên (check 11)', async ({ page }) => {
  await startLive(page); await say(page, 'Một.'); await page.waitForTimeout(STAY); await say(page, 'Hai.'); await page.waitForTimeout(STAY); await page.locator('.note-back').focus(); const at = () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.id || e.dataset.action || (e.dataset.rlEdge !== undefined ? 'edge' : e.classList.contains('t-line') ? 'line' : e.className); }); const got = [] as string[];
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); got.push(await at()); }
  expect(got.filter(x => !/t-spk|t-time/.test(x)).slice(0, 3)).toEqual(['note-title-input', 'rl-now', 'line']); for (let i = 0; i < 4 && !got.includes('notes-area'); i++) { await page.keyboard.press('Tab'); got.push(await at()); } expect(got.indexOf('edge')).toBeGreaterThan(got.indexOf('line')); expect(got.indexOf('notes-area')).toBe(got.indexOf('edge') + 1);
  const tree = await page.locator('#app').ariaSnapshot(); expect(tree).not.toMatch(/- (button|link)( \[|:|$)/m);
});

test('đang gõ ghi chú mà cửa sổ thu hẹp thành hai tab: vẫn ở ô đang gõ; cảnh báo hiện ở cả hai tab', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 }); await startLive(page); const area = page.locator('#notes-area'); await area.click(); await page.setViewportSize({ width: 360, height: 560 });
  await page.waitForTimeout(300); await expect(area).toBeFocused(); await expect(area).toBeVisible(); await expect(page.locator('.rl-say')).toBeHidden();
  // Micro gửi số 0: cảnh báo của #67
  await page.evaluate(() => (window as any).__loud('mic', true, 0)); const warn = page.locator('.rl [data-mic-warn="zero"]'); await expect(warn).toBeVisible({ timeout: 20_000 }); await expect(area).toBeFocused();
  const clear = () => page.evaluate(() => { const w = document.querySelector('.rl-warn')!.getBoundingClientRect(); const n = document.querySelector('.rl-notes')!.getBoundingClientRect(); const b = document.querySelector('.rec-toolbar')!.getBoundingClientRect(); return w.bottom <= n.top + 1 && n.bottom <= b.top + 1; });
  expect(await clear()).toBe(true); await page.locator('.rl-tabs button').first().click(); await expect(warn).toBeVisible(); await expect(page.locator('.rl-say')).toBeVisible();
});

test('bộ gõ đang ghép chữ thì câu đầu tiên và các câu sau tới: chữ đang ghép còn nguyên, chốt xong đúng một lần', async ({ page }) => {
  await startLive(page); const area = page.locator('#notes-area'); await area.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace');
  const cdp = await page.context().newCDPSession(page); const ime = (text: string) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await ime('t'); await ime('ti'); await say(page, 'Câu đầu tiên.'); await expect(page.locator('.rl.has-said .rl-say')).toHaveText('Câu đầu tiên.'); await expect(area).toHaveValue('ti');
  await ime('tiế'); await say(page, 'Câu thứ hai.'); await expect(page.locator('.rl-say')).toHaveText('Câu thứ hai.'); await expect(area).toHaveValue('tiế');
  await cdp.send('Input.insertText', { text: 'tiếng' }); await expect(area).toHaveValue('tiếng'); await expect(area).toBeFocused();
});

test('im lặng, tạm dừng: không vẽ khung sóng nào; có tiếng: có sóng, tối đa 12 khung mỗi giây (check 13)', async ({ page }) => {
  await page.addInitScript(() => { const w = window as any; w.__waves = 0; const clear = CanvasRenderingContext2D.prototype.clearRect; CanvasRenderingContext2D.prototype.clearRect = function (...a) { if (this.canvas.className === 'rl-wave') w.__waves++; clear.apply(this, a); }; });
  await startLive(page); const drawn = (ms: number) => page.evaluate(async t => { const w = window as any; const from = w.__waves; const at = performance.now(); await new Promise(r => setTimeout(r, t)); return { n: w.__waves - from, secs: (performance.now() - at) / 1000 }; }, ms);
  await page.waitForTimeout(1500); expect((await drawn(3000)).n).toBe(0);
  await loud(page, 'mic', true); await expect(page.locator('#rl-label')).toHaveText('Listening…'); await page.waitForTimeout(300); const on = await drawn(3000); expect(on.n).toBeGreaterThan(5); expect(on.n / on.secs).toBeLessThanOrEqual(12);
  await page.locator('[data-action="rec-toggle-pause"]').click(); await page.waitForTimeout(500); expect((await drawn(2000)).n).toBe(0);
  await page.locator('[data-action="rec-toggle-pause"]').click(); await loud(page, 'mic', false); await page.waitForTimeout(3500); expect((await drawn(3000)).n).toBe(0);
});
