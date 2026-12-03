import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, LONG_MODEL, chatCalls, compareFrame, enhancedTab, fakeServers, modal, noteOf, openApp, openCompareModal, openNote, seedLongModelVersions, testLlmConnection, toastWith } from './helpers';

// 10.7 Chạy 2 model song song. Chuẩn bị như SS-04: đã Kết nối Ollama (3 model), mở ghi chú đã có 1 bản tóm tắt, tích 2 model.

const A = 'qwen2.5:7b';
const B = 'llama3.1:8b';

async function pickTwo(page: Page) {
  await testLlmConnection(page);
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await page.locator('[data-action="ver-redo"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Try another model');
  for (const m of [A, B]) await modal(page).locator(`[data-action="redo-pick"][data-model="${m}"]`).click();
  const go = modal(page).locator('#redo-go');
  await expect(go).toHaveText('Run 2 models and compare');
  return go;
}
const columnOf = (page: Page, model: string) => modal(page).locator('.cmp-col', { has: page.locator('select option:checked', { hasText: model }) });

async function runBoth(page: Page) {
  const go = await pickTwo(page);
  await go.click();
}

test('SS-06 cả hai xong: hộp 2 cột, thêm 2 phiên bản, bản đang dùng không đổi, mở So sánh đúng 2 bản đó', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 900 });
  await openApp(page);
  await runBoth(page);

  await expect(modal(page).locator('#modal-title')).toHaveText('Running 2 models');
  await expect(modal(page).locator('.pair-grid .pair-col')).toHaveCount(2);
  await expect(modal(page).locator('#pair-0 strong')).toHaveText(`Ollama · ${A}`);
  await expect(modal(page).locator('#pair-1 strong')).toHaveText(`Ollama · ${B}`);

  await expect(modal(page).locator('#modal-title')).toHaveText('Compare two summaries', { timeout: 10_000 });
  await expect(toastWith(page, 'Both models are done')).toBeVisible();
  expect(chatCalls(srv).map(c => c.model).sort()).toEqual([A, B].sort());
  const n = await noteOf(page, DONE_ID);
  expect(n.versions).toHaveLength(3);
  // Bản đang dùng vẫn là bản tóm tắt có sẵn (bản 1)
  expect(n.vActive).toBe(n.versions[0].id);
  expect(n.enhanced.summary).toMatch(/^A 14-minute standup/);
  const [, va, vb] = n.versions;
  expect([va.model, vb.model].sort()).toEqual([A, B].sort());
  const ids = [await modal(page).locator('#cmp-a').inputValue(), await modal(page).locator('#cmp-b').inputValue()];
  expect(ids.sort()).toEqual([va.id, vb.id].sort());
  await expect(modal(page).locator('[data-action="cmp-use"]')).toHaveCount(2);
});

test('SS-09 một bên lỗi: "Xong 1 trong 2 model", bên lỗi có lý do và Chạy lại, không mở So sánh, tab hiện bản vừa xong', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 500 });
  await openApp(page);
  const go = await pickTwo(page);
  srv.missing = [B]; // ollama rm llama3.1:8b sau khi tích
  await go.click();

  await expect(modal(page).locator('#process-title')).toHaveText('1 of 2 models finished', { timeout: 10_000 });
  await expect(modal(page).locator('#pair-0 .pair-ok')).toHaveText('Done · 2 tasks · saved as a version');
  await expect(modal(page).locator('#pair-1 .pair-err')).toHaveText('Error 404 from the server.');
  await expect(modal(page).locator('#pair-1 [data-action="ver-redo-run"]')).toHaveText('Run again');
  await expect(modal(page).locator('.modal-foot')).toContainText('Open AI models');
  await expect(page.locator('#modal-title', { hasText: 'Compare two summaries' })).toHaveCount(0);

  const n = await noteOf(page, DONE_ID);
  expect(n.versions).toHaveLength(2);
  expect(n.versions[1].model).toBe(A);
  expect(n.vActive).toBe(n.versions[0].id);
  expect(n.enhanced.summary).toMatch(/^A 14-minute standup/);
  await modal(page).locator('.modal-foot button', { hasText: 'Close' }).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.ver-info strong')).toHaveText('Version 2/2');
  await expect(page.locator('.ver-info')).toContainText(`Ollama · ${A}`);
  await expect(page.locator('.enhanced')).toContainText(`Bản tóm tắt của ${A}`);
  await expect(page.locator('[data-action="ver-use"]')).toBeVisible();
});

