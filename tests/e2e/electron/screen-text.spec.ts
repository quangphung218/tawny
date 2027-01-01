import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { editStore, launchApp, readStore, removeTempDir, ROOT, type Launched } from './launch';

/* #265 Chữ trên ảnh chụp màn hình vào bản tóm tắt. Ghi chú có ảnh chụp chưa đọc chữ; bấm Tóm tắt thì app đọc ảnh bằng tawny-helper,
   lưu chữ vào ghi chú và gửi chữ (không gửi ảnh) tới Ollama giả trên 127.0.0.1.
   Chạy hai lần: helper giả (macOS, Linux), và helper thật với ảnh chữ tiếng Việt (cần node scripts/build-native.mjs; CI không build nên bỏ qua). */

const HELPER = path.join(ROOT, 'resources', 'native', 'tawny-helper');
const FAKE = path.join(import.meta.dirname, 'fake-helper.mjs');
const hasHelper = process.platform === 'darwin' && existsSync(HELPER) && !!spawnSync(HELPER, ['ocr', '--probe']).stdout?.toString().includes('vi-VT');
const SLIDE = ['Báo cáo kinh doanh quý 3', 'Doanh thu đạt 128,4 tỷ đồng', 'Tỷ lệ khách hàng ở lại: 93,7%', 'Người phụ trách: Nguyễn Thị Hường'];
const NOTE = 'n-screen';

let run: Launched | null = null; let server: Server; let base: string;
const bodies: string[] = [];
test.skip(process.platform === 'win32', 'helper giả là script có dòng shebang');
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    if (req.url !== '/api/chat') { res.writeHead(404); res.end(); return; }
    let body = ''; for await (const c of req) body += c;
    bodies.push(body);
    const reply = { tong_quan: 'Doanh thu đạt 128,4 tỷ đồng.', diem_chinh: [], quyet_dinh: [], viec_can_lam: [], cau_hoi: [] };
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(reply) }, done: true }) + '\n');
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterEach(async () => { await run?.close(); run = null; });
test.afterAll(async () => { await new Promise(r => server?.close(r)); });

/** Vẽ slide ra PNG trong trang rồi ghi vào kho ảnh, như ảnh đã chụp từ trước khi có tính năng này */
const putSlide = (page: Page, lines: string[]) => page.evaluate(async ls => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#111'; g.font = '44px Helvetica';
  ls.forEach((l, i) => g.fillText(l, 80, 140 + i * 120));
  const blob: Blob = await new Promise(r => c.toBlob(b => r(b!), 'image/png'));
  await new Promise<void>((res, rej) => {
    const r = indexedDB.open('tawny-media', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
    r.onerror = () => rej(r.error);
    r.onsuccess = () => { const t = r.result.transaction('items', 'readwrite'); t.objectStore('items').put({ id: 'm-slide', noteId: 'n-screen', mime: 'image/png', size: blob.size, createdAt: 1, caption: '', t: 30, blob }); t.oncomplete = () => { r.result.close(); res(); }; t.onerror = () => rej(t.error); };
  });
}, lines);

async function summarize(env: Record<string, string>) {
  bodies.length = 0;
  run = await launchApp({ env }); const { page } = run;
  await putSlide(page, SLIDE);
  await editStore(page, s => {
    Object.assign(s.settings.ai.llm, { provider: 'ollama', model: 'qwen2.5:7b', endpoint: base });
    s.notes.unshift({ id: NOTE, title: 'Họp kinh doanh', date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 60, raw: '', enhanced: null,
      transcript: [['me', 'Mọi người xem slide này nhé, kết quả quý vừa rồi rất tốt.', 20], ['me', 'Chúng ta giữ nguyên kế hoạch cho quý sau.', 50]], shots: [{ id: 'm-slide', t: 30 }] });
  });
  await page.reload();
  await page.evaluate(id => { location.hash = '#/note/' + id; }, NOTE);
  await page.locator('[data-action="enhance"]').first().click();
  await expect(page.locator('#view')).toContainText('Doanh thu đạt 128,4 tỷ đồng.', { timeout: 30_000 });
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).not.toMatch(/"images"|iVBORw0KGgo/);
  const note = (await readStore(page)).notes.find((n: any) => n.id === NOTE);
  return { prompt: JSON.parse(bodies[0]).messages[1].content as string, text: note.shots[0].text as string | undefined };
}

