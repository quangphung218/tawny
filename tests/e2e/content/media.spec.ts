import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, LLM_READY, OLLAMA_URL, STORE_KEY, captureFromMenu, noteOf, openApp, recordFor, recordFromHome } from '../recording/helpers';

/* #58 Ảnh, ảnh chụp màn hình và sơ đồ trong ghi chú. Ảnh tạo bằng canvas trong trang; dán và thả gửi đúng sự kiện
   paste/drop với DataTransfer chứa file như khi người dùng ⌘V hay kéo file vào. */

test.use({ permissions: ['microphone'], launchOptions: { args: [...FAKE_MEDIA_ARGS, '--auto-select-desktop-capture-source=Entire screen'] } });

const NOTE = 'n-1on1-minh';
const area = (page: Page) => page.locator('#notes-area');
const previewImgs = (page: Page) => page.locator('.media-preview img[data-media-id]');

/** Gửi một ảnh PNG w×h vào ô ghi chú bằng sự kiện paste hoặc drop */
async function sendImage(page: Page, how: 'paste' | 'drop', { w = 40, h = 30, name = 'whiteboard.png', type = 'image/png' } = {}) {
  await page.evaluate(async ({ how, w, h, name, type }) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!; g.fillStyle = '#c33'; g.fillRect(0, 0, w, h);
    const blob: Blob = await new Promise(r => c.toBlob(b => r(b!), type === 'image/gif' ? 'image/png' : type));
    const dt = new DataTransfer(); dt.items.add(new File([blob], name, { type }));
    const el = document.querySelector('#notes-area') as HTMLTextAreaElement;
    el.focus(); el.setSelectionRange(el.value.length, el.value.length);
    el.dispatchEvent(how === 'paste' ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, { how, w, h, name, type });
}
const mediaCount = (page: Page) => page.evaluate(() => new Promise<number>(res => {
  const r = indexedDB.open('tawny-media', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
  r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').count(); q.onsuccess = () => { r.result.close(); res(q.result); }; };
}));
/** Bấm nút xoá của hộp xác nhận. Chuột còn nằm đúng chỗ nút vừa hiện (mục menu vừa bấm) thì transition hover của nút
    không chạy hết khi giờ bị đóng băng, Playwright chờ "stable" mãi: đưa chuột ra chỗ khác trước. */
async function confirmDanger(page: Page) { await page.mouse.move(1, 1); await page.locator('.modal [data-action="confirm-ok"]').click(); }
const loaded = (page: Page) => previewImgs(page).evaluateAll(imgs => imgs.map(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth));

test('MED-01 dán ảnh PNG: lưu, chèn link tại con trỏ, hiện trong khung xem trước, còn sau khi tải lại', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await expect(page.locator('.media-preview')).toHaveCount(0);
  await sendImage(page, 'paste');
  await expect(area(page)).toHaveValue(/!\[whiteboard\]\(media:m-[a-z0-9]+\)\n$/);
  await expect(previewImgs(page)).toHaveCount(1);
  await expect.poll(() => loaded(page)).toEqual([40]);
  await expect(page.locator('#toast-root .toast', { hasText: 'Image added to the note.' })).toBeVisible();
  expect(await mediaCount(page)).toBe(1);
  await page.reload();
  await expect.poll(() => loaded(page)).toEqual([40]);
  expect((await noteOf(page, NOTE)).raw).toMatch(/media:m-/);
});

test('MED-02 kéo thả ảnh JPEG lớn: thu nhỏ còn cạnh dài 2560 px; file không phải PNG/JPEG bị từ chối', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await sendImage(page, 'drop', { w: 3000, h: 1500, name: 'big.jpg', type: 'image/jpeg' });
  await expect.poll(() => loaded(page)).toEqual([2560]);
  await sendImage(page, 'drop', { name: 'anim.gif', type: 'image/gif' });
  await expect(page.locator('#toast-root .toast', { hasText: 'Only PNG and JPEG images can be added.' })).toBeVisible();
  expect(await mediaCount(page)).toBe(1);
});