test('SS-12 Dùng bản này ở màn So sánh: mục chỉ có một bên nền vàng, bản chọn thành Đang dùng, tab Bản tóm tắt và Việc cần làm theo bản đó', async ({ page }) => {
  await fakeServers(page, { delay: 300 });
  await openApp(page);
  await runBoth(page);
  await expect(modal(page).locator('#modal-title')).toHaveText('Compare two summaries', { timeout: 10_000 });

  const colB = columnOf(page, B);
  const only = colB.locator('.cmp-list li.is-only');
  await expect(only).toHaveCount(1);
  await expect(only).toContainText(`Việc riêng của ${B}`);
  await expect(only.locator('.cmp-tag')).toHaveText('Only in this version');
  await expect(colB.locator('.cmp-list li:not(.is-only)', { hasText: 'Gửi kế hoạch chi tiết' })).toHaveCount(1);
  const bg = await page.evaluate(() => {
    const li = document.querySelector('.cmp-list li.is-only') as HTMLElement;
    const probe = document.createElement('div'); probe.style.background = 'var(--sun-soft)'; document.body.appendChild(probe);
    const want = getComputedStyle(probe).backgroundColor; probe.remove();
    return { got: getComputedStyle(li).backgroundColor, want };
  });
  expect(bg.got).toBe(bg.want);

  await colB.locator('[data-action="cmp-use"]').click();
  await expect(toastWith(page, 'Set as the main version')).toBeVisible();
  const n = await noteOf(page, DONE_ID);
  const vB = n.versions.find((v: any) => v.model === B);
  expect(n.vActive).toBe(vB.id);

  await expect(page.locator('.ver-info strong')).toHaveText(/· in use$/);
  await expect(page.locator('.ver-info')).toContainText(`Ollama · ${B}`);
  await expect(page.locator('.enhanced')).toContainText(`Bản tóm tắt của ${B}`);
  // Mở lại So sánh: cột của bản vừa chọn có nhãn Đang dùng
  await page.locator('[data-action="ver-compare"]').click();
  await expect(columnOf(page, B).locator('.cmp-active')).toHaveText('In use');
  await modal(page).locator('.modal-foot button', { hasText: 'Close' }).click();

  await page.goto('/#/tasks');
  await page.locator('[data-action="tasks-status"][data-value="all"]').click();
  const group = page.locator('.task-group-title', { hasText: 'Product team standup' }).locator('xpath=following-sibling::ul[1]');
  // Ghi chú mẫu English: phần "(due: …)" theo prompts.due của en (ngôn ngữ cuộc họp); tên việc và hạn là chữ model giả trả về
  await expect(group.locator('.check-text-main')).toHaveText(['Gửi kế hoạch chi tiết (due: thứ Tư)', `Việc riêng của ${B}`]);
});

/* Bố cục hộp So sánh khi một nhãn dài hơn cột ("Bản 2 · Google · gemini-3.6-flash (đang dùng)"): trước đây cột ngầm của .cmp-col
   nở theo nhãn, ô chọn và chữ tràn sang cột bên và ra ngoài mép hộp (docs/t111-evidence/README.md). */
for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 1000]) {
    test(`hộp So sánh với tên model dài (${theme}, ${width}px): hai cột nằm trong hộp, không đè nhau, ô chọn rút gọn nhãn, "5 giây" không bị che`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme: theme });
      await openApp(page);
      await seedLongModelVersions(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await openCompareModal(page);

      const f = await compareFrame(page);
      expect(f.cols).toHaveLength(2);
      const [a, b] = f.cols;
      // Cột trái là bản đang dùng (Gemini, tên dài), cột phải là bản mẫu
      expect(a.label).toBe(`Version 2 · Google · ${LONG_MODEL} (in use)`);
      expect(b.label).toBe('Version 1 · Sample');
      for (const c of [a, b]) {
        // Cột nằm trong lề của thân hộp, không có gì tràn ra ngoài cột
        expect(c.col.left).toBeGreaterThanOrEqual(f.inner.left - 0.5);
        expect(c.col.right).toBeLessThanOrEqual(f.inner.right + 0.5);
        expect(c.scrollWidth).toBeLessThanOrEqual(c.clientWidth);
        for (const part of [c.box, c.head, c.p]) {
          expect(part.left).toBeGreaterThanOrEqual(c.col.left - 0.5);
          expect(part.right).toBeLessThanOrEqual(c.col.right + 0.5);
        }
      }
      // Hai cột không chồng lên nhau và chia đều
      expect(a.col.right).toBeLessThanOrEqual(b.col.left);
      expect(Math.abs(a.col.width - b.col.width)).toBeLessThan(1);
      // Nhãn dài rút gọn bằng … và rê chuột thấy đủ; nhãn ngắn không rút gọn
      expect(a.truncated).toBe(true);
      expect(a.ellipsis).toBe('ellipsis');
      expect(a.title).toBe(`Version 2 · Google · ${LONG_MODEL} (in use)`);
      expect(b.truncated).toBe(false);
      expect(b.title).toBe('Version 1 · Sample');
      // "5 giây" của cột trái nằm trong cột và không bị ô chọn cột phải che
      expect(a.secs).not.toBeNull();
      expect(a.secs!.right).toBeLessThanOrEqual(a.col.right + 0.5);
      expect(a.secsCovered).toBe(false);
      await expect(modal(page).locator('.cmp-col').first().locator('.cmp-head > span.small')).toHaveText('5 seconds');
    });
  }
}
