import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, enhancedTab, fakeServers, freshStart, modal, openNote, testLlmConnection } from './ai/helpers';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFromHome } from './recording/helpers';

// Vẽ lại từng phần ở onboarding, hộp thoại, menu kéo, #cmp-body và khung lời thoại lúc đang ghi:
// node không đổi vẫn là node cũ, focus và vị trí cuộn giữ nguyên, hiệu ứng mở không chạy lại.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

/** Đánh dấu node để so sau thao tác, và ghi lại mọi hiệu ứng CSS bắt đầu từ giờ (trừ chuyển động lặp bên trong mascot SVG). */
async function mark(page: Page, marks: Record<string, string>) {
  await page.evaluate(m => {
    const w = window as any; w.__marks = w.__marks || {};
    for (const [k, s] of Object.entries(m)) { const el = document.querySelector(s); if (!el) throw new Error('không có ' + s); w.__marks[k] = el; }
    w.__anims = [];
    if (!w.__animWatch) { w.__animWatch = true; document.addEventListener('animationstart', e => { if (e.target instanceof HTMLElement) w.__anims.push(`${e.target.className}|${e.animationName}`); }, true); }
  }, marks);
}
/** Các node đã đánh dấu vẫn nằm trong trang và vẫn khớp selector cũ */
async function same(page: Page, marks: Record<string, string>) {
  return page.evaluate(m => Object.fromEntries(Object.entries(m).map(([k, s]) => { const old = (window as any).__marks[k]; return [k, !!old && old.isConnected && document.querySelector(s) === old]; })), marks);
}
const allTrue = (marks: Record<string, string>) => Object.fromEntries(Object.keys(marks).map(k => [k, true]));
const anims = (page: Page) => page.evaluate(() => (window as any).__anims as string[]);
/** Vẽ lại như khi có thay đổi từ nơi khác (router nghe hashchange) */
const rerender = (page: Page) => page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));

test('onboarding: vẽ lại giữ ô tên đang gõ, focus, mascot; sang bước 2 giữ khung thẻ', async ({ page }) => {
  await freshStart(page);
  const name = page.locator('#ob-name');
  await expect(name).toBeFocused();
  await name.pressSequentially('Tuấn');
  const keep = { card: '.onboard-card', name: '#ob-name', mascot: '.onboard-card svg.mascot', dots: '.onboard-card .dots' };
  await mark(page, keep);

  await rerender(page);
  expect(await same(page, keep)).toEqual(allTrue(keep));
  await expect(name).toHaveValue('Tuấn');
  await expect(name).toBeFocused();
  // Gõ tiếp vào đúng chỗ con trỏ
  await page.keyboard.type(' Anh');
  await expect(name).toHaveValue('Tuấn Anh');

  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  await expect(page.locator('#ob-agree-field')).toBeVisible();
  expect(await same(page, { card: keep.card, dots: keep.dots })).toEqual({ card: true, dots: true });
  // Chấm bước đã đổi tại chỗ
  await expect(page.locator('.onboard-card .dots i.is-on')).toHaveCount(2);
  expect(await anims(page)).toEqual([]);

  await page.locator('#ob-agree-field label.check').click();
  await mark(page, { agree: '#ob-agree' });
  await rerender(page);
  expect(await same(page, { agree: '#ob-agree' })).toEqual({ agree: true });
  await expect(page.locator('#ob-agree')).toBeChecked();
  await expect(page.locator('[data-action="ob-agree-next"]')).not.toHaveAttribute('aria-disabled', 'true');
});

test('hộp thoại: "Running 2 models" chuyển sang "Compare" tại chỗ; đổi bản ở #cmp-body giữ ô chọn, focus và chỗ cuộn', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await fakeServers(page, { delay: 900 });
  await openApp(page);
  await testLlmConnection(page);
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await page.locator('[data-action="ver-redo"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Try another model');
  for (const m of ['qwen2.5:7b', 'llama3.1:8b']) await modal(page).locator(`[data-action="redo-pick"][data-model="${m}"]`).click();
  await modal(page).locator('#redo-go').click();

  await expect(modal(page).locator('#modal-title')).toHaveText('Running 2 models');
  const shell = { scrim: '#modal-root .scrim', box: '#modal-root .modal', head: '#modal-root .modal-head' };
  await page.waitForFunction(() => document.querySelector('#modal-root .modal')!.getAnimations().every(a => a.playState === 'finished'));
  await mark(page, shell);

  await expect(modal(page).locator('#modal-title')).toHaveText('Compare two summaries', { timeout: 10_000 });
  expect(await same(page, shell)).toEqual(allTrue(shell));
  // Không chạy lại hiệu ứng mở (scrim mờ dần, hộp phóng lên)
  expect((await anims(page)).filter(a => /fade-in|pop-in/.test(a))).toEqual([]);
  // Hộp khác: focus về ô đầu như vừa mở (select gốc ẩn, focus nằm ở combobox tự vẽ của nó)
  await expect(page.locator('#cmp-a-cb')).toBeFocused();

  // #cmp-body: đổi bản bên phải
  const body = page.locator('#modal-root .modal-body');
  await page.locator('#cmp-b').focus();
  const y = await body.evaluate(el => { el.scrollTop = 60; return el.scrollTop; });
  expect(y).toBeGreaterThan(0);
  const cmp = { body: '#cmp-body', a: '#cmp-a', b: '#cmp-b', boxB: '#cmp-b-cb', colA: '#cmp-body .cmp-col:first-child section' };
  await mark(page, cmp);
  const other = await page.locator('#cmp-b option:not(:checked)').evaluateAll((os, a) => (os as HTMLOptionElement[]).map(o => o.value).find(v => v !== a)!, await page.locator('#cmp-a').inputValue());
  await page.locator('#cmp-b').selectOption(other);

  await expect(page.locator('#cmp-b')).toHaveValue(other);
  expect(await same(page, cmp)).toEqual(allTrue(cmp));
  await expect(page.locator('#cmp-b-cb')).toBeFocused();
  await expect(page.locator('#cmp-body .cmp-col').nth(1)).toContainText('A 14-minute standup');
  // Giữ chỗ cuộn; chỉ bị kẹp lại khi nội dung mới ngắn hơn
  const after = await body.evaluate(el => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }));
  expect(after.top).toBe(Math.min(y, after.max));
  expect(after.top).toBeGreaterThan(0);
});