test('MED-03 khối mermaid được vẽ thành sơ đồ trong khung xem trước; khối sai cú pháp báo không vẽ được', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await area(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await area(page).pressSequentially('\n```mermaid\ngraph TD\nA[Plan] --> B[Ship]\n```\n');
  await expect(page.locator('.mermaid-box svg')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.mermaid-box svg')).toContainText('Ship');
  await area(page).pressSequentially('```mermaid\nthis is not a diagram\n```\n');
  await expect(page.locator('.mermaid-box.is-failed')).toHaveText('Could not draw this diagram.', { timeout: 15_000 });
  // Gõ chữ thường không vẽ lại sơ đồ
  const svg = await page.locator('.mermaid-box svg').first().elementHandle();
  await area(page).pressSequentially('more text');
  expect(await svg!.evaluate(el => el.isConnected)).toBe(true);
});

test('MED-18 mermaid 12 vẽ như mermaid 11 (dagre, classic, theme default) và vẫn strict: nhãn không thành HTML, directive không nới securityLevel (#256)', async ({ page }) => {
  // Mermaid 12 đổi mặc định sang ELK + look neo + theme redux-color; app đặt lại dagre/classic để sơ đồ cũ không đổi hình.
  const elk: string[] = [];
  page.on('request', r => { if (/\/elk-[^/]*\.js/.test(r.url())) elk.push(r.url()); });
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await area(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  // Đúng hai loại sơ đồ prompt "Vẽ sơ đồ" xin (src/i18n/*/prompts.ts diagramSystem): graph TD có nhãn ngoặc kép, sequenceDiagram
  await area(page).fill(await area(page).inputValue() + [
    '', '```mermaid', 'graph TD', 'A["Plan, then review"] --> B{Ship?}', 'B -->|yes| C[Ship]', '```',
    '```mermaid', 'sequenceDiagram', 'Lan->>Minh: Draft ready?', 'Minh-->>Lan: Yes', '```',
    '```mermaid', '%%{init: {"securityLevel": "loose"}}%%', 'graph TD',
    'X["<img src=x onerror=window.__mmdXss=1>"] --> Y["<b>bold</b><script>window.__mmdXss=2</script>"]',
    'click X href "javascript:window.__mmdXss=3"', '```', ''].join('\n'));
  const boxes = page.locator('.mermaid-box');
  await expect(boxes).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(boxes.nth(i).locator('svg')).toBeVisible({ timeout: 15_000 });
  await expect(boxes.nth(0).locator('svg')).toContainText('Plan, then review');
  await expect(boxes.nth(1).locator('svg')).toContainText('Draft ready?');
  // Giao diện cũ: không nút nào vẽ theo look neo, nút flowchart tô màu #ECECFF của theme default, không tải chunk ELK
  expect(await page.locator('.mermaid-box [data-look="neo"]').count()).toBe(0);
  expect(await boxes.nth(0).locator('[data-look="classic"]').count()).toBeGreaterThan(0);
  expect(await boxes.nth(0).locator('svg').getAttribute('data-layout-fallback')).toBeNull();
  const fill = await boxes.nth(0).locator('.node rect, .node path').first().evaluate(el => getComputedStyle(el).fill);
  expect(fill).toBe('rgb(236, 236, 255)');
  expect(elk).toEqual([]);
  // strict (như mermaid 11): DOMPurify bỏ thuộc tính on*, thẻ script; click không thành link; không script nào chạy
  const evil = boxes.nth(2);
  await expect(evil.locator('svg')).toContainText('bold');
  expect(await evil.locator('[onerror], [onload], [onclick], script, iframe, a[href], a[*|href]').count()).toBe(0);
  expect(await page.evaluate(() => (window as any).__mmdXss)).toBeUndefined();
});

test('MED-04 xuất Markdown kèm ảnh: zip có note.md với link tương đối và file ảnh', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await page.locator('[data-action="open-share"]').click();
  await expect(page.locator('[role="menu"] [data-action="export-zip"]')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await sendImage(page, 'paste');
  await expect(previewImgs(page)).toHaveCount(1);
  await page.locator('[data-action="open-share"]').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[role="menu"] [data-action="export-zip"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/\.zip$/);
  const zip = await readFile((await dl.path())!);
  const text = zip.toString('latin1');
  expect(zip.readUInt32LE(0)).toBe(0x04034b50);
  expect(text).toContain('note.md');
  const asset = /assets\/m-[a-z0-9]+\.png/.exec(text)![0];
  expect(text).toContain(`![whiteboard](${asset})`);
  expect(text).toContain('\x89PNG');
});

test('MED-05 xoá ghi chú xoá ảnh của nó; ảnh bản sao còn dùng thì giữ; Cài đặt hiện số ảnh và xoá được', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await sendImage(page, 'paste');
  await expect(previewImgs(page)).toHaveCount(1);
  await page.goto('/#/settings');
  await expect(page.locator('[data-media-usage]')).toHaveText(/^1 image · \d+ KB\. /);
  // Nhân bản rồi xoá bản gốc: ảnh còn vì bản sao còn dùng
  await page.goto('/#/note/' + NOTE);
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[role="menu"] [data-action="duplicate-note"]').click();
  await expect(page).not.toHaveURL(new RegExp(NOTE));
  const copyId = await page.evaluate(() => location.hash.split('/').pop());
  await page.goto('/#/note/' + NOTE);
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[role="menu"] [data-action="delete-note"]').click();
  await confirmDanger(page);
  await expect(page).toHaveURL(/#\/notes/);
  await page.waitForTimeout(300);
  expect(await mediaCount(page)).toBe(1);
  // Xoá bản sao: không còn ghi chú nào dùng ảnh
  await page.goto('/#/note/' + copyId);
  await expect.poll(() => loaded(page)).toEqual([40]);
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[role="menu"] [data-action="delete-note"]').click();
  await confirmDanger(page);
  await expect.poll(() => mediaCount(page)).toBe(0);
});

test('MED-06 Cài đặt › Xoá ảnh xoá cả kho; link trong chữ giữ, khung xem trước báo không tìm thấy ảnh', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await sendImage(page, 'paste');
  await expect(previewImgs(page)).toHaveCount(1);
  await page.goto('/#/settings');
  await page.locator('[data-action="media-clear"]').click();
  await confirmDanger(page);
  await expect.poll(() => mediaCount(page)).toBe(0);
  await page.goto('/#/note/' + NOTE);
  await expect(page.locator('.media-preview .media-missing')).toHaveText('Image not found.');
  expect((await noteOf(page, NOTE)).raw).toMatch(/media:m-/);
});

test('MED-07 chụp màn hình khi đang ghi: lưu ảnh kèm mốc giây của bản ghi, hiện trong khung xem trước', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  const id = await recordFromHome(page);
  await recordFor(page, 2);
  await captureFromMenu(page, 'media-shot');
  await expect(page.locator('#toast-root .toast', { hasText: /Screenshot saved at 00:0\d\./ })).toBeVisible({ timeout: 10_000 });
  const n = await page.evaluate(({ k, id }) => JSON.parse(localStorage.getItem(k) as string).notes.find((x: any) => x.id === id), { k: STORE_KEY, id });
  expect(n.shots).toHaveLength(1);
  expect(n.shots[0].t).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.media-preview .media-shot img')).toHaveCount(1);
  expect(await mediaCount(page)).toBe(1);
});

