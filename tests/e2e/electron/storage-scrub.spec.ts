import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { assertTempUserData, launchApp, ROOT, STORE_KEY } from './launch';

/* #136: Xoá một ghi chú (hay Xoá lời thoại) rồi thoát: không file nào dưới userData còn tiêu đề hay lời thoại đã xoá
   (localStorage.setItem để bản cũ trong Local Storage/leveldb/*.log tới lần compaction). Ghi chú khác, cài đặt và khoá khác
   của localStorage còn nguyên, kể cả khi app bị tắt ngang giữa lúc viết lại (src/data/compact.ts, electron/storage-compact.ts).
   Quét như tests/e2e/electron/wipe.spec.ts: mọi file dưới userData, UTF-8 và UTF-16LE. */
const TITLE = 'GONETITLE-OKAPI-7731';
const WORD = 'GONEWORD-OKAPI-5150';
const KEEP = 'KEEPTITLE-OKAPI-2468';
const OTHER_KEY = 'tawny-e2e-other';
const RESCUE = 'storage-rescue.json';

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
async function relaunch(userData: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: ['--use-mock-keychain', ROOT], cwd: ROOT, env: { ...process.env, TAWNY_USER_DATA: userData, VITE_DEV_SERVER_URL: '', TAWNY_WHISPER_BIN: 'off', TAWNY_AGENT_PATH: '' } as Record<string, string> });
  await assertTempUserData(app);
  const page = await app.firstWindow();
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  return { app, page };
}
/** Mọi lần đóng app trong test thoát bình thường, không đi đường quá hạn chót (#137, electron/main.ts QUIT_LIMIT_MS ghi userData/logs/quit.log) */
function noForcedQuit(userData: string) {
  const log = path.join(userData, 'logs', 'quit.log');
  expect(existsSync(log) ? readFileSync(log, 'utf8') : '', 'app bị buộc thoát sau hạn chót: bước đang dừng ghi trong quit.log').toBe('');
}
const store = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);

/** App có ghi chú 1 mang chữ đánh dấu, ghi chú 2 tiêu đề KEEP, một khoá localStorage khác; đã thoát nên dữ liệu nằm trên đĩa */
async function seeded(): Promise<{ userData: string; id: string; keepId: string }> {
  const run = await launchApp();
  const ids = await run.page.evaluate(([k, title, word, keep, other]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.notes[0].title = title; s.notes[0].transcript = [['me', `Luong cua Lan la ${word} trieu`, 6]];
    s.notes[1].title = keep;
    localStorage.setItem(k, JSON.stringify(s)); localStorage.setItem(other, 'keep-me');
    return [s.notes[0].id, s.notes[1].id];
  }, [STORE_KEY, TITLE, WORD, KEEP, OTHER_KEY]);
  await run.page.reload();
  await run.app.close();
  // Đối chứng: chữ đánh dấu đang nằm trên đĩa, cách quét tìm được
  expect(scan(run.userData, [TITLE, WORD]).length).toBeGreaterThan(0);
  return { userData: run.userData, id: ids[0], keepId: ids[1] };
}
async function noteMenu(page: Page, id: string, action: string) {
  await page.evaluate(i => { location.hash = `#/note/${i}`; }, id);
  await page.locator('[data-action="open-note-menu"]').first().click();
  await page.locator(`[role="menu"] [data-action="${action}"]`).click();
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
}
/** Mở lại: ghi chú giữ lại, cài đặt, khoá khác còn nguyên; file rescue đã được xoá */
async function intactAfterRelaunch(userData: string, keepId: string) {
  const b = await relaunch(userData);
  const s = await store(b.page);
  expect(s.notes.find((n: any) => n.id === keepId)?.title).toBe(KEEP);
  expect(s.settings.onboarded).toBe(true);
  expect(await b.page.evaluate(k => localStorage.getItem(k), OTHER_KEY)).toBe('keep-me');
  await b.app.close();
  return s;
}

test('Xoá ghi chú rồi thoát ngay: không file nào dưới userData còn tiêu đề hay lời thoại; mở lại ghi chú khác, cài đặt còn nguyên', async () => {
  test.setTimeout(180_000);
  const { userData, id, keepId } = await seeded();
  try {
    const a = await relaunch(userData);
    await noteMenu(a.page, id, 'delete-note');
    await expect(a.page.locator('#toast-root')).toContainText('Note deleted.');
    await a.app.close();
    expect(scan(userData, [TITLE, WORD])).toEqual([]);
    expect(existsSync(path.join(userData, RESCUE))).toBe(false);
    const s = await intactAfterRelaunch(userData, keepId);
    expect(s.notes.some((n: any) => n.id === id)).toBe(false);
    expect(scan(userData, [TITLE, WORD])).toEqual([]);
  } finally { rmSync(userData, { recursive: true, force: true }); }
});

