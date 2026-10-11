import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DONE_ID, LLM_READY, SHORT_ID, STORE_KEY, enhancedTab, fakeServers, modal, openApp, openNote } from '../ai/helpers';
import { GREEN, RED } from './mark';

/* Ảnh trước/sau P9 (nhãn ghi chú và AI gợi ý thư mục), cửa sổ 1280x800, giao diện sáng, dữ liệu mẫu đã qua onboarding
   (docs/p9-evidence/README.md).
   Chỉ chạy khi đặt P9_SHOT (hoặc --p9_shot); không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ
   đúng trên mã trước P9 và cả hai lần chạy ghi đè ảnh trong docs/p9-evidence/.
   Ba cảnh, mỗi cảnh nhắm một vùng sẽ đổi:
   (a) nhan-them.png: trình soạn n-standup-0210 sau khi bấm "Thêm nhãn" (trước: modal Thêm nhãn; sau: ô nhập tại chỗ đã gõ "s"
       cùng menu gợi ý nhãn đã dùng);
   (b) goi-y-thu-muc.png: trình soạn n-1on1-minh (thư mục đặt về '') sau khi tóm tắt bằng server giả, vùng là .meta-row
       (sau: server giả trả thu_muc "Sản phẩm", vùng là dải "AI gợi ý");
   (c) ghi-chu-cot-trai.png: màn Ghi chú, vùng là cột trái .folder-nav (trước: chưa có mục Nhãn; sau: mục Nhãn đang lọc
       "ý tưởng").
   Ảnh là cả cửa sổ, không khoanh; bản "trước" ghi toạ độ vùng của từng cảnh vào before/regions.json. Bản "sau" chụp vào after/
   rồi ghép <cảnh>-truoc-sau.png: trái là ảnh trước khoanh đỏ vùng trong regions.json, phải là ảnh sau khoanh xanh vùng mới,
   trên đầu một dòng nói đã đổi gì.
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
type Box = { x: number; y: number; w: number; h: number };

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

/** Hộp bao các phần tử (vùng mới của bản "sau"), cắt trong cửa sổ */
async function union(els: Locator[]): Promise<Box> {
  const bs = await Promise.all(els.map(async el => { await expect(el).toBeVisible(); return (await el.boundingBox())!; }));
  const x = Math.max(0, Math.floor(Math.min(...bs.map(b => b.x)))); const y = Math.max(0, Math.floor(Math.min(...bs.map(b => b.y))));
  const r = Math.min(VIEWPORT.width, Math.ceil(Math.max(...bs.map(b => b.x + b.width))));
  const bt = Math.min(VIEWPORT.height, Math.ceil(Math.max(...bs.map(b => b.y + b.height))));
  return { x, y, w: r - x, h: bt - y };
}

/** Bản "sau": chụp vào after/, rồi ghép <tên>-truoc-sau.png từ before/<file> (khung đỏ theo regions.json) và after/<file>
    (khung xanh quanh `els`), bằng canvas của trình duyệt. */
