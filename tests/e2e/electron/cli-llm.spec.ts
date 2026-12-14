import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched, removeTempDir } from './launch';

/* Claude Code làm model tóm tắt và hỏi đáp (#213) trong bản desktop, với Claude Code giả (fake-claude-llm.mjs): không mạng, không model.
   TAWNY_AGENT_PATH trỏ thư mục tạm chỉ có `claude` giả, nên app không thấy CLI thật của máy chạy test.
   Chế độ của CLI giả đọc từ file `mode` lúc chạy: test đổi chế độ mà không phải mở lại app. */

test.describe.configure({ mode: 'serial' });

const FAKE = path.join(import.meta.dirname, 'fake-claude-llm.mjs');
let root: string; let bin: string; let log: string; let modeFile: string;
let run: Launched; let page: Page;

const setMode = (m: string) => writeFileSync(modeFile, m);
const runs = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(l => l.args) : []);
const slot = () => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');
const card = () => slot().locator('[data-action="ai-provider"][data-value="claude-cli"]');
const modal = () => page.locator('#modal-root');
const cfg = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).settings.ai, STORE_KEY);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-cli-llm-e2e-')));
  bin = path.join(root, 'bin'); log = path.join(root, 'fake.log'); modeFile = path.join(root, 'mode');
  mkdirSync(bin); setMode('');
  for (const cli of ['claude', 'codex']) {
    const f = path.join(bin, cli);
    writeFileSync(f, `#!/bin/sh\nFAKE_LLM_CLI=${cli} FAKE_LLM_MODE="$(cat '${modeFile}' 2>/dev/null)" FAKE_LLM_LOG='${log}' exec '${process.execPath}' '${FAKE}' "$@"\n`);
    chmodSync(f, 0o755);
  }
  run = await launchApp({ env: { TAWNY_AGENT_PATH: bin } });
  page = run.page;
  // Chỉ trên máy bật mặc định: tắt để chọn được nhà cung cấp gửi ra ngoài
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.privacy.localOnly = false; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
});
test.afterAll(async () => { await run?.close().catch(() => {}); if (root) removeTempDir(root); });

test('Model AI: thẻ Claude Code hiện khi tìm thấy CLI; Kết nối chạy prompt nhỏ, báo phiên bản; chọn Mặc định của CLI rồi Lưu', async () => {
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  await expect(card()).toBeVisible();
  await expect(card()).toContainText('Signed-in CLI, no API key');
  await card().click();
  await expect(slot().locator('[name="key"]')).toHaveCount(0);
  await slot().locator('[data-action="ai-test"]').click();
  await expect(slot().locator('.ai-slot-head .badge')).toHaveText('Connected · 4 models');
  await expect(slot()).toContainText('Claude Code 2.1.341 is signed in and answering.');
  await expect(slot().locator('select#ai-llm-model option')).toHaveText(['Choose a model…', 'CLI default', 'sonnet', 'opus', 'haiku']);
  await page.locator('#ai-llm-model-cb').click();
  await page.locator('.sel-pop[role="listbox"]').getByRole('option', { name: 'CLI default' }).click();
  await slot().locator('button[type="submit"]').click();
  await expect(page.locator('#toast-root')).toContainText('Now using Claude Code.');
  expect((await cfg()).llm).toMatchObject({ provider: 'claude-cli', model: 'default' });
  await expect(page.locator('[data-ai-note]')).toContainText('sends transcripts to Anthropic through Claude Code');
  // Lần Kết nối: prompt qua stdin, không có trong argv, thư mục làm việc rỗng
  const ping = runs().at(-1);
  expect(ping.args).toContain('--safe-mode');
  expect(ping.args.join(' ')).not.toContain('OK');
  expect(ping.cwdEntries).toEqual([]);
  expect(existsSync(ping.cwd)).toBe(false);
});