/** Kéo file vào ô ghi chú tay như người dùng: dragenter, dragover, drop đều bắn trên #notes-area và nổi lên window */
async function dragOnNotes(page: Page, file: { name: string; type: string; bytes: number[] }) {
  await page.evaluate(f => {
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
    const el = document.querySelector('#notes-area')!;
    for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, file);
}
/** WAV 0,1 giây im lặng */
const WAV = (() => { const n = 800; const b = new Uint8Array(44 + n); const v = new DataView(b.buffer); const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44); return [...b]; })();

test('MED-08 thả ảnh vào ô ghi chú: thành ảnh của ghi chú, không bị nhập như file ghi âm; vùng thả file ẩn đi', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  const png = await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 8; c.height = 8; const b: Blob = await new Promise(r => c.toBlob(x => r(x!), 'image/png')); return [...new Uint8Array(await b.arrayBuffer())]; });
  // Ghi mọi thông báo hiện ra (thông báo sau có thể thay thông báo trước)
  await page.evaluate(() => { const w = window as any; w.__toasts = []; new MutationObserver(() => document.querySelectorAll('#toast-root .toast').forEach(t => { if (!w.__toasts.includes(t.textContent)) w.__toasts.push(t.textContent); })).observe(document.querySelector('#toast-root')!, { childList: true, subtree: true, characterData: true }); });
  await dragOnNotes(page, { name: 'sketch.png', type: 'image/png', bytes: png });
  await expect(previewImgs(page)).toHaveCount(1);
  await expect(page.locator('#drop-root')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__toasts.join(' | '))).toContain('Image added to the note.');
  expect(await page.evaluate(() => (window as any).__toasts.join(' | '))).not.toMatch(/audio/i);
  expect((await noteOf(page, NOTE)).audio).toBeUndefined();
});