test('helper giả: ảnh cũ được đọc lúc tóm tắt, chữ lưu vào ghi chú và nằm trong khối riêng của prompt', async () => {
  test.setTimeout(120_000);
  const r = await summarize({ TAWNY_HELPER: FAKE, FAKE_OCR_TEXT: 'Ngân sách 77 tỷ\nFile Edit View' });
  expect(r.text).toBe('Ngân sách 77 tỷ\nFile Edit View');
  expect(r.prompt).toContain('<on_screen_text>\n[00:30]\n| Ngân sách 77 tỷ\n| File Edit View\n</on_screen_text>');
});

test('#292: ba ảnh đọc bằng một tiến trình; thoát app thì tiến trình đó dừng', async () => {
  test.setTimeout(120_000);
  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-ocr-e2e-')); const lines = (f: string) => { try { return readFileSync(path.join(tmp, f), 'utf8').trim().split('\n'); } catch { return []; } };
  try {
    run = await launchApp({ env: { TAWNY_HELPER: FAKE, FAKE_OCR_ARGS: path.join(tmp, 'args'), FAKE_HELPER_PIDS: path.join(tmp, 'pids') } });
    const read = await run.page.evaluate(() => Promise.all([10, 20, 30].map(n => (window as any).tawny.ocr(new Uint8Array(n).fill(7)))));
    expect(read).toEqual([10, 20, 30].map(n => ({ ok: true, text: `ảnh ${n}` })));
    expect(lines('args')).toEqual(['serve']);
    const [pid] = lines('pids').map(Number);
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    expect(alive()).toBe(true);
    await run.close(); run = null;
    await expect.poll(alive).toBe(false);
  } finally { removeTempDir(tmp); }
});

test('helper lỗi: vẫn tóm tắt, không có khối chữ ảnh', async () => {
  test.setTimeout(120_000);
  const r = await summarize({ TAWNY_HELPER: FAKE, FAKE_OCR_MODE: 'crash' });
  expect(r.text).toBeUndefined();
  expect(r.prompt).not.toContain('on_screen_text');
});

test('helper thật: ba ảnh khác nhau qua một tiến trình, ảnh hỏng ở giữa không làm hỏng ảnh sau (#292)', async () => {
  test.skip(!hasHelper, 'cần tawny-helper thật có lệnh ocr và tiếng Việt (node scripts/build-native.mjs)');
  test.setTimeout(120_000);
  run = await launchApp({ env: { TAWNY_HELPER: HELPER } });
  const read = await run.page.evaluate(async slides => {
    const png = async (lines: string[]) => {
      const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#111'; g.font = '44px Helvetica';
      lines.forEach((l, i) => g.fillText(l, 80, 140 + i * 120));
      return new Uint8Array(await (await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'))).arrayBuffer());
    };
    const images = [await png(slides[0]), new Uint8Array(5000).fill(9), await png(slides[1])];
    return Promise.all(images.map(i => (window as any).tawny.ocr(i)));
  }, [SLIDE.slice(0, 2), SLIDE.slice(2)]);
  expect(read).toEqual([{ ok: true, text: SLIDE.slice(0, 2).join('\n') }, { ok: false, kind: 'error' }, { ok: true, text: SLIDE.slice(2).join('\n') }]);
});

test('helper thật: đọc đúng slide tiếng Việt và đưa vào prompt', async () => {
  test.skip(!hasHelper, 'cần tawny-helper thật có lệnh ocr và tiếng Việt (node scripts/build-native.mjs)');
  test.setTimeout(120_000);
  const r = await summarize({ TAWNY_HELPER: HELPER });
  expect(r.text!.split('\n')).toEqual(SLIDE);
  for (const l of SLIDE) expect(r.prompt).toContain(`| ${l}`);
});
