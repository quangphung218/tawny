import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, openApp } from '../recording/helpers';

/* Ảnh trước/sau T96: trạng thái tương tác (focus, lỗi, khoá) bị sai ở viền và vòng focus (docs/t96-evidence/README.md).
   Chỉ chạy khi đặt T96_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ đúng trên mã trước T96
   và cả hai lần chạy ghi đè ảnh trong docs/t96-evidence/.
   T96_SHOT=before chụp hiện trạng và kiểm đúng chỗ sai (chỉ xanh trên mã trước T96); T96_SHOT=after chụp sau khi sửa và kiểm đã hết lỗi.
   Mỗi cảnh chụp ở cả sáng và tối, đúng lúc đang ở trạng thái lỗi (focus bằng bàn phím, bấm chuột, ô đang lỗi), khung đỏ nét đứt khoanh chỗ cần nhìn.
   Chạy: T96_SHOT=before npx playwright test tests/e2e/evidence/t96-interactive-states.spec.ts (hoặc T96_SHOT=after),
   hoặc qua npm: npm run test:e2e --t96_shot=before -- tests/e2e/evidence/t96-interactive-states.spec.ts */

const MODE = process.env.T96_SHOT || process.env.npm_config_t96_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T96_SHOT=before hoặc T96_SHOT=after');
const OUT = path.join(process.cwd(), 'docs', 't96-evidence', SHOT || 'none');
const AFTER = SHOT === 'after';

test.use({ viewport: { width: 1280, height: 900 }, permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

type Theme = 'light' | 'dark';
const THEMES: Theme[] = ['light', 'dark'];

async function open(page: Page, theme: Theme, hash: string) {
  await openApp(page, { settings: { theme, privacy: { cloudSpeech: 'never' } } });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.goto('/' + hash);
  // Trình soạn không có h1 (tiêu đề là ô nhập): chờ thanh công cụ
  await expect(page.locator(hash.startsWith('#/note/') ? '.toolbar' : '#view h1').first()).toBeVisible();
}

/** Focus bằng bàn phím: một lần Tab để trình duyệt vào chế độ bàn phím, rồi chuyển focus tới đúng control */
async function keyFocus(page: Page, target: Locator) {
  await page.keyboard.press('Tab');
  await target.evaluate(el => { (el as HTMLElement).focus(); el.scrollIntoView({ block: 'center', inline: 'nearest' }); });
  await expect(target).toBeFocused();
  await page.waitForTimeout(250); // chờ hết transition viền/bóng
}

/** Vòng focus (outline) có nằm trọn trong khung cắt gần nhất (overflow khác visible) không */
function ringInsideClip(target: Locator) {
  return target.evaluate(el => {
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    const reach = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ps = getComputedStyle(p);
      if (ps.overflowX === 'visible' && ps.overflowY === 'visible') continue;
      const c = p.getBoundingClientRect();
      const l = c.left + parseFloat(ps.borderLeftWidth), t = c.top + parseFloat(ps.borderTopWidth);
      const rr = c.right - parseFloat(ps.borderRightWidth), b = c.bottom - parseFloat(ps.borderBottomWidth);
      return r.left - reach >= l - 0.5 && r.top - reach >= t - 0.5 && r.right + reach <= rr + 0.5 && r.bottom + reach <= b + 0.5;
    }
    return true;
  });
}
const outlineOf = (t: Locator) => t.evaluate(el => getComputedStyle(el).outlineStyle);
/** Độ mờ thật của control (nhân opacity của nó và các lớp cha) */
const opacityOf = (t: Locator) => t.evaluate(el => { let o = 1; for (let p: Element | null = el; p; p = p.parentElement) o *= parseFloat(getComputedStyle(p).opacity); return o; });

/** Khung đỏ nét đứt quanh `marks` (cách control 10px để không che vòng focus), rồi chụp vùng bao `area` */
async function shoot(page: Page, area: Locator, marks: Locator[], file: string) {
  for (const t of marks) {
    await t.evaluate(el => {
      const r = el.getBoundingClientRect(); const pad = 10;
      const box = document.createElement('div');
      box.className = 't96-evidence-box';
      Object.assign(box.style, {
        position: 'fixed', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
        border: '2px dashed #e00', borderRadius: '10px', boxSizing: 'border-box', pointerEvents: 'none', zIndex: '2147483647',
      });
      document.body.appendChild(box);
    });
  }
  const b = (await area.boundingBox())!;
  const pad = 16; const vp = page.viewportSize()!;
  const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, file), clip: { x, y, width: Math.min(vp.width - x, b.width + pad * 2), height: Math.min(vp.height - y, b.height + pad * 2) }, caret: 'initial' });
  await page.evaluate(() => document.querySelectorAll('.t96-evidence-box').forEach(el => el.remove()));
}

