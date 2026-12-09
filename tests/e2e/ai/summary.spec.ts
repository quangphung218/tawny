import { expect, test, type Page } from '@playwright/test';
import { LLM_READY, LONG_ID, LONG_PARTS, SHORT_ID, chatCalls, enhancedTab, fakeServers, longNote, modal, noteOf, openApp, openNote, seedNotes, watchTexts, watched } from './helpers';

// 10.6 Tóm tắt một model. Ollama giả lập bằng page.route, đã Kết nối và chọn sẵn qwen2.5:7b (LLM_READY).

const enhanceBtn = (page: Page) => page.locator('[data-action="enhance"]');
const steps = (page: Page) => modal(page).locator('.chunk-steps li');

test('TT-03 Ollama, lời thoại ngắn: gọi một lần, hộp có số ký tự đã nhận và nút Huỷ, không có dãy Phần', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 800 });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await watchTexts(page, '#llm-progress', '__progress');
  await enhanceBtn(page).click();

  await expect(modal(page).locator('#modal-title')).toHaveText('Summarizing the meeting');
  await expect(modal(page).locator('#process-title')).toHaveText('Ollama · qwen2.5:7b is writing…');
  await expect(modal(page).locator('.modal-foot button', { hasText: 'Cancel' })).toBeVisible();
  await expect(modal(page).locator('.chunk-steps')).toHaveCount(0);

  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  await expect(page.locator('#modal-root')).toBeEmpty();
  expect((await watched(page, '__progress')).some(t => /^Received \d+ characters?…$/.test(t))).toBe(true);
  const calls = chatCalls(srv);
  expect(calls.map(c => [c.server, c.path, c.kind, c.model])).toEqual([['ollama', '/api/chat', 'summary', 'qwen2.5:7b']]);
  await expect(page.locator('.ver-pick')).toContainText('Version 1/1');
  await expect(page.locator('.ver-pick')).toContainText('Ollama · qwen2.5:7b');
  await expect(page.locator('.enh-hint')).not.toContainText('Sample result');
  const n = await noteOf(page, SHORT_ID);
  expect(n.enhanced.by).toMatchObject({ provider: 'ollama', model: 'qwen2.5:7b' });
  expect(n.versions).toHaveLength(1);
  expect(n.versions[0].chunks).toBe(0);
});

// Theo CSV (prototype không có chữ "Tạo bởi"): thanh phiên bản ghi "Tạo bởi <nhà cung cấp> · <model>"; bản mẫu vẫn ghi "Bản mẫu".
test('TT-03 bản tóm tắt ghi "Tạo bởi Ollama · tên model"', async ({ page }) => {
  await fakeServers(page);
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await enhanceBtn(page).click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  await expect(page.locator('.ver-pick')).toContainText('Ollama · qwen2.5:7b');
});

test('TT-05 lời thoại dài: dãy Phần 1/N … Gộp các phần, nhãn đang chạy tô vàng, nhãn xong có ✓, kết quả là một bản gộp', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 700 });
  await openApp(page, { settings: LLM_READY });
  await seedNotes(page, [longNote()]);
  await openNote(page, LONG_ID);
  await enhanceBtn(page).click();

  await expect(steps(page)).toHaveText([...Array.from({ length: LONG_PARTS }, (_, i) => `Part ${i + 1}/${LONG_PARTS}`), 'Merge parts']);
  // Đang ở Phần 2: Phần 1 xong có ✓, Phần 2 tô vàng
  await expect(steps(page).nth(1)).toHaveClass(/is-active/);
  await expect(steps(page).nth(0)).toHaveClass(/is-done/);
  await expect(steps(page).nth(2)).not.toHaveClass(/is-(active|done)/);
  const look = await page.evaluate(() => {
    const li = document.querySelectorAll('.chunk-steps li');
    const probe = document.createElement('div'); probe.style.background = 'var(--sun)'; document.body.appendChild(probe);
    const sun = getComputedStyle(probe).backgroundColor; probe.remove();
    return { activeBg: getComputedStyle(li[1]).backgroundColor, sun, doneMark: getComputedStyle(li[0], '::before').content, idleMark: getComputedStyle(li[2], '::before').content };
  });
  expect(look.activeBg).toBe(look.sun);
  expect(look.doneMark).toBe('"✓ "');
  expect(look.idleMark).toBe('none');
  await expect(steps(page).last()).toHaveClass(/is-active/, { timeout: 10_000 });
  await expect(steps(page).nth(LONG_PARTS - 1)).toHaveClass(/is-done/);

  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  expect(chatCalls(srv).map(c => c.kind)).toEqual([...Array(LONG_PARTS).fill('chunk'), 'summary']);
  const n = await noteOf(page, LONG_ID);
  expect(n.versions).toHaveLength(1);
  expect(n.versions[0].chunks).toBe(LONG_PARTS);
  expect(n.enhanced.summary).toBe('Bản tóm tắt của qwen2.5:7b: nhóm chốt phương án hai.');
  await expect(page.locator('#toast-root .toast', { hasText: `(${LONG_PARTS} parts)` })).toBeVisible();
});

