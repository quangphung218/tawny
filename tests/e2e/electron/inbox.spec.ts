import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { closeApp, launchApp, relaunchApp, type Launched, removeTempDir } from './launch';

/* Thư mục nhập tự động (#157) trên bản desktop: thư mục tạm, userData tạm, whisper-server giả. Hộp chọn thư mục native thay bằng
   hàm trả thư mục tạm; TAWNY_ICLOUD_DIR trỏ vào thư mục tạm nên không đụng iCloud Drive thật.
   File mẫu: tone-2s.mp4 (AAC 2 giây) đổi đuôi .m4a, ghi creation_time vào hộp mvhd như app Ghi âm của iPhone. */
test.describe.configure({ mode: 'serial' });
test.setTimeout(90_000);

const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-inbox-e2e-')));
const dir = path.join(tmp, 'Nhập'); const icloud = path.join(tmp, 'CloudDocs'); const CALLS = path.join(tmp, 'calls');
const REC = new Date(2026, 9, 5, 9, 41, 0);
const WAIT = { timeout: 30_000 };
let run: Launched; let app: ElectronApplication; let page: Page; let env: Record<string, string>;

/** Bản ghi có creation_time; salt thêm hộp 'free' ở cuối để mỗi file một hash */
function voice(at: Date, salt = ''): Buffer {
  const b = Buffer.from(readFileSync(path.join(import.meta.dirname, 'fixtures', 'tone-2s.mp4')));
  const i = b.indexOf('mvhd', 0, 'latin1'); expect(b[i + 4]).toBe(0);
  b.writeUInt32BE(Math.floor(at.getTime() / 1000) + 2_082_844_800, i + 8);
  const free = Buffer.alloc(8 + Buffer.byteLength(salt)); free.writeUInt32BE(free.length); free.write('free', 4, 'latin1'); free.write(salt, 8);
  return Buffer.concat([b, free]);
}
const notes = () => page.evaluate(() => (window as any).tawny.notes.load().notes as any[]);
const fromInbox = async () => (await notes()).filter(n => n.inbox);
const top = () => readdirSync(dir).filter(n => /\.m4a$/.test(n)).sort();
const moved = () => (existsSync(path.join(dir, 'Imported')) ? readdirSync(path.join(dir, 'Imported')).sort() : []);
const calls = () => (existsSync(CALLS) ? readFileSync(CALLS, 'utf8').split('\n').filter(l => l && !l.includes('warmup')).length : 0);
const openSettings = () => page.evaluate(() => { location.hash = '#/settings'; });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  mkdirSync(dir); mkdirSync(icloud);
  const bin = path.join(tmp, 'whisper-server'); const model = path.join(tmp, 'ggml-test.bin'); writeFileSync(model, 'model');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  env = { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, TAWNY_ICLOUD_DIR: icloud, TAWNY_HELPER: 'off', FAKE_WHISPER_CALLS: CALLS };
  run = await launchApp({ env }); ({ app, page } = run);
  await app.evaluate(({ dialog }, d) => { (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);
});
test.afterAll(async () => { await closeApp(app, { userData: run.userData }).catch(() => {}); removeTempDir(run.userData); removeTempDir(tmp); });

test('tắt sẵn; bật ở Cài đặt › Ghi âm và micro; file đang chép dở chưa nhập; xong thì đúng một ghi chú có ngày ghi, file vào Imported/', async () => {
  await openSettings();
  const row = page.locator('#s-mic [data-inbox]');
  await expect(row.locator('[data-action="inbox-icloud"]')).toBeVisible();
  await row.locator('[data-action="inbox-pick"]').click();
  await expect(row).toContainText(dir);

  const full = voice(REC); const f = path.join(dir, 'Họp khách.m4a');
  // Chép từng phần mỗi giây trong 5 giây: lâu hơn khoảng ổn định nhưng chưa lúc nào đứng yên 3 giây
  for (let i = 0; i < 5; i++) { appendFileSync(f, full.subarray(Math.floor(full.length * i / 5), Math.floor(full.length * (i + 1) / 5))); await page.waitForTimeout(1000); expect(await fromInbox()).toEqual([]); expect(top()).toEqual(['Họp khách.m4a']); }
  await expect.poll(moved, WAIT).toEqual(['Họp khách.m4a']);
  expect(top()).toEqual([]); expect(readFileSync(path.join(dir, 'Imported', 'Họp khách.m4a')).equals(full)).toBe(true);
  const list = await fromInbox(); expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ title: 'Họp khách', date: '2026-10-05', start: '09:41', audio: { name: 'Họp khách.m4a', duration: 2, imported: true } });
  // Chép lời rồi tóm tắt chạy nền, màn Cài đặt ở nguyên, không hộp thoại
  await expect.poll(async () => { const n = (await fromInbox())[0]; return [n.tsource, !!n.enhanced, !!n.whisperQueue]; }, WAIT).toEqual(['whisper-local', true, false]);
  expect(await page.evaluate(() => location.hash)).toBe('#/settings'); await expect(page.locator('#modal-root .modal')).toHaveCount(0);
});