async function noteWithTranscript(): Promise<string> {
  return page.evaluate(() => { const n = (window as any).tawny.notes.load().notes.find((x: any) => Array.isArray(x.transcript) && x.transcript.length > 3); return n.id; });
}

test('tóm tắt qua Claude Code: phiên bản ghi Claude Code · default; lời thoại đi qua stdin, không qua argv', async () => {
  const id = await noteWithTranscript();
  await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
  // Ghi chú mẫu đã tóm tắt sẵn: Tóm tắt lại nằm trong menu … (#186)
  const btn = page.locator('#view [data-action="enhance"]');
  if (await btn.count()) await btn.first().click();
  else { await page.getByRole('button', { name: 'More note options' }).click(); await page.getByRole('menuitem', { name: 'Summarize again' }).click(); }
  await expect(page.locator('.ver-pick')).toContainText('Claude Code · default', { timeout: 20_000 });
  await expect(page.locator('#view')).toContainText('Tổng quan từ Claude Code giả.');
  const n = await page.evaluate(i => (window as any).tawny.notes.load().notes.find((x: any) => x.id === i), id);
  expect(n.enhanced.by).toMatchObject({ provider: 'claude-cli', model: 'default' });
  const call = runs().at(-1);
  // Một dòng lời thoại: dạng mảng [giờ, người nói, chữ] hay đối tượng { text }
  const line = n.transcript.map((l: any) => String(Array.isArray(l) ? l[l.length - 1] : l.text || '')).find((x: string) => x.length > 10);
  expect(line).toBeTruthy();
  expect(call.prompt).toContain(line);
  expect(JSON.stringify(call.args)).not.toContain(line);
});

test('Hỏi đáp qua Claude Code: câu trả lời hiện dần, ghi Claude Code · default', async () => {
  await page.locator('#side-pane [data-action="toggle-chat"]').click();
  await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
  await page.locator('[data-form="chat"] button[type="submit"]').click();
  const answer = page.locator('#chat-log .bubble-ai').last();
  await expect(answer.locator('.bubble-by')).toHaveText('Claude Code · default', { timeout: 15_000 });
  await expect(answer).toContainText('Fake answer: Cuộc họp chốt gì?');
});

/** Menu … › Thử model khác › Claude Code · Mặc định của CLI */
async function tryAnotherModel() {
  await page.getByRole('button', { name: 'More note options' }).click();
  await page.getByRole('menuitem', { name: 'Try another model' }).click();
  await page.locator('#redo-list [data-provider="claude-cli"][data-model="default"]').click();
  await page.locator('#redo-go').click();
}

test('chưa đăng nhập: hộp lỗi nói rõ, có lệnh claude auth login, chi tiết thu gọn, nút Thử lại chạy lại được', async () => {
  setMode('auth');
  await tryAnotherModel();
  await expect(modal().locator('#modal-title')).toHaveText("Couldn't summarize", { timeout: 15_000 });
  await expect(modal()).toContainText('Claude Code is not signed in. Open Terminal, run claude auth login, then select Try again.');
  await expect(modal().locator('code.w-cmd')).toHaveText('claude auth login');
  await expect(modal().locator('details.err-details')).not.toHaveAttribute('open', '');
  setMode('');
  const id = await page.evaluate(() => location.hash.split('/').pop()!.split('?')[0]);
  const count = () => page.evaluate(i => ((window as any).tawny.notes.load().notes.find((x: any) => x.id === i).versions || []).length, id);
  const before = await count();
  await modal().locator('.modal-foot [data-action="ver-redo-run"]').click();
  await expect(modal()).toBeEmpty({ timeout: 20_000 });
  await expect.poll(count).toBe(before + 1);
});

