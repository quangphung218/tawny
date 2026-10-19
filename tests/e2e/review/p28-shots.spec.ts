import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { around, GREEN, mark, type Mark } from '../evidence/mark';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, LLM_READY, meterSample, mockOllama, OLLAMA_MODELS, OLLAMA_URL, openApp, recordFor, recordFromHome, STORE_KEY, waitRecording } from '../recording/helpers';
import { EVIDENCE, markShot, median, note, putMetric, round, seedNotes, type Target, type Theme, themeName, wavBuffer } from './helpers';

/* P28 · ảnh khoanh lỗi giao diện theo mục "Danh sách ảnh cần chụp" của docs/reports/p28/giao-dien.md.
   Mỗi dòng của bảng là một test: đi tới trạng thái, khoanh đỏ phần tử ở cột cuối kèm mã lỗi, chụp khung nhìn vào
   docs/reports/p28/evidence/<mã><a|b|c>-<rộng>-<sang|toi>.png (chữ cái phân biệt các ảnh cùng mã). U11 đo khung hình khi gõ tìm,
   ghi vào metrics.json. Bản build web có dữ liệu mẫu; "người mới" đi qua thiết lập lần đầu (openApp của recording/helpers).
   Phần "Trạng thái trong flow đã duyệt" ở cuối file: ca ĐẠT (mã S…) khoanh xanh chú thích "đạt", ca LỖI khoanh đỏ như trên.
   Chạy: npm run test:e2e:review -- tests/e2e/review/p28-shots.spec.ts */

test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });
// SpeechRecognition.available({ processLocally }) ở màn Cài đặt làm renderer Chromium headless crash (như parity.spec.ts);
// openApp đã tắt sẵn, openSample và U10b thì chưa
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
  });
});

const NOTE = 'n-standup-0210';
const HEIGHT: Record<number, number> = { 390: 844, 768: 1024, 1280: 800, 360: 300 };
const file = (code: string, width: number, theme: Theme) => `${code}-${width}-${themeName(theme)}.png`;

async function size(page: Page, width: number, theme: Theme) {
  await page.setViewportSize({ width, height: HEIGHT[width] || 800 });
  await page.emulateMedia({ colorScheme: theme });
}
/** Gộp sâu vào state.settings rồi tải lại */
async function patchSettings(page: Page, patch: Record<string, any>) {
  await page.evaluate(({ k, patch }) => {
    const merge = (dst: Record<string, any>, src: Record<string, any>) => {
      for (const key of Object.keys(src)) {
        const v = src[key];
        if (v && typeof v === 'object' && !Array.isArray(v)) { if (!dst[key] || typeof dst[key] !== 'object') dst[key] = {}; merge(dst[key], v); } else dst[key] = v;
      }
    };
    const s = JSON.parse(localStorage.getItem(k) as string);
    merge(s.settings, patch);
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, patch });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}
/** Thẻ Sắp họp (tự phát hiện theo giờ thật) đè lên góc màn: bỏ qua cho ảnh sạch */
async function dismissDetect(page: Page) {
  const dismiss = page.locator('[data-action="detect-dismiss"]');
  if (await dismiss.count()) { await dismiss.first().click(); await expect(dismiss).toHaveCount(0); }
}
/** Dữ liệu mẫu, đã qua thiết lập (như t115-sidebar-folder.spec.ts) */
async function openSample(page: Page, width = 1280, theme: Theme = 'light', settings: Record<string, any> = {}) {
  await size(page, width, theme);
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await patchSettings(page, { ...settings, onboarded: true, theme });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await dismissDetect(page);
}
/** Người mới: qua thiết lập lần đầu bằng giao diện (openApp), rồi về `hash` */
async function openNew(page: Page, hash = '#/home', opts: Parameters<typeof openApp>[1] = {}, theme: Theme = 'light') {
  await size(page, 1280, theme);
  await openApp(page, { ...opts, settings: { ...BASE_SETTINGS, ...(opts.settings || {}) } });
  await dismissDetect(page);
  if (hash !== '#/home') await go(page, hash);
}
async function go(page: Page, hash: string) {
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.waitForTimeout(500); // màn mới vào xong
}
async function openNote(page: Page, id = NOTE) {
  await go(page, '#/note/' + id);
  await expect(page.locator('#view .title-input').first()).toBeVisible();
}
/** Hộp đang mở đã chạy xong hiệu ứng */
async function modalShown(page: Page, timeout = 10_000) {
  await expect(page.locator('#modal-root .modal')).toBeVisible({ timeout });
  await page.waitForTimeout(400);
}
async function shoot(page: Page, code: string, width: number, theme: Theme, targets: Target[]) {
  await page.waitForTimeout(300);
  await markShot(page, file(code, width, theme), targets);
}
/** Ca ĐẠT: như shoot nhưng khoanh xanh (chú thích ngắn "đạt…" để ít đè chữ); targets rỗng thì chụp không khoanh */
async function shootOk(page: Page, code: string, width: number, theme: Theme, targets: Target[]) {
  await page.waitForTimeout(300);
  const marks: Mark[] = [];
  for (const t of targets) {
    const el = t.el.first();
    if (!(await el.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false))) { note(`${code}: không thấy phần tử cho "${t.text}", ảnh không có khung này`); continue; }
    await el.scrollIntoViewIfNeeded().catch(() => {});
    marks.push(await around(el, GREEN, t.text, 4, t.below));
  }
  await mark(page, marks);
  mkdirSync(EVIDENCE, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCE, file(code, width, theme)), caret: 'hide' });
}
const LLM = (page: Page) => page.locator('.ai-slot[aria-labelledby="ai-llm-title"]');