test('nhập trong lúc đang gõ ghi chú khác: chữ, focus và màn đang mở giữ nguyên', async () => {
  await page.evaluate(() => { location.hash = '#/new'; });
  const area = page.locator('#notes-area'); await area.click();
  const head = await area.inputValue(); await page.keyboard.press('ControlOrMeta+ArrowDown');
  const at = await page.evaluate(() => location.hash); const before = (await fromInbox()).length;
  writeFileSync(path.join(dir, 'Trong lúc gõ.m4a'), voice(REC, 'go'));
  let typed = '';
  for (let i = 0; i < 60 && !((await fromInbox()).find(n => n.title === 'Trong lúc gõ')?.enhanced); i++) { const w = `chữ ${i} `; await page.keyboard.type(w, { delay: 40 }); typed += w; }
  expect(await fromInbox()).toHaveLength(before + 1);
  await expect(area).toBeFocused(); expect(await area.inputValue()).toBe(head + typed);
  expect(await page.evaluate(() => location.hash)).toBe(at);
});

test('nhập trong lúc có chữ gõ dở mà focus ở ô khác (Cài đặt, Model AI): chữ giữ nguyên qua cả chép lời và tóm tắt', async () => {
  const imported = async (title: string) => { writeFileSync(path.join(dir, `${title}.m4a`), voice(REC, title)); await expect.poll(async () => !!(await fromInbox()).find(n => n.title === title)?.enhanced, WAIT).toBe(true); };
  await openSettings();
  const name = page.locator('#acc-name'); const consent = page.locator('#consent-text'); const old = await name.inputValue();
  await name.fill('Tên chưa lưu'); await consent.fill('Câu chưa lưu'); await page.locator('#theme-select-cb, #theme-select').first().focus();
  await imported('Cài đặt'); await expect(name).toHaveValue('Tên chưa lưu'); await expect(consent).toHaveValue('Câu chưa lưu');

  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  await page.locator('[data-action="ai-provider"][data-slot="llm"][data-value="openai"]').click();
  const key = page.locator('#ai-llm-key');
  if (await page.locator('#modal-root [data-action="confirm-ok"]').count()) await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await key.fill('khoa-thu'); await key.press('Tab'); await expect(key).not.toBeFocused();
  await imported('Model AI'); await expect(key).toHaveValue('khoa-thu'); await expect(key).toHaveAttribute('type', 'password');
  // Rời màn rồi quay lại: chữ chưa lưu bỏ như trước
  await openSettings(); await expect(name).toHaveValue(old);
});

test('file lỗi ở lại thư mục, Cài đặt nói lý do; symlink ra ngoài không bị đọc', async () => {
  const secret = path.join(tmp, 'ngoài.m4a'); writeFileSync(secret, voice(REC, 'ngoai'));
  const { symlinkSync } = await import('node:fs'); symlinkSync(secret, path.join(dir, 'link.m4a'));
  writeFileSync(path.join(dir, 'hỏng.m4a'), 'không phải âm thanh');
  await openSettings();
  await expect(page.locator('#s-mic [data-inbox]')).toContainText('“hỏng.m4a” was not imported', WAIT);
  expect(top()).toEqual(['hỏng.m4a', 'link.m4a']); expect((await fromInbox()).map(n => n.title)).not.toContain('link');
});

test('file thêm lúc app đóng: nhập ở lần mở sau; file trùng nội dung chỉ chuyển, không thành ghi chú thứ hai', async () => {
  const before = (await fromInbox()).length; const n0 = calls();
  await closeApp(app, { userData: run.userData });
  writeFileSync(path.join(dir, 'Lúc đóng.m4a'), voice(REC, 'dong')); copyFileSync(path.join(dir, 'Imported', 'Họp khách.m4a'), path.join(dir, 'Họp khách.m4a'));
  ({ app, page } = await relaunchApp(run.userData, env));
  await expect.poll(moved, WAIT).toEqual(['Cài đặt.m4a', 'Họp khách (2).m4a', 'Họp khách.m4a', 'Lúc đóng.m4a', 'Model AI.m4a', 'Trong lúc gõ.m4a']);
  await expect.poll(async () => (await fromInbox()).find(n => n.title === 'Lúc đóng')?.tsource, WAIT).toBe('whisper-local');
  expect(await fromInbox()).toHaveLength(before + 1); expect(calls()).toBe(n0 + 1);
});

test('tắt: file mới ở nguyên; dùng iCloud Drive tạo Tawny Inbox; Xoá toàn bộ dừng theo dõi và giữ file của người dùng', async () => {
  await openSettings();
  const row = page.locator('#s-mic [data-inbox]');
  await row.locator('[data-action="inbox-off"]').click(); await expect(row.locator('[data-action="inbox-icloud"]')).toBeVisible();
  writeFileSync(path.join(dir, 'Sau khi tắt.m4a'), voice(REC, 'tat')); await page.waitForTimeout(6000);
  expect(top()).toContain('Sau khi tắt.m4a');

  await row.locator('[data-action="inbox-icloud"]').click(); const cloud = path.join(icloud, 'Tawny Inbox');
  await expect(row).toContainText(cloud); expect(existsSync(cloud)).toBe(true);
  await page.locator('#s-data [data-action="wipe-all"]').click(); await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect(page.locator('#toast-root')).toContainText('All data deleted.', WAIT);
  expect(existsSync(path.join(run.userData, 'inbox.json'))).toBe(false);
  writeFileSync(path.join(cloud, 'Sau khi xoá.m4a'), voice(REC, 'xoa')); await page.waitForTimeout(6000);
  expect(readdirSync(cloud)).toEqual(['Sau khi xoá.m4a']); expect(await notes()).toEqual([]);
  expect(moved()).toHaveLength(6);
});