test('Huỷ khi CLI đang chạy: dừng cả nhóm tiến trình trong 5 giây, kể cả tiến trình cháu bỏ qua SIGINT', async () => {
  setMode('stubborn');
  const before = runs().length;
  await tryAnotherModel();
  await expect.poll(() => runs().length, { timeout: 10_000 }).toBe(before + 1);
  let grand = 0;
  await expect.poll(() => { grand = (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(l => l.grandchild).pop()?.grandchild : 0) || 0; return grand; }, { timeout: 10_000 }).toBeGreaterThan(0);
  const t0 = Date.now();
  await modal().locator('.modal-foot button', { hasText: 'Cancel' }).click();
  await expect.poll(() => { try { process.kill(grand, 0); return true; } catch { return false; } }, { timeout: 5_000 }).toBe(false);
  expect(Date.now() - t0).toBeLessThan(5_000);
  await expect(page.locator('#toast-root')).toContainText('cancel', { ignoreCase: true });
  setMode('');
});

test('Codex: thẻ hiện khi tìm thấy codex; Kết nối, tóm tắt ghi Codex · default; argv có cờ tắt tool, lời thoại qua stdin; chưa đăng nhập ra codex login', async () => {
  test.setTimeout(60_000);
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  const codexCard = slot().locator('[data-action="ai-provider"][data-value="codex-cli"]');
  await expect(codexCard).toBeVisible();
  await codexCard.click();
  await expect(slot().locator('[name="key"]')).toHaveCount(0);
  await slot().locator('[data-action="ai-test"]').click();
  await expect(slot().locator('.ai-slot-head .badge')).toHaveText('Connected · 1 model');
  const ping = runs().at(-1);
  expect(ping.args.slice(0, 2)).toEqual(['exec', '--skip-git-repo-check']);
  for (const f of ['shell_tool', 'code_mode_host', 'multi_agent_v2']) expect(ping.args[ping.args.indexOf(f) - 1]).toBe('--disable');
  expect(ping.args).toContain('agents.enabled=false'); expect(ping.args).toContain('web_search="disabled"');
  expect(ping.cwdEntries).toEqual([]);
  // Thử model khác › Codex · Mặc định của CLI
  const id = await noteWithTranscript();
  await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
  const pick = async () => {
    await page.getByRole('button', { name: 'More note options' }).click();
    await page.getByRole('menuitem', { name: 'Try another model' }).click();
    await page.locator('#redo-list [data-provider="codex-cli"][data-model="default"]').click();
    await page.locator('#redo-go').click();
  };
  await pick();
  await expect(page.locator('.ver-pick')).toContainText('Codex · default', { timeout: 20_000 });
  await expect(page.locator('#view')).toContainText('Tổng quan từ Codex giả.');
  const call = runs().at(-1);
  expect(call.args.at(-1)).toBe('-');
  expect(call.prompt).toContain('Transcript');
  expect(JSON.stringify(call.args)).not.toContain('Transcript');
  setMode('auth');
  await pick();
  await expect(modal()).toContainText('Codex is not signed in. Open Terminal, run codex login, then select Try again.', { timeout: 15_000 });
  await expect(modal().locator('code.w-cmd')).toHaveText('codex login');
  setMode('');
  await modal().locator('.modal-foot [data-action="close-modal"]').first().click();
  await expect(modal()).toBeEmpty();
});

test('bật Chỉ trên máy: Claude Code bị khoá, model tóm tắt chuyển về Ollama', async () => {
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  // Ô checkbox nằm dưới thanh trượt: bấm vào nhãn của công tắc
  await page.locator('.local-bar label.switch').click();
  await expect(page.locator('[data-key="privacy.localOnly"]')).toBeChecked();
  await expect(card()).toHaveClass(/is-locked/);
  await expect.poll(async () => (await cfg()).llm.provider).toBe('ollama');
  // Bấm thẻ bị khoá: hỏi tắt Chỉ trên máy trước, Huỷ thì không đổi gì
  await card().click();
  await expect(modal().locator('#modal-title')).toHaveText('Turn off Local only?');
  await modal().locator('.modal-foot button', { hasText: 'Cancel' }).click();
  expect((await cfg()).llm.provider).toBe('ollama');
});
