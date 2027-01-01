import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FakeSend, HOOK, TOKEN } from '../../fake-send';
import { closeApp, editStore, killApp, launchApp, type Launched, readNotes, relaunchApp, removeTempDir } from './launch';

/* #155: nối, gửi thử, gửi, gửi lại, ngắt Slack và Notion trên app thật. Máy chủ giả trên localhost (tests/fake-send.ts), webhook và token giả. */
const NOTE = {
  id: 'n-apps', title: 'Họp ngân sách', date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me', 'Nguyễn Lan'], folder: '', tags: ['nhãn-mật'], template: 'general', duration: 1, raw: 'Dòng riêng tư của tôi', speakers: {},
  transcript: [['me', 'Lời thoại một', 2]], enhanced: { summary: 'Chốt phương án hai.', points: ['Điểm thứ nhất'], decisions: ['Quyết định một'], actions: [{ text: 'Gửi báo giá', owner: 'Nguyễn Lan', done: false }], questions: [] },
};
let fake: FakeSend; let run: Launched; let env: Record<string, string>; let out = '';
test.beforeEach(async () => {
  test.setTimeout(180_000); fake = new FakeSend(); env = { TAWNY_SEND_SERVER: await fake.listen() }; run = await launchApp({ env }); out = ''; watch(run.page);
  await editStore(run.page, s => { s.notes.unshift(structuredClone(NOTE)); }); await run.page.reload();
});
test.afterEach(async () => { await run.close().catch(() => {}); removeTempDir(run.userData); await fake.close(); });
function watch(page: Page) { page.on('console', m => { out += m.text(); }); for (const s of ['stdout', 'stderr'] as const) run.app.process()[s]?.on('data', d => { out += d; }); }

const toast = (page: Page) => page.locator('#toast-root'); const box = (page: Page) => page.locator('#s-integrations'); const panel = (page: Page) => page.locator('#send-panel');
const settings = async (page: Page) => { await page.evaluate(() => { location.hash = '#/settings#integrations'; }); await expect(box(page)).toBeVisible(); };
async function connect(page: Page) {
  await settings(page); await box(page).getByRole('button', { name: 'Connect Slack' }).click();
  await page.locator('#dest-name').fill('#chung'); await page.locator('#dest-url').fill(HOOK); await page.locator('.modal-foot .btn-primary').click(); await expect(toast(page)).toContainText('Connected #chung');
  await box(page).getByRole('button', { name: 'Connect Notion' }).click(); await page.locator('#dest-token').fill(TOKEN); await page.locator('.modal-foot .btn-primary').click();
  await page.locator('#dest-found').getByRole('button', { name: 'Team notes' }).click(); await expect(box(page)).toContainText('Minutes go to Team notes.');
}
const openNote = async (page: Page) => { await page.evaluate(() => { location.hash = '#/note/n-apps'; }); await expect(page.locator('.toolbar [data-action="open-share"]')).toBeVisible(); };
const openParts = async (page: Page) => { await openNote(page); await page.locator('.toolbar [data-action="open-share"]').click(); await page.getByRole('menuitem', { name: 'Choose the parts…' }).click(); await expect(panel(page)).toBeVisible(); };
const flip = (page: Page, name: string) => panel(page).locator('label.switch', { has: page.locator(`[name="${name}"]`) }).click();
const to = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name });
/** File nào dưới userData chứa một trong các chuỗi */
function scan(dir: string, words: string[]): string[] {
  return readdirSync(dir).flatMap(f => { const p = path.join(dir, f); const st = statSync(p, { throwIfNoEntry: false }); if (!st) return []; if (st.isDirectory()) return scan(p, words); if (!st.isFile()) return []; const b = readFileSync(p); return words.some(w => b.includes(Buffer.from(w)) || b.includes(Buffer.from(w, 'utf16le'))) ? [p] : []; });
}
const secretIds = () => { try { return Object.keys(JSON.parse(readFileSync(path.join(run.userData, 'secrets.json'), 'utf8'))); } catch { return []; } };

