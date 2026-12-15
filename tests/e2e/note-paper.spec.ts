import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';

/* #211: giấy ghi chú, chọn ở Cài đặt › Chung › Giấy ghi chú (dotted = C mặc định, ruled = A, grid = B, plain).
   #215 mục 1: hộp Ghi chú của tôi vừa khít khung, khung không cuộn khi ghi chú ngắn. */
const STORE_KEY = 'tawny-v1';
const NOTE = 'n-standup-0210';
const PAPERS = ['dotted', 'ruled', 'grid', 'plain'] as const;
type Paper = typeof PAPERS[number];

/** Mở app (đã qua onboarding, tiếng Anh), sửa kho bằng prep (chạy trong trang với biến s là kho) rồi mở hash. */
async function open(page: Page, hash: string, prep = '', theme: 'light' | 'dark' = 'light') {
  // Giờ cố định, xa các cuộc họp mẫu: 15 phút trước 10:30, 14:00, 16:00 thẻ Sắp họp che đáy màn hình 360×640
  await page.clock.setFixedTime(new Date('2026-10-02T12:00:00'));
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, prep]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true; s.settings.uiLang = 'en';
    new Function('s', prep)(s);
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, prep]);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
const paperPrep = (p: Paper) => `s.settings.notePaper = ${JSON.stringify(p)};`;
const rootPaper = (page: Page) => page.evaluate(() => document.documentElement.dataset.paper);
const storedPaper = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).settings.notePaper, STORE_KEY);

test.describe('mặc định và lưu', () => {
  test('bản cài mới không có notePaper: giấy là Dòng chấm, thẻ Dòng chấm được chọn', async ({ page }) => {
    await open(page, '#/settings', 'delete s.settings.notePaper;');
    expect(await rootPaper(page)).toBe('dotted');
    await expect(page.locator('input[name="note-paper"]:checked')).toHaveValue('dotted');
  });
  test('kho của 0.3.0 (không có trường) và giá trị lạ đều về Dòng chấm', async ({ page }) => {
    await open(page, '#/note/' + NOTE, 's.settings.notePaper = "sepia";');
    expect(await rootPaper(page)).toBe('dotted');
  });
  test('đổi giấy trong Cài đặt: áp ngay, không vẽ lại màn, focus ở thẻ vừa chọn, còn sau khi tải lại', async ({ page }) => {
    await open(page, '#/settings');
    // Đánh dấu node của màn: vẽ lại màn thì node mới không còn dấu
    await page.evaluate(() => { (document.querySelector('#s-general') as any).__keep = 1; });
    await page.locator('.paper-card', { hasText: 'Ruled notebook' }).click();
    expect(await rootPaper(page)).toBe('ruled');
    expect(await storedPaper(page)).toBe('ruled');
    expect(await page.evaluate(() => (document.querySelector('#s-general') as any).__keep)).toBe(1);
    await expect(page.locator('input[name="note-paper"][value="ruled"]')).toBeFocused();
    // Bàn phím: mũi tên trong nhóm radio đổi sang Dot grid
    await page.keyboard.press('ArrowRight');
    expect(await rootPaper(page)).toBe('grid');
    await page.reload();
    await page.locator('#view .screen').first().waitFor();
    expect(await rootPaper(page)).toBe('grid');
    await expect(page.locator('input[name="note-paper"]:checked')).toHaveValue('grid');
  });
  test('ghi chú đang mở đổi giấy ngay khi data-paper đổi, không tải lại', async ({ page }) => {
    await open(page, '#/note/' + NOTE, paperPrep('plain'));
    const bg = () => page.locator('#notes-area').evaluate(el => getComputedStyle(el).backgroundImage);
    expect(await bg()).toBe('none');
    // Cùng đường đi với thẻ trong Cài đặt (events/forms.ts setting-paper): đổi state rồi applyPaper(); ở đây đổi trực tiếp thuộc tính
    await page.evaluate(() => { document.documentElement.dataset.paper = 'ruled'; });
    expect(await bg()).toContain('repeating-linear-gradient');
  });
});

