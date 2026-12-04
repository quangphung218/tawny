import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* Agent CLI trên máy (#55) trong bản desktop, với agent giả (fake-agent.mjs) thay Claude Code thật: không mạng, không model.
   TAWNY_AGENT_PATH trỏ thư mục tạm chỉ có các script giả, nên app không thấy CLI thật của máy chạy test.
   Hộp thoại native (xác nhận lệnh, cảnh báo lần đầu, chọn thư mục) và "Mở trong Finder" được thay trong tiến trình chính. */

test.describe.configure({ mode: 'serial' });

const FAKE = path.join(import.meta.dirname, 'fake-agent.mjs');
let root: string; let bin: string; let work: string; let log: string;
let run: Launched; let page: Page;

function fakeCli(name: string, mode = '') {
  const f = path.join(bin, name);
  writeFileSync(f, `#!/bin/sh\nFAKE_AGENT_MODE='${mode}' FAKE_AGENT_LOG='${log}' exec '${process.execPath}' '${FAKE}' "$@"\n`);
  chmodSync(f, 0o755);
}
const logLines = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const versionCalls = () => logLines().filter(l => l.version).length;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-agents-e2e-')));
  bin = path.join(root, 'bin'); work = path.join(root, 'repo'); log = path.join(root, 'fake.log');
  mkdirSync(bin); mkdirSync(work);
  writeFileSync(path.join(work, 'README.md'), '# Repo\n');
  fakeCli('claude'); fakeCli('slowagent', 'slow');
  run = await launchApp({ env: { TAWNY_AGENT_PATH: bin } });
  page = run.page;
  // Hộp native: ghi lại câu hỏi, bấm nút thứ hai (Lưu lệnh / Đã hiểu); chọn thư mục trả thư mục làm việc tạm; Mở trong Finder ghi đường dẫn
  await run.app.evaluate(({ dialog, shell }, dir) => {
    const g = globalThis as any; g.__boxes = []; g.__revealed = [];
    (dialog as any).showMessageBox = async (...a: any[]) => { const o = a.length > 1 ? a[1] : a[0]; g.__boxes.push({ message: o.message, detail: o.detail }); return { response: 1, checkboxChecked: false }; };
    (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    (shell as any).showItemInFolder = (f: string) => { g.__revealed.push(f); };
  }, work);
  // Chỉ trên máy bật mặc định chặn agent: tắt cho test
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.privacy.localOnly = false; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
});
test.afterAll(async () => { await run?.close().catch(() => {}); if (root) rmSync(root, { recursive: true, force: true }); });

const boxes = () => run.app.evaluate(() => (globalThis as any).__boxes as { message: string; detail: string }[]);

test('mở app không dò agent; Model AI liệt kê agent tìm thấy kèm version, không tìm thấy kèm lệnh cài; dò một lần mỗi phiên', async () => {
  await page.waitForTimeout(500);
  expect(versionCalls()).toBe(0);
  await page.evaluate(() => { location.hash = '#/ai'; });
  const sec = page.locator('[data-agents]');
  await expect(sec.getByRole('heading', { name: 'Local agents' })).toBeVisible();
  await expect(sec.locator('[data-agent="claude"]')).toContainText('Found · 1.2.3 (Fake Agent)');
  await expect(sec.locator('[data-agent="codex"]')).toContainText('Not found');
  await expect(sec.locator('[data-agent="codex"]')).toContainText('npm install -g @openai/codex');
  expect(versionCalls()).toBe(1);
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.evaluate(() => { location.hash = '#/ai'; });
  await expect(sec.locator('[data-agent="claude"]')).toContainText('Found');
  expect(versionCalls()).toBe(1);
});

test('thêm, sửa lệnh tự thêm: hộp native hiện đúng lệnh', async () => {
  const sec = page.locator('[data-agents]');
  await sec.getByRole('button', { name: 'Add command' }).click();
  await page.locator('#agent-name').fill('Slow agent');
  await page.locator('#agent-template').fill('slowagent {prompt}');
  await sec.getByRole('button', { name: 'Save', exact: true }).click();
  const row = sec.locator('.agent-row', { hasText: 'Slow agent' });
  await expect(row).toContainText('Found');
  expect((await boxes()).pop()!.detail).toContain('slowagent {prompt}');
  await row.getByRole('button', { name: 'Edit command Slow agent' }).click();
  await page.locator('#agent-name').fill('Slow agent 2');
  await sec.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sec.locator('.agent-row', { hasText: 'Slow agent 2' })).toBeVisible();
  const store = JSON.parse(readFileSync(path.join(run.userData, 'agents.json'), 'utf8'));
  expect(store.custom).toEqual([expect.objectContaining({ name: 'Slow agent 2', template: 'slowagent {prompt}' })]);
});

