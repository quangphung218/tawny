import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, removeTempDir, type Launched } from './launch';

/* Việc cần làm sang Lời nhắc (#156): src/reminders/ → electron/reminders.ts → tawny-helper reminders. Helper giả giữ "app Lời nhắc" trong
   một file JSON (fake-helper.mjs), nên không chạm Lời nhắc của máy. */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-reminders-'));
const FOREIGN = { title: 'Mua sữa', due: '2026-12-11', done: false, list: 'L1' };
let run: Launched | null = null; let file = ''; let errors: string[] = []; let count = 0; let log = '';
/** Số lần chạy helper từ đầu ca */
const calls = () => { try { return readFileSync(log, 'utf8').trim().split('\n').length; } catch { return 0; } };
const db = () => JSON.parse(readFileSync(file, 'utf8'));
const put = (o: object) => writeFileSync(file, JSON.stringify({ ...db(), ...o }));
const ours = () => db().items.filter((i: any) => i.url);

async function open(init: object = {}) {
  file = path.join(tmp, `db-${++count}.json`); log = path.join(tmp, `log-${count}`); errors = [];
  writeFileSync(file, JSON.stringify({ status: 'prompt', lists: [{ id: 'L1', title: 'Nhắc việc' }], items: [FOREIGN], ...init }));
  run = await launchApp({ env: { TAWNY_HELPER: FAKE_HELPER, FAKE_REMINDERS_FILE: file, FAKE_REMINDERS_LOG: log } });
  const { page } = run;
  await page.evaluate(k => {
    const nb = (window as any).tawny.notes; const cur = nb.load(); const id = 'n-hop156';
    const action = (text: string, owner = 'me') => ({ text, owner, done: false });
    const meta = { id, title: 'Họp ra mắt', date: '2026-12-08', start: '09:00', end: '10:00', calendar: false, attendees: ['me', 'Lena Novak'], folder: '', tags: [], template: 'general', duration: 0, raw: 'Chốt ngày ra mắt của sản phẩm mới',
      enhanced: { summary: 'Chốt ngày ra mắt.', points: [], decisions: [], questions: [], actions: [action('Gửi kế hoạch (hạn: 10/12)'), action('Đặt phòng họp'), action('Duyệt ngân sách', 'Lena Novak')] } };
    nb.writeSync({ put: [{ id, meta, transcript: [] }], del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id) : [], order: [id] });
    const s = JSON.parse(localStorage.getItem(k) as string); s.settings.detect = { ...(s.settings.detect || {}), on: false }; localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e)));
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
  return page;
}
const goto = async (page: Page, hash: string) => { await page.evaluate(h => { location.hash = h; }, hash); };
async function turnOn(page: Page) {
  await goto(page, '#/settings'); const row = page.locator('#reminders-row');
  await expect(row.locator('input')).not.toBeChecked(); await row.locator('label.switch').click(); await expect(row.locator('input')).toBeChecked();
  return row;
}
const focusApp = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const shot = async (page: Page, name: string) => { if (process.env.REMINDERS_SHOTS) await page.screenshot({ path: path.join(process.env.REMINDERS_SHOTS, `${name}.png`) }); };

test.afterEach(async () => {
  await run?.close().catch(() => {}); run = null;
  expect(errors).toEqual([]);
  expect(db().items.find((i: any) => !i.url)).toEqual(FOREIGN); // lời nhắc của người dùng không đổi
});
test.afterAll(() => { removeTempDir(tmp); });

test('mặc định tắt; bật thì xin quyền, không gửi việc cũ; gửi một việc, đồng bộ xong hai chiều, xoá ghi chú hỏi lời nhắc', async () => {
  test.setTimeout(90_000);
  const page = await open();
  expect(db().status).toBe('prompt'); // chưa bật: chưa hỏi quyền
  const row = await turnOn(page);
  await expect(row).toContainText('Connected'); expect(db().status).toBe('granted'); expect(ours()).toEqual([]);
  await expect(page.locator('#reminders-list')).toHaveCount(1); await row.scrollIntoViewIfNeeded(); await shot(page, 'settings');

  await goto(page, '#/tasks');
  await expect(page.locator('[data-action="send-reminder"]')).toHaveCount(2); // không có ở việc của Lena
  await page.locator('[data-action="send-reminder"]').first().click();
  await expect.poll(() => ours().map((i: any) => [i.title, i.due, i.done])).toEqual([['Gửi kế hoạch', '2026-12-10', false]]);
  expect(ours()[0]).toMatchObject({ notes: 'From the meeting “Họp ra mắt” in Tawny', list: 'tawny-list' });
  await expect(page.locator('.task-reminder')).toHaveText('In Reminders'); await shot(page, 'tasks');

  // Tick trên iPhone
  const d = db(); d.items.find((i: any) => i.url).done = true; writeFileSync(file, JSON.stringify(d));
  await focusApp(page);
  await expect(page.locator('.task-row', { hasText: 'Gửi kế hoạch' })).toHaveCount(0);
  await page.locator('[data-action="tasks-status"][data-value="all"]').click();
  const box = page.locator('.task-row', { hasText: 'Gửi kế hoạch' }).locator('input');
  await expect(box).toBeChecked();
  // Bỏ tick trong Tawny
  await page.locator('.task-row', { hasText: 'Gửi kế hoạch' }).locator('label.check').click();
  await expect.poll(() => ours()[0].done).toBe(false);

  // Mở lại app: không tạo trùng
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible(); await focusApp(page); await page.waitForTimeout(500);
  expect(ours()).toHaveLength(1);

  await goto(page, '#/tasks'); await page.locator('[data-action="tasks-status"][data-value="all"]').click();
  await page.locator('.task-row', { hasText: 'Gửi kế hoạch' }).locator('[data-action="remove-action"]').click();
  await expect(page.locator('.modal')).toContainText('Also delete its reminder'); await shot(page, 'remove-task');
  await page.locator('.modal-foot [data-action="close-modal"]').click();

  await goto(page, '#/note/n-hop156'); await page.locator('[data-action="note-menu"], [data-action="more-note"], [aria-haspopup="menu"]').last().click();
  await page.locator('[role="menu"] [data-action="delete-note"]').click();
  await page.locator('#remove-reminders').check(); await page.locator('.modal [data-action="confirm-ok"]').click();
  await expect.poll(() => ours()).toEqual([]);
});

