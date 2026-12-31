import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launchApp, readNotes, STORE_KEY, type Launched, removeTempDir } from './launch';

/* Nhập video và lời thoại có sẵn (#164) trên bản desktop: Electron giải mã được H.264 + AAC (Chromium của Playwright thì không),
   nên phần video chỉ kiểm ở đây. Fixture trong fixtures/ (2 giây, 32×32, vài KB) tạo bằng:
     ffmpeg -f lavfi -i color=c=black:s=32x32:r=5:d=2 -f lavfi -i sine=frequency=440:duration=2:sample_rate=16000 \
       -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 24k -ac 1 -shortest tone-2s.mp4
     ffmpeg -i tone-2s.mp4 -c copy -f mov tone-2s.mov
     ffmpeg -f lavfi -i color=c=black:s=32x32:r=5:d=2 -c:v libx264 -pix_fmt yuv420p -an no-audio.mp4 */

const FIX = path.join(import.meta.dirname, 'fixtures');
test.describe.configure({ mode: 'serial' });

let run: Launched;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp();
  ({ app, page } = run);
  // Không tự tóm tắt sau khi nhập. Lời thoại thì bản desktop luôn chép bằng whisper.cpp (config/platform.ts desktopStt đổi
  // 'browser' thành 'local-stt'): mỗi video nhập xong chạy một lượt whisper, xem whisperSettled
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.autoEnhance = false;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await page.locator('#view h1, #view .title-input').first().waitFor();
});
test.afterAll(async () => { await run?.close(); });

// #160: ghi chú nằm trong userData/notes/ ở bản desktop, đọc qua kho ghi chú chứ không qua localStorage
const notes = () => readNotes(page);
/** Chọn file như ô Tải file lên của app (pickAudioFile tạo input data-action="audio-import") */
async function pick(name: string, mimeType: string, buffer: Buffer) {
  await page.goto(page.url().replace(/#.*$/, '#/home'));
  await page.evaluate(() => {
    document.getElementById('audio-import')?.remove();
    const i = Object.assign(document.createElement('input'), { type: 'file', id: 'audio-import', hidden: true }); i.dataset.action = 'audio-import'; document.body.appendChild(i);
  });
  await page.locator('#audio-import').setInputFiles({ name, mimeType, buffer });
}
/** Video nhập xong, app chạy whisper sau 300 ms (transcript/import.ts). Spec Electron không có whisper-server (TAWNY_WHISPER_BIN=off),
    nên lượt đó kết thúc bằng hộp lỗi có nút Thử lại; có server thì ghi chú nhận lời thoại whisper-local. Chờ tới một trong hai
    rồi đóng hộp lỗi, để test sau không gặp hộp lỗi của lượt whisper cũ hiện ra giữa chừng (CI #195: open-file thấy .modal sau Escape). */
async function whisperSettled(id: string) {
  await expect.poll(async () => {
    if (await page.locator('#modal-root [data-action="whisper-run"]').count()) return 'failed';
    return (await notes()).find(n => n.id === id)?.tsource === 'whisper-local' ? 'done' : 'running';
  }, { timeout: 30_000 }).not.toBe('running');
  if (await page.locator('#modal-root [data-action="whisper-run"]').count()) await page.locator('#modal-root .modal [data-action="close-modal"]').first().click();
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);
}

for (const [file, mime] of [['tone-2s.mp4', 'video/mp4'], ['tone-2s.mov', 'video/quicktime']] as const) {
  test(`${file}: tạo ghi chú, lưu tiếng WAV 16 kHz (không lưu video), độ dài và trình phát đúng`, async () => {
    const before = (await notes()).length;
    await pick(file, mime, readFileSync(path.join(FIX, file)));
    await expect.poll(async () => (await notes()).length, { timeout: 20_000 }).toBe(before + 1);
    const n = (await notes())[0];
    expect(n.title).toBe('tone-2s');
    expect(n.audio).toMatchObject({ mime: 'audio/wav', name: file, imported: true, duration: 2 });
    // 2 giây 16 kHz mono 16 bit: khoảng 64 KB, không phải byte của video
    expect(n.audio.size).toBeGreaterThan(60_000);
    expect(n.audio.size).toBeLessThan(70_000);
    await expect(page).toHaveURL(new RegExp(`#/note/${n.id}`));
    const dur = await page.locator('#note-audio').evaluate((a: HTMLAudioElement) => new Promise<number>(res => {
      if (isFinite(a.duration) && a.duration > 0) res(a.duration); else a.addEventListener('loadedmetadata', () => res(a.duration), { once: true });
    }));
    expect(dur).toBeGreaterThan(1.8);
    expect(dur).toBeLessThan(2.3);
    await whisperSettled(n.id);
  });
}

test('video không có tiếng: báo rõ, không tạo ghi chú', async () => {
  const before = (await notes()).length;
  await pick('no-audio.mp4', 'video/mp4', readFileSync(path.join(FIX, 'no-audio.mp4')));
  await expect(page.locator('#toast-root')).toContainText('“no-audio.mp4” has no audio track Tawny can read', { timeout: 20_000 });
  expect((await notes()).length).toBe(before);
});

// #403: bản ghi điện thoại bị cụt (AirDrop đứt), 0 byte, byte bất kỳ. MP4 bị cắt mất phần moov ở cuối như m4a của Ghi âm
const whole = readFileSync(path.join(FIX, 'tone-2s.mp4'));
/** Chuyển chỉ mục (moov) lên trước âm thanh như file "faststart": cụt phần sau thì Chromium vẫn mở được. stco: chỗ của từng đoạn trong file */
function faststart(b: Buffer) {
  const parts: Buffer[] = []; for (let at = 0; at < b.length;) { const n = b.readUInt32BE(at); parts.push(Buffer.from(b.subarray(at, at + n))); at += n; }
  const kind = (p: Buffer) => p.toString('latin1', 4, 8); const moov = parts.find(p => kind(p) === 'moov')!;
  for (let at = moov.indexOf('stco'); at >= 0; at = moov.indexOf('stco', at + 4)) for (let i = 0, n = moov.readUInt32BE(at + 8); i < n; i++) { const o = at + 12 + i * 4; moov.writeUInt32BE(moov.readUInt32BE(o) + moov.length, o); }
  return Buffer.concat(parts.flatMap(p => (p === moov ? [] : kind(p) === 'ftyp' ? [p, moov] : [p])));
}
const fast = faststart(whole);
test('moov ở đầu, file đủ: vẫn nhập được', async () => {
  await pick('fast-ok.m4a', 'audio/mp4', fast); await expect.poll(async () => (await notes()).find(n => n.title === 'fast-ok')?.audio?.duration, { timeout: 20_000 }).toBe(2);
  await expect(page.locator('#modal-root .modal')).toHaveCount(1, { timeout: 5000 }).catch(() => {}); if (await page.locator('#modal-root .modal').count()) await page.keyboard.press('Escape');
});
for (const [name, bytes] of [['cut.m4a', whole.subarray(0, whole.length / 4)], ['cut-fast.m4a', fast.subarray(0, Math.floor(fast.length * 0.7))], ['cut-fast.mp4', fast.subarray(0, Math.floor(fast.length * 0.7))], ['empty.m4a', Buffer.alloc(0)], ['random.m4a', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 73 + 41) % 256))]] as const) {
  test(`${name}: một câu nói rõ file hỏng, không tạo ghi chú, không mở hộp lỗi`, async () => {
    const before = (await notes()).length; await page.evaluate(() => { document.querySelector('#toast-root')!.innerHTML = ''; });
    await pick(name, name.endsWith('.mp4') ? 'video/mp4' : 'audio/mp4', bytes);
    await expect(page.locator('#toast-root .toast')).toHaveText('Tawny can’t read this file. It is empty or not complete. Copy it from your phone again.', { timeout: 20_000 });
    await expect(page.locator('#modal-root .modal')).toHaveCount(0); expect((await notes()).length).toBe(before); expect(page.url()).toContain('#/home');
  });
}