test('chưa bấm gửi thì không gọi mạng; nối, gửi thử, gửi đúng phần đã chọn, gửi lại cùng trang, ngắt; bí mật không ra khỏi tiến trình chính', async ({}, info) => {
  const { page } = run;
  await settings(page); await openParts(page); await expect(panel(page).getByRole('link', { name: 'Connect Slack or Notion' })).toBeVisible(); await page.keyboard.press('Escape'); expect(fake.log).toEqual([]);
  // URL lạ và token sai: báo ngay ở ô nhập, không lưu
  await settings(page); await box(page).getByRole('button', { name: 'Connect Slack' }).click(); await page.locator('#dest-name').fill('x'); await page.locator('#dest-url').fill('https://evil.com/services/a'); await page.locator('.modal-foot .btn-primary').click(); await expect(page.locator('.has-error')).toContainText('https://hooks.slack.com/services/'); await page.screenshot({ path: info.outputPath('slack-form.png') }); await page.keyboard.press('Escape');
  await box(page).getByRole('button', { name: 'Connect Notion' }).click(); await page.locator('#dest-token').fill('ntn_wrong-token'); await page.locator('.modal-foot .btn-primary').click(); await expect(page.locator('.has-error')).toContainText('Notion doesn’t accept the token'); await page.keyboard.press('Escape'); expect(secretIds()).toEqual([]);
  await connect(page); expect(fake.slack).toHaveLength(0); expect(fake.made).toHaveLength(0); expect(secretIds()).toHaveLength(2); await page.screenshot({ path: info.outputPath('settings.png') });

  await box(page).getByRole('button', { name: /^Send a test.*#chung/ }).click(); await expect(toast(page)).toContainText('Test sent'); await box(page).getByRole('button', { name: /^Send a test.*Notion/ }).click(); await expect(toast(page)).toContainText('Notion works'); expect(fake.slack).toHaveLength(1); expect(fake.made).toHaveLength(0);

  // Mở bảng không gọi mạng; lần đầu có bước xác nhận; đổi công tắc trước khi gửi thì nội dung theo công tắc
  fake.log = []; await openParts(page); await flip(page, 'transcript'); await to(page, 'Send to Slack · #chung').click(); await expect(panel(page)).toContainText('Everyone in the channel will see: title, time and attendees, summary, transcript.'); await page.screenshot({ path: info.outputPath('confirm.png') }); expect(fake.log).toEqual([]);
  await flip(page, 'redact'); await expect(panel(page)).toContainText('Names are hidden.'); await to(page, 'Send').click(); await expect(toast(page)).toContainText('Sent to Slack · #chung.'); await expect(panel(page)).toHaveCount(0);
  const slack = JSON.stringify(fake.slack[1]); for (const x of ['Họp ngân sách', 'Chốt phương án hai.', 'Lời thoại một', 'Gửi báo giá', 'Người 2']) expect(slack).toContain(x); for (const x of ['Nguyễn Lan', 'Dòng riêng tư', 'nhãn-mật']) expect(slack).not.toContain(x);

  await openParts(page); await to(page, 'Send to Notion · Team notes').click(); await to(page, 'Send').click(); await expect(toast(page)).toContainText('Sent to Notion · Team notes.'); expect(fake.lines()).toContain('Gửi báo giá · Nguyễn Lan');
  const mine = fake.write(fake.made[0], 3, 'Chữ của tôi trên Notion'); await openParts(page); await expect(panel(page).getByRole('link', { name: 'Open the Notion page' })).toHaveAttribute('href', /^https:\/\/www\.notion\.so\//); await page.screenshot({ path: info.outputPath('panel.png') });
  await flip(page, 'notes'); await to(page, 'Update Notion · Team notes').click(); await expect(toast(page)).toContainText('Updated Notion · Team notes.'); expect(fake.made).toHaveLength(1); expect(fake.made[0].kids).toContain(mine); expect(fake.lines()).toContain('Dòng riêng tư của tôi'); expect(new Set(fake.lines()).size).toBe(fake.lines().length);

  // Renderer không hỏi được bí mật, và không file, log hay bản sao lưu nào có nó
  expect(await page.evaluate(ids => ids.map(i => { const k = (window as any).tawny.secrets; return [k.has(i), k.delete(i), k.set(i, 'x')]; }), secretIds())).toEqual(secretIds().map(() => [{ has: false, hint: '' }, false, false])); expect(secretIds()).toHaveLength(2);
  const seen = await page.evaluate(async ids => { const w = window as any; return JSON.stringify([ids.map(i => w.tawny.secrets.has(i)), w.tawny.secrets.unreadable(), await w.tawny.send.state(), { ...localStorage }, w.tawny.notes.load()]); }, secretIds());
  await settings(page); await page.evaluate(() => { const w = window as any; const make = URL.createObjectURL.bind(URL); URL.createObjectURL = (b: any) => { w.__file = b; return make(b); }; });
  await page.locator('[data-action="backup"]').click(); await expect.poll(() => page.evaluate(() => (window as any).__file?.text())).toContain('Họp ngân sách'); const backup: string = await page.evaluate(() => (window as any).__file.text());
  for (const w of [TOKEN, HOOK, 'fakefakefake', TOKEN.slice(-4) + '"']) for (const [where, s] of [['renderer', seen], ['log', out], ['sao lưu', backup]]) expect(s.includes(w), `${w} trong ${where}`).toBe(false);
  expect(scan(run.userData, [TOKEN, 'fakefakefake'])).toEqual([]);

  for (const name of ['#chung', 'Notion']) { await box(page).getByRole('button', { name: new RegExp(`^Disconnect.*${name}`) }).click(); await page.locator('[data-action="confirm-ok"]').click(); await expect(toast(page)).toContainText(`Disconnected ${name}.`); }
  expect(secretIds()).toEqual([]);
});

test('dấu tick trên Notion theo đúng việc khi bật Ẩn tên; việc khác có chữ gần giống thì không được tick', async () => {
  const { page } = run; const act = (list: string[]) => editStore(page, s => { s.notes.find((n: any) => n.id === 'n-apps').enhanced.actions = list.map(text => ({ text, owner: 'Nguyễn Lan', done: false })); });
  const todos = () => fake.made[0].kids.map(k => fake.blocks.get(k)!).filter(b => b.type === 'to_do').map(b => `${b.body.checked ? 'x' : '-'} ${fake.text(b.id)}`).sort();
  await act(['Gọi Nguyễn Lan', 'Gửi báo giá cho khách A']); await page.reload(); await connect(page); await openParts(page); await to(page, /Notion/).click(); await to(page, 'Send').click(); await expect(toast(page)).toContainText('Sent to Notion');
  for (const x of ['Gọi', 'Gửi báo giá']) fake.touch(fake.find(x)!.id, { checked: true });
  await act(['Gọi Nguyễn Lan', 'Gửi báo giá cho khách B']); await page.reload(); await openParts(page); await flip(page, 'redact'); await to(page, /Update Notion/).click(); await expect(toast(page)).toContainText('1 part you edited in Notion was kept. Check the page');
  expect(todos()).toEqual(['- Gửi báo giá cho khách B · Người 2', 'x Gọi Người 2 · Người 2', 'x Gửi báo giá cho khách A · Nguyễn Lan']);
});

test('mỗi loại lỗi một câu; không bao giờ báo đã gửi; gửi lại sau lỗi thì xong', async () => {
  const { page } = run; await connect(page); await openParts(page); await to(page, /Slack/).click();
  let first = true;
  for (const [f, text] of [[{ status: 401 }, 'doesn’t accept this webhook'], [{ status: 403 }, 'doesn’t allow posting'], [{ status: 404 }, 'can’t find this webhook'], [{ status: 429, headers: { 'Retry-After': '120' } }, 'too many requests'], [{ status: 500 }, 'has a problem right now'], [{ lost: true }, 'didn’t answer']] as const) {
    fake.faults = [{ ...f, times: 9 }]; await to(page, first ? 'Send' : /Slack/).click(); first = false; await expect(panel(page).getByRole('alert')).toContainText(text); await expect(to(page, /Slack/)).toHaveAttribute('aria-disabled', 'false'); expect(await toast(page).innerText()).toBe('');
  }
  fake.faults = []; await to(page, /Slack/).click(); await expect(toast(page)).toContainText('Sent to Slack'); await expect(panel(page)).toHaveCount(0);
  await openParts(page); await fake.close(); await to(page, /Slack/).click(); await expect(panel(page).getByRole('alert')).toContainText('Can’t reach Slack');
});

test('app tắt ngang giữa hai lô: mở lại, gửi lại vẫn một trang, không đoạn nào trùng', async () => {
  let { page } = run; await editStore(page, s => { s.notes[0].enhanced.points = Array.from({ length: 180 }, (_, i) => `Điểm ${i}`); }); await page.reload(); await connect(page);
  let hit: () => void = () => {}; const second = new Promise<void>(r => { hit = r; }); let n = 0; const real = fake.handle.bind(fake);
  fake.handle = q => { if (q.method === 'PATCH' && /children/.test(q.path) && ++n === 2) { hit(); return { status: 0, lost: true }; } return real(q); };
  await openParts(page); await to(page, /Notion/).click(); await to(page, 'Send').click(); await second; await killApp(run.app);
  const again = await relaunchApp(run.userData, env); run = { ...run, ...again, close: async () => { await closeApp(again.app, { userData: run.userData }); } }; page = again.page;
  expect((await readNotes(page)).find(x => x.id === 'n-apps').links.notion.page).toBe(fake.made[0].id);
  await openParts(page); await to(page, /Update Notion/).click(); await expect(toast(page)).toContainText('Updated Notion'); expect(fake.made).toHaveLength(1); const lines = fake.lines(); expect(new Set(lines).size).toBe(lines.length); expect(lines.filter(x => /^Điểm \d+$/.test(x))).toHaveLength(180);
});

test('Xoá toàn bộ khi đang gửi: dừng gửi, webhook và token mất khỏi ổ đĩa', async () => {
  const { page } = run; await connect(page); await page.evaluate(() => (window as any).tawny.secrets.set('openai', 'sk-test-zebra-0000')); const real = fake.handle.bind(fake); let asked = 0;
  fake.handle = q => { asked++; return q.path.endsWith('/pages') ? { status: 429, headers: { 'Retry-After': '5' } } : real(q); };
  await openParts(page); await to(page, /Notion/).click(); await to(page, 'Send').click(); await expect.poll(() => asked).toBeGreaterThan(0);
  await page.evaluate(() => { location.hash = '#/settings'; }); await page.locator('#s-data [data-action="wipe-all"]').click(); await page.locator('#modal-root [data-action="confirm-ok"]').click(); await expect(toast(page)).toContainText('All data deleted.'); expect(secretIds()).toEqual([]);
  const was = asked; await page.waitForTimeout(6000); expect(asked).toBe(was); expect(fake.made).toHaveLength(0); expect(secretIds()).toEqual([]);
});

test('kết nối không giải mã được: báo riêng với API key, link tới Tích hợp', async () => {
  await closeApp(run.app, { userData: run.userData }); const old = Buffer.concat([Buffer.from('v10'), Buffer.alloc(32, 7)]).toString('base64'); writeFileSync(path.join(run.userData, 'secrets.json'), JSON.stringify({ anthropic: old, 'send:notion': old }));
  const again = await relaunchApp(run.userData, env); run = { ...run, ...again, close: async () => { await closeApp(again.app, { userData: run.userData }); } };
  await expect(toast(again.page)).toContainText('saved before the update (Anthropic)'); await expect(toast(again.page)).toContainText('connection to Notion'); await toast(again.page).locator('a[href="#/settings#integrations"]').click(); await expect(box(again.page)).toContainText('can’t read the saved token'); expect(fake.log).toEqual([]);
});

test('cửa sổ nhỏ nhất 360×560: nút Gửi ở bước xác nhận và nút gửi vẫn bấm được', async ({}, info) => {
  const { page } = run; await connect(page); await run.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.setContentSize(360, 560); }); await expect.poll(() => page.evaluate(() => innerWidth)).toBe(360);
  await openParts(page); await to(page, /Slack/).click(); const b = (await panel(page).boundingBox())!; const h = await page.evaluate(() => innerHeight); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(h); expect(b.x + b.width).toBeLessThanOrEqual(360);
  await to(page, 'Send').scrollIntoViewIfNeeded(); await expect(to(page, 'Send')).toBeInViewport({ ratio: 1 }); await page.screenshot({ path: info.outputPath('small.png') }); await to(page, 'Send').click(); await expect(toast(page)).toContainText('Sent to Slack'); expect(fake.slack).toHaveLength(1);
});

test('ổ đĩa không ghi được: Ngắt, Xoá key và Xoá toàn bộ không báo xong; ghi lại được thì ngắt xong', async () => {
  const { page } = run; await connect(page); await page.evaluate(() => (window as any).tawny.secrets.set('openai', 'sk-test-zebra-0000')); const before = secretIds().sort(); expect(before).toHaveLength(3);
  const disconnect = async () => { await box(page).getByRole('button', { name: /^Disconnect.*Notion/ }).click(); await page.locator('[data-action="confirm-ok"]').click(); };
  chmodSync(run.userData, 0o555);
  try {
    await disconnect(); await expect(toast(page)).toContainText('couldn’t delete the secret for Notion'); expect(await toast(page).innerText()).not.toContain('Disconnected'); await expect(box(page)).toContainText('Minutes go to Team notes.');
    expect(await page.evaluate(() => { const k = (window as any).tawny.secrets; return [k.delete('openai'), k.has('openai').has]; })).toEqual([false, true]); expect(secretIds().sort()).toEqual(before);
    expect(await page.evaluate(() => (window as any).tawny.send.reset())).toBe(false); expect(secretIds().sort()).toEqual(before);
    await page.locator('#s-data [data-action="wipe-all"]').click(); await page.locator('#modal-root [data-action="confirm-ok"]').click(); await expect(toast(page)).toContainText('not fully from disk', { timeout: 20_000 }); expect(secretIds().sort()).toEqual(before);
  } finally { chmodSync(run.userData, 0o755); }
  expect(await page.evaluate(() => (window as any).tawny.send.remove('send:notion'))).toBe(true); expect(secretIds()).not.toContain('send:notion');
});