test('MED-09 thả file ghi âm vào ô ghi chú: vẫn đi đường nhập file ghi âm (hỏi ghi đè hoặc gắn vào ghi chú), không thành ảnh', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await dragOnNotes(page, { name: 'call.wav', type: 'audio/wav', bytes: WAV });
  await expect(page.locator('#toast-root')).not.toContainText('Only PNG and JPEG images can be added.');
  // Ghi chú mẫu đã có lời thoại: nhập file hỏi ghi đè (như nút Tải file lên)
  await expect(page.locator('#modal-root .modal')).toBeVisible();
  expect(await mediaCount(page)).toBe(0);
});

test('MED-10 dán clipboard có cả chữ và ảnh (ô bảng copy từ Excel, Numbers): để trình duyệt dán chữ, không thêm ảnh', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  const prevented = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 8; c.height = 8;
    const b: Blob = await new Promise(r => c.toBlob(x => r(x!), 'image/png'));
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Quý\tDoanh thu\nQ1\t120');
    dt.items.add(new File([b], 'image.png', { type: 'image/png' }));
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.querySelector('#notes-area')!.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await page.waitForTimeout(300);
  expect(await mediaCount(page)).toBe(0);
  await expect(previewImgs(page)).toHaveCount(0);
  await expect(area(page)).not.toHaveValue(/media:/);
});

/* ---------- #58 phần còn lại: sao lưu kèm ảnh, PDF có ảnh, Vẽ sơ đồ, quay màn hình ---------- */
const toastHas = (page: Page, text: string | RegExp) => page.locator('#toast-root .toast', { hasText: text });
const imgId = async (page: Page) => /media:(m-[a-z0-9]+)/.exec((await noteOf(page, NOTE)).raw)![1];

test('MED-11 sao lưu kèm ảnh; khôi phục ghi ảnh vào máy và hiện ngay, không cần tải lại', async ({ page }, info) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await sendImage(page, 'paste');
  await expect.poll(() => loaded(page)).toEqual([40]);
  const id = await imgId(page);
  await page.goto('/#/settings');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#s-data [data-action="backup"]').click()]);
  const file = info.outputPath('backup.json'); await dl.saveAs(file);
  const f = JSON.parse(await readFile(file, 'utf8'));
  expect(f.media.map((m: any) => [m.id, m.mime])).toEqual([[id, 'image/png']]);
  expect(Buffer.from(f.media[0].data, 'base64').subarray(1, 4).toString()).toBe('PNG');
  // Xoá cả kho ảnh rồi khôi phục: ảnh quay lại từ file
  await page.locator('[data-action="media-clear"]').click();
  await confirmDanger(page);
  await expect.poll(() => mediaCount(page)).toBe(0);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#s-data [data-action="restore"]').click()]);
  await fc.setFiles(file);
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect(toastHas(page, /^Restored \d+ notes\.$/)).toBeVisible();
  expect(await mediaCount(page)).toBe(1);
  await page.goto('/#/note/' + NOTE);
  await expect.poll(() => loaded(page)).toEqual([40]);
  await expect(page.locator('.media-preview .media-missing')).toHaveCount(0);
});

test('MED-12 in PDF tài liệu: ảnh trong mục được nhúng (data URL) và đã giải mã trước khi in', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await sendImage(page, 'paste');
  await expect(previewImgs(page)).toHaveCount(1);
  const id = await imgId(page);
  await page.evaluate(({ k, note, id }) => {
    const s = JSON.parse(localStorage.getItem(k) as string); const n = s.notes.find((x: any) => x.id === note);
    n.doc = { tpl: 'minutes', name: 'Minutes', at: 0, sections: [{ title: 'Whiteboard', body: `Before\n![Board photo](media:${id})\nAfter` }] };
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, note: NOTE, id });
  await page.reload();
  await page.locator('[data-action="note-tab"][data-value="doc"]').click();
  await page.locator('[data-action="doc-print"]').click();
  const frame = page.frameLocator('#doc-print-frame');
  const img = frame.locator('img[alt="Board photo"]');
  await expect(img).toHaveCount(1);
  expect(await img.evaluate(i => [(i as HTMLImageElement).src.slice(0, 22), (i as HTMLImageElement).naturalWidth])).toEqual(['data:image/png;base64,', 40]);
  await expect(frame.locator('body')).not.toContainText('media:');
});