test('menu kéo: vẽ lại lúc đang mở giữ node, focus, chỗ cuộn, không trượt vào lại; mở lại thì vẫn trượt vào', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await openApp(page);
  await page.locator('[data-action="open-drawer"]').click();
  const drawer = page.locator('#drawer');
  await expect(drawer).toBeVisible();
  await page.waitForFunction(() => document.getElementById('drawer')!.getAnimations().every(a => a.playState === 'finished'));
  const y = await drawer.evaluate(el => { el.scrollTop = 40; return el.scrollTop; });
  expect(y).toBeGreaterThan(0);
  const link = drawer.locator('a[href="#/tasks"]');
  await link.focus();
  const keep = { nav: '#drawer nav', link: '#drawer a[href="#/tasks"]', mascot: '#drawer .mascot-slot svg' };
  await mark(page, keep);

  await rerender(page);
  expect(await same(page, keep)).toEqual(allTrue(keep));
  await expect(link).toBeFocused();
  expect(await drawer.evaluate(el => el.scrollTop)).toBe(y);
  expect((await anims(page)).filter(a => /slide-in|fade-in/.test(a))).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(page.locator('#drawer-root')).not.toHaveClass(/is-open/);
  await page.locator('[data-action="open-drawer"]').click();
  await expect.poll(() => anims(page)).toContainEqual(expect.stringMatching(/^drawer\|slide-in$/));
});

test.describe('khung lời thoại lúc đang ghi', () => {
  // Cửa sổ thấp để khung lời thoại cuộn được trước khi hết 6 dòng mẫu
  test.use({ viewport: { width: 1280, height: 400 } });

  test('dòng mới thêm vào cuối, dòng cũ giữ node; bám cuối khi đang ở cuối, không kéo xuống khi đang cuộn lên', async ({ page }) => {
    test.setTimeout(90_000);
    await openApp(page, { settings: BASE_SETTINGS });
    await recordFromHome(page);
    // #187 bỏ dòng nguồn khỏi panel lời thoại lúc ghi, khung lời thoại cao hơn: giới hạn chiều cao để vẫn cuộn được trước khi hết 6 dòng mẫu
    await page.addStyleTag({ content: '#transcript-body { max-height: 180px; }' });
    const lines = page.locator('#transcript-list .t-line:not(.t-live)');
    await expect(lines).toHaveCount(1, { timeout: 10_000 });
    const keep = { head: '#side-pane .pane-head', body: '#transcript-body', list: '#transcript-list', first: '#transcript-list .t-line', marks: '#marks-row' };
    await mark(page, keep);

    await expect(lines).toHaveCount(2, { timeout: 10_000 });
    expect(await same(page, keep)).toEqual(allTrue(keep));
    await expect(page.locator('#side-pane .t-count')).toHaveText('2 segments');

    // Đủ dòng để khung cuộn được, đang ở cuối thì vẫn ở cuối
    const body = page.locator('#transcript-body');
    const gap = () => body.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
    await expect.poll(() => body.evaluate(el => el.scrollHeight > el.clientHeight + 40), { timeout: 30_000 }).toBe(true);
    expect(await gap()).toBeLessThanOrEqual(2);
    const n = await lines.count();
    expect(n, 'còn dòng mẫu để thêm').toBeLessThan(6);

    // Cuộn lên đọc: dòng mới tới không kéo xuống
    await body.evaluate(el => { el.scrollTop = 0; });
    await expect(lines).toHaveCount(n + 1, { timeout: 10_000 });
    expect(await body.evaluate(el => el.scrollTop)).toBe(0);
    expect(await same(page, keep)).toEqual(allTrue(keep));
  });
});