test.describe('chỉ Ghi chú của tôi và Bản tóm tắt', () => {
  test('tab Phân tích không nhận giấy', async ({ page }) => {
    await open(page, '#/note/' + NOTE, paperPrep('ruled'));
    await page.locator('[data-action="note-tab"][data-value="analysis"]').click();
    const el = page.locator('.enhanced.analysis');
    await expect(el).toBeVisible();
    expect(await el.evaluate(e => getComputedStyle(e).backgroundImage)).toBe('none');
    expect(await el.evaluate(e => getComputedStyle(e).borderTopWidth)).toBe('0px');
  });
  for (const p of PAPERS) test(`không vạch dọc, viền 1px --line như main (${p})`, async ({ page }) => {
    await open(page, '#/note/' + NOTE, paperPrep(p));
    const st = await page.locator('#notes-area').evaluate(el => { const c = getComputedStyle(el); return { w: [c.borderTopWidth, c.borderRightWidth, c.borderBottomWidth, c.borderLeftWidth], color: c.borderTopColor, shadow: c.boxShadow, bg: c.backgroundImage }; });
    expect(st.w).toEqual(['1px', '1px', '1px', '1px']);
    expect(st.shadow).toBe('none');
    // Không có gradient chạy theo chiều ngang (vạch lề dọc dùng linear-gradient(90deg…) hay "to right")
    expect(st.bg).not.toMatch(/90deg|to right/);
  });
});

test.describe('#215 hộp vừa khung', () => {
  for (const [w, h] of [[1024, 700], [1280, 820], [1920, 1080], [360, 640]] as const) {
    test(`${w}×${h}: ghi chú ngắn, khung không cuộn dọc, không cuộn ngang, đủ 4 viền`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await open(page, '#/note/' + NOTE, `s.notes.find(n => n.id === ${JSON.stringify(NOTE)}).raw = 'Short note';`);
      const m = await page.evaluate(() => {
        const body = document.querySelector('.pane-notes .pane-body') as HTMLElement; const area = document.querySelector('#notes-area') as HTMLElement;
        const b = body.getBoundingClientRect(), a = area.getBoundingClientRect();
        return { sh: body.scrollHeight, ch: body.clientHeight, sw: body.scrollWidth, cw: body.clientWidth, aBottom: a.bottom, bBottom: b.bottom, aRight: a.right, bRight: b.right };
      });
      expect(m.sh, JSON.stringify(m)).toBeLessThanOrEqual(m.ch);
      expect(m.sw, JSON.stringify(m)).toBeLessThanOrEqual(m.cw);
      expect(m.aBottom).toBeLessThanOrEqual(m.bBottom + 0.5);
      expect(m.aRight).toBeLessThanOrEqual(m.bRight + 0.5);
    });
  }
  // #217 review: ở layout xếp dọc (≤ 1180px) hộp không được thấp hơn main (1024×700: 474 px, 360×640: 56vh)
  for (const [w, h] of [[1024, 700], [360, 640]] as const) {
    test(`${w}×${h}: hộp Ghi chú của tôi cao ≥ 55% khung nhìn, ghi chú 11 dòng không phải cuộn trong ô`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await open(page, '#/note/' + NOTE, `s.notes.find(n => n.id === ${JSON.stringify(NOTE)}).raw = Array.from({ length: 11 }, (_, i) => 'Line ' + (i + 1)).join('\\n');`);
      const m = await page.locator('#notes-area').evaluate(el => ({ ch: el.clientHeight, sh: el.scrollHeight }));
      expect(m.ch, JSON.stringify(m)).toBeGreaterThanOrEqual(Math.floor(h * 0.55));
      expect(m.sh, JSON.stringify(m)).toBeLessThanOrEqual(m.ch);
    });
  }
  test('có khung xem trước ảnh: hộp không tràn ngang, xem trước nằm dưới hộp', async ({ page }) => {
    await open(page, '#/note/' + NOTE, `s.notes.find(n => n.id === ${JSON.stringify(NOTE)}).raw = 'Board\\n![board](media:m-missing1)\\n';`);
    await expect(page.locator('.media-preview')).toBeVisible();
    const m = await page.evaluate(() => {
      const body = document.querySelector('.pane-notes .pane-body') as HTMLElement;
      const a = document.querySelector('#notes-area')!.getBoundingClientRect(), p = document.querySelector('.media-preview')!.getBoundingClientRect();
      return { sw: body.scrollWidth, cw: body.clientWidth, aBottom: a.bottom, pTop: p.top };
    });
    expect(m.sw).toBeLessThanOrEqual(m.cw);
    expect(m.aBottom).toBeLessThanOrEqual(m.pTop + 0.5);
  });
});

