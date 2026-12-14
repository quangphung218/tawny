import { expect, test, type Page } from '@playwright/test';

/* #233: gõ vào ghi chú trống làm nút chính đổi (Ghi âm ↔ Tóm tắt). Thanh công cụ phải sửa tại chỗ, không gỡ node nào trong lúc
   gõ: gỡ node làm Chromium đóng nhóm hoàn tác, ⌘Z chỉ bỏ phần gõ sau chữ đầu. ⌘Z trong ô ghi chú phải bỏ đúng cụm như một ô
   <textarea> thường nhận cùng chuỗi phím: ở ghi chú mới, ghi chú vừa xoá hết chữ, và khi gõ tiếng Việt bằng bộ gõ (composition).
   Ô thường là chuẩn so sánh vì chính Chromium gộp phím đầu sau khi xoá vùng chọn vào bước xoá. */
const STORE_KEY = 'tawny-v1';

async function openNew(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem a11y.spec.ts)
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.onboarded = true; s.settings.uiLang = 'en'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.goto('/#/new');
  await page.reload();
  await expect(area(page)).toBeVisible();
}
const area = (page: Page) => page.locator('#notes-area');
const enhance = (page: Page) => page.locator('.note-crumb > .toolbar [data-action="enhance"]:not([hidden])');
const recPrimary = (page: Page) => page.locator('.note-crumb > .toolbar [data-action="rec-start"].btn-primary');

/** Một bước: phím, gõ chữ, chuỗi composition của bộ gõ rồi chốt, hay 'snap' (ghi lại chữ trong ô) */
type Step = { press: string } | { type: string } | { ime: string[] } | 'snap';
/** Chạy các bước trên ô `sel` (focus bằng click, con trỏ cuối ô), trả chữ trong ô tại mỗi 'snap' */
async function run(page: Page, sel: string, steps: Step[]) {
  await page.locator(sel).click();
  await page.locator(sel).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  const cdp = await page.context().newCDPSession(page);
  const out: string[] = [];
  for (const s of steps) {
    if (s === 'snap') out.push(await page.locator(sel).inputValue());
    else if ('press' in s) await page.keyboard.press(s.press);
    else if ('type' in s) await page.keyboard.type(s.type);
    else {
      for (const c of s.ime) await cdp.send('Input.imeSetComposition', { text: c, selectionStart: c.length, selectionEnd: c.length });
      await cdp.send('Input.insertText', { text: s.ime[s.ime.length - 1] });
    }
  }
  await cdp.detach();
  return out;
}
/** Chạy cùng các bước trên ô ghi chú và trên một <textarea> thường có cùng chữ ban đầu, gắn ngay sau ô ghi chú */
async function vsPlain(page: Page, steps: Step[]) {
  const init = await area(page).inputValue();
  const app = await run(page, '#notes-area', steps);
  await page.evaluate(v => { const t = document.createElement('textarea'); t.id = 'plain-ta'; t.value = v; document.querySelector('#notes-area')!.after(t); }, init);
  const plain = await run(page, '#plain-ta', steps);
  return { app, plain };
}