/* ---------- U1 Người mới không được nhắc chọn model ---------- */
test('@p28 U1a Trang chủ người mới: bước Tóm tắt không nhắc Model AI', async ({ page }) => {
  await openNew(page);
  await shoot(page, 'U1a', 1280, 'light', [{ el: page.locator('.start-steps > li:nth-child(2)'), text: 'U1 · bước 2 không nhắc chọn model tóm tắt' }]);
});

test('@p28 U1b ghi thử xong: hộp Chưa chọn model tóm tắt', async ({ page }) => {
  test.setTimeout(90_000);
  await openNew(page, '#/home', { clock: 'flow' });
  await recordFromHome(page);
  // Lời thoại mẫu (máy không có nhận dạng giọng nói) ra câu đầu ở giây 2: ghi đủ lâu để có lời thoại thì app mới tóm tắt
  await recordFor(page, 6);
  await page.locator('[data-action="rec-stop"]').first().click();
  await modalShown(page, 30_000);
  note(`hộp sau khi ghi: ${await page.locator('#modal-root #modal-title').textContent()}`);
  await shoot(page, 'U1b', 1280, 'light', [{ el: page.locator('#modal-root .modal'), text: 'U1 · chỉ biết thiếu model sau khi đã ghi xong' }]);
});

/* ---------- U2 Model AI nhiều thuật ngữ kỹ thuật ---------- */
test('@p28 U2a Model AI: chọn Ollama, chưa Kết nối, không có hướng dẫn cài', async ({ page }) => {
  await openSample(page);
  await go(page, '#/ai');
  await LLM(page).locator('[data-action="ai-provider"][data-slot="llm"][data-value="ollama"]').click();
  await shoot(page, 'U2a', 1280, 'light', [{ el: LLM(page).locator('.ai-form'), text: 'U2 · "Địa chỉ máy chủ", chưa có bước cài Ollama' }]);
});

test('@p28 U2b Model AI: Kết nối khi Ollama không chạy', async ({ page }) => {
  // Máy chạy test có thể đang chạy Ollama thật: chặn để luôn ra lỗi kết nối
  await page.route('http://localhost:11434/**', r => r.abort('connectionrefused'));
  await page.route('http://127.0.0.1:11434/**', r => r.abort('connectionrefused'));
  await openSample(page);
  await go(page, '#/ai');
  await LLM(page).locator('[data-action="ai-provider"][data-slot="llm"][data-value="ollama"]').click();
  await LLM(page).locator('[data-action="ai-test"][data-slot="llm"]').click();
  await expect(LLM(page).locator('.ai-err')).toBeVisible({ timeout: 20_000 });
  note(`lỗi hiện: ${(await LLM(page).locator('.ai-err').textContent())?.trim()}`);
  await shoot(page, 'U2b', 1280, 'light', [{ el: LLM(page).locator('.ai-err'), text: 'U2 · lộ lệnh ollama serve; gợi ý "Kết nối lại" mà nút tên Kết nối' }]);
});

test('@p28 U2c Model AI: khối whisper.cpp lộ tham số kỹ thuật', async ({ page }) => {
  await openSample(page);
  await go(page, '#/ai');
  // Bản web mặc định lời thoại qua Trình duyệt: chọn whisper.cpp để thấy khối này như ở bản desktop
  const stt = page.locator('.ai-slot[aria-labelledby="ai-stt-title"]');
  await stt.locator('[data-action="ai-provider"][data-value="local-stt"]').click();
  await shoot(page, 'U2c', 1280, 'light', [{ el: stt.locator('.ai-static'), text: 'U2 · whisper.cpp, tham số -m lộ ra người dùng' }]);
});

/* ---------- U3 Nguồn thu mặc định chỉ micro ---------- */
test('@p28 U3a Cài đặt › Micro: nguồn mặc định Chỉ micro', async ({ page }) => {
  await openSample(page);
  await go(page, '#/settings#mic');
  await shoot(page, 'U3a', 1280, 'light', [{ el: page.locator('#s-mic .settings-row:has(#source-select)'), text: 'U3 · mặc định chỉ thu micro', below: true }]);
});

test('@p28 U3b đang ghi: thanh công cụ không cho biết nguồn thu', async ({ page }) => {
  test.setTimeout(90_000);
  await openNew(page, '#/home', { clock: 'flow', settings: { recording: { precheck: false, countdown: false } } });
  await openNote(page);
  await page.locator('[data-action="rec-start"]').first().click();
  // Ghi chú mẫu đã có lời thoại: app hỏi ghi đè
  const ok = page.locator('#modal-root [data-action="confirm-ok"]');
  if (await ok.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) await ok.click();
  await waitRecording(page);
  await recordFor(page, 2);
  await shoot(page, 'U3b', 1280, 'light', [{ el: page.locator('.toolbar'), text: 'U3 · đang ghi nhưng không thấy nguồn (Micro / Micro + máy)', below: true }]);
});

