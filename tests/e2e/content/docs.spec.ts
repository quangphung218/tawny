import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { LLM_READY, OLLAMA, SHORT_ID, modal, noteOf, openApp, openNote } from '../ai/helpers';
import { STORE_KEY } from '../recording/helpers';

/* #57 Viết tài liệu theo mẫu. Ollama giả lập bằng page.route: mỗi mục một request, trả nội dung theo tên mục đang hỏi,
   mục "Next meeting" trả NONE (cuộc họp không nói tới). */

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
type Fake = { asked: string[]; reply: (section: string) => string };
async function fakeOllama(page: Page, reply: (section: string) => string): Promise<Fake> {
  const f: Fake = { asked: [], reply };
  await page.route(OLLAMA + '/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.method() === 'GET') return route.fulfill({ status: 200, headers: CORS, json: { models: [{ name: 'qwen2.5:7b', model: 'qwen2.5:7b' }] } });
    const body = req.postDataJSON();
    const section = /"([^"]+)"/.exec(body.messages[1].content)![1];
    f.asked.push(section);
    const text = f.reply(section);
    const lines = [JSON.stringify({ model: body.model, message: { role: 'assistant', content: text }, done: false }), JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true })];
    await new Promise(r => setTimeout(r, 60));
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' });
  });
  return f;
}
const MINUTES = ['Purpose', 'Attendees', 'Discussion', 'Decisions', 'Action items', 'Next meeting'];
const docTab = (page: Page) => page.locator('[data-action="note-tab"][data-value="doc"]');

async function writeMinutes(page: Page) {
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[role="menu"] [data-action="doc-open"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Write a document');
  await modal(page).locator('[data-action="doc-write"]', { hasText: 'Meeting minutes' }).click();
  await expect(docTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
}

test('DOC-01 chưa có tài liệu thì không có tab Tài liệu; Viết tài liệu tạo đúng các mục của mẫu, mục không có thông tin được đánh dấu', async ({ page }) => {
  const fake = await fakeOllama(page, s => (s === 'Next meeting' ? 'NONE' : `- ${s} from the meeting`));
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await expect(docTab(page)).toHaveCount(0);

  await writeMinutes(page);
  expect(fake.asked).toEqual(MINUTES);
  await expect(page.locator('.doc-section h3')).toHaveText(MINUTES);
  await expect(page.locator('[data-doc-sec="0"]')).toHaveText('- Purpose from the meeting');
  const last = page.locator('.doc-section').nth(5);
  await expect(last).toHaveClass(/is-empty/);
  await expect(last.locator('.doc-body')).toHaveText('');
  // Chữ "Chưa có thông tin" hiện bằng ::before của ô trống
  expect(await last.locator('.doc-body').evaluate(el => getComputedStyle(el, '::before').content)).toContain('No information in the meeting.');
  await expect(page.locator('.doc-bar')).toContainText('Written by Ollama · qwen2.5:7b');

  const n = await noteOf(page, SHORT_ID);
  expect(n.doc.sections.map((s: any) => [s.title, s.empty])).toEqual(MINUTES.map(t => [t, t === 'Next meeting']));
  // Tải lại: tài liệu còn, tab còn
  await page.reload();
  await expect(docTab(page)).toBeVisible();
});

test('DOC-02 Viết lại một mục: chỉ một request, mục khác giữ nguyên kể cả chữ vừa sửa tay', async ({ page }) => {
  const fake = await fakeOllama(page, s => `- v1 ${s}`);
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await writeMinutes(page);

  const purpose = page.locator('[data-doc-sec="0"]');
  await purpose.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' (edited)');
  fake.asked = []; fake.reply = s => `- v2 ${s}`;
  await page.locator('[data-action="doc-regen"][data-index="3"]').click();
  await expect(page.locator('[data-doc-sec="3"]')).toHaveText('- v2 Decisions', { timeout: 10_000 });
  expect(fake.asked).toEqual(['Decisions']);
  await expect(purpose).toHaveText('- v1 Purpose (edited)');
  await expect(page.locator('[data-doc-sec="2"]')).toHaveText('- v1 Discussion');
  const n = await noteOf(page, SHORT_ID);
  expect(n.doc.sections.map((s: any) => s.body)).toEqual(['- v1 Purpose (edited)', '- v1 Attendees', '- v1 Discussion', '- v2 Decisions', '- v1 Action items', '- v1 Next meeting']);
});

test('DOC-03 Xuất .md: front-matter và các mục theo thứ tự', async ({ page }) => {
  await fakeOllama(page, s => (s === 'Next meeting' ? 'NONE' : `- ${s}`));
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await writeMinutes(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="doc-export"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/-document\.md$/);
  const md = await readFile((await dl.path())!, 'utf8');
  expect(md).toMatch(/^---\ntitle: "1:1 with Ben"\ndate: "\d{4}-\d\d-\d\d"\n/);
  expect(md).toContain('template: "Meeting minutes"');
  expect(md).toContain('generated_by: "Ollama · qwen2.5:7b"');
  expect(md.match(/^## .+$/gm)).toEqual(MINUTES.map(s => `## ${s}`));
  expect(md).toContain('## Next meeting\n\n_No information in the meeting._');
});

test('DOC-04 Mẫu ghi chú: hướng dẫn từng mục và văn phong lưu được, đi vào prompt của Viết tài liệu', async ({ page }) => {
  const prompts: string[] = [];
  const fake = await fakeOllama(page, s => `- ${s}`);
  page.on('request', r => { if (r.url().endsWith('/api/chat') && r.method() === 'POST') prompts.push(JSON.stringify(r.postDataJSON())); });
  await openApp(page, { settings: LLM_READY });
  await page.goto('/#/settings#templates');
  await page.locator('[data-action="tpl-new"]').click();
  await page.locator('#tpl-name').fill('Client call');
  await page.locator('#tpl-sections').fill('Context\nDecisions | one bullet per decision, who decided');
  await page.locator('#tpl-style').fill('Formal and brief');
  await page.locator('[data-action="tpl-save"]').click();
  // Lưới Mẫu ghi chú chỉ hiện tên mục, không hiện hướng dẫn
  const card = page.locator('[data-tpl-card]', { hasText: 'Client call' });
  await expect(card.locator('.sections li')).toHaveText(['Context', 'Decisions']);
  const tpl = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).templates.find((x: any) => x.name === 'Client call'), STORE_KEY);
  expect(tpl).toMatchObject({ sections: ['Context', 'Decisions'], guide: { Decisions: 'one bullet per decision, who decided' }, style: 'Formal and brief' });
  // Mở lại form: ô Các mục ghi lại dạng "Tên | hướng dẫn"
  await card.locator('[data-action="tpl-edit"]').click();
  await expect(page.locator('#tpl-sections')).toHaveValue('Context\nDecisions | one bullet per decision, who decided');
  await page.keyboard.press('Escape');

  await openNote(page, SHORT_ID);
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[role="menu"] [data-action="doc-open"]').click();
  await modal(page).locator('[data-action="doc-write"]', { hasText: 'Client call' }).click();
  await expect(page.locator('.doc-section h3')).toHaveText(['Context', 'Decisions'], { timeout: 10_000 });
  expect(fake.asked).toEqual(['Context', 'Decisions']);
  expect(prompts[1]).toContain('one bullet per decision, who decided');
  expect(prompts[0]).toContain('Formal and brief');
});