test('file lời thoại mở từ Finder/Dock (open-file): ghi chú có lời thoại theo người nói; file 0 byte thì báo', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tawny-open-vtt-'));
  try {
    const vtt = path.join(dir, 'Zoom họp tuần.vtt');
    writeFileSync(vtt, 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\nMinh: Chào cả nhà\n\n2\n00:00:04.000 --> 00:00:06.000\nLan: Bắt đầu nhé\n');
    const empty = path.join(dir, 'rong.srt'); writeFileSync(empty, '');
    // Lượt whisper của video ở test trước đã xong và hộp lỗi đã đóng (whisperSettled)
    await expect(page.locator('#modal-root .modal')).toHaveCount(0);
    const before = (await notes()).length;
    await app.evaluate(({ app: a }, f) => { a.emit('open-file', { preventDefault() {} }, f); }, vtt);
    await expect.poll(async () => (await notes()).length).toBe(before + 1);
    const n = (await notes())[0];
    expect(n).toMatchObject({ title: 'Zoom họp tuần', tsource: 'file', transcript: [['imp1', 'Chào cả nhà', 1, 3.5], ['imp2', 'Bắt đầu nhé', 4, 6]], speakers: { imp1: 'Minh', imp2: 'Lan' } });
    await expect(page.locator('#view .t-line').first()).toContainText('Minh');
    await app.evaluate(({ app: a }, f) => { a.emit('open-file', { preventDefault() {} }, f); }, empty);
    await expect(page.locator('#toast-root')).toContainText('Couldn’t read “rong.srt”');
    expect((await notes()).length).toBe(before + 1);
  } finally { removeTempDir(dir); }
});