async function compare(page: Page, file: string, els: Locator[], caption: string, before: string, after: string) {
  await settle(page);
  const now = await union(els);
  await page.screenshot({ path: path.join(OUT, file), animations: 'disabled', caret: 'hide' });
  const was = (JSON.parse(readFileSync(REGIONS, 'utf8')) as Region[]).find(r => r.file === file);
  expect(was, `before/regions.json thiếu ${file}: chạy --p9_shot=before trên mã trước P9`).toBeTruthy();
  const url = (dir: string) => 'data:image/png;base64,' + readFileSync(path.join(DIR, dir, file)).toString('base64');
  const blank = await page.context().newPage();
  const dataUrl = await blank.evaluate(async ({ panes, caption, W, H }) => {
    const scale = 0.6; const pad = 16; const head = 40; const label = 28;
    const pw = Math.round(W * scale); const ph = Math.round(H * scale);
    const c = document.createElement('canvas'); c.width = pad * 3 + pw * 2; c.height = head + label + ph + pad;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111'; g.font = '700 18px system-ui, sans-serif'; g.fillText(caption, pad, 27);
    const load = (src: string) => new Promise<HTMLImageElement>(res => { const im = new Image(); im.onload = () => res(im); im.src = src; });
    for (const [i, p] of panes.entries()) {
      const x = pad + i * (pw + pad); const y = head + label;
      g.fillStyle = p.color; g.font = '700 15px system-ui, sans-serif'; g.fillText(p.label, x, head + 18);
      g.drawImage(await load(p.src), 0, 0, W, H, x, y, pw, ph);
      g.strokeStyle = '#999'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, pw - 1, ph - 1);
      // Khung nới 4px mỗi phía, giữ trong ô ảnh
      const bx = Math.max(x + 2, x + (p.box.x - 4) * scale); const by = Math.max(y + 2, y + (p.box.y - 4) * scale);
      const bw = Math.min(x + pw - 2, x + (p.box.x + p.box.w + 4) * scale) - bx; const bh = Math.min(y + ph - 2, y + (p.box.y + p.box.h + 4) * scale) - by;
      g.strokeStyle = p.color; g.lineWidth = 4; g.setLineDash([10, 6]); g.strokeRect(bx, by, bw, bh); g.setLineDash([]);
    }
    return c.toDataURL('image/png');
  }, {
    caption, W: VIEWPORT.width, H: VIEWPORT.height,
    panes: [
      { src: url('before'), box: was!, color: RED, label: `Trước · ${before}` },
      { src: url('after'), box: now, color: GREEN, label: `Sau · ${after}` },
    ],
  });
  await blank.close();
  writeFileSync(path.join(DIR, file.replace(/\.png$/, '-truoc-sau.png')), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

test('P9 (a) trình soạn: bấm Thêm nhãn', async ({ page }) => {
  await setup(page);
  await openNote(page, DONE_ID);
  await page.locator('.meta-row [data-action="add-tag"]').click();
  if (SHOT === 'before') {
    await expect(modal(page).locator('#modal-title')).toHaveText('Thêm nhãn');
    await shoot(page, modal(page), '#modal-root .modal', 'nhan-them.png');
  } else {
    await expect(page.locator('#modal-root')).toBeEmpty();
    const input = page.locator('.meta-row [data-tag-edit]');
    await expect(input).toBeFocused();
    await input.pressSequentially('s');
    const menu = page.getByRole('menu', { name: 'Gợi ý nhãn' });
    await expect(menu).toBeVisible();
    await compare(page, 'nhan-them.png', [page.locator('.meta-row .tag-edit'), menu],
      'Trước: modal “Thêm nhãn” che trình soạn · Sau: nhập nhãn ngay tại chỗ, menu sổ gợi ý nhãn đã dùng',
      'khung đỏ: modal Thêm nhãn', 'khung xanh: ô nhập tại chỗ và menu gợi ý');
  }
});

test('P9 (b) trình soạn: hàng meta sau khi tóm tắt', async ({ page }) => {
  // Bản "sau": model trả thu_muc cùng bản tóm tắt (bản "trước" không có trường này)
  await fakeServers(page, SHOT === 'after' ? { folder: 'Sản phẩm' } : {});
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
    const strip = page.locator('.meta-row .folder-suggest');
    await expect(strip.locator('strong')).toHaveText('Sản phẩm');
    await compare(page, 'goi-y-thu-muc.png', [strip],
      'Trước: tóm tắt xong không gợi ý thư mục · Sau: dải “AI gợi ý: Sản phẩm” có Nhận/Bỏ ngay cạnh ô Thư mục',
      'khung đỏ: hàng ô Thư mục và nhãn', 'khung xanh: dải AI gợi ý');
  }
});

test('P9 (c) màn Ghi chú: cột trái', async ({ page }) => {
  await setup(page);
  await page.goto('/#/notes');
  await expect(page.locator('#view .note-row').first()).toBeVisible();
  if (SHOT === 'before') {
    await shoot(page, page.locator('.folder-nav'), '.folder-nav', 'ghi-chu-cot-trai.png');
  } else {
    const tag = page.locator('.folder-nav .tag-nav [data-action="notes-tag"][data-value="ý tưởng"]');
    await tag.click();
    await expect(tag).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#view .note-row')).toHaveCount(2);
    await compare(page, 'ghi-chu-cot-trai.png', [page.locator('.folder-nav .tag-nav')],
      'Trước: cột trái chỉ lọc theo Thư mục · Sau: thêm mục Nhãn có số đếm, đang lọc nhãn “ý tưởng”',
      'khung đỏ: cột Thư mục', 'khung xanh: mục Nhãn');
  }
});