for (const theme of THEMES) {
  test.describe(`${SHOT} · ${theme}`, () => {
    test(`1: hàng danh sách ghi chú focus bằng Tab (${theme})`, async ({ page }) => {
      await open(page, theme, '#/notes');
      const row = page.locator('.list > .list-row').first();
      await keyFocus(page, row);
      expect(await ringInsideClip(row)).toBe(AFTER);
      await shoot(page, page.locator('.list').first(), [row], `1-list-row-focus-${theme}.png`);
    });

    test(`2: ô chọn tự vẽ focus bằng Tab (${theme})`, async ({ page }) => {
      await open(page, theme, '#/settings');
      const box = page.locator('#theme-select-cb');
      await keyFocus(page, box);
      expect(await outlineOf(box)).toBe(AFTER ? 'solid' : 'none');
      await shoot(page, page.locator('.settings-row', { has: box }), [box], `2-sel-box-focus-${theme}.png`);
    });

    test(`3: nút đang khoá (aria-disabled) focus bằng Tab (${theme})`, async ({ page }) => {
      await open(page, theme, '#/note/n-interview-lananh');
      const btn = page.locator('[data-action="enhance"][aria-disabled="true"]').first();
      await keyFocus(page, btn);
      expect(await outlineOf(btn)).toBe('solid');
      if (AFTER) expect(await opacityOf(btn)).toBe(1); else expect(await opacityOf(btn)).toBeLessThan(0.6);
      await shoot(page, page.locator('.toolbar').first(), [btn], `3-disabled-btn-focus-${theme}.png`);
    });

    test(`4: thẻ chọn nguồn thu bấm chuột (${theme})`, async ({ page }) => {
      await open(page, theme, '#/home');
      await page.locator('[data-action="new-rec"]').first().click();
      await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
      const card = page.locator('.src-card').first();
      await card.click();
      await page.waitForTimeout(250);
      expect(await outlineOf(card)).toBe(AFTER ? 'none' : 'solid');
      await shoot(page, page.locator('.src-grid'), [card], `4-src-card-click-${theme}.png`);
      if (AFTER) {
        // Bàn phím vẫn thấy vòng focus: Shift+Tab rồi Tab quay về nhóm radio
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        await expect(page.locator('.src-card input:focus-visible')).toHaveCount(1);
        expect(await outlineOf(page.locator('.src-card:has(input:focus)'))).toBe('solid');
        await shoot(page, page.locator('.src-grid'), [page.locator('.src-card:has(input:focus)')], `4b-src-card-keyboard-${theme}.png`);
      }
    });

    test(`5: ô nhập đang lỗi và đang focus (${theme})`, async ({ page }) => {
      await open(page, theme, '#/settings');
      const input = page.locator('#acc-name');
      await input.fill('');
      await page.locator('[data-form="account"] button[type="submit"]').click();
      await expect(page.locator('.field.has-error #acc-name')).toHaveCount(1);
      await input.blur();
      await page.waitForTimeout(250);
      const rest = await input.evaluate(el => getComputedStyle(el).boxShadow);
      await keyFocus(page, input);
      const focused = await input.evaluate(el => getComputedStyle(el).boxShadow);
      if (AFTER) expect(focused).not.toBe(rest); else expect(focused).toBe(rest);
      await shoot(page, input.locator('xpath=ancestor::section[1]'), [input], `5-error-input-focus-${theme}.png`);
    });

    test(`6: gợi ý câu hỏi trong khung hỏi đáp focus bằng Tab (${theme})`, async ({ page }) => {
      await open(page, theme, '#/note/n-standup-0210');
      await page.locator('.toolbar [data-action="toggle-chat"]').click();
      const chip = page.locator('.suggest-rail > .chip').first();
      await expect(chip).toBeVisible();
      await keyFocus(page, chip);
      expect(await ringInsideClip(chip)).toBe(AFTER);
      await shoot(page, page.locator('.chat-panel'), [chip], `6-suggest-chip-focus-${theme}.png`);
    });

    test(`7: hàng chip lọc và mục lục Cài đặt ở màn hẹp focus bằng Tab (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page, theme, '#/notes');
      const chip = page.locator('.filters > .chip').first();
      await keyFocus(page, chip);
      expect(await ringInsideClip(chip)).toBe(AFTER);
      await shoot(page, page.locator('.filters'), [chip], `7a-filters-chip-focus-${theme}.png`);

      await page.goto('/#/settings');
      const nav = page.locator('.settings-nav .nav-item').first();
      await keyFocus(page, nav);
      expect(await ringInsideClip(nav)).toBe(AFTER);
      await shoot(page, page.locator('.settings-nav'), [nav], `7b-settings-nav-focus-${theme}.png`);
    });
  });
}