/** Ollama giả trả một câu trả lời (stream ndjson) sau delay ms */
async function ollamaReplies(page: Page, reply: string, delay = 0) {
  const calls: any[] = [];
  await page.unroute(OLLAMA_URL + '/api/chat').catch(() => {});
  await page.route(OLLAMA_URL + '/api/chat', async route => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    calls.push(route.request().postDataJSON());
    if (delay) await new Promise(r => setTimeout(r, delay));
    const lines = [JSON.stringify({ message: { content: reply }, done: false }), JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop' })];
    await route.fulfill({ status: 200, headers: cors, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' });
  });
  return calls;
}
const drawFromMenu = async (page: Page) => { await page.locator('[data-action="open-note-menu"]').click(); await page.locator('[role="menu"] [data-action="media-diagram"]').click(); };

test('MED-13 AI Vẽ sơ đồ: chèn khối mermaid hợp lệ vào cuối ghi chú, giữ chữ gõ trong lúc chờ; sai cú pháp thì báo, không chèn', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...LLM_READY } });
  await page.goto('/#/note/' + NOTE);
  const before = await area(page).inputValue();
  const calls = await ollamaReplies(page, 'Here it is:\n```mermaid\ngraph TD\nA[Plan] --> B[Ship]\n```', 1500);
  await drawFromMenu(page);
  // Gõ trong lúc model đang trả lời: chữ vừa gõ không mất khi sơ đồ được thêm
  await area(page).evaluate(el => { const a = el as HTMLTextAreaElement; a.focus(); a.setSelectionRange(a.value.length, a.value.length); });
  await area(page).pressSequentially('typed while waiting');
  await expect(toastHas(page, 'Diagram added to your notes.')).toBeVisible({ timeout: 10_000 });
  expect(calls).toHaveLength(1);
  expect(calls[0].messages[0].content).toContain('Mermaid');
  const v = await area(page).inputValue();
  expect(v.startsWith(before)).toBe(true);
  expect(v).toContain('typed while waiting');
  expect(v.endsWith('```mermaid\ngraph TD\nA[Plan] --> B[Ship]\n```\n')).toBe(true);
  await expect(page.locator('.mermaid-box svg')).toContainText('Ship', { timeout: 15_000 });
  await page.reload();
  const raw = (await noteOf(page, NOTE)).raw;
  expect(raw).toContain('typed while waiting');
  expect(raw).toContain('```mermaid\ngraph TD');

  await ollamaReplies(page, '```mermaid\ngraph TD\nA[Plan --> ((\n```');
  await drawFromMenu(page);
  await expect(toastHas(page, 'The model returned a diagram with a syntax error, so nothing was added.')).toBeVisible({ timeout: 10_000 });
  expect((await noteOf(page, NOTE)).raw).toBe(raw);
});

test('MED-14 AI Vẽ sơ đồ khi chưa chọn model: mở hộp chọn model, không gọi model', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  const calls = await ollamaReplies(page, '```mermaid\ngraph TD\nA-->B\n```');
  await drawFromMenu(page);
  await expect(page.locator('#modal-title')).toHaveText('No summary model selected');
  expect(calls).toHaveLength(0);
});