/* ---------- U4 Thao tác nhỏ mở modal ---------- */
test('@p28 U4a Chèn mẫu mở hộp thoại', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await page.locator('[data-action="open-template-picker"]').first().click();
  await modalShown(page);
  // Hộp cao gần hết khung nhìn: khoanh phần đầu hộp để chú thích không bị cắt
  await shoot(page, 'U4a', 1280, 'light', [{ el: page.locator('#modal-root #modal-title'), text: 'U4 · chèn mẫu mở hộp thoại, nên là menu sổ', below: true }]);
});

test('@p28 U4b Xoá lời thoại mở hộp xác nhận', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await page.locator('[data-action="open-note-menu"]').first().click();
  await page.locator('.menu [data-action="clear-transcript"]').click();
  await modalShown(page);
  await shoot(page, 'U4b', 1280, 'light', [{ el: page.locator('#modal-root .modal'), text: 'U4 · xoá lời thoại nên là toast Hoàn tác' }]);
});

test('@p28 U4c Xoá dữ liệu mẫu: hỏi xác nhận dù đã có Hoàn tác', async ({ page }) => {
  await openNew(page);
  await page.locator('[data-action="sample-clear"]').first().click();
  await modalShown(page);
  await shoot(page, 'U4c', 1280, 'light', [{ el: page.locator('#modal-root .modal'), text: 'U4 · thừa bước hỏi, đã có Hoàn tác' }]);
});

/* ---------- U5 Ghi chú mới rỗng thành ghi chú rác ---------- */
async function leaveEmptyNote(page: Page) {
  await page.locator('#sidebar a[href="#/new"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await page.waitForTimeout(400);
  await page.locator('#sidebar .nav-item[href="#/home"]').first().click();
  await expect(page.locator('.hero')).toBeVisible();
  await page.waitForTimeout(400);
}
test('@p28 U5a ghi chú mới không gõ gì: Trang chủ mời tóm tắt', async ({ page }) => {
  await openSample(page);
  await leaveEmptyNote(page);
  await shoot(page, 'U5a', 1280, 'light', [{ el: page.locator('.hero [data-action="go-raw"]'), text: 'U5 · ghi chú rỗng được tính là còn dở', below: true }]);
});

test('@p28 U5b ghi chú mới không gõ gì: nằm đầu danh sách Ghi chú', async ({ page }) => {
  await openSample(page);
  await leaveEmptyNote(page);
  await go(page, '#/notes');
  await shoot(page, 'U5b', 1280, 'light', [{ el: page.locator('#view .list .list-row', { hasText: 'Ghi chú mới' }), text: 'U5 · ghi chú rác "Ghi chú mới" vẫn ở lại', below: true }]);
});

/* ---------- U6 Vùng chạm dưới 44 px ---------- */
test('@p28 U6a thanh công cụ trình soạn: nút 36 px', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await shoot(page, 'U6a', 1280, 'light', [{ el: page.locator('.toolbar'), text: 'U6 · nút 36 px sát nhau', below: true }]);
});

test('@p28 U6b nút gỡ nhãn 26 px', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await shoot(page, 'U6b', 1280, 'light', [{ el: page.locator('.meta-row .tag-remove'), text: 'U6 · nút gỡ nhãn 26 px', below: true }]);
});

/** popup.html của bản desktop chạy trong trình duyệt: giả window.cuNotPopup của electron/popup-preload.ts rồi gửi thẻ */
async function openPopup(page: Page, theme: Theme = 'light') {
  await size(page, 360, theme);
  await page.addInitScript(() => {
    const w = window as any; w.__acts = [];
    w.cuNotPopup = { onShow(cb: (c: unknown) => void) { w.__show = cb; }, onLeave() {}, act(a: string) { w.__acts.push(a); }, hover() {}, resize() {} };
  });
  await page.goto('/popup.html');
  await page.waitForFunction(() => typeof (window as any).__show === 'function');
  await page.evaluate(t => (window as any).__show({ kind: 'app', app: 'Zoom', short: 'Zoom', consent: true, theme: t }), theme);
  await expect(page.locator('.popup-card')).toBeVisible();
  await page.waitForTimeout(600); // hiệu ứng trượt vào xong
}
test('@p28 U6c popup: nút Không hỏi với Zoom 32 px', async ({ page }) => {
  await openPopup(page);
  await shoot(page, 'U6c', 360, 'light', [{ el: page.locator('.popup-actions .popup-mute'), text: 'U6 · 32 px', below: true }]);
});

/* ---------- U7 Viền ô nhập mờ ---------- */
for (const theme of ['light', 'dark'] as const) {
  test(`@p28 U7 Cài đặt: viền ô nhập dưới 3:1 (${themeName(theme)})`, async ({ page }) => {
    await openSample(page, 1280, theme);
    await go(page, '#/settings');
    await shoot(page, theme === 'dark' ? 'U7b' : 'U7a', 1280, theme, [{ el: page.locator('#s-account .input'), text: 'U7 · viền ô nhập gần như không thấy', below: true }]);
  });
}

