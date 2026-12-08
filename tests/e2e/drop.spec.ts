import { expect, test, type Page } from '@playwright/test';

/* Kéo thả file ghi âm vào cửa sổ (src/recording/drop.ts, #75): sự kiện drop tổng hợp có DataTransfer chứa File. */
const STORE_KEY = 'tawny-v1';

async function openApp(page: Page, hash = '#/home') {
  await page.clock.setFixedTime(new Date('2026-10-02T13:45:00'));
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    s.settings.ai = { ...(s.settings.ai || {}), stt: { provider: 'browser', model: '', key: '', endpoint: '' } };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view h1, #view .title-input').first().waitFor();
}

/** WAV 1 giây im lặng (8 kHz, 8 bit) để thẻ audio đọc được độ dài */
function wavBytes(): number[] {
  const n = 8000; const b = new Uint8Array(44 + n); const v = new DataView(b.buffer);
  const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
  return [...b];
}

/** Kéo file vào cửa sổ: dragenter, dragover; drop nếu drop=true */
async function drag(page: Page, files: { name: string; type: string; bytes: number[] }[], drop = true) {
  await page.evaluate(({ files, drop }) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
    const fire = (type: string) => document.body.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    fire('dragenter'); fire('dragover');
    if (drop) fire('drop');
  }, { files, drop });
}
const noteCount = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.length as number, STORE_KEY);

test('thả .wav ở Bản ghi âm: hiện vùng thả, rồi tạo ghi chú mới có file đó', async ({ page }) => {
  await openApp(page, '#/recordings');
  const before = await noteCount(page);
  await drag(page, [{ name: 'Họp với khách.wav', type: 'audio/wav', bytes: wavBytes() }], false);
  await expect(page.locator('#drop-root')).toContainText('Drop recordings or transcripts to create new notes');
  await page.evaluate(() => document.body.dispatchEvent(new DragEvent('dragleave', { dataTransfer: (() => { const d = new DataTransfer(); d.items.add(new File([''], 'x.wav')); return d; })(), bubbles: true })));
  await expect(page.locator('#drop-root')).toHaveCount(0);
  await drag(page, [{ name: 'Họp với khách.wav', type: 'audio/wav', bytes: wavBytes() }]);
  await expect(page).toHaveURL(/#\/note\//);
  await expect(page.locator('#view .title-input')).toHaveValue('Họp với khách');
  await expect.poll(() => noteCount(page)).toBe(before + 1);
  const audio = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes[0].audio, STORE_KEY);
  expect(audio).toMatchObject({ name: 'Họp với khách.wav', imported: true });
});

test('thả trong trình soạn ghi chú: hỏi ghi đè rồi gắn vào đúng ghi chú, không tạo ghi chú mới', async ({ page }) => {
  await openApp(page);
  const id = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.transcript.length).id as string, STORE_KEY);
  await page.goto('/#/note/' + id);
  await page.locator('#view .title-input').waitFor();
  const before = await noteCount(page);
  await drag(page, [{ name: 'ban-moi.wav', type: 'audio/wav', bytes: wavBytes() }], false);
  await expect(page.locator('#drop-root')).toContainText('Drop to attach to this note');
  await drag(page, [{ name: 'ban-moi.wav', type: 'audio/wav', bytes: wavBytes() }]);
  await expect(page.locator('#modal-title')).toHaveText('Replace with the uploaded file?');
  await page.locator('#modal-root .btn-primary').click();
  await expect.poll(() => page.evaluate(({ k, id }) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id).audio?.name, { k: STORE_KEY, id })).toBe('ban-moi.wav');
  expect(await noteCount(page)).toBe(before);
  await expect(page).toHaveURL(new RegExp(`#/note/${id}`));
});

test('thả file không phải âm thanh: báo rõ, không làm gì khác; kéo chữ (không phải file) không bị chặn', async ({ page }) => {
  await openApp(page);
  const before = await noteCount(page);
  await drag(page, [{ name: 'bao-cao.pdf', type: 'application/pdf', bytes: [37, 80, 68, 70] }]);
  await expect(page.locator('#toast-root')).toContainText('Tawny can’t import this file');
  await expect(page).toHaveURL(/#\/home$/);
  expect(await noteCount(page)).toBe(before);
  const prevented = await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData('text/plain', 'chữ');
    const ev = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    return ev.defaultPrevented || !!document.getElementById('drop-root');
  });
  expect(prevented).toBe(false);
});
