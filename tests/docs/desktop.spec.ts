import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, todayAt, type Launched } from '../e2e/electron/launch';

/* Ảnh phần chỉ có ở bản desktop cho README và hướng dẫn (#59): npm run docs:shots, sau shots.spec.ts.
   - Model AI › whisper.cpp: bảng tải và đổi model (#121), danh mục thật của app, chưa tải model nào (không tải gì).
   - Model AI › Agent trên máy (#122): `claude` giả in phiên bản, không chạy Claude Code thật, không mạng.
   - Cửa sổ họp nổi: helper giả báo Zoom đang dùng micro khi cửa sổ chính đã đóng (như electron/menubar-popup.spec.ts).
   Menu của biểu tượng menu bar và hộp xin quyền của macOS là cửa sổ của hệ điều hành, Playwright không chụp được:
   hướng dẫn tả chúng bằng chữ. Giờ đóng băng; ảnh chụp theo vùng, tỉ lệ 1 điểm ảnh CSS (màn retina cũng vậy) để nhỏ gọn, mỗi ảnh ≤ MAX_BYTES. */

test.describe.configure({ mode: 'serial' });

const OUT = path.resolve('docs/media');
const MAX_BYTES = 300 * 1024;
const FAKE_HELPER = path.join(import.meta.dirname, '../e2e/electron/fake-helper.mjs');
const ZOOM = [{ pid: 4242, bundleId: 'us.zoom.xos', name: 'zoom.us' }];
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-docs-desktop-'));
const bin = path.join(tmp, 'bin');
let run: Launched | null = null;

test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(bin, { recursive: true });
  // `claude --version` giả: app chỉ gọi --version khi liệt kê agent
  const f = path.join(bin, 'claude');
  writeFileSync(f, '#!/bin/sh\n[ "$1" = "--version" ] && echo "2.0.14 (Claude Code)"\nexit 0\n');
  chmodSync(f, 0o755);
});
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

/** Giao diện sáng, đúng ngôn ngữ; giữ dữ liệu mẫu của lần mở đầu */
async function setLang(page: Page, lang: 'en' | 'vi', extra: Record<string, unknown> = {}) {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.evaluate(({ k, lang, extra }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    Object.assign(s.settings, { uiLang: lang, theme: 'light', firstRun: { dismissed: true, done: {} } }, extra);
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, lang, extra });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}

async function shot(page: Page, target: Page | Locator, name: string, clip?: { x: number; y: number; width: number; height: number }) {
  await page.mouse.move(1, 1).catch(() => {});
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(OUT, name + '.png');
  const o = { path: file, animations: 'disabled', caret: 'hide', scale: 'css' } as const;
  await (clip ? page.screenshot({ ...o, clip }) : target.screenshot(o));
  expect(statSync(file).size, `${name}.png ≤ 300 KB`).toBeLessThanOrEqual(MAX_BYTES);
}

for (const lang of ['en', 'vi'] as const) {
  test(`${lang}: Model AI › whisper.cpp và agent trên máy`, async () => {
    test.setTimeout(120_000);
    run = await launchApp({ now: todayAt(13, 45), env: { TAWNY_AGENT_PATH: bin } });
    const { page } = run;
    // Cửa sổ thật bị giới hạn bởi màn hình của máy: giả lập khung nhìn cao để chụp trọn bảng model
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
    await setLang(page, lang);
    await page.evaluate(() => { location.hash = '#/settings/ai'; });
    const table = page.locator('#wm-table table, #wm-table [data-wm]').first();
    await expect(table).toBeVisible({ timeout: 15_000 });
    // Ô "Model" của bước Chuyển giọng nói thành chữ: bảng model whisper (cửa sổ cao hơn để chụp trọn bảng)
    const field = page.locator('.field:has(#wm-table)');
    // Tiêu đề màn dính trên cùng che bảng khi cuộn tới; dòng cuối có dung lượng trống của máy chạy:
    // thay bằng giá trị cố định như trên máy người dùng để ảnh không đổi giữa các lần chạy
    await page.addStyleTag({ content: '.screen-head { position: static !important; }' });
    // Bảng vẽ lại (innerHTML) mỗi khi tiến trình chính gửi danh sách mới: thay lại sau mỗi lần vẽ
    await page.evaluate(() => {
      const fix = () => {
        const p = document.querySelector('#wm-table > p.wm-where'); if (!p) return;
        const want = (p.textContent || '').replace(/[\d.,]+ (GB|MB)/, '120.0 GB');
        if (p.textContent !== want) p.textContent = want;
      };
      new MutationObserver(fix).observe(document.body, { subtree: true, childList: true, characterData: true });
      fix();
    });
    await expect(page.locator('#wm-table > p.wm-where')).toContainText('120.0 GB');
    await field.scrollIntoViewIfNeeded();
    await shot(page, field, `${lang}-whisper-models`);

    const agents = page.locator('[data-agents]');
    await expect(agents.locator('[data-agent="claude"]')).toContainText('2.0.14');
    await agents.scrollIntoViewIfNeeded();
    await shot(page, agents, `${lang}-agents`);
  });

  test(`${lang}: cửa sổ họp nổi khi app họp bật micro`, async () => {
    test.setTimeout(120_000);
    const micFile = path.join(tmp, `mic-${lang}.json`);
    writeFileSync(micFile, '[]');
    run = await launchApp({ now: todayAt(9, 15), env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: 'mic-users', FAKE_MIC_FILE: micFile } });
    const { app, page } = run;
    await setLang(page, lang, { calendars: { google: false, outlook: false, macos: false } });
    // Đóng cửa sổ chính (nút đỏ, ⌘W): app vẫn chạy trên menu bar; tắt giả lập focus để renderer thấy cửa sổ không có focus
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => new URL(w.webContents.getURL()).pathname.endsWith('index.html'))?.close();
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    await page.evaluate(() => { document.hasFocus = () => false; });
    writeFileSync(micFile, JSON.stringify(ZOOM));
    const isPopup = (u: string) => URL.canParse(u) && new URL(u).pathname.endsWith('popup.html');
    await expect.poll(() => app.windows().some(p => isPopup(p.url())), { timeout: 15_000 }).toBe(true);
    const popup = app.windows().find(p => isPopup(p.url()))!;
    await expect(popup.locator('.s-sub')).toContainText('Zoom');
    await popup.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    // Cửa sổ trong suốt cao hơn tờ giấy: chỉ chụp tờ giấy, cú ở trên và bóng ở dưới
    const b = (await popup.locator('.sheet').boundingBox())!;
    await shot(popup, popup, `${lang}-meeting-popup`, { x: 0, y: b.y - 34, width: 364, height: b.height + 48 });
  });
}