/* ---------- U8 Icon hiện/ẩn key ---------- */
test('@p28 U8 Model AI: nút hiện key dùng icon kính lúp', async ({ page }) => {
  await openSample(page);
  await go(page, '#/ai');
  await LLM(page).locator('[data-action="ai-provider"][data-slot="llm"][data-value="gemini"]').click();
  const ok = page.locator('#modal-root [data-action="confirm-ok"]');
  if (await ok.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) await ok.click();
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  // Nút sát mép phải: khoanh cả hàng ô key để chú thích không tràn khỏi khung nhìn
  await shoot(page, 'U8', 1280, 'light', [{ el: LLM(page).locator('.key-row'), text: 'U8 · nút hiện/ẩn key (bên phải) dùng icon kính lúp / X' }]);
});

/* ---------- U9 Icon lệch nghĩa ---------- */
test('@p28 U9a menu …: Xoá lời thoại dùng icon làm mới', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await page.locator('[data-action="open-note-menu"]').first().click();
  await page.waitForTimeout(300);
  await shoot(page, 'U9a', 1280, 'light', [{ el: page.locator('.menu [data-action="clear-transcript"]'), text: 'U9 · xoá mà icon làm mới, không tô đỏ' }]);
});

test('@p28 U9b ghi chú mới: Tải file lên dùng icon tải về', async ({ page }) => {
  await openSample(page);
  await page.locator('#sidebar a[href="#/new"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await shoot(page, 'U9b', 1280, 'light', [{ el: page.locator('.listen-state [data-action="import-audio"]'), text: 'U9 · tải lên mà icon tải về', below: true }]);
});

/* ---------- U10 Chữ lệch giọng ---------- */
test('@p28 U10a hộp Kiểm tra trước khi ghi: ô tích xưng "Mình"', async ({ page }) => {
  await openNew(page, '#/home', { settings: { recording: { precheck: true } } });
  await page.locator('#sidebar a[href="#/new"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await page.locator('[data-action="rec-start"]').first().click();
  await modalShown(page);
  await shoot(page, 'U10a', 1280, 'light', [{ el: page.locator('#pc-consent-field'), text: 'U10 · "Mình đã báo…" lệch với "Tôi đã đọc…"', below: true }]);
});

test('@p28 U10b người mới bỏ trống tên: ô Tên hiển thị là "bạn"', async ({ page }) => {
  await size(page, 1280, 'light');
  await page.goto('/#/home');
  await page.evaluate(() => new Promise<void>(res => { localStorage.clear(); const r = indexedDB.deleteDatabase('cu-not-audio'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
  await page.reload();
  await page.locator('#ob-name').fill('');
  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  const agree = page.locator('#ob-agree-field label.check');
  if (await agree.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) {
    await agree.click();
    await page.locator('[data-action="ob-finish"]').click();
  } else note('bỏ trống tên thì không qua được bước 1 của thiết lập');
  await expect(page.locator('#view h1').first()).toBeVisible();
  await dismissDetect(page);
  await go(page, '#/settings');
  note(`ô Tên hiển thị: "${await page.locator('#acc-name').inputValue().catch(() => '?')}"`);
  await shoot(page, 'U10b', 1280, 'light', [{ el: page.locator('#acc-name'), text: 'U10 · tên bỏ trống bị lưu thành "bạn"', below: true }]);
});

/* ---------- U11 Gõ tìm với 200 ghi chú ---------- */
test('@p28 U11 Ghi chú: gõ "họp" vào ô tìm khi có 200 ghi chú, đo khung hình', async ({ page }) => {
  test.setTimeout(90_000);
  await openSample(page);
  const seeded = await page.evaluate(seedNotes, { k: STORE_KEY, count: 200 });
  if (seeded.error) note(`không lưu được 200 ghi chú (${seeded.chars} ký tự): ${seeded.error}`);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await dismissDetect(page);
  await go(page, '#/notes');
  await expect(page.locator('#notes-search')).toBeVisible();
  // Ghi mọi khung hình (requestAnimationFrame) và long animation frame (nếu Chromium có) trong lúc gõ
  await page.evaluate(() => {
    const w = window as any; w.__frames = []; w.__loaf = []; w.__on = true;
    let last = performance.now();
    const tick = (t: number) => { w.__frames.push(t - last); last = t; if (w.__on) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) w.__loaf.push(e.duration); }).observe({ type: 'long-animation-frame', buffered: false }); } catch { w.__loaf = null; }
  });
  await page.locator('#notes-search').click();
  await page.locator('#notes-search').pressSequentially('họp', { delay: 150 });
  await page.waitForTimeout(800); // hết 220 ms chờ của ô tìm và lần vẽ lại
  const r = await page.evaluate(() => { const w = window as any; w.__on = false; return { frames: w.__frames as number[], loaf: w.__loaf as number[] | null, rows: document.querySelectorAll('#view .note-row').length }; });
  const frames = r.frames.slice(1);
  const over50 = frames.filter(f => f > 50).length;
  const metric = {
    notes: 200, jsonChars: seeded.chars, storeError: seeded.error, rowsAfterSearch: r.rows,
    frameCount: frames.length, frameMedianMs: round(median(frames)), frameMaxMs: round(Math.max(0, ...frames)), framesOver50ms: over50,
    longAnimationFramesMs: r.loaf ? r.loaf.map(round) : 'không hỗ trợ',
  };
  putMetric('web.U11.notesSearch200', metric);
  if (over50) note(`${over50} khung hình trên 50 ms khi gõ tìm (lớn nhất ${metric.frameMaxMs} ms): U11 lên P1`);
  await shoot(page, 'U11', 1280, 'light', [{ el: page.locator('#notes-search'), text: `U11 · gõ "họp" với 200 ghi chú: ${over50} khung hình > 50 ms, lớn nhất ${metric.frameMaxMs} ms`, below: true }]);
});

/* ---------- U12 Thanh dưới thiếu Model AI ---------- */
for (const width of [390, 768]) {
  test(`@p28 U12 Trang chủ ${width} px: thanh dưới không có Model AI`, async ({ page }) => {
    await openSample(page, width);
    await shoot(page, width === 390 ? 'U12a' : 'U12b', width, 'light', [{ el: page.locator('#bottom-nav'), text: 'U12 · không có lối vào Model AI' }]);
  });
}

/* ---------- U13 Thứ tự nút lệch giữa thẻ trong app và popup ---------- */
test('@p28 U13a thẻ phát hiện họp trong app: Bỏ qua · Không hỏi · Ghi âm', async ({ page }) => {
  await openSample(page);
  await go(page, '#/settings');
  await page.locator('[data-action="detect-sim"]').click();
  await go(page, '#/home');
  await expect(page.locator('#detect-root .detect-card')).toBeVisible();
  await page.waitForTimeout(400);
  await shoot(page, 'U13a', 1280, 'light', [{ el: page.locator('#detect-root .detect-actions'), text: 'U13 · thứ tự khác popup' }]);
});

test('@p28 U13b popup: Không hỏi · Bỏ qua · Ghi âm, không có focus', async ({ page }) => {
  await openPopup(page);
  note(`focus trong popup: ${await page.evaluate(() => document.activeElement?.tagName || 'không')}`);
  await shoot(page, 'U13b', 360, 'light', [{ el: page.locator('.popup-actions'), text: 'U13 · thứ tự khác thẻ trong app', below: true }]);
});

/* ---------- U14 Chữ sửa tại chỗ không có dấu hiệu khi rê chuột ---------- */
test('@p28 U14 Bản tóm tắt: rê chuột lên chữ sửa được, không có dấu hiệu', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
  const editable = page.locator('.enh-section [contenteditable="true"]').first();
  await expect(editable).toBeVisible();
  await editable.hover();
  await page.waitForTimeout(300);
  await shoot(page, 'U14', 1280, 'light', [{ el: page.locator('.enh-section').first(), text: 'U14 · đang rê chuột mà không thấy là sửa được' }]);
});

/* ---------- U16 Cuộc họp trong lịch đang diễn ra hiện "Sắp bắt đầu · còn -N phút" ---------- */
test('@p28 U16 Trang chủ lúc 14:20: cuộc họp 14:00 đang diễn ra ghi "còn -20 phút"', async ({ page }) => {
  const t = new Date(); t.setHours(14, 20, 0, 0);
  await page.clock.setFixedTime(t);
  await openSample(page);
  const card = page.locator('#view .meeting-card', { hasText: /còn -\d+/ });
  note(`thẻ có "còn -": ${await card.count()}`);
  await shoot(page, 'U16', 1280, 'light', [{ el: card, text: 'U16 · họp đã bắt đầu mà vẫn "Sắp bắt đầu", "còn -20 phút"' }]);
});

/* ---------- U15 Ô màu cứng ở chế độ tối ---------- */
test('@p28 U15 Ghi âm (tối): ô màu file không thư mục sáng chói', async ({ page }) => {
  await openSample(page, 1280, 'dark');
  await go(page, '#/recordings');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('[data-action="import-audio"]').first().click();
  await (await chooser).setFiles({ name: 'p28-khong-thu-muc.wav', mimeType: 'audio/wav', buffer: wavBuffer(2) });
  await expect(page).toHaveURL(/#\/note\/n-/);
  await go(page, '#/recordings');
  const item = page.locator('.rec-item', { hasText: 'p28-khong-thu-muc' });
  await shoot(page, 'U15', 1280, 'dark', [{ el: item.locator('.row-icon'), text: 'U15 · #EAE5F1 cứng, không theo chế độ tối', below: true }]);
});

/* =====================================================================
   Trạng thái trong flow đã duyệt (mục "Kết luận theo trạng thái" của giao-dien.md)
   ===================================================================== */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
const OLLAMA_TAGS = JSON.stringify({ models: OLLAMA_MODELS.map(name => ({ name })) });
/** Người mới mở trình soạn của một ghi chú mới (ghi không qua hộp kiểm tra) */
async function newNoteAsNewUser(page: Page, recording: Record<string, any>, clock: 'fixed' | 'flow' = 'fixed') {
  await openNew(page, '#/home', { clock, settings: { recording: { precheck: false, ...recording } } });
  await page.locator('#sidebar a[href="#/new"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('#view .title-input').first()).toBeVisible();
}
/** Thiết lập lần đầu từ đầu, dừng ở bước 2 (chưa tích đồng ý) */
async function onboardingStep2(page: Page) {
  await size(page, 1280, 'light');
  await page.goto('/#/home');
  await page.evaluate(() => new Promise<void>(res => { localStorage.clear(); const r = indexedDB.deleteDatabase('cu-not-audio'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
  await page.reload();
  await page.locator('#ob-name').fill('Người thử');
  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  await expect(page.locator('#ob-agree-field')).toBeVisible();
}

/* ---------- Trang chủ: rỗng ---------- */
test('@p28 S1 Trang chủ rỗng sau khi xoá dữ liệu mẫu', async ({ page }) => {
  await openNew(page);
  await page.locator('[data-action="sample-clear"]').first().click();
  await modalShown(page);
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect(page.locator('#view .home-grid .empty.empty-sm')).toBeVisible();
  note(`Gần đây: "${(await page.locator('#view .empty.empty-sm h3').textContent())?.trim()}"; hero: "${(await page.locator('.hero p.muted').textContent())?.trim()}"`);
  await shootOk(page, 'S1', 1280, 'light', [{ el: page.locator('#view .home-grid .empty.empty-sm'), text: 'đạt · rỗng đúng design/first-run.md §6', below: true }]);
});

/* ---------- Thiết lập lần đầu: lỗi bỏ trống, đang lưu ---------- */
test('@p28 S2a thiết lập: bấm Đồng ý mà chưa tích ô', async ({ page }) => {
  await onboardingStep2(page);
  // Nút chỉ có aria-disabled (vẫn bấm được, click.ts báo lỗi); Playwright coi aria-disabled là không bấm được nên cần force
  await page.locator('[data-action="ob-finish"]').click({ force: true });
  await expect(page.locator('#ob-agree-field')).toHaveClass(/has-error/);
  note(`focus sau khi báo lỗi: ${await page.evaluate(() => document.activeElement?.id || 'không')}`);
  await shootOk(page, 'S2a', 1280, 'light', [{ el: page.locator('#ob-agree-field'), text: 'đạt' }]);
});

test('@p28 S2b thiết lập: Đồng ý và bắt đầu (lưu đồng bộ, vào thẳng Trang chủ)', async ({ page }) => {
  await onboardingStep2(page);
  await page.locator('#ob-agree-field label.check').click();
  await page.locator('[data-action="ob-finish"]').click();
  const welcome = page.locator('#toast-root .toast', { hasText: 'Chào mừng' });
  await expect(welcome).toBeVisible();
  note(`đã lưu onboarded: ${await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).settings.onboarded, STORE_KEY)}`);
  // Nhãn ngắn: phía trên thông báo là nút của thẻ Bắt đầu
  await shootOk(page, 'S2b', 1280, 'light', [{ el: welcome, text: 'đạt' }]);
});

/* ---------- Trình soạn: chưa tóm tắt, đang tóm tắt, lỗi model, nhiều phiên bản ---------- */
test('@p28 S3a ghi chú chưa tóm tắt: tab Bản tóm tắt khoá, nút Tóm tắt cuộc họp sẵn', async ({ page }) => {
  await openSample(page);
  await page.locator('#sidebar a[href="#/new"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('[data-action="note-tab"][data-value="enhanced"]')).toHaveAttribute('aria-disabled', 'true');
  await shootOk(page, 'S3a', 1280, 'light', [{ el: page.locator('#view [data-action="enhance"]'), text: 'đạt', below: true }]);
});

test('@p28 U4d đang tóm tắt: hộp thoại che cả màn', async ({ page }) => {
  // Ollama giả không bao giờ trả lời: giữ trạng thái đang tóm tắt
  await page.route(OLLAMA_URL + '/**', () => {});
  await openSample(page, 1280, 'light', LLM_READY);
  await openNote(page);
  await page.locator('#view [data-action="enhance"]').click();
  await modalShown(page);
  note(`hộp: ${await page.locator('#modal-root #modal-title').textContent()}`);
  await shoot(page, 'U4d', 1280, 'light', [{ el: page.locator('#modal-root .modal'), text: 'U4 · đang tóm tắt mở hộp thoại, nên là thanh xử lý' }]);
});

test('@p28 U4e lỗi model: hộp Chưa tóm tắt được', async ({ page }) => {
  await page.route(OLLAMA_URL + '/**', r => r.abort('connectionrefused'));
  await page.route('http://127.0.0.1:11434/**', r => r.abort('connectionrefused'));
  await openSample(page, 1280, 'light', LLM_READY);
  await openNote(page);
  await page.locator('#view [data-action="enhance"]').click();
  await expect(page.locator('#modal-root #modal-title')).toHaveText('Chưa tóm tắt được', { timeout: 20_000 });
  await page.waitForTimeout(400);
  note(`nội dung lỗi: ${(await page.locator('#modal-root .modal-body').textContent().catch(() => ''))?.trim().slice(0, 200)}`);
  await shoot(page, 'U4e', 1280, 'light', [{ el: page.locator('#modal-root .modal'), text: 'U4 · lỗi model mở hộp thoại; U2 · lộ lệnh ollama' }]);
});

test('@p28 S3d nhiều phiên bản: thanh phiên bản sau khi tóm tắt lại', async ({ page }) => {
  await mockOllama(page, 300);
  await openSample(page, 1280, 'light', LLM_READY);
  await openNote(page);
  await page.locator('#view [data-action="enhance"]').click();
  const bar = page.locator('#view .ver-bar');
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await expect(bar.locator('.ver-info strong')).toContainText(/Phiên bản \d+\/\d+/);
  note(`thanh phiên bản: ${(await bar.locator('.ver-info').textContent())?.trim()}`);
  await shootOk(page, 'S3d', 1280, 'light', [{ el: bar, text: 'đạt' }]);
});

/* ---------- Model AI: đang kết nối, đã kết nối ---------- */
test('@p28 S4a Model AI: đang kết nối Ollama', async ({ page }) => {
  // Trả lời sau 3 giây (fetchJSON tự huỷ sau 4 giây): đủ lâu để chụp lúc đang kiểm tra
  await page.route(OLLAMA_URL + '/**', async r => {
    await new Promise(res => setTimeout(res, 3000));
    await r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: OLLAMA_TAGS }).catch(() => {});
  });
  await openSample(page);
  await go(page, '#/ai');
  await LLM(page).locator('[data-action="ai-provider"][data-slot="llm"][data-value="ollama"]').click();
  await LLM(page).locator('[data-action="ai-test"][data-slot="llm"]').click();
  await expect(LLM(page).locator('[data-action="ai-test"][aria-busy="true"]')).toBeVisible();
  // Nhãn trạng thái ở đầu khối bị thanh đầu trang dính che khi cuộn tới nút: khoanh khối Model (khoá, lý do) và nút
  await shootOk(page, 'S4a', 1280, 'light', [
    { el: LLM(page).locator('.field[data-field="model"]'), text: 'đạt · ô model khoá khi đang kiểm tra', below: true },
    { el: LLM(page).locator('[data-action="ai-test"][data-slot="llm"]'), text: 'đạt' },
  ]);
});

test('@p28 S4b Model AI: đã kết nối Ollama, có danh sách model', async ({ page }) => {
  await page.route(OLLAMA_URL + '/**', r => r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: OLLAMA_TAGS }));
  await openSample(page);
  await go(page, '#/ai');
  await LLM(page).locator('[data-action="ai-provider"][data-slot="llm"][data-value="ollama"]').click();
  await LLM(page).locator('[data-action="ai-test"][data-slot="llm"]').click();
  await expect(LLM(page).locator('.ai-slot-head .badge')).toContainText('Đã kết nối', { timeout: 10_000 });
  await expect(page.locator('#ai-llm-model')).toBeEnabled();
  await shootOk(page, 'S4b', 1280, 'light', [{ el: LLM(page).locator('.field[data-field="model"]'), text: 'đạt · 3 model trên máy, chưa tự chọn', below: true }]);
});

/* ---------- Ghi âm: đếm ngược, micro im lặng ---------- */
test('@p28 S5a Ghi âm: đếm ngược 3 giây có nút Huỷ', async ({ page }) => {
  // Đồng hồ chạy: với setFixedTime, Date.now đứng yên nên bước dò micro trước đếm ngược không xong
  await newNoteAsNewUser(page, { countdown: true }, 'flow');
  await page.locator('#view [data-action="rec-start"]').first().click();
  await expect(page.locator('.countdown .cd-box')).toBeVisible();
  note(`focus khi đếm ngược: ${await page.evaluate(() => document.activeElement?.textContent?.trim() || 'không')}`);
  await shootOk(page, 'S5a', 1280, 'light', [{ el: page.locator('.countdown .cd-box'), text: 'đạt' }]);
});

test('@p28 U17 Ghi âm: micro im lặng, app không báo gì', async ({ page }) => {
  test.setTimeout(90_000);
  await newNoteAsNewUser(page, { countdown: false }, 'flow');
  // Mọi micro trả luồng im lặng (micro tắt tiếng phần cứng hay hỏng): ensureLiveMic không tìm được micro khác có tiếng
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
  });
  await page.locator('#view [data-action="rec-start"]').first().click();
  await waitRecording(page);
  await recordFor(page, 6);
  const meter = await page.evaluate(meterSample, '.toolbar .lvl');
  const warn = await page.locator('#view .toolbar, #recbar-root, #toast-root').filter({ hasText: /không (nghe|thu)|im lặng|kiểm tra micro/i }).count();
  note(`vạch mức âm: cao nhất ${meter.max}, ${meter.distinct} mức khác nhau; cảnh báo im lặng trên màn: ${warn}`);
  await shoot(page, 'U17', 1280, 'light', [{ el: page.locator('.toolbar'), text: 'U17 · 6 giây không có tiếng mà không báo, tới 15 phút mới tự dừng', below: true }]);
});

/* ---------- Popup: đang ghi (đã dừng: xem giao-dien.md, không chụp được) ---------- */
test('@p28 S6a đang ghi: phát hiện app họp không mời ghi trùng (đường chung với popup)', async ({ page }) => {
  test.setTimeout(90_000);
  await newNoteAsNewUser(page, { countdown: false }, 'flow');
  await page.locator('#view [data-action="rec-start"]').first().click();
  await waitRecording(page);
  await go(page, '#/settings');
  await page.locator('[data-action="detect-sim"]').click();
  const t = page.locator('#toast-root .toast', { hasText: 'Đang ghi rồi' });
  await expect(t).toBeVisible();
  await expect(page.locator('#detect-root .detect-card')).toHaveCount(0);
  await shootOk(page, 'S6a', 1280, 'light', [{ el: t, text: 'đạt · không hiện thẻ, không mở popup' }]);
});

/* ---------- Flow 3: lọc, sửa tại chỗ, đánh dấu việc xong, xuất Markdown ---------- */
test('@p28 S7a Ghi chú: lọc thư mục Khách hàng và nhãn demo', async ({ page }) => {
  await openSample(page);
  await go(page, '#/notes');
  await page.locator('.folder-nav [data-action="notes-folder"][data-value="khach-hang"]').click();
  await page.locator('.folder-nav [data-action="notes-tag"][data-value="demo"]').click();
  await expect(page.locator('.folder-nav [data-action="notes-tag"][data-value="demo"]')).toHaveAttribute('aria-pressed', 'true');
  const rows = page.locator('#view .note-row');
  note(`còn ${await rows.count()} ghi chú: ${(await rows.allTextContents()).map(s => s.trim().slice(0, 40)).join(' | ')}`);
  await shootOk(page, 'S7a', 1280, 'light', [{ el: page.locator('.folder-nav'), text: 'đạt', below: true }]);
});

test('@p28 S7b sửa tiêu đề và tổng quan tại chỗ, tải lại vẫn còn', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await page.locator('#view .title-input').fill('Standup nhóm sản phẩm (đã sửa)');
  await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
  const sum = page.locator('.enh-section [data-enh="summary"]');
  await sum.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Đã sửa tại chỗ.');
  await page.keyboard.press('Enter'); // Enter rời ô và lưu (events/keys.ts)
  await page.reload();
  await expect(page.locator('#view .title-input')).toHaveValue('Standup nhóm sản phẩm (đã sửa)');
  const saved = await page.evaluate(({ k, id }) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id).enhanced.summary as string, { k: STORE_KEY, id: NOTE });
  note(`tổng quan đã lưu kết thúc bằng: "${saved.slice(-40)}"`);
  expect(saved).toContain('Đã sửa tại chỗ.');
  await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
  await shootOk(page, 'S7b', 1280, 'light', [{ el: page.locator('.enh-section [data-enh="summary"]'), text: 'đạt' }]);
});

test('@p28 U18 Việc cần làm: tick xong thì việc biến mất, không có Hoàn tác', async ({ page }) => {
  await openSample(page);
  await go(page, '#/tasks');
  const row = page.locator('#view .task-row:not(.is-done)').first();
  const text = ((await row.locator('.check-text-main').textContent()) || '').trim();
  await row.locator('label.check').click();
  await page.waitForTimeout(600); // màn lọc "Đang mở" vẽ lại sau 450 ms
  await expect(page.locator('#view .task-row', { hasText: text })).toHaveCount(0);
  const t = page.locator('#toast-root .toast', { hasText: 'Đã đánh dấu xong' });
  note(`việc "${text.slice(0, 40)}" đã rời danh sách; nút Hoàn tác trên thông báo: ${await t.locator('[data-toast-undo]').count()}`);
  // Thông báo nằm sát mép phải: nhãn của nó ngắn để không tràn khỏi ảnh; ý "việc biến mất" gắn vào nhóm bộ lọc.
  // Khoanh thông báo trước: nó tự ẩn sau 1,5 giây
  await shoot(page, 'U18', 1280, 'light', [
    { el: t, text: 'U18 · không có Hoàn tác' },
    { el: page.locator('#view .filters[aria-label="Trạng thái"]'), text: `U18 · "${text.slice(0, 30)}" vừa tick đã rời bộ lọc Đang mở`, below: true },
  ]);
});

test('@p28 S7d Xuất file › Tải bản tóm tắt (.md)', async ({ page }) => {
  await openSample(page);
  await openNote(page);
  await page.locator('#view [data-action="open-share"]').click();
  const item = page.locator('.menu [data-action="export-summary-md"]');
  await expect(item).toBeVisible();
  await shootOk(page, 'S7d', 1280, 'light', [{ el: item, text: 'đạt' }]);
  const dl = page.waitForEvent('download');
  await item.click();
  const d = await dl;
  const md = readFileSync(await d.path(), 'utf8');
  note(`tên file: ${d.suggestedFilename()}; mục: ${md.split('\n').filter(l => l.startsWith('## ')).join(', ')}`);
  expect(md).toContain('## Việc cần làm');
});
