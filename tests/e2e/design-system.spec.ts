import { expect, test, type Page } from '@playwright/test';

/* #185: hệ thiết kế dịu (src/styles/system.css). Ở 1280×820, trên mỗi màn chính:
   · tối đa một phần tử có bóng lệch cứng (nút chính, "sticker"); thanh Đang họp không tính,
   · chữ hiển thị chỉ dùng năm cỡ 13, 15, 16, 20, 30 px,
   · không có chữ viết hoa toàn bộ bằng text-transform,
   · nhãn trạng thái (.badge) không có viền.
   Độ tương phản do axe kiểm (a11y.spec.ts). */
const STORE_KEY = 'tawny-v1';
const SIZES = ['13px', '15px', '16px', '20px', '30px'];
/* #351: ghi chú cuộc họp theo hình của issue. Tờ biên bản cũng có bóng lệch, và có thêm các cỡ chữ của dải, tên cuộc họp và lời thoại. */
const MEETING = '#/note/n-standup-0210';
const MEETING_SIZES = ['14px', '17px', '19px', '23px', '24px'];
const SCREENS = ['#/home', '#/notes', MEETING, '#/tasks', '#/recordings', '#/settings'];

/* #352: Trang chủ dùng cỡ chữ lớn theo ảnh của issue (vùng màu, dòng kết quả) và có thêm thẻ "Còn mở từ lần trước" có bóng lệch. */
const HOME_SIZES = ['17px', '21px', '26px', '52px', '62px', '74px'];

test.use({ viewport: { width: 1280, height: 820 } });

async function open(page: Page, hash: string, theme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const st = JSON.parse(localStorage.getItem(k) as string);
    st.settings.onboarded = true; st.settings.uiLang = 'vi'; localStorage.setItem(k, JSON.stringify(st));
  }, STORE_KEY);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}

function audit(page: Page) {
  return page.evaluate(() => {
    const label = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '').trim().replace(/\s+/g, '.')} "${(el.textContent || '').trim().slice(0, 24)}"`;
    const sizes: Record<string, string[]> = {}; const hard: string[] = []; const upper: string[] = []; const badges: string[] = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('svg, #recbar-root')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      // bóng lệch cứng: có độ lệch x, y mà không nhoè (blur 0), không phải bóng inset
      if (/rgba?\([^)]*\) -?[1-9]\d*px -?[1-9]\d*px 0px/.test(cs.boxShadow.replace(/inset[^,]*/g, ''))) hard.push(label(el));
      const ownText = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      if (ownText) {
        (sizes[cs.fontSize] ||= []).push(label(el));
        if (cs.textTransform === 'uppercase') upper.push(label(el));
      }
      if (el.classList.contains('badge') && parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') badges.push(label(el));
    }
    return { sizes, hard, upper, badges };
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const hash of SCREENS) {
    test(`design system: ${hash} (${theme})`, async ({ page }) => {
      await open(page, hash, theme);
      const r = await audit(page); if (hash === MEETING) r.hard = r.hard.filter(x => !x.startsWith('div.pane.pane-notes ')); const allowed = hash === MEETING ? [...SIZES, ...MEETING_SIZES] : hash === '#/home' ? [...SIZES, ...HOME_SIZES] : SIZES;
      expect(r.hard.length, `tối đa một sticker (bóng lệch cứng) mỗi màn: ${r.hard.join(' | ')}`).toBeLessThanOrEqual(1);
      const off = Object.fromEntries(Object.entries(r.sizes).filter(([s]) => !allowed.includes(s)).map(([s, els]) => [s, els.slice(0, 5)]));
      expect(off, 'cỡ chữ ngoài thang 13/15/16/20/30').toEqual({});
      expect(r.upper, 'chữ viết hoa bằng text-transform').toEqual([]);
      expect(r.badges, 'nhãn trạng thái có viền').toEqual([]);
    });
  }
}