async function openSend() {
  const noteId = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes[0].id, STORE_KEY);
  await page.evaluate(id => { location.hash = '#/note/' + id; }, noteId);
  await page.getByRole('button', { name: 'More note options' }).click();
  await page.getByRole('menuitem', { name: 'Send to agent…' }).click();
  await expect(page.locator('#modal-title')).toHaveText('Send to agent');
  return noteId;
}

test('gửi ghi chú cho agent: cảnh báo lần đầu, output hiện dần, file đổi, Mở trong Finder, Lưu vào ghi chú còn sau khi gõ tiếp và tải lại', async () => {
  const noteId = await openSend();
  const title = await page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id).title, [STORE_KEY, noteId]);
  await page.getByRole('button', { name: 'Choose folder…' }).click();
  await expect(page.locator('#agent-dir')).toHaveText(work);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('#agent-out')).toContainText(`Working on: Write a draft document`);
  await expect(page.locator('#agent-status')).toHaveText('Claude Code finished.');
  expect((await boxes()).some(b => b.message === 'The agent can read and change files')).toBe(true);
  // Prompt có ghi chú, đúng một tham số sau -p, không cờ bỏ qua quyền
  const call = logLines().filter(l => l.args).pop();
  expect(call.args[0]).toBe('-p');
  expect(call.args.slice(2)).toEqual(['--output-format', 'stream-json', '--verbose']);
  expect(call.prompt).toContain(`# ${title}`);
  expect(call.cwd).toBe(work);
  expect(readFileSync(path.join(work, 'agent-note.md'), 'utf8')).toContain(title);
  const file = page.locator('.agent-files li', { hasText: 'agent-note.md' });
  await expect(file).toContainText('added');
  await file.getByRole('button', { name: 'Show agent-note.md in folder' }).click();
  await expect.poll(() => run.app.evaluate(() => (globalThis as any).__revealed as string[])).toEqual([path.join(work, 'agent-note.md')]);
  await page.getByRole('button', { name: 'Save to note' }).click();
  const area = page.locator('#notes-area');
  await expect(area).toHaveValue(/## Agent: Claude Code\nDone: wrote agent-note\.md with the draft\.\n$/);
  // Gõ tiếp ngay: ô ghi chú tay đã có kết quả agent, phím gõ không ghi đè mất
  await area.click(); await page.keyboard.press('Meta+ArrowDown'); await page.keyboard.type('Z');
  await page.waitForTimeout(800);
  await page.reload();
  const raw = await page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id).raw, [STORE_KEY, noteId]);
  expect(raw).toContain('## Agent: Claude Code\nDone: wrote agent-note.md with the draft.');
  expect(raw.endsWith('Z')).toBe(true);
  // Log không chứa nội dung ghi chú
  expect(readFileSync(path.join(run.userData, 'logs', 'agent.log'), 'utf8')).not.toContain(title);
});

test('Dừng agent đang chạy: SIGINT tới agent, output tới lúc dừng còn; lần sau không hỏi cảnh báo nữa', async () => {
  const before = (await boxes()).length;
  await openSend();
  // Thư mục được nhớ theo thư mục của ghi chú
  await expect(page.locator('#agent-dir')).toHaveText(work);
  const pick = page.locator('#agent-pick');
  const slowId = await pick.locator('option', { hasText: 'Slow agent 2' }).getAttribute('value');
  await pick.selectOption(slowId!);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('#agent-out')).toContainText('step 2');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('#agent-status')).toHaveText('Stopped. The output so far is kept.');
  await expect(page.locator('#agent-out')).toContainText('interrupted');
  expect((await boxes()).length).toBe(before);
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
});

test('xoá lệnh tự thêm', async () => {
  await page.evaluate(() => { location.hash = '#/ai'; });
  const sec = page.locator('[data-agents]');
  await sec.getByRole('button', { name: 'Remove command Slow agent 2' }).click();
  await page.locator('[data-action="confirm-ok"]').click();
  await expect(sec.locator('.agent-row', { hasText: 'Slow agent 2' })).toHaveCount(0);
  expect(JSON.parse(readFileSync(path.join(run.userData, 'agents.json'), 'utf8')).custom).toEqual([]);
});