test('UNDO-01 ghi chú mới: gõ một cụm rồi ⌘Z bỏ cả cụm; nút chính vẫn đổi Ghi âm → Tóm tắt', async ({ page }) => {
  await openNew(page);
  const before = await area(page).inputValue();
  await expect(recPrimary(page)).toHaveCount(1);
  await area(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('hello world');
  await expect(enhance(page)).toHaveCount(1); // thanh công cụ đã đổi trong lúc gõ
  await expect(recPrimary(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(area(page)).toHaveValue(before);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(area(page)).toHaveValue(before + 'hello world');
});

test('UNDO-02 xoá hết chữ, gõ lại, xoá hết lần nữa: ⌘Z và ⌘⇧Z bỏ và gõ lại đúng như ô <textarea> thường', async ({ page }) => {
  await openNew(page);
  const { app, plain } = await vsPlain(page, [
    { press: 'ControlOrMeta+a' }, { press: 'Delete' }, { type: 'hello world' }, 'snap',
    { press: 'ControlOrMeta+z' }, 'snap', { press: 'ControlOrMeta+z' }, 'snap', { press: 'ControlOrMeta+Shift+z' }, 'snap',
    // Có chữ → rỗng (nút Tóm tắt ẩn đi) → gõ lại
    { press: 'ControlOrMeta+a' }, { press: 'Backspace' }, 'snap', { type: 'again' }, { press: 'ControlOrMeta+z' }, 'snap',
  ]);
  expect(app[0]).toBe('hello world');
  expect(app).toEqual(plain);
});

test('UNDO-03 gõ tiếng Việt bằng bộ gõ (composition) vào ghi chú rỗng: chữ có dấu đúng, ⌘Z giống ô <textarea> thường', async ({ page }) => {
  await openNew(page);
  // Bộ gõ Telex: "vieejt" hiện dần thành "việt" trong lúc compose rồi chốt; sau đó gõ tiếp một từ nữa
  const { app, plain } = await vsPlain(page, [
    { press: 'ControlOrMeta+a' }, { press: 'Delete' }, { press: 'ArrowLeft' },
    { ime: ['v', 'vi', 'vie', 'viê', 'viêj', 'việt'] }, 'snap', { type: ' ' }, { ime: ['n', 'na', 'nam'] }, 'snap',
    { press: 'ControlOrMeta+z' }, 'snap', { press: 'ControlOrMeta+z' }, 'snap',
  ]);
  expect(app[0]).toBe('việt'.normalize('NFC'));
  expect(app[1]).toBe('việt nam');
  expect(app).toEqual(plain);
});

test('UNDO-04 ghi chú mới, gõ tiếng Việt bằng bộ gõ: ⌘Z bỏ cả từ vừa chốt, không còn chữ cái đầu', async ({ page }) => {
  await openNew(page);
  const before = await area(page).inputValue();
  const out = await run(page, '#notes-area', [{ ime: ['đ', 'đư', 'đươ', 'được'] }, 'snap', { press: 'ControlOrMeta+z' }, 'snap']);
  await expect(enhance(page)).toHaveCount(0); // ⌘Z về ghi chú trống: thanh công cụ đổi lại, Tóm tắt ẩn
  expect(out).toEqual([before + 'được', before]);
});

test('UNDO-05 trong một lượt gõ, xoá lùi về ghi chú trống (nút Tóm tắt ẩn) rồi gõ tiếp: hoàn tác và làm lại như ô <textarea> thường', async ({ page }) => {
  await openNew(page);
  const { app, plain } = await vsPlain(page, [
    { type: 'ab' }, { press: 'Backspace' }, { press: 'Backspace' }, { type: 'hello' }, 'snap',
    { press: 'ControlOrMeta+z' }, 'snap', { press: 'ControlOrMeta+z' }, 'snap', { press: 'ControlOrMeta+Shift+z' }, 'snap',
  ]);
  expect(app[0]).toMatch(/hello$/);
  expect(app).toEqual(plain);
});

test('UNDO-06 ghi chú có file ghi âm, chưa có lời thoại: gõ chữ đầu (Tóm tắt hết bị khoá) rồi ⌘Z như ô <textarea> thường', async ({ page }) => {
  await openNew(page);
  // Ghi chú vừa ghi xong, đang chép lời: có audio, chưa có lời thoại, ô ghi chú trống. Nút Tóm tắt khoá, có dòng sr-only "cần nội dung".
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    const id = decodeURIComponent(location.hash.split('/').pop() || '');
    const n = s.notes.find((x: any) => x.id === id) || s.notes[0];
    n.audio = { id: 'a-undo-06', mime: 'audio/webm', size: 1, duration: 1, createdAt: Date.now() }; n.raw = ''; n.transcript = [];
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(area(page)).toBeVisible();
  await expect(page.locator('.note-crumb > .toolbar [data-action="enhance"][aria-disabled="true"]')).toHaveCount(1);
  const { app, plain } = await vsPlain(page, [{ type: 'hello world' }, 'snap', { press: 'ControlOrMeta+z' }, 'snap']);
  expect(app[0]).toMatch(/hello world$/);
  expect(app).toEqual(plain);
});