/* ---------- Lưới 28 px: đo dòng kẻ trên ảnh chụp, so với đường chân chữ đo bằng font thật ---------- */
/** Hàng điểm ảnh (tính theo toạ độ trang) có dấu giấy (dòng kẻ, chấm) trong dải cột [x0, x1] của phần tử */
async function markRows(page: Page, sel: string, x0: number, x1: number) {
  const box = (await page.locator(sel).first().boundingBox())!;
  const png = PNG.sync.read(await page.screenshot({ clip: box }));
  const scale = png.width / box.width;
  const px = (x: number, y: number) => { const i = (png.width * y + x) << 2; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
  // Màu giấy: màu gặp nhiều nhất trong dải cột
  const count = new Map<string, number>();
  for (let y = 0; y < png.height; y += 3) for (let x = Math.round(x0 * scale); x < Math.round(x1 * scale); x += 3) { const k = px(x, y).join(); count.set(k, (count.get(k) || 0) + 1); }
  const paper = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
  const rows: number[] = [];
  for (let y = 0; y < png.height; y++) {
    let hit = false;
    for (let x = Math.round(x0 * scale); x < Math.round(x1 * scale) && !hit; x++) { const c = px(x, y); hit = Math.abs(c[0] - paper[0]) + Math.abs(c[1] - paper[1]) + Math.abs(c[2] - paper[2]) > 18; }
    if (hit) rows.push(y);
  }
  // Gộp các hàng liền nhau thành một dấu, lấy tâm
  const marks: number[] = []; let start = -1, prev = -2;
  for (const y of [...rows, -10]) { if (y !== prev + 1) { if (start >= 0) marks.push(box.y + (start + prev + 1) / 2 / scale); start = y; } prev = y; }
  return marks;
}
/** Đường chân chữ của dòng i (đếm từ 0) trong ô ghi chú, theo font, cỡ chữ, line-height thật của ô */
async function areaBaselines(page: Page, lines: number[]) {
  return page.locator('#notes-area').evaluate((el, lines) => {
    const c = getComputedStyle(el); const r = el.getBoundingClientRect();
    const probe = document.createElement('div');
    probe.style.cssText = `position:absolute;top:0;left:0;font:${c.font};line-height:${c.lineHeight};white-space:pre`;
    probe.innerHTML = 'Ag<span style="display:inline-block;width:1px;height:0"></span>';
    document.body.append(probe);
    const base = probe.lastElementChild!.getBoundingClientRect().bottom - probe.getBoundingClientRect().top; probe.remove();
    const top = r.top + parseFloat(c.borderTopWidth) + parseFloat(c.paddingTop) - el.scrollTop; const lh = parseFloat(c.lineHeight);
    return { lh, ys: lines.map(i => top + i * lh + base) };
  }, lines);
}
/** Dấu giấy gần nhất phía dưới (hoặc trùng) đường chân chữ: trả độ lệch dấu − chân chữ */
function offsets(baselines: number[], marks: number[]) {
  return baselines.map(b => { const near = marks.map(m => m - b).filter(d => d > -4 && d < 10).sort((a, b) => Math.abs(a) - Math.abs(b)); return near.length ? near[0] : NaN; });
}

test.describe('lưới 28 px trong Ghi chú của tôi', () => {
  for (const [w, h] of [[1280, 820], [360, 640]] as const) for (const p of ['ruled', 'grid', 'dotted'] as const) {
    test(`${p} ${w}×${h}: dòng 1–3 và dòng 20 sau khi cuộn nằm trên dấu giấy, lệch nhau ≤ 2 px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      const raw = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join('\\n');
      await open(page, '#/note/' + NOTE, `${paperPrep(p)} s.notes.find(n => n.id === ${JSON.stringify(NOTE)}).raw = '${raw}';`);
      const area = page.locator('#notes-area');
      // Khổ hẹp: ô ghi chú bắt đầu gần đáy màn hình; cuộn trang cho đỉnh ô lên đầu để chụp được 20 dòng
      await area.evaluate(el => el.scrollIntoView({ block: 'start' }));
      const ab = (await area.boundingBox())!;
      // Dải cột bên phải vùng chữ (chữ "Line NN" hẹp), trừ chỗ thanh cuộn
      const x0 = ab.width - 120, x1 = ab.width - 40;
      const lh = (await areaBaselines(page, [0])).lh;
      expect(lh).toBe(28);
      const first = await areaBaselines(page, [0, 1, 2]);
      const o1 = offsets(first.ys, await markRows(page, '#notes-area', x0, x1));
      await area.evaluate(el => { el.scrollTop = 28 * 12; });
      expect(await area.evaluate(el => el.scrollTop)).toBe(28 * 12);
      const after = await areaBaselines(page, [19]);
      const o2 = offsets(after.ys, await markRows(page, '#notes-area', x0, x1));
      const all = [...o1, ...o2];
      test.info().annotations.push({ type: 'offsets', description: `${p} ${w}×${h}: ${all.map(x => x.toFixed(1)).join(', ')}` });
      for (const d of all) { expect(d, `lệch ${all.join(', ')}`).toBeGreaterThanOrEqual(-1); expect(d).toBeLessThanOrEqual(4); }
      expect(Math.max(...all) - Math.min(...all), `lệch ${all.join(', ')}`).toBeLessThanOrEqual(2);
    });
  }
});

test.describe('lưới 28 px trong Bản tóm tắt', () => {
  for (const p of ['ruled', 'grid'] as const) test(`${p}: dòng đầu của mỗi đoạn, ý và việc nằm trên dấu giấy`, async ({ page }) => {
    // Cửa sổ cao: cả bản tóm tắt mẫu nằm trong màn hình, đo được mọi khối (tiêu đề mục, đoạn, ý, việc cần làm).
    // Cửa sổ rộng: cột chữ dừng ở 64ch, nên lề phải chỉ có giấy (không có mốc giờ 00:06 của từng ý)
    await page.setViewportSize({ width: 1920, height: 1600 });
    await open(page, '#/note/' + NOTE, paperPrep(p));
    await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
    const enh = page.locator('.enhanced');
    await expect(enh).toBeVisible();
    // Đường chân chữ dòng đầu: chèn một ô 0 px cao vào đầu mỗi chữ (đáy của nó là đường chân chữ)
    const ys = await page.evaluate(() => [...document.querySelectorAll('.enhanced [data-enh]')].map(el => {
      const m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0'; el.prepend(m);
      const y = m.getBoundingClientRect().bottom; m.remove(); return y;
    }).filter(y => y < innerHeight - 10));
    expect(ys.length).toBeGreaterThan(8);
    const eb = (await enh.boundingBox())!;
    // Dải 30 px trong lề phải (≥ 28 px, nên gặp ít nhất một cột chấm của Giấy chấm)
    const marks = await markRows(page, '.enhanced', eb.width - 33, eb.width - 3);
    const textRight = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.enhanced .enh-section')].map(e => e.getBoundingClientRect().right)));
    expect(textRight).toBeLessThanOrEqual(eb.x + eb.width - 33);
    const o = offsets(ys, marks);
    test.info().annotations.push({ type: 'offsets', description: `${p} summary: ${o.map(x => x.toFixed(1)).join(', ')}` });
    for (const d of o) { expect(d, `lệch ${o.join(', ')}`).toBeGreaterThanOrEqual(-1); expect(d).toBeLessThanOrEqual(4); }
  });
});

test.describe('dòng báo trong Bản tóm tắt (.enh-local)', () => {
  // #217 review: padding trên dưới 0 làm chữ và nút sát viền 1 px. Giữ khoảng ≥ 6 px và chiều cao bội số 28 px (lưới không lệch)
  for (const [w, h] of [[1280, 820], [360, 640]] as const) for (const p of ['dotted', 'ruled'] as const) {
    test(`${w}×${h} ${p}: con đầu cách viền ≥ 6 px, khung cao bội số 28 px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await open(page, '#/note/' + NOTE, paperPrep(p) + `const n = s.notes.find(n => n.id === ${JSON.stringify(NOTE)}); n.enhanced.by = { provider: 'local' };`);
      await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
      const box = page.locator('.enhanced > .enh-local').first();
      await expect(box).toBeVisible();
      const m = await box.evaluate(el => {
        const c = getComputedStyle(el); const r = el.getBoundingClientRect();
        const bt = parseFloat(c.borderTopWidth), bb = parseFloat(c.borderBottomWidth);
        const kids = [...el.children].map(k => k.getBoundingClientRect());
        return { h: r.height, top: Math.min(...kids.map(k => k.top)) - (r.top + bt), bottom: (r.bottom - bb) - Math.max(...kids.map(k => k.bottom)) };
      });
      expect(m.top, JSON.stringify(m)).toBeGreaterThanOrEqual(6);
      expect(m.bottom, JSON.stringify(m)).toBeGreaterThanOrEqual(6);
      expect(Math.abs(m.h / 28 - Math.round(m.h / 28)) * 28, JSON.stringify(m)).toBeLessThanOrEqual(0.5);
    });
  }
});

/* ---------- Contrast chữ trên giấy ≥ 4.5:1 ---------- */
function lum(c: number[]) { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
for (const theme of ['light', 'dark'] as const) for (const p of PAPERS) {
  test(`contrast chữ ≥ 4.5:1 (${p}, ${theme})`, async ({ page }) => {
    await open(page, '#/note/' + NOTE, paperPrep(p), theme);
    // Màu tính bằng canvas (color-mix trả color(srgb …) ở getComputedStyle): tô ô 1×1 bằng màu chữ và màu --paper của ô ghi chú
    const [ink, paper] = await page.locator('#notes-area').evaluate(el => {
      const c = getComputedStyle(el); const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const rgb = (css: string) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = css; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)]; };
      return [rgb(c.color), rgb(c.getPropertyValue('--paper').trim() ? getComputedStyle(el).backgroundColor : c.backgroundColor)];
    });
    const [a, b] = [lum(ink), lum(paper)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    test.info().annotations.push({ type: 'contrast', description: `${p} ${theme}: ink ${ink} on ${paper} = ${ratio.toFixed(2)}:1` });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
}
