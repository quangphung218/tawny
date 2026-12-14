import { expect, test, type Page } from '@playwright/test';
import { editStore, launchApp, STORE_KEY, todayAt, type Launched } from './launch';

/* Màn ghi chú trên vỏ Electron:
   #230 ảnh và sơ đồ trong ghi chú còn hiện sau khi thêm nhãn, đổi thư mục, bấm lại tab Ghi chú của tôi đang mở.
   #233 ⌘Z sau khi gõ vào ghi chú trống xoá cả chữ vừa gõ trong một bước; nút chính vẫn đổi Ghi âm ↔ Tóm tắt.
   #236 tab Phân tích không bị cắt ở 1280×820 khi có nút chọn phiên bản; tiêu đề không bị cắt ở 360 px. */
test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;
const NOTE = 'n-1on1-minh';

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp({ now: todayAt(10, 0) });
  page = run.page;
});
test.afterAll(async () => { await run?.close(); });

async function sizeWindow(width: number, height: number) {
  await run.app.evaluate(({ BrowserWindow }, [w, h]) => { BrowserWindow.getAllWindows().find(x => x.isVisible())!.setSize(w, h); }, [width, height]);
  await expect.poll(() => page.evaluate(() => window.outerWidth)).toBe(width);
}
async function openNote(id: string) {
  await page.evaluate(h => { location.hash = h; }, '#/note/' + id);
  await expect(page.locator('#note-title-input')).toBeVisible();
}
/** Dán một ảnh PNG vào ô ghi chú như ⌘V */
async function pasteImage() {
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d')!; g.fillStyle = '#c33'; g.fillRect(0, 0, 40, 30);
    const blob: Blob = await new Promise(r => c.toBlob(b => r(b!), 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'whiteboard.png', { type: 'image/png' }));
    const el = document.querySelector('#notes-area') as HTMLTextAreaElement; el.focus(); el.setSelectionRange(el.value.length, el.value.length);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
}
/** Ảnh trong khung xem trước: có src và đã tải được (không phải ảnh vỡ); sơ đồ còn hình */
const media = () => page.evaluate(() => {
  const img = document.querySelector('.media-preview img[data-media-id]') as HTMLImageElement | null;
  return { src: !!img && !!img.getAttribute('src'), width: img ? img.naturalWidth : -1, diagram: !!document.querySelector('.media-preview .mermaid-box svg') };
});
const intact = { src: true, width: 40, diagram: true };

test('#230 ảnh và sơ đồ còn hiện sau thêm nhãn, đổi thư mục, bấm lại tab đang mở', async () => {
  await sizeWindow(1280, 820);
  await openNote(NOTE);
  const area = page.locator('#notes-area');
  await area.click(); await page.keyboard.press('ControlOrMeta+End');
  await area.pressSequentially('\n```mermaid\ngraph TD\nA[Plan] --> B[Ship]\n```\n');
  await pasteImage();
  await expect.poll(media, { timeout: 15_000 }).toEqual(intact);

  // Thêm nhãn
  await page.locator(`[data-action="add-tag"][data-note="${NOTE}"]`).click();
  await page.locator('[data-tag-edit]').fill('demo');
  await page.locator('[data-tag-edit]').press('Enter');
  await expect(page.locator('#view .meta-row')).toContainText('demo');
  await expect.poll(media, { timeout: 5_000 }).toEqual(intact);

  // Đổi thư mục
  const other = await page.evaluate(() => { const s = document.querySelector('#folder-select') as HTMLSelectElement; return Array.from(s.options).find(o => o.value && !o.selected)!.value; });
  await page.locator('#folder-select').selectOption(other, { force: true });
  await expect.poll(() => page.evaluate(([k, id]) => (window as any).tawny.notes.load().notes.find((n: any) => n.id === id)?.folder, [STORE_KEY, NOTE])).toBe(other);
  await expect.poll(media, { timeout: 5_000 }).toEqual(intact);

  // Bấm tab Ghi chú của tôi đang mở
  await page.locator('[data-action="note-tab"][data-value="mine"]').click();
  await expect.poll(media, { timeout: 5_000 }).toEqual(intact);
});

