import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { openSide } from './side-tab';
import { reopen } from './strip/meeting';

/* #153: sửa dòng lời thoại, đổi người nói từng dòng, hộp Người nói không cần file ghi âm, tìm và thay, học từ vựng.
   Dữ liệu mẫu English, ghi chú "Product team standup" (5 dòng, không có file ghi âm). */
const STORE_KEY = 'tawny-v1';
const NOTE = 'n-standup-0210';
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
test.use({ viewport: { width: 1280, height: 820 } });

async function openNote(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await reopen(page, '#/note/' + NOTE);
  await openSide(page); await page.locator('#transcript-list .t-line').first().waitFor();
}
const stored = (page: Page) => page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k)!).notes.find((n: any) => n.id === id), [STORE_KEY, NOTE] as const);
const line = (page: Page, i: number) => page.locator(`#transcript-list .t-line[data-i="${i}"]`);
async function axe(page: Page) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const r = await (window as any).axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v: any) => `${v.impact} ${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
  });
}

test('sửa một dòng chỉ bằng bàn phím: Enter mở ô sửa (axe sạch), Enter lưu, lưu bền, ⌘Z hoàn tác', async ({ page }) => {
  await openNote(page);
  await line(page, 0).focus();
  await page.keyboard.press('Enter');
  const field = page.locator('#transcript-list [data-tedit]');
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('role', 'textbox');
  await expect(field).toHaveAccessibleName(/Edit line 1/);
  await expect(page.locator('#sr-live')).toHaveText(/Editing line/);
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Yesterday I shipped the Markdown export API.');
  await page.keyboard.press('Enter');
  await expect(field).toHaveCount(0);
  await expect(line(page, 0)).toBeFocused();
  await expect(line(page, 0)).toContainText('Yesterday I shipped the Markdown export API.');
  await expect(line(page, 0).locator('.t-edited')).toHaveText('edited');
  expect((await stored(page)).transcript[0]).toEqual(['minh', 'Yesterday I shipped the Markdown export API.', null, null, 1]);
  // Xuất TXT dùng chữ đã sửa
  await page.locator('[data-action="open-share"]').click(); await page.getByRole('menuitem', { name: 'Other files' }).click();
  const dl = page.waitForEvent('download'); await page.locator('[role="menu"] [data-action="export-txt"]').click();
  const txt = await (await dl).createReadStream().then(async s => { let b = ''; for await (const c of s!) b += c; return b; });
  expect(txt).toContain('Yesterday I shipped the Markdown export API.');
  await page.keyboard.press('Escape');
  // Tải lại: chữ mới còn; ⌘Z hoàn tác khi thông báo còn hiện
  await page.reload(); await openSide(page); await expect(line(page, 0)).toContainText('Yesterday I shipped');
  await line(page, 1).focus(); await page.keyboard.press('Enter');
  await page.keyboard.press('End'); await page.keyboard.type(' Two versions.'); await page.keyboard.press('Enter');
  await expect(line(page, 1)).toContainText('Two versions.');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(line(page, 1)).not.toContainText('Two versions.');
  expect((await stored(page)).transcript[1][1]).not.toContain('Two versions.');
});

test('Esc huỷ sửa; Space không mở ô sửa', async ({ page }) => {
  await openNote(page);
  await line(page, 2).focus(); await page.keyboard.press('Enter');
  await page.keyboard.type('Không lưu');
  await page.keyboard.press('Escape');
  await expect(page.locator('#transcript-list [data-tedit]')).toHaveCount(0);
  await expect(line(page, 2)).toBeFocused();
  await expect(line(page, 2)).not.toContainText('Không lưu');
  await page.keyboard.press(' ');
  await expect(page.locator('#transcript-list [data-tedit]')).toHaveCount(0);
});

for (const lang of ['en', 'vi'] as const) for (const width of [1280, 360]) {
  test(`menu người nói hiện đủ chữ, kể cả tên dài 40 ký tự (#300): ${width}px ${lang}`, async ({ page }) => {
    await openNote(page);
    const long = 'Nguyễn Hoàng Phương Anh (đối tác Hà Nội)';
    await page.evaluate(([k, id, l, name]) => {
      const s = JSON.parse(localStorage.getItem(k)!); s.settings.uiLang = l;
      const n = s.notes.find((x: any) => x.id === id); n.speakers = { ...(n.speakers || {}), 'u-long': name }; n.transcript[1][0] = 'u-long';
      localStorage.setItem(k, JSON.stringify(s));
    }, [STORE_KEY, NOTE, lang, long] as const);
    await page.setViewportSize({ width, height: 820 }); await page.reload();
    await openSide(page);
    await line(page, 0).locator('[data-action="t-speaker"]').click();
    const whole = async (level: number, texts: string[]) => {
      const menu = page.locator(`.menu[role="menu"][data-level="${level}"]`); await expect(menu).toBeVisible();
      for (const text of texts) await expect(menu.locator('.menu-item-text').filter({ hasText: text })).toHaveCount(1);
      expect(await menu.locator('.menu-item-text').evaluateAll(els => els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent))).toEqual([]);
      const b = (await menu.boundingBox())!; expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(width);
    };
    const run = lang === 'vi' ? 'Áp dụng cho các dòng tiếp theo của người này' : 'Apply to following lines by this speaker';
    await whole(0, [run, long]);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/speaker-menu-${width}-${lang}.png` });
    await page.locator('.menu[data-level="0"] > [aria-haspopup="menu"]').click();
    await whole(1, [long]);
  });
}

test('đổi người nói một dòng; phím S và Người nói mới… (dãy liền sau: tests/unit/transcript-edit.test.ts)', async ({ page }) => {
  await openNote(page);
  await line(page, 2).locator('[data-action="t-speaker"]').click();
  await page.locator('[role="menu"] [data-action="t-spk-set"][data-who="minh"]').click();
  expect((await stored(page)).transcript.map((l: any) => l[0])).toEqual(['minh', 'thu', 'minh', 'me', 'quan']);
  // Phím S trên dòng đang focus mở menu; Người nói mới… áp cho dòng này
  await line(page, 4).focus(); await page.keyboard.press('s');
  await page.locator('[role="menu"] [data-action="t-spk-new"]').click();
  await page.locator('#t-spk-name').fill('Hana');
  await page.keyboard.press('Enter');
  await expect(line(page, 4).locator('.t-spk')).toHaveText('Hana');
  const n = await stored(page);
  expect(n.transcript[4][0]).toMatch(/^u-/); expect(n.speakers[n.transcript[4][0]]).toBe('Hana');
  expect(n.transcript.slice(0, 4).map((l: any) => l[0])).toEqual(['minh', 'thu', 'minh', 'me']);
});

test('hộp Người nói mở được trên ghi chú không có file ghi âm', async ({ page }) => {
  await openNote(page);
  expect((await stored(page)).audio).toBeUndefined();
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await page.locator('[role="menu"] [data-action="open-speakers"]').click();
  await page.locator('#spk-thu').fill('Mia Tran');
  await page.locator('[data-action="speakers-save"]').click();
  await expect(line(page, 1).locator('.t-spk')).toHaveText('Mia Tran');
  expect((await stored(page)).speakers.thu).toBe('Mia Tran');
});

test('⌘F: tìm không dấu, Thay tất cả, Hoàn tác, Thêm vào từ vựng (axe sạch)', async ({ page }) => {
  await openNote(page);
  await page.locator('.mt-tabs [data-value="mine"]').click();
  await page.locator('#notes-area').click();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(page.locator('#t-find-q')).toBeFocused();
  await page.keyboard.type('hannah');
  await expect(page.locator('.t-find-count')).toHaveText('1/2');
  await expect(page.locator('#transcript-list mark')).toHaveCount(2);
  expect(await axe(page)).toEqual([]);
  await page.locator('#t-find-rep').fill('Hana');
  await page.locator('[data-action="t-replace-all"]').click();
  await expect(page.locator('#transcript-list')).not.toContainText('Hannah');
  await expect(page.locator('#transcript-list')).toContainText("Hana's machine");
  await page.locator('#toast-root [data-toast-undo]').last().click();
  await expect(page.locator('#transcript-list mark')).toHaveCount(2);
  await page.locator('[data-action="t-replace-all"]').click();
  // Nhãn "edited", gợi ý từ vựng, dòng khớp đang chọn: axe sạch (tương phản) ở cả sáng và tối
  await expect(page.locator('[data-action="t-vocab-add"]')).toBeVisible();
  await expect(page.locator('#transcript-list .t-edited')).toHaveCount(2);
  await page.locator('#toast-root .toast').evaluateAll(ts => ts.forEach(t => t.remove()));
  expect(await axe(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.locator('#toast-root .toast').evaluateAll(ts => ts.forEach(t => t.remove()));
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme || document.documentElement.className)).toMatch(/dark/);
  expect(await axe(page)).toEqual([]);
  await page.locator('[data-action="t-vocab-add"]').click();
  expect((await page.evaluate(k => JSON.parse(localStorage.getItem(k)!).settings.recording.vocab, STORE_KEY))).toBe('Hana');
  await page.locator('#t-find-q').focus(); await page.keyboard.press('Escape');
  await expect(page.locator('#t-find')).toHaveCount(0);
});

test('sửa hơn 2 dòng sau khi có tóm tắt: tab Tóm tắt nhắc tóm tắt lại', async ({ page }) => {
  await openNote(page);
  for (const i of [0, 1, 2]) { await line(page, i).focus(); await page.keyboard.press('Enter'); await page.keyboard.type(' x'); await page.keyboard.press('Enter'); }
  await page.locator('.mt-tabs [data-value="enhanced"]').click();
  await expect(page.locator('[data-action="t-stale-redo"]')).toBeVisible();
  expect(await axe(page)).toEqual([]);
});