test('Xoá lời thoại rồi thoát ngay: lời thoại không còn trên đĩa, ghi chú và tiêu đề còn', async () => {
  test.setTimeout(180_000);
  const { userData, id, keepId } = await seeded();
  try {
    const a = await relaunch(userData);
    await noteMenu(a.page, id, 'clear-transcript');
    await expect(a.page.locator('#toast-root')).toContainText('Transcript deleted.');
    await a.app.close();
    expect(scan(userData, [WORD])).toEqual([]);
    const s = await intactAfterRelaunch(userData, keepId);
    const n = s.notes.find((x: any) => x.id === id);
    expect(n.title).toBe(TITLE);
    expect(n.transcript).toEqual([]);
    expect(scan(userData, [WORD])).toEqual([]);
  } finally { rmSync(userData, { recursive: true, force: true }); }
});

test('App bị tắt ngang sau khi localStorage đã bị xoá, trước khi ghi lại: mở lại dữ liệu còn đủ (lấy từ file rescue), rồi file rescue bị xoá', async () => {
  test.setTimeout(180_000);
  const { userData, keepId } = await seeded();
  try {
    const a = await relaunch(userData);
    const before = await store(a.page);
    // Bước 1 của lần viết lại (ghi rescue, xoá localStorage) rồi tắt ngang tiến trình, không ghi lại
    await a.page.evaluate(async () => {
      const snap: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) as string; snap[k] = localStorage.getItem(k) as string; }
      await (window as any).tawny.compactStorage(snap);
    });
    expect(existsSync(path.join(userData, RESCUE))).toBe(true);
    a.app.process().kill('SIGKILL');
    await new Promise<void>(r => { if (a.app.process().exitCode !== null || a.app.process().signalCode) r(); else a.app.process().once('exit', () => r()); });
    const b = await relaunch(userData);
    const s = await store(b.page);
    expect(s.notes.map((n: any) => n.id)).toEqual(before.notes.map((n: any) => n.id));
    expect(s.notes.find((n: any) => n.id === keepId).title).toBe(KEEP);
    expect(await b.page.evaluate(k => localStorage.getItem(k), OTHER_KEY)).toBe('keep-me');
    await expect.poll(() => existsSync(path.join(userData, RESCUE))).toBe(false);
    await b.app.close();
    await intactAfterRelaunch(userData, keepId);
  } finally { rmSync(userData, { recursive: true, force: true }); }
});

test('Xoá ghi chú rồi Xoá toàn bộ ngay: sau khi thoát không còn chữ của ghi chú nào, không còn file rescue', async () => {
  test.setTimeout(180_000);
  const { userData, id } = await seeded();
  try {
    const a = await relaunch(userData);
    await noteMenu(a.page, id, 'delete-note');
    await a.page.evaluate(() => { location.hash = '#/settings'; });
    await a.page.locator('#s-data [data-action="wipe-all"]').click();
    await a.page.locator('#modal-root [data-action="confirm-ok"]').click();
    await expect(a.page.locator('#toast-root')).toContainText('All data deleted.');
    await a.app.close();
    expect(scan(userData, [TITLE, WORD, KEEP])).toEqual([]);
    expect(existsSync(path.join(userData, RESCUE))).toBe(false);
    const b = await relaunch(userData);
    expect((await store(b.page)).notes).toEqual([]);
    await b.app.close();
    expect(scan(userData, [TITLE, WORD, KEEP])).toEqual([]);
    noForcedQuit(userData);
  } finally { rmSync(userData, { recursive: true, force: true }); }
});

test('Thoát app (⌘Q) giữa lúc viết lại: app chờ renderer ghi lại xong rồi mới thoát, không còn file rescue', async () => {
  test.setTimeout(180_000);
  const { userData, keepId } = await seeded();
  try {
    const a = await relaunch(userData);
    // Bước 1 xong (localStorage đã xoá), renderer ghi lại sau 800 ms; thoát app ngay trong quãng đó
    await a.page.evaluate(async () => {
      const t = (window as any).tawny;
      const snap: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) as string; snap[k] = localStorage.getItem(k) as string; }
      await t.compactStorage(snap);
      setTimeout(() => { for (const k of Object.keys(snap)) localStorage.setItem(k, snap[k]); t.flushStorage(); void t.compactDone(); }, 800);
    });
    await a.app.close();
    expect(existsSync(path.join(userData, RESCUE))).toBe(false);
    await intactAfterRelaunch(userData, keepId);
    noForcedQuit(userData);
  } finally { rmSync(userData, { recursive: true, force: true }); }
});
