import { expect, test, type Page } from '@playwright/test';
import { fakeServers, pickFakeModel } from './ai/helpers';

// Khung Hỏi đáp của màn ghi chú không được giãn rộng hơn cột chứa nó: trước đây hàng câu hỏi gợi ý không xuống dòng
// ép cột ngầm của .chat-panel (và .editor/.editor-grid ở khổ hẹp) rộng theo tổng chiều dài chip, đẩy nút Gửi ra ngoài màn.
const STORE_KEY = 'tawny-v1';
const LONG_SUGGESTIONS = [
  'Ai chịu trách nhiệm cho từng việc cần làm sau cuộc họp hôm nay và hạn chót của mỗi việc là khi nào?',
  'Những rủi ro nào đã được nêu ra nhưng chưa có phương án xử lý cụ thể trong buổi trao đổi này?',
  'Tóm tắt giúp mình các quyết định quan trọng nhất kèm lý do đằng sau từng quyết định',
  'Cuộc họp tiếp theo cần chuẩn bị những tài liệu gì và ai sẽ gửi trước cho cả nhóm?',
];
const VIEWPORTS = [{ width: 1280, height: 800 }, { width: 1100, height: 800 }, { width: 390, height: 844 }];

/** Model tóm tắt chọn sẵn là Ollama giả (page.route) để gửi câu hỏi được mà không gọi mạng thật. */
async function openNote(page: Page, noteId: string) {
  await fakeServers(page);
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await pickFakeModel(page);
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

/** Từ 1024px html/body khoá cuộn và .main là khung cuộn của trang, nên đo cả hai. */
async function expectNoHorizontalScroll(page: Page) {
  const sizes = await page.evaluate(() => [document.documentElement, document.querySelector('.main')!].map(el => [el.scrollWidth, el.clientWidth]));
  expect(sizes[0][0], 'trang cuộn ngang được').toBeLessThanOrEqual(sizes[0][1]);
  expect(sizes[1][0], '.main cuộn ngang được').toBeLessThanOrEqual(sizes[1][1]);
}

const RAIL_FADE = 28;

/** content: đo khung nội dung (bỏ padding) của `inner` thay cho khung viền. */
async function expectWithin(page: Page, inner: string, outer: string, { content = false } = {}) {
  const innerBox = content
    ? page.locator(inner).evaluate(el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const l = parseFloat(cs.paddingLeft); return { x: r.x + l, width: r.width - l - parseFloat(cs.paddingRight) }; })
    : page.locator(inner).boundingBox();
  const [a, b] = await Promise.all([innerBox, page.locator(outer).boundingBox()]);
  expect(a!.x, `${inner} lấn trái ${outer}`).toBeGreaterThanOrEqual(b!.x - 0.5);
  expect(a!.x + a!.width, `${inner} lấn phải ${outer}`).toBeLessThanOrEqual(b!.x + b!.width + 0.5);
}

for (const scheme of ['light', 'dark'] as const) {
  for (const vp of VIEWPORTS) {
    test(`Hỏi đáp với nhiều gợi ý dài không tràn ngang, nút Gửi bấm được (${vp.width}px, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize(vp);
      await openNote(page, 'n-1on1-minh');
      // #186: Hỏi về cuộc họp nằm ở đầu khung Lời thoại; màn hẹp mở khung đó trước
      await showSidePane(page);
      await page.locator('#side-pane [data-action="toggle-chat"]').click();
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
      // states.css (T96) đệm hàng gợi ý thêm --ring-reach mỗi bên và kéo lề âm đúng bằng phần đó để vòng focus của chip
      // sát mép không bị cắt: khung viền của hàng cố ý lấn ra ngoài khung, còn khung nội dung (chỗ chip nằm) phải ở trong.
      await expectWithin(page, '.suggest-rail', '.chat-panel', { content: true });
      await expectWithin(page, '.chat-form', '.chat-panel');
      // Phần đệm đó lấn qua mép phải khung (--ring-reach 5px, lề phải gốc 4px) nên scrollWidth có thể hơn 1px.
      // Chỉ chấp nhận phần lấn nằm trọn trong phần đệm trống của hàng gợi ý, không phải chip hay nội dung khác.
      const panelW = await page.locator('.chat-panel').evaluate(el => {
        const rail = el.querySelector('.suggest-rail')!;
        const over = Math.max(0, Math.ceil(rail.getBoundingClientRect().right - el.getBoundingClientRect().right));
        return { scroll: el.scrollWidth, client: el.clientWidth, over, pad: parseFloat(getComputedStyle(rail).paddingRight) };
      });
      expect(panelW.over, 'hàng gợi ý lấn mép phải quá phần đệm cho vòng focus').toBeLessThanOrEqual(panelW.pad);
      expect(panelW.scroll, '.chat-panel có nội dung tràn ngang').toBeLessThanOrEqual(panelW.client + panelW.over);

      // Chip dài bị cắt bằng dấu … trong hàng, không đẩy hàng giãn ra.
      const longChip = page.locator('.suggest-rail > .chip').last();
      const chip = await longChip.evaluate(el => ({ w: el.getBoundingClientRect().width, rail: el.parentElement!.clientWidth, cut: el.firstElementChild!.scrollWidth > el.firstElementChild!.clientWidth }));
      expect(chip.w).toBeLessThanOrEqual(chip.rail);
      expect(chip.cut, 'chip dài phải được cắt bằng …').toBe(true);

      // Đi qua từng chip bằng Tab: hàng tự cuộn để chip đang focus không nằm dưới mép mờ
      // (mép mờ chỉ có ở phía còn cuộn được, nên ở đầu/cuối hàng chip được sát mép).
      const chips = page.locator('.suggest-rail > .chip');
      const count = await chips.count();
      await chips.first().focus();
      for (let i = 0; i < count; i++) {
        if (i > 0) await page.keyboard.press('Tab');
        await expect(chips.nth(i)).toBeFocused();
        const g = await chips.nth(i).evaluate(el => {
          const rail = el.parentElement!; const r = rail.getBoundingClientRect(); const c = el.getBoundingClientRect();
          return { left: c.left - r.left, right: r.right - c.right, atStart: rail.scrollLeft <= 0.5, atEnd: rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 0.5 };
        });
        expect(g.left, `chip ${i} lấn trái hàng`).toBeGreaterThanOrEqual(-0.5);
        expect(g.right, `chip ${i} lấn phải hàng`).toBeGreaterThanOrEqual(-0.5);
        if (!g.atStart) expect(g.left, `chip ${i} nằm dưới mép mờ trái`).toBeGreaterThanOrEqual(RAIL_FADE - 1);
        if (!g.atEnd) expect(g.right, `chip ${i} nằm dưới mép mờ phải`).toBeGreaterThanOrEqual(RAIL_FADE - 1);
      }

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
