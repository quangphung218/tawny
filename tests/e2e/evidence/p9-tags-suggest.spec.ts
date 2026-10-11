import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DONE_ID, LLM_READY, SHORT_ID, STORE_KEY, enhancedTab, fakeServers, modal, openApp, openNote } from '../ai/helpers';

/* Ảnh trước/sau P9 (nhãn ghi chú và AI gợi ý thư mục), cửa sổ 1280x800, giao diện sáng, dữ liệu mẫu đã qua onboarding.
   Chỉ chạy khi đặt P9_SHOT (hoặc --p9_shot); không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ
   đúng trên mã trước P9 và cả hai lần chạy ghi đè ảnh trong docs/p9-evidence/.
   Ba cảnh, mỗi cảnh nhắm một vùng sẽ đổi:
   (a) nhan-them.png: trình soạn n-standup-0210 sau khi bấm "Thêm nhãn" (trước: modal Thêm nhãn), vùng là hộp thoại;
   (b) goi-y-thu-muc.png: trình soạn n-1on1-minh (thư mục đặt về '') sau khi tóm tắt bằng server giả, vùng là .meta-row;
   (c) ghi-chu-cot-trai.png: màn Ghi chú, vùng là cột trái .folder-nav (trước: chưa có mục Nhãn).
   Ảnh là cả cửa sổ, không khoanh; bản "trước" ghi toạ độ vùng của từng cảnh vào before/regions.json để bản "sau" đọc lại,
   khoanh cùng chỗ và ghép ảnh trước/sau.
   Chạy: npm run test:e2e --p9_shot=before -- tests/e2e/evidence/p9-tags-suggest.spec.ts (hoặc --p9_shot=after) */

const MODE = process.env.P9_SHOT || process.env.npm_config_p9_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt P9_SHOT=before hoặc P9_SHOT=after');
const DIR = path.join(process.cwd(), 'docs', 'p9-evidence');
const OUT = path.join(DIR, SHOT || 'none');
const REGIONS = path.join(DIR, 'before', 'regions.json');
const VIEWPORT = { width: 1280, height: 800 };
test.use({ viewport: VIEWPORT, colorScheme: 'light' });
// Các cảnh cùng ghi một regions.json: chạy lần lượt
test.describe.configure({ mode: 'serial' });

type Region = { file: string; selector: string; x: number; y: number; w: number; h: number };

async function setup(page: Page, settings: Record<string, any> = {}) {
  await openApp(page, { settings });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // Thẻ Sắp họp (tự phát hiện theo giờ) đè lên góc màn: bỏ qua cho ảnh sạch
  const dismiss = page.locator('[data-action="detect-dismiss"]');
  if (await dismiss.count()) { await dismiss.click(); await expect(dismiss).toHaveCount(0); }
  mkdirSync(OUT, { recursive: true });
}
/** Chờ các hiệu ứng có điểm dừng (mở hộp, chuyển màn) xong rồi mới đo hay chụp; bỏ qua hiệu ứng lặp vô hạn */
const settle = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter(a => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map(a => a.finished.catch(() => {}))));

/** Chụp cả cửa sổ; bản "trước" ghi toạ độ vùng `el` (selector `selector`) vào regions.json */
async function shoot(page: Page, el: Locator, selector: string, file: string) {
  await expect(el).toBeVisible();
  await settle(page);
  await page.screenshot({ path: path.join(OUT, file), animations: 'disabled', caret: 'hide' });
  if (SHOT !== 'before') return;
  const b = (await el.boundingBox())!;
  const all: Region[] = existsSync(REGIONS) ? JSON.parse(readFileSync(REGIONS, 'utf8')) : [];
  const r: Region = { file, selector, x: Math.floor(b.x), y: Math.floor(b.y), w: Math.ceil(b.width), h: Math.ceil(b.height) };
  writeFileSync(REGIONS, JSON.stringify([...all.filter(x => x.file !== file), r].sort((p, q) => p.file.localeCompare(q.file)), null, 2) + '\n');
}

test('P9 (a) trình soạn: bấm Thêm nhãn', async ({ page }) => {
  await setup(page);
  await openNote(page, DONE_ID);
  await page.locator('.meta-row [data-action="add-tag"]').click();
  if (SHOT === 'before') {
    await expect(modal(page).locator('#modal-title')).toHaveText('Thêm nhãn');
    await shoot(page, modal(page), '#modal-root .modal', 'nhan-them.png');
  } else {
    // TODO(evidence-after): chờ ô nhập nhãn tại chỗ trong .meta-row (không modal), chụp, khoanh vùng của before/regions.json
    // cùng ô nhập mới, ghép ảnh trước/sau.
    test.fixme(true, 'chế độ after do hạng mục evidence-after viết');
  }
});

test('P9 (b) trình soạn: hàng meta sau khi tóm tắt', async ({ page }) => {
  await fakeServers(page);
  await setup(page, LLM_READY);
  // Ghi chú chưa thuộc thư mục nào thì mới có gợi ý thư mục
  await page.evaluate(({ k, id }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.notes.find((n: any) => n.id === id).folder = '';
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, id: SHORT_ID });
  await page.reload(); // app đọc lại dữ liệu đã sửa
  await openNote(page, SHORT_ID);
  await expect(page.locator('#folder-select')).toHaveValue('');
  await page.locator('[data-action="enhance"]').click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  await expect(page.locator('#modal-root')).toBeEmpty();
  if (SHOT === 'before') {
    await shoot(page, page.locator('.meta-row'), '.meta-row', 'goi-y-thu-muc.png');
  } else {
    // TODO(evidence-after): fakeServers trả thêm thu_muc, chờ dải gợi ý thư mục hiện, chụp, khoanh vùng .meta-row của
    // before/regions.json cùng dải gợi ý, ghép ảnh trước/sau.
    test.fixme(true, 'chế độ after do hạng mục evidence-after viết');
  }
});

test('P9 (c) màn Ghi chú: cột trái', async ({ page }) => {
  await setup(page);
  await page.goto('/#/notes');
  await expect(page.locator('#view .note-row').first()).toBeVisible();
  if (SHOT === 'before') {
    await shoot(page, page.locator('.folder-nav'), '.folder-nav', 'ghi-chu-cot-trai.png');
  } else {
    // TODO(evidence-after): chờ mục Nhãn trong cột trái, chụp, khoanh vùng .folder-nav của before/regions.json cùng mục Nhãn,
    // ghép ảnh trước/sau.
    test.fixme(true, 'chế độ after do hạng mục evidence-after viết');
  }
});
