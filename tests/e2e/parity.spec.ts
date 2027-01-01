import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import pngjs from 'pngjs';

// So ảnh trực tiếp prototype (docs/spec/index.html) với bản build, không dùng ảnh lưu sẵn.
// Cả hai trang chạy trên cùng origin localhost (secure context như nhau), mỗi trang một context riêng.
// Mỗi test là một khổ màn và một chế độ màu: mở hai trang một lần, rồi đi qua mọi màn như người dùng. Màn nào lệch thì báo tên màn đó rồi so tiếp.

const { PNG } = pngjs;
const ROOT = process.cwd();
const ORIGIN = `http://localhost:${process.env.PW_PORT || 4173}`;
const PROTO_URL = `${ORIGIN}/__spec__/index.html`;
const APP_URL = `${ORIGIN}/`;
const PROTO_HTML = readFileSync(path.join(ROOT, 'docs/spec/index.html'), 'utf8');
const STORE_KEY = 'tawny-v1';
const NOW = new Date('2026-10-02T13:45:00');
const MAX_DIFF_RATIO = 0.001;

/* ---------- font local thay cho Google Fonts, dùng cho cả hai trang ---------- */
const FONTS: Record<string, number[]> = { 'baloo-2': [500, 600, 700], quicksand: [400, 500, 600, 700] };
const FONT_DIR = path.join(ROOT, 'node_modules/@fontsource');
const FONT_CSS = Object.entries(FONTS)
  .flatMap(([pkg, weights]) => weights.map(w =>
    readFileSync(path.join(FONT_DIR, pkg, `${w}.css`), 'utf8')
      .replace(/url\(\.\/files\//g, `url(https://fonts.gstatic.com/fontsource/${pkg}/files/`)))
  .join('\n');
const CORS = { 'access-control-allow-origin': '*' };

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 900, height: 800 },
  { width: 390, height: 844 },
];
const THEMES = ['light', 'dark'] as const;

/* #329: màn đang ghi khác hẳn prototype (thanh biểu tượng, hàng chấm, câu lớn, ghi chú bên phải). Không ảnh nào ở đây chụp lúc đang ghi,
   nên không có selector phải bỏ qua. Bố cục của màn này kiểm ở tests/e2e/recording/live-screen.spec.ts. */
/** skip: vùng app cố ý khác prototype. Ẩn (visibility: hidden, giữ chỗ) ở cả hai trang rồi mới so; phần còn lại vẫn phải khớp.
    skipNarrow: như skip nhưng chỉ ở khổ dưới 768px.
    hide: vùng app cố ý khác prototype cả về kích thước. Bỏ hẳn (display: none) ở cả hai trang rồi mới so. */
type Shot = { name: string; hash: string; onboarded: boolean; palette?: boolean; skip?: string[]; skipNarrow?: string[]; hide?: string[] };
/* Màn Ghi chú dưới 768px: prototype để dải lọc kéo cột danh sách rộng theo cả dải chip nên trang cuộn ngang và thẻ ghi chú
   bị cắt (lỗi NOTES-390). App đã sửa nên vùng này cố ý khác; tests/e2e/audit/app-shell.spec.ts kiểm.
   Ở đây vẫn so đầu màn, nút Ghi chú mới, ô tìm và thanh dưới. */
const NOTES_390_FIXED = ['.notes-layout'];
/* #211: giấy ghi chú (Ghi chú của tôi, Bản tóm tắt nằm trên giấy theo lưới 28 px; Cài đặt › Chung có thêm dòng Giấy ghi chú).
   Hai vùng đã khác prototype và đã được bỏ qua: .editor (nay là NOTE_351) và .settings-layout (SETTINGS_189), nên không thêm
   selector mới. Hành vi do tests/e2e/note-paper.spec.ts kiểm. */
/* T106 làm theo CSV ở bốn chỗ prototype khác: thanh phiên bản ghi "Tạo bởi …" (TT-03) và ẩn "Thử model khác" khi chưa
   Kết nối (SS-01), bảng ⌘K có lệnh Chạy thử phát hiện khi đang ghi (PH-19), nút "Điền lại câu lệnh gốc" (AI-13).
   Không màn nào dưới đây chụp tới các vùng này (ghi chú mở tab Ghi chú tay, bảng ⌘K chưa gõ và không ghi, khối Nâng cao
   nằm trong .ai-grid đã ẩn) nên không cần thêm vùng bỏ qua. Hành vi do tests/e2e/audit/ và ai/summary.spec.ts kiểm. */
/* T112: thư mục do người dùng tự quản thay cho bốn thư mục cố định. Với dữ liệu mẫu, bốn thư mục mẫu vẫn hiện đúng như prototype,
   nhưng ba vùng cố ý khác và không giữ được kích thước: mục Thư mục ở thanh bên có thêm nút … mỗi hàng và nút "Thư mục mới"
   (cao hơn), cột Thư mục ở màn Ghi chú (hiện gợi ý khi chưa có thư mục), ô chọn thư mục ở đầu ghi chú có thêm "Không thư mục"
   (rộng hơn). Bỏ hẳn ba vùng này ở cả hai trang; phần còn lại của thanh bên, màn Ghi chú và trình soạn vẫn phải khớp.
   Hành vi do tests/e2e/folders.spec.ts và tests/unit/folders.test.ts kiểm. */
const FOLDERS_SIDEBAR = ['#sidebar .side-section'];
/* P9: dưới 1024px cột trái ẩn nên nhãn hiện thành dải chip .tag-rail dưới dải lọc (screens/notes.ts), prototype không có.
   Dải này đẩy danh sách xuống ở 900px và 390px nên bỏ hẳn (desktop nó đã display: none); hành vi do tests/e2e/tags.spec.ts kiểm. */
const TAG_RAIL = '.tag-rail';
/* #191: màn Ghi chú không lặp danh sách thư mục: bỏ cột .folder-nav (thư mục chọn ở thanh bên, đang lọc thì có chip bỏ lọc),
   nhãn thành dải .tag-rail ở mọi khổ, danh sách một cột rộng hết vùng nội dung. Cả vùng .notes-layout cố ý khác prototype về
   kích thước: bỏ hẳn ở cả hai trang, vẫn so đầu màn, thanh bên và thanh dưới. Hành vi do tests/e2e/tags.spec.ts,
   folders.spec.ts và tests/unit/notes-tag-filter.test.ts kiểm. */
const NOTES_191 = ['.notes-layout'];
const FOLDERS_NOTES = [...FOLDERS_SIDEBAR, ...NOTES_191, TAG_RAIL];
// Vùng chỉ app có: prototype không có nên không chờ (vẽ cùng lượt với .notes-layout, chờ .notes-layout là đủ)
const APP_ONLY = new Set([TAG_RAIL, '.settings-row:has(#ui-lang-select)']);
/* #351 (gồm cả vùng .editor bỏ qua từ #186): ghi chú cuộc họp có dải cuộc họp, tờ Biên bản và khung Lời thoại xếp lại; thanh bên còn dải biểu tượng 72 px của màn đang ghi,
   dưới 768 px không còn thanh trên. Cả màn, thanh bên và thanh trên cố ý khác prototype về kích thước: bỏ hẳn ở cả hai trang, chỉ còn
   so nền. Thẻ Sắp họp (.detect-root) nằm sát đáy vì không còn thanh dưới; vẫn so thẻ này ở các màn khác. Hành vi do tests/e2e/strip/ kiểm, axe do a11y.spec.ts và strip/strip.spec.ts kiểm. */
const NOTE_351 = ['#view > .screen', '#sidebar', '.topbar', '.bottom-nav', '.detect-root'];
/* i18n: tên sản phẩm hiển thị đổi từ "Tawny" thành "Tawny" (cả bản tiếng Việt), chữ ngắn hơn nên vùng tên cố ý khác.
   Ẩn (giữ chỗ) ở mọi màn; tests/e2e/i18n.spec.ts kiểm tên Tawny. */
const BRAND = ['.brand-name'];
/* #68: hai chỗ app cố ý khác prototype. Chồng avatar đè 6px thay vì 10px để chữ viết tắt không bị che: ẩn (giữ chỗ) mọi
   .avatar-stack (và dòng tên người dự ngay sau nó ở trình soạn, dời trái theo). Sau khi đổi màn, prototype vẽ vòng focus quanh #view (chỉ lộ cạnh dưới thành vạch tím), app thì không: bỏ
   vòng này ở cả hai trang. Hành vi do tests/e2e/layout-qa.spec.ts kiểm. */
const AVATARS_68 = ['.avatar-stack', '.meta-row > .avatar-stack + .small'];
const VIEW_RING_68 = '#view { outline: none !important; }';
/* i18n: Cài đặt có thêm dòng Language (ngôn ngữ giao diện) ở mục Giao diện, prototype không có: bỏ hẳn dòng này; hành vi do
   tests/e2e/i18n.spec.ts kiểm. */
const UI_LANG_ROW = ['.settings-row:has(#ui-lang-select)'];
/* #189: điều hướng gọn. Thanh bên còn Trang chủ, Ghi chú, Việc cần làm; chân thanh bên chỉ còn dòng Cài đặt (bỏ nút giao diện,
   nút phím tắt, thẻ tài khoản); thanh dưới ở khổ hẹp còn 4 mục. Bỏ hẳn ba vùng này ở cả hai trang ở mọi màn; hành vi do
   tests/e2e/nav-189.spec.ts kiểm. Màn Ghi âm, Mẫu ghi chú, Model AI không còn là màn riêng (#/recordings thành bộ lọc Có ghi âm
   của màn Ghi chú, hai màn kia thành mục trong Cài đặt) nên không chụp; nav-189.spec.ts, ai/ai-settings.spec.ts kiểm.
   Cài đặt gộp còn 10 mục (Chung, Model AI, Mẫu ghi chú…): ẩn (giữ chỗ) cả vùng thanh mục và các mục, vẫn so đầu màn. */
const NAV_189 = ['#sidebar .nav', '#sidebar .side-foot', '#bottom-nav'];
const SETTINGS_189 = ['.settings-layout'];
/* #189: màn Ghi chú có thêm nút Tải file lên ở đầu màn và bộ lọc Có ghi âm (thay màn Ghi âm), prototype không có.
   Nút ở đầu màn: ẩn, giữ chỗ (skip). Hàng bộ lọc có thêm một chip nên xuống thêm dòng ở cột danh sách hẹp: bỏ hẳn ở cả hai
   trang (hide) để danh sách ghi chú bên dưới vẫn so được. Hành vi do tests/e2e/nav-189.spec.ts kiểm. */
const NOTES_189 = ['#view .screen-head .od-cluster, #view .screen-head > .btn'];
const NOTES_FILTERS_189 = ['#view .filters'];
/* #185: hệ thiết kế dịu (src/styles/system.css) đổi mọi màn: nút ba cấp, trạng thái chấm + chữ, thẻ phẳng, năm cỡ chữ.
   Mọi luật của nó nằm dưới <html data-ds="calm">. Trang app bỏ thuộc tính này ngay khi <html> được tạo, nên ảnh app vẽ đúng
   CSS prototype cộng các chỗ khác có ghi ở trên: phần bố cục còn lại vẫn phải khớp. Giao diện dịu do
   tests/e2e/design-system.spec.ts kiểm (một sticker mỗi màn, năm cỡ chữ, không viết hoa, nhãn không viền), độ tương phản
   do a11y.spec.ts kiểm. */
async function dropCalmLayer(ctx: BrowserContext) {
  await ctx.addInitScript(() => {
    const drop = () => document.documentElement?.removeAttribute('data-ds');
    drop();
    new MutationObserver(drop).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ds'] });
  });
}
/* #188: Trang chủ dựng lại (đầu màn: ngày, lời chào, một nút Ghi âm; dải Cuộc họp tiếp theo; Hôm nay + Gần đây | Việc cần làm),
   bỏ thẻ số liệu, Mẹo nhanh và khung Hỏi. Cả màn cố ý khác prototype: bỏ hẳn nội dung màn ở #/home và ảnh bảng lệnh (vẫn so thanh bên,
   thanh dưới và khung). #352 đổi tiếp màn này (vùng màu, đường chấm của ngày, Vừa họp xong): vẫn bỏ cả màn. Hành vi do tests/unit/home-today.test.ts, home-day.test.ts và tests/e2e/home.spec.ts kiểm, độ tương phản do a11y.spec.ts.
   Ô nhập của bảng lệnh đổi chữ gợi ý ("Tìm hoặc hỏi…", vì ⌘K nhận cả câu hỏi): ẩn (giữ chỗ). */
const HOME_188 = ['#view > .screen'];
const PALETTE_INPUT_188 = ['#palette-root .palette-input'];
/* #190: onboarding là một màn chào (tên, hai ý chính sau #281, hai thẻ trạng thái tự dò, nút Bắt đầu), thay cho bốn bước. Thẻ cố ý khác
   prototype cả kích thước: bỏ hẳn thẻ, vẫn so lớp nền phía sau. Hành vi do tests/e2e/ai/onboarding.spec.ts kiểm.
   Ẩn ngay từ lúc tải như vùng APP_ONLY: thẻ của app cao hơn khổ 390px, ẩn sau khi đã vẽ thì trang còn lệch 1 px và lưới chấm
   nền dời theo. */
const ONBOARD_CARD_190 = '#onboard-root .onboard-card';
const ONBOARD_190 = [ONBOARD_CARD_190];
APP_ONLY.add(ONBOARD_CARD_190);
/** onboarding đứng đầu: các màn sau cần đã qua onboarding */
const SHOTS: Shot[] = [
  { name: 'onboarding', hash: '#/home', onboarded: false, hide: ONBOARD_190 },
  ...['#/home', '#/notes', '#/note/n-standup-0210', '#/tasks', '#/settings']
    .map(hash => ({ name: hash.slice(2).replace(/\//g, '-'), hash, onboarded: true, hide: hash.startsWith('#/note/') ? NOTE_351 : [...NAV_189, ...(hash === '#/notes' ? [...FOLDERS_NOTES, ...NOTES_FILTERS_189] : hash === '#/home' ? [...FOLDERS_SIDEBAR, ...HOME_188] : FOLDERS_SIDEBAR)], ...(hash === '#/settings' ? { skip: SETTINGS_189 } : {}), ...(hash === '#/notes' ? { skip: NOTES_189, skipNarrow: NOTES_390_FIXED } : {}) })),
  { name: 'palette', hash: '#/home', onboarded: true, palette: true, skip: PALETTE_INPUT_188, hide: [...NAV_189, ...FOLDERS_SIDEBAR, ...HOME_188] },
];

async function openPage(browser: Browser, kind: 'proto' | 'app', viewport: { width: number; height: number }, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({
    viewport, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce',
    timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN',
  });
  const googleRequests: string[] = [];
  await ctx.route('https://fonts.googleapis.com/**', route => {
    googleRequests.push(route.request().url());
    return route.fulfill({ contentType: 'text/css; charset=utf-8', headers: CORS, body: FONT_CSS });
  });
  await ctx.route('https://fonts.gstatic.com/**', route => {
    googleRequests.push(route.request().url());
    const m = new URL(route.request().url()).pathname.match(/^\/fontsource\/([^/]+)\/files\/([^/]+)$/);
    if (!m || !(m[1] in FONTS)) return route.abort();
    return route.fulfill({
      contentType: m[2].endsWith('.woff2') ? 'font/woff2' : 'font/woff', headers: CORS,
      body: readFileSync(path.join(FONT_DIR, m[1], 'files', m[2])),
    });
  });
  await ctx.route(PROTO_URL, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: PROTO_HTML }));

  // SpeechRecognition.available({ processLocally }) (màn Cài đặt) làm renderer Chromium headless crash.
  // Bỏ API này ở cả hai trang để cùng hiện "Trình duyệt chưa hỗ trợ".
  await ctx.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
  });
  if (kind === 'app') await dropCalmLayer(ctx);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  return { ctx, page, url: kind === 'proto' ? PROTO_URL : APP_URL, googleRequests, errors };
}

/* i18n: bản cài mới theo ngôn ngữ của máy, prototype là tiếng Việt. Để so ảnh, trang app mở dữ liệu do chính prototype ghi
   (giống người dùng cũ: bộ dữ liệu mẫu tiếng Việt) với settings.uiLang = 'vi'. Hai bên cùng origin nên prototype
   ghi vào localStorage của context app, rồi app nạp và nâng cấp dữ liệu đó. */
async function seedVietnamese(page: Page) {
  await page.goto(PROTO_URL + '#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY, { timeout: 5000 });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.uiLang = 'vi';
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
}

/** Vùng chỉ app có (APP_ONLY) ẩn ngay từ lúc tải: ẩn sau khi đã vẽ thì phần bên dưới dời lên vị trí lẻ pixel và Chromium
    vẽ lại lệch 1 px so với prototype (khung .ask-box ở Trang chủ, CI run 47337813910). Style gắn qua adoptedStyleSheets ngay
    khi tài liệu được tạo: bản cũ chờ DOMContentLoaded (lúc init script chạy chưa có <head>), còn app render() đồng bộ trong
    module, chạy trước DOMContentLoaded, nên .ask-box có lúc kịp vẽ một khung rồi mới ẩn (#137, CI run 47524481641).
    Chỉ gồm vùng của màn được tải bằng goto/reload (LOADED); màn khác do shoot() ẩn trước khi đổi hash. Ẩn chung cho mọi màn thì
    vùng đó hiện nhầm ở màn khác mà không ai thấy.
    MutationObserver ghi lại mọi vùng APP_ONLY được chèn vào mà chưa bị ẩn; có là đỏ, không chờ ảnh lệch. */
const LOADED = '#/home';
async function hideAppOnly(page: Page) {
  await page.addInitScript(sel => {
    const w = window as any;
    w.__appOnlyShown = [];
    new MutationObserver(() => {
      for (const el of document.querySelectorAll(sel)) {
        if (getComputedStyle(el).display !== 'none' && !w.__appOnlyShown.includes(el.className)) w.__appOnlyShown.push(el.className);
      }
    }).observe(document, { childList: true, subtree: true });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${sel} { display: none !important; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, [...new Set(SHOTS.filter(s => s.hash === LOADED).flatMap(s => s.hide || []))].filter(sel => APP_ONLY.has(sel)).join(', '));
}

/** Đặt settings.onboarded rồi tải lại để app đọc settings mới. */
async function passOnboarding(page: Page) {
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY, { timeout: 5000 });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
}

/** Đổi hash trong trang như người dùng chuyển màn, ẩn vùng cố ý khác của màn đó, rồi chụp. */
async function shoot(page: Page, shot: Shot, width: number) {
  const skip = [...(shot.skip || []), ...(width < 768 ? shot.skipNarrow || [] : [])];
  // Style của màn sau thay style của màn trước, trước khi đổi màn
  await page.evaluate(async ({ css, hash }) => {
    let el = document.querySelector('style[data-parity]'); if (!el) { el = document.createElement('style'); el.setAttribute('data-parity', ''); document.head.append(el); }
    el.textContent = css;
    if (location.hash !== hash) await new Promise(r => { addEventListener('hashchange', r, { once: true }); location.hash = hash; });
  }, {
    hash: shot.hash,
    css: `${[...skip, ...BRAND, ...AVATARS_68].join(', ')} { visibility: hidden !important; } ${VIEW_RING_68}` + (shot.hide ? ` ${shot.hide.join(', ')} { display: none !important; }` : '')
      // Dòng Language đứng đầu mục Giao diện: ẩn nó thì dòng Chế độ màu thành dòng đầu như prototype, bỏ viền trên như CSS gốc
      // (screens.css: h2 + .settings-row { border-top: 0 }) vốn không tính phần tử display: none
      + (shot.hide?.some(sel => UI_LANG_ROW.includes(sel)) ? ` ${UI_LANG_ROW[0]} + .settings-row { border-top: 0 !important; }` : ''),
  });
  if (shot.palette) {
    await page.keyboard.press('ControlOrMeta+KeyK');
    await page.locator('#palette-root .palette').waitFor();
  }
  // Selector không còn khớp phần tử nào thì vùng bỏ qua đã lỗi thời. Thanh bên ẩn ở khổ hẹp (menu kéo) nên chỉ chờ phần tử có trong DOM
  for (const sel of [...skip, ...(shot.hide || []).filter(sel => !APP_ONLY.has(sel))]) await page.locator(sel).first().waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ animations: 'disabled', caret: 'hide' });
}

function compare(a: Buffer, b: Buffer) {
  if (a.equals(b)) return { ratio: 0, pixels: 0, diff: a };
  const pa = PNG.sync.read(a);
  const pb = PNG.sync.read(b);
  expect({ width: pb.width, height: pb.height }, 'kích thước ảnh').toEqual({ width: pa.width, height: pa.height });
  const diff = new PNG({ width: pa.width, height: pa.height });
  const pixels = pixelmatch(pa.data, pb.data, diff.data, pa.width, pa.height, { threshold: 0.1 });
  return { ratio: pixels / (pa.width * pa.height), pixels, diff: PNG.sync.write(diff) };
}

test.describe.configure({ mode: 'parallel' });

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`mọi màn khớp prototype @${viewport.width} ${theme}`, async ({ browser }, testInfo) => {
      const opened: BrowserContext[] = [];
      try {
        const proto = await openPage(browser, 'proto', viewport, theme); opened.push(proto.ctx);
        const app = await openPage(browser, 'app', viewport, theme); opened.push(app.ctx);
        await seedVietnamese(app.page);
        app.googleRequests.length = 0; // request font của trang prototype lúc tạo dữ liệu, không phải của app
        for (const p of [proto, app]) { await hideAppOnly(p.page); await p.page.goto(p.url + LOADED); }

        let onboarded = false;
        // Init script đặt lại mảng ở mỗi lần tải, nên đọc trước reload và một lần ở cuối
        const noneShown = async () => expect(await app.page.evaluate(() => (window as any).__appOnlyShown), 'vùng chỉ app có đã hiện trước khi bị ẩn').toEqual([]);
        for (const shot of SHOTS) await test.step(shot.name, async () => {
          if (shot.onboarded && !onboarded) { onboarded = true; await noneShown(); for (const p of [proto, app]) await passOnboarding(p.page); }
          const [protoShot, appShot] = [await shoot(proto.page, shot, viewport.width), await shoot(app.page, shot, viewport.width)];
          const { ratio, pixels, diff } = compare(protoShot, appShot);
          if (ratio > MAX_DIFF_RATIO) for (const [name, body] of [['prototype', protoShot], ['app', appShot], ['diff', diff]] as const) await testInfo.attach(`${shot.name} ${name}`, { body, contentType: 'image/png' });
          expect.soft(ratio, `${shot.name}: ${pixels} pixel lệch`).toBeLessThanOrEqual(MAX_DIFF_RATIO);
        });

        await noneShown();
        expect(app.googleRequests, 'app build không được gọi Google Fonts').toEqual([]);
        expect(app.errors, 'lỗi runtime ở app').toEqual([]);
        expect(proto.errors, 'lỗi runtime ở prototype').toEqual([]);
      } finally {
        await Promise.all(opened.map(c => c.close()));
      }
    });
  }
}