test('đang sửa một việc thì tick trên iPhone không làm mất chữ; việc thêm tay chỉ gửi sau khi đặt tên', async () => {
  const page = await open(); await turnOn(page);
  await goto(page, '#/tasks'); await page.locator('[data-action="send-reminder"]').first().click(); await expect.poll(() => ours().length).toBe(1);
  await goto(page, '#/note/n-hop156'); await page.locator('[data-action="note-tab"][data-value="enhanced"]').first().click();
  const texts = page.locator('[data-enh="actions"]'); await expect(texts).toHaveCount(3);
  await texts.nth(1).click(); await page.keyboard.press('End'); await page.keyboard.type(' tầng 5');
  const d = db(); d.items.find((i: any) => i.url).done = true; writeFileSync(file, JSON.stringify(d));
  await focusApp(page); await page.waitForTimeout(1200);
  await page.keyboard.type(' sáng mai'); await expect(texts.nth(1)).toHaveText('Đặt phòng họp tầng 5 sáng mai');
  await texts.nth(1).blur();
  await expect(page.locator('.action-row').first().locator('input')).toBeChecked(); await expect(texts.nth(1)).toHaveText('Đặt phòng họp tầng 5 sáng mai');

  await page.locator('[data-action="add-action"]').click(); await expect(texts).toHaveCount(4); await page.waitForTimeout(1500); expect(ours()).toHaveLength(1);
  await page.keyboard.type('Gọi nhà in'); await page.locator('[data-enh="actions"][data-index="3"]').blur(); // #394: việc nằm trong cột của người làm
  await expect.poll(() => ours().map((i: any) => i.title)).toEqual(['Gửi kế hoạch', 'Gọi nhà in']);
});

test('danh sách đã chọn bị xoá: báo ở Việc cần làm, không chạy helper lặp lại; gửi bằng bàn phím không rơi vào nút xoá', async () => {
  const page = await open(); await turnOn(page); await page.locator('#reminders-list').selectOption('L1');
  put({ lists: [{ id: 'L2', title: 'Khác' }] }); await focusApp(page); await expect(page.locator('#reminders-row')).toContainText('no longer available');
  await goto(page, '#/tasks'); const send = page.locator('[data-action="send-reminder"]'); await expect(send).toHaveCount(2);
  const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.action);
  await send.first().focus(); await page.keyboard.press('Enter'); await expect(send).toHaveCount(1); expect(await focused()).toBe('send-reminder');
  await page.keyboard.press('Enter'); await expect(send).toHaveCount(0); expect(await focused()).toBe('toggle-action');
  await expect(page.locator('.task-reminder')).toHaveText(['Waiting to be sent', 'Waiting to be sent']); await expect(page.locator('#reminders-stuck')).toContainText('no longer available');
  await page.waitForTimeout(2000); const n = calls(); await page.waitForTimeout(8000); expect(calls()).toBe(n); expect(ours()).toEqual([]); await shot(page, 'tasks-nolist');
  expect(await focused()).toBe('toggle-action');
  await page.locator('#reminders-stuck a').click(); await page.locator('#reminders-list').selectOption(''); await expect.poll(() => ours().length).toBe(2);
  await goto(page, '#/tasks'); await expect(page.locator('#reminders-stuck')).toHaveCount(0); await expect(page.locator('.task-reminder')).toHaveText(['In Reminders', 'In Reminders']);
});

test('khổ 390 px: biểu tượng ở cùng dòng với việc', async () => {
  const page = await open(); await turnOn(page); await goto(page, '#/tasks'); await page.setViewportSize({ width: 390, height: 800 });
  // Đo trong một lần, sau khi dòng vào xong: lệch tâm giữa chữ và biểu tượng, chiều cao dòng
  const row = page.locator('.task-row', { hasText: 'Gửi kế hoạch' });
  const gap = () => row.evaluate(r => { const mid = (q: string) => { const b = r.querySelector(q)!.getBoundingClientRect(); return b.y + b.height / 2; }; return Math.abs(mid('.check') - mid('.task-meta')); });
  // So với chữ, không so với số cố định: máy luôn hiện thanh cuộn (CI) hẹp hơn 15 px nên chữ xuống thêm một dòng
  const extra = () => row.evaluate(r => r.getBoundingClientRect().height - r.querySelector('.check')!.getBoundingClientRect().height);
  for (const width of [390, 375]) { await page.setViewportSize({ width, height: 800 }); await expect.poll(gap).toBeLessThan(3); expect(await extra()).toBeLessThan(30); }
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); await shot(page, 'tasks-390');
});

test('macOS chặn quyền: báo như lịch, không lỗi console', async () => {
  const page = await open({ status: 'denied' });
  await expect(await turnOn(page)).toContainText('macOS is blocking Reminders access');
  await expect(page.locator('#s-detect .perm-help')).toContainText('Privacy & Security › Reminders');
});

test('helper cũ chưa có lệnh reminders: báo cài bản mới, không lỗi console', async () => {
  const page = await open({ mode: 'old' });
  await expect(await turnOn(page)).toContainText('can’t use Reminders');
});
