import { expect, test, type Page } from '@playwright/test';

// Khung Hỏi đáp của màn ghi chú không được giãn rộng hơn cột chứa nó: trước đây hàng câu hỏi gợi ý không xuống dòng
// ép cột ngầm của .chat-panel (và .editor/.editor-grid ở khổ hẹp) rộng theo tổng chiều dài chip, đẩy nút Gửi ra ngoài màn.
const STORE_KEY = 'hat-ghi-chu-proto-v1';
const LONG_SUGGESTIONS = [
  'Ai chịu trách nhiệm cho từng việc cần làm sau cuộc họp hôm nay và hạn chót của mỗi việc là khi nào?',
  'Những rủi ro nào đã được nêu ra nhưng chưa có phương án xử lý cụ thể trong buổi trao đổi này?',
  'Tóm tắt giúp mình các quyết định quan trọng nhất kèm lý do đằng sau từng quyết định',
  'Cuộc họp tiếp theo cần chuẩn bị những tài liệu gì và ai sẽ gửi trước cho cả nhóm?',
];
const VIEWPORTS = [{ width: 1280, height: 800 }, { width: 1100, height: 800 }, { width: 390, height: 844 }];

async function openNote(page: Page, noteId: string) {
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.goto(`/#/note/${noteId}`);
  await page.reload();
  await expect(page.locator('#note-title-input')).toBeVisible();
}

/** Ở khổ hẹp chỉ hiện một khung: chuyển sang khung bên (Lời thoại/Hỏi đáp) nếu có nút chuyển. */
async function showSidePane(page: Page) {
  const sw = page.locator('.pane-switch [data-value="side"]');
  if (await sw.isVisible()) await sw.click();
  await expect(page.locator('#side-pane')).toBeVisible();
}

async function expectNoHorizontalScroll(page: Page) {
  const [scrollW, clientW] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(scrollW, 'trang cuộn ngang được').toBeLessThanOrEqual(clientW);
}

async function expectWithin(page: Page, inner: string, outer: string) {
  const [a, b] = await Promise.all([page.locator(inner).boundingBox(), page.locator(outer).boundingBox()]);
  expect(a!.x, `${inner} lấn trái ${outer}`).toBeGreaterThanOrEqual(b!.x - 0.5);
  expect(a!.x + a!.width, `${inner} lấn phải ${outer}`).toBeLessThanOrEqual(b!.x + b!.width + 0.5);
}

for (const scheme of ['light', 'dark'] as const) {
  for (const vp of VIEWPORTS) {
    test(`Hỏi đáp với nhiều gợi ý dài không tràn ngang, nút Gửi bấm được (${vp.width}px, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize(vp);
      await openNote(page, 'n-1on1-minh');
      await page.locator('.toolbar [data-action="toggle-chat"]').click();
      await showSidePane(page);
      // Gợi ý là danh sách cố định trong code: thêm chip dài thẳng vào DOM để mô phỏng câu hỏi dài, không đổi dữ liệu.
      await page.locator('.suggest-rail').evaluate((rail, items) => {
        for (const s of items) {
          const b = document.createElement('button');
          b.className = 'chip'; b.title = s; b.dataset.action = 'chat-suggest'; b.dataset.value = s;
          const span = document.createElement('span'); span.textContent = s; b.append(span);
          rail.append(b);
        }
      }, LONG_SUGGESTIONS);

      await expectNoHorizontalScroll(page);
      await expectWithin(page, '.chat-panel', '#side-pane .pane-body');
      await expectWithin(page, '.suggest-rail', '.chat-panel');
      await expectWithin(page, '.chat-form', '.chat-panel');
      const panelW = await page.locator('.chat-panel').evaluate(el => [el.scrollWidth, el.clientWidth]);
      expect(panelW[0], '.chat-panel có nội dung tràn ngang').toBeLessThanOrEqual(panelW[1]);

      // Chip dài bị cắt bằng dấu … trong hàng, không đẩy hàng giãn ra.
      const longChip = page.locator('.suggest-rail > .chip').last();
      const chip = await longChip.evaluate(el => ({ w: el.getBoundingClientRect().width, rail: el.parentElement!.clientWidth, cut: el.firstElementChild!.scrollWidth > el.firstElementChild!.clientWidth }));
      expect(chip.w).toBeLessThanOrEqual(chip.rail);
      expect(chip.cut, 'chip dài phải được cắt bằng …').toBe(true);

      // Tab tới chip cuối: hàng tự cuộn để chip nằm trọn trong hàng.
      await longChip.focus();
      await expectWithin(page, '.suggest-rail > .chip:last-child', '.suggest-rail');

      const send = page.locator('[data-form="chat"] button[type="submit"]');
      await send.scrollIntoViewIfNeeded();
      const box = (await send.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
      await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
      await send.click({ timeout: 2_000 });
      await expect(page.locator('#chat-log .bubble-me').last()).toHaveText('Cuộc họp chốt gì?');
      await expectNoHorizontalScroll(page);
    });

    test(`Lời thoại và Bản tóm tắt không tràn ngang (${vp.width}px, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize(vp);
      await openNote(page, 'n-standup-0210');
      await expectNoHorizontalScroll(page);
      await page.locator('.pane-notes [data-action="note-tab"][data-value="enhanced"]').click();
      await expect(page.locator('.enhanced')).toBeVisible();
      await expectNoHorizontalScroll(page);
      await expectWithin(page, '.enhanced', '.pane-notes');
      await showSidePane(page);
      await expect(page.locator('#transcript-list')).toBeVisible();
      await expectNoHorizontalScroll(page);
      await expectWithin(page, '#transcript-list', '#side-pane');
    });
  }
}