test('TT-06 lỗi giữa chừng → Chạy tiếp: hộp lỗi ghi Đã xong 1/N phần, chạy tiếp chỉ gọi các phần còn thiếu', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 400 });
  await openApp(page, { settings: LLM_READY });
  await seedNotes(page, [longNote()]);
  await openNote(page, LONG_ID);
  // Tắt Ollama khi đang ở Phần 2
  srv.failIf = c => c.kind === 'chunk' && /(?:Transcript part|Lời thoại phần) 2\//.test(c.body.messages[1].content);
  await enhanceBtn(page).click();

  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn\'t summarize', { timeout: 10_000 });
  await expect(modal(page)).toContainText(`1/${LONG_PARTS} parts done.`);
  const resume = modal(page).locator('[data-action="ver-redo-run"]');
  await expect(resume).toHaveText('Continue');
  expect(chatCalls(srv)).toHaveLength(2);

  // Bật lại Ollama rồi Chạy tiếp
  srv.failIf = undefined; srv.calls.length = 0;
  await resume.click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Summarizing the meeting');
  await expect(steps(page).nth(0)).toHaveClass(/is-done/);
  await expect(steps(page).nth(1)).toHaveClass(/is-active/);
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  const parts = chatCalls(srv).map(c => c.kind === 'chunk' ? Number(/(?:Transcript part|Lời thoại phần) (\d+)\//.exec(c.body.messages[1].content)![1]) : c.kind);
  expect(parts).toEqual([2, 3, 'summary']);
  const n = await noteOf(page, LONG_ID);
  expect(n.versions).toHaveLength(1);
  expect(n.versions[0].chunks).toBe(LONG_PARTS);
});

test('TT-09 không gọi được server: hộp lỗi hướng dẫn kiểm tra server và CORS, có Mở Model AI và Thử lại', async ({ page }) => {
  const srv = await fakeServers(page, { down: true });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await enhanceBtn(page).click();

  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn\'t summarize', { timeout: 10_000 });
  // #191: câu cho người dùng hiện ngay; địa chỉ và CORS trong Chi tiết thu gọn
  await expect(modal(page).getByText("Ollama isn't running on this computer.")).toBeVisible();
  const det = modal(page).locator('details.err-details');
  await expect(det.locator('code').first()).toBeHidden();
  await det.locator('summary').click();
  await expect(det).toContainText("Couldn't reach http://localhost:11434.");
  await expect(det).toContainText('OLLAMA_ORIGINS="*" ollama serve');
  await expect(modal(page).locator('.modal-foot a[href="#/settings/ai"]')).toHaveText('Open Settings › AI models');
  await expect(modal(page).locator('.modal-foot [data-action="ver-redo-run"]')).toHaveText('Try again');
  expect(chatCalls(srv)).toHaveLength(1);
  expect((await noteOf(page, SHORT_ID)).enhanced).toBeNull();

  // Bật lại server, Thử lại thì tóm tắt được
  srv.down = false;
  await modal(page).locator('[data-action="ver-redo-run"]').click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
});