test('#233 ghi chú trống: gõ "hello world", ⌘Z một lần thì trống; nút chính Ghi âm ↔ Tóm tắt', async () => {
  // Ghi chú trống thật (raw rỗng). Không dựng bằng ⌘A rồi Delete trên ghi chú có khung mục: Chromium tự gộp lần xoá đó với chữ gõ
  // đầu tiên thành một bước hoàn tác (textarea trơn cũng vậy), nên ⌘Z đầu vẫn để lại chữ đầu, không phải do app.
  await editStore(page, s => { const n = s.notes.find((x: any) => x.id === 'n-canhan'); Object.assign(n, { raw: '', transcript: [], enhanced: null, versions: undefined, audio: undefined }); });
  await page.evaluate(() => { (window as any).__tawnyReloading = true; });
  await page.reload();
  await page.waitForFunction(() => !!document.querySelector('#view')?.firstElementChild);
  await openNote('n-canhan');
  const area = page.locator('#notes-area');
  await expect(area).toHaveValue('');
  await area.click();
  const primary = page.locator('.note-crumb > .toolbar .btn-primary:not([hidden])');
  await expect(primary).toHaveAttribute('data-action', 'rec-start');
  await page.keyboard.type('hello world');
  await expect(area).toHaveValue('hello world');
  await expect(primary).toHaveAttribute('data-action', 'enhance');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(area).toHaveValue('');
  await expect(primary).toHaveAttribute('data-action', 'rec-start');
  // ⌘⇧Z làm lại cả từ
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(area).toHaveValue('hello world');
  await expect(primary).toHaveAttribute('data-action', 'enhance');
});

test('#236 1280×820: tab Phân tích hiện đủ khi có nút chọn phiên bản; tiêu đề không bị cắt ở 360 px', async () => {
  await editStore(page, s => {
    const n = s.notes.find((x: any) => x.id === 'n-standup-0210');
    n.title = 'Falcon weekly planning!';
    n.versions = [{ id: 'v1', at: 0, provider: null, model: '', seconds: 0, sample: true, edited: false, data: null }, { id: 'v2', at: Date.now(), provider: 'local', model: '', seconds: 1, sample: false, edited: false, data: null }];
    n.vActive = 'v2';
  });
  await page.evaluate(() => { (window as any).__tawnyReloading = true; });
  await page.reload();
  await page.waitForFunction(() => !!document.querySelector('#view')?.firstElementChild);
  await sizeWindow(1280, 820);
  await openNote('n-standup-0210');
  await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
  await expect(page.locator('.ver-pick')).toBeVisible();
  const tabs = await page.evaluate(() => {
    const row = document.querySelector('.pane-notes .tabs') as HTMLElement; const a = row.querySelector('[data-value="analysis"]') as HTMLElement;
    const r = row.getBoundingClientRect(); const b = a.getBoundingClientRect(); const p = (document.querySelector('.ver-pick') as HTMLElement).getBoundingClientRect();
    return { clipped: row.scrollWidth > row.clientWidth + 1 || b.right > r.right + 1, overlap: p.top < b.bottom - 1 && p.left < b.right - 1 };
  });
  expect(tabs).toEqual({ clipped: false, overlap: false });

  await sizeWindow(360, 560);
  await page.locator('[data-action="note-tab"][data-value="mine"]').click();
  const title = await page.evaluate(() => {
    const t = document.querySelector('#note-title-input') as HTMLTextAreaElement;
    // Chromium tính scrollHeight của textarea thêm phần đệm (80 so với clientHeight 76 khi chữ vừa khít): so với offsetHeight
    return { value: t.value, tag: t.tagName, clippedX: t.scrollWidth > t.clientWidth + 1, clippedY: t.scrollHeight > t.offsetHeight, lines: Math.round(t.clientHeight / parseFloat(getComputedStyle(t).lineHeight)) };
  });
  expect(title).toMatchObject({ value: 'Falcon weekly planning!', tag: 'TEXTAREA', clippedX: false, clippedY: false });
  expect(title.lines).toBeGreaterThanOrEqual(2);
});