test('MED-15 quay màn hình khi đang ghi: bấm lần nữa để dừng, lưu clip WebM kèm mốc giây; dừng ghi thì clip đang quay tự lưu', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  const id = await recordFromHome(page);
  await recordFor(page, 2);
  // Thanh ghi âm (#187): bắt đầu quay từ menu "+"; nút Dừng quay chỉ hiện trên thanh khi đang quay
  const btn = page.locator('#view .rec-clip');
  await expect(btn).toBeHidden();
  await page.locator('#view [data-action="rec-capture-menu"]').click();
  await expect(page.locator('.menu [data-action="media-clip"]')).toHaveText('Record screen');
  await page.locator('.menu [data-action="media-clip"]').click();
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(btn).toContainText('Stop clip');
  await page.waitForTimeout(1500);
  await btn.click();
  await expect(toastHas(page, /Screen recording saved at 00:0\d\./)).toBeVisible({ timeout: 10_000 });
  await expect(btn).toBeHidden();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  const shots = async () => (await page.evaluate(({ k, id }) => JSON.parse(localStorage.getItem(k) as string).notes.find((x: any) => x.id === id), { k: STORE_KEY, id })).shots || [];
  const s1 = await shots();
  expect(s1).toHaveLength(1);
  expect(s1[0].kind).toBe('video');
  expect(s1[0].t).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.media-preview video[data-media-id]')).toHaveCount(1);
  const mime = await page.evaluate(sid => new Promise<string>(res => { const r = indexedDB.open('tawny-media', 1); r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').get(sid); q.onsuccess = () => { r.result.close(); res(q.result.mime + ' ' + q.result.size); }; }; }), s1[0].id);
  expect(mime).toMatch(/^video\/webm [1-9]\d*$/);
  // Đang quay mà dừng ghi: clip tự dừng và lưu
  await captureFromMenu(page, 'media-clip');
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1200);
  await page.locator('[data-action="rec-stop"]').click();
  await expect.poll(async () => (await shots()).length, { timeout: 10_000 }).toBe(2);
  expect((await shots())[1].kind).toBe('video');
});

/* #230: vẽ lại cùng màn (Idiomorph) giữ node <img> nhưng gỡ src theo markup mới. Sau thêm nhãn, đổi thư mục, bấm lại tab
   Ghi chú của tôi đang mở, ảnh phải còn src và vẽ được. Object URL dùng lại, không tạo mới mỗi lần vẽ. */
test('MED-16 ảnh trong ghi chú còn hiện sau thêm nhãn, đổi thư mục, bấm lại tab đang mở', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await page.evaluate(() => { const w = window as any; w.__urls = 0; const f = URL.createObjectURL; URL.createObjectURL = (b: any) => { w.__urls++; return f.call(URL, b); }; });
  await sendImage(page, 'paste');
  await expect.poll(() => loaded(page)).toEqual([40]);
  const src = await previewImgs(page).first().getAttribute('src');
  expect(src).toMatch(/^blob:/);
  const kept = async (step: string) => {
    await expect.poll(() => previewImgs(page).first().getAttribute('src'), { message: step }).toBe(src);
    await expect.poll(() => loaded(page), { message: step }).toEqual([40]);
  };
  // Thêm nhãn
  await page.locator('.meta-row [data-action="add-tag"]').click();
  await page.locator('.meta-row [data-tag-edit]').pressSequentially('demo');
  await page.keyboard.press('Enter');
  await expect(page.locator('.meta-row')).toContainText('demo');
  await kept('add tag');
  // Đổi thư mục: menu ⋯ › Chuyển vào thư mục › thư mục chưa chọn
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  const parent = page.locator('.menu[data-level="0"] [data-action="move-note"]');
  const box = (await parent.boundingBox())!;
  await parent.hover({ position: { x: box.width - 6, y: box.height / 2 } });
  await page.locator('.menu[data-level="1"] [data-action="note-folder-pick"][aria-checked="false"]').first().click();
  await kept('change folder');
  // Bấm lại tab Ghi chú của tôi đang mở
  await page.locator('[data-action="note-tab"][data-value="mine"]').click();
  await kept('click active tab');
  expect(await page.evaluate(() => (window as any).__urls)).toBe(1);
});

test('MED-17 sơ đồ mermaid trong ghi chú còn hiện sau thêm nhãn và bấm lại tab đang mở (#230 cùng lớp)', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/note/' + NOTE);
  await area(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await area(page).pressSequentially('\n```mermaid\ngraph TD\nA[Plan] --> B[Ship]\n```\n');
  await expect(page.locator('.mermaid-box svg')).toBeVisible({ timeout: 15_000 });
  await page.locator('.meta-row [data-action="add-tag"]').click();
  await page.locator('.meta-row [data-tag-edit]').pressSequentially('demo');
  await page.keyboard.press('Enter');
  await expect(page.locator('.meta-row')).toContainText('demo');
  await expect(page.locator('.mermaid-box svg')).toBeVisible();
  await expect(page.locator('.mermaid-box svg')).toContainText('Ship');
  await page.locator('[data-action="note-tab"][data-value="mine"]').click();
  await expect(page.locator('.mermaid-box svg')).toContainText('Ship');
});
