import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { QaApp, WHISPER_TEXT, fakeWhisperEnv } from './harness';

/* Tải file ghi âm có sẵn lên (hướng dẫn sử dụng, mục "Tải file ghi âm có sẵn lên"): đúng loại, sai loại, file hỏng. */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

/** WAV 16 kHz mono im lặng dài `sec` giây */
function wav(sec: number) {
  const n = 16000 * sec; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
function fileIn(q: QaApp, name: string, body: Buffer | string) { const f = path.join(q.downloadDir, name); writeFileSync(f, body); return f; }

async function upload(p: Page, file: string) {
  await p.evaluate(() => { location.hash = '#/recordings'; });
  const chooser = p.waitForEvent('filechooser');
  await p.locator('#view [data-action="import-audio"]').first().click();
  await (await chooser).setFiles(file);
}

test('IM-01 tải lên "Họp giao ban tuần 43.wav": tạo ghi chú mang tên file, tự tạo lời thoại bằng whisper', async () => {
  q = await QaApp.open({ env: fakeWhisperEnv('ok') });
  const p = q.page;
  await upload(p, fileIn(q, 'Họp giao ban tuần 43.wav', wav(3)));
  await expect(p.locator('#note-title-input')).toHaveValue('Họp giao ban tuần 43', { timeout: 10_000 });
  await expect(p.locator('#transcript-list .t-line')).toHaveCount(WHISPER_TEXT.length, { timeout: 20_000 });
});

test('IM-02 chọn nhầm file PDF: báo không phải file âm thanh, không tạo ghi chú', async () => {
  q = await QaApp.open({ env: fakeWhisperEnv('ok') });
  const p = q.page;
  const before = (await q.store()).notes.length;
  await upload(p, fileIn(q, 'Biên bản họp.pdf', '%PDF-1.4 giả'));
  await expect(p.locator('#toast-root')).toContainText('Tawny không nhập được file này');
  expect((await q.store()).notes.length).toBe(before);
});

test('IM-03 file .mp3 hỏng (không giải mã được): báo file hỏng và cách làm tiếp, không tạo ghi chú, không nhắc "trình duyệt" (#403)', async () => {
  q = await QaApp.open({ env: fakeWhisperEnv('ok') });
  const p = q.page;
  const count = () => p.evaluate(() => (window as any).tawny.notes.load().notes.length as number); const before = await count();
  await upload(p, fileIn(q, 'ghi-am-loi.mp3', 'đây không phải âm thanh'.repeat(200)));
  await expect(p.locator('#toast-root .toast')).toHaveText('Tawny không đọc được file này. File rỗng hoặc chưa đủ. Hãy chép lại từ điện thoại.', { timeout: 20_000 });
  await expect(p.locator('#modal-root .modal')).toHaveCount(0); expect(await count()).toBe(before);
});
