import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp, editStore, readStore, removeTempDir, relaunchApp } from './launch';

/* #93: Xoá toàn bộ không để lại lời thoại đọc được dưới userData (localStorage.removeItem để bản cũ trong
   Local Storage/leveldb/*.log tới lần compaction), và file WAV tạm của việc tách người nói bị dọn khi app mở lại.
   Quét mọi file dưới userData theo UTF-8 và UTF-16LE, như cách đọc trực tiếp ổ đĩa hay bản sao lưu. */
const TITLE = 'SECRETTITLE-ZEBRA';
const WORD = 'SECRETWORD-ZEBRA-4242';

function scan(dir: string, words: string[]) {
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f); const st = statSync(p, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) { const b = readFileSync(p); for (const w of words) if (b.includes(Buffer.from(w, 'utf8')) || b.includes(Buffer.from(w, 'utf16le'))) hits.push(`${path.relative(dir, p)}: ${w}`); }
    }
  };
  walk(dir); return hits;
}

test('Xoá toàn bộ: sau khi thoát, không file nào dưới userData còn tiêu đề hay lời thoại; mở lại là người mới, không dữ liệu mẫu, không còn key', async () => {
  test.setTimeout(180_000);
  const run = await launchApp();
  const { userData } = run;
  try {
    // Ghi chú 1 có tiêu đề và lời thoại đánh dấu, như người dùng sửa rồi app lưu lại
    // Ghi chú nằm trong userData/notes/ (#160): sửa qua cầu nối như app lưu
    await editStore(run.page, s => { s.notes[0].title = TITLE; s.notes[0].transcript = [['me', `Luong cua Lan la ${WORD} trieu`, 6]]; });
    await run.page.reload();
    await run.page.evaluate(() => (window as any).tawny.secrets.set('openai', 'sk-test-zebra-0000'));
    await closeApp(run.app, { userData });
    // Đối chứng: chữ đánh dấu đang nằm trên đĩa, cách quét tìm được
    expect(scan(userData, [TITLE, WORD]).length).toBeGreaterThan(0);

    const a = await relaunchApp(userData);
    await a.page.evaluate(() => { location.hash = '#/settings'; });
    await a.page.locator('#s-data [data-action="wipe-all"]').click();
    await expect(a.page.locator('#modal-title')).toHaveText('Delete all data?');
    await a.page.locator('#modal-root [data-action="confirm-ok"]').click();
    await expect(a.page.locator('#toast-root')).toContainText('All data deleted.');
    expect(await a.page.evaluate(() => (window as any).tawny.secrets.has('openai').has)).toBe(false);
    await closeApp(a.app, { userData });
    expect(scan(userData, [TITLE, WORD])).toEqual([]);

    // Mở lại: trạng thái trống (không nạp ghi chú mẫu, thư mục mẫu), vào onboarding
    const b = await relaunchApp(userData);
    const s = await readStore(b.page);
    expect(s.notes).toEqual([]);
    // Kho file trống nhưng có (Xoá toàn bộ ghi lại index): lần mở này không bị chặn lưu
    expect(existsSync(path.join(userData, 'notes', 'index.json'))).toBe(true);
    expect(s.folders).toEqual([]);
    expect(s.settings.onboarded).toBe(false);
    await expect(b.page.locator('#onboard-root')).not.toBeEmpty();
    expect(await b.page.evaluate(() => (window as any).tawny.secrets.has('openai').has)).toBe(false);
    await closeApp(b.app, { userData });
    expect(scan(userData, [TITLE, WORD])).toEqual([]);
  } finally { removeTempDir(userData); }
});

test('file WAV tạm của lần tách người nói bị buộc dừng được xoá khi app mở lại (userData/tmp và TMPDIR của bản cũ)', async () => {
  test.setTimeout(120_000);
  const run = await launchApp();
  const { userData } = run;
  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-e2e-tmp-'));
  try {
    await closeApp(run.app, { userData });
    mkdirSync(path.join(userData, 'tmp'), { recursive: true });
    const inData = path.join(userData, 'tmp', 'tawny-diarize-f3007b6b.wav');
    const inTmp = path.join(tmp, 'tawny-diarize-0a1b2c3d.wav');
    const other = path.join(tmp, 'khac.wav');
    for (const f of [inData, inTmp, other]) writeFileSync(f, 'RIFF....WAVE');
    const a = await relaunchApp(userData, { TMPDIR: tmp });
    expect(existsSync(inData)).toBe(false);
    expect(existsSync(inTmp)).toBe(false);
    expect(existsSync(other)).toBe(true);
    await closeApp(a.app, { userData });
  } finally { removeTempDir(userData); removeTempDir(tmp); }
});

/** WAV 16 kHz mono, `ms` mili giây im lặng */
function wav(ms = 1000) {
  const n = 16 * ms; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

test('sau Xoá toàn bộ, cùng phiên (không mở lại app): nhập file ghi âm vẫn lưu được vào IndexedDB', async () => {
  test.setTimeout(120_000);
  const run = await launchApp();
  const { page } = run;
  try {
    // Dùng AudioDB trước khi xoá để app đang giữ sẵn một kết nối IndexedDB (như sau khi nghe lại hay ghi âm)
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.locator('#s-data [data-action="wipe-all"]').click();
    await page.locator('#modal-root [data-action="confirm-ok"]').click();
    await expect(page.locator('#toast-root')).toContainText('All data deleted.');
    // Nhập file như ô chọn file của app (pickAudioFile tạo input data-action="audio-import")
    await page.evaluate(() => { const i = Object.assign(document.createElement('input'), { type: 'file', id: 'audio-import', hidden: true }); i.dataset.action = 'audio-import'; document.body.appendChild(i); });
    await page.locator('#audio-import').setInputFiles({ name: 'hop-sau-khi-xoa.wav', mimeType: 'audio/wav', buffer: wav() });
    await expect.poll(async () => (await readStore(page)).notes[0]?.audio?.id || '').not.toBe('');
    await expect(page.locator('#toast-root')).not.toContainText(/Couldn’t save the (file|recording)/);
    const id = (await readStore(page)).notes[0].audio.id;
    // Đọc lại thẳng từ IndexedDB bằng kết nối mới: file có trong kho
    const size = await page.evaluate(key => new Promise<number>((res, rej) => {
      const r = indexedDB.open('tawny-audio', 1);
      r.onsuccess = () => { const g = r.result.transaction('clips').objectStore('clips').get(key); g.onsuccess = () => { res(g.result ? (g.result as Blob).size : -1); r.result.close(); }; g.onerror = () => rej(g.error); };
      r.onerror = () => rej(r.error);
    }), id);
    expect(size).toBe(wav().length);
  } finally { await run.close(); }
});
