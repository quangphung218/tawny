import { expect, type Page } from '@playwright/test';
import { expectFrameIntact } from '../ai/frame';

/* Kiểm tra chung sau mỗi thao tác chính (T104, docs/e2e-gap-audit.md): T101 cho thấy bố cục có thể vỡ mà không test nào bắt.
   - Màn rộng (≥ 1024px, có thanh bên): khung app phủ đủ cửa sổ, trang không cuộn (expectFrameIntact của T101).
   - Màn hẹp (thanh dưới): không cuộn ngang, vùng nội dung phủ hết bề ngang và chạm đáy cửa sổ (không có dải trắng).
   - Không có lỗi console hay lỗi JS chưa bắt. Ca giả lập server tắt bỏ qua dòng "Failed to load resource" do route.abort sinh ra. */

export const NET_ABORT = /Failed to load resource|net::ERR_/;

export type ConsoleLog = string[];
/** Ghi lại lỗi console và lỗi JS chưa bắt từ lúc gọi. `allow`: các mẫu lỗi chủ ý của ca kiểm thử. */
export function watchConsole(page: Page, allow: RegExp[] = []): ConsoleLog {
  const errs: string[] = [];
  page.on('console', m => { if (m.type() === 'error' && !allow.some(r => r.test(m.text()))) errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  return errs;
}

export async function expectLayoutSane(page: Page, errs?: ConsoleLog) {
  const vw = page.viewportSize()!.width;
  if (vw >= 1024) await expectFrameIntact(page);
  else {
    const m = await page.evaluate(() => {
      const se = document.scrollingElement as HTMLElement; const r = document.querySelector('.main')!.getBoundingClientRect();
      // Trang cuộn ngang thì ghi phần tử tràn phải xa nhất để biết chỗ gây lỗi (phần tử trong khung tự cuộn như thanh mục Cài đặt không làm trang cuộn)
      let wide = ''; let max = se.clientWidth;
      if (se.scrollWidth > se.clientWidth) document.querySelectorAll('body *').forEach(el => { const b = el.getBoundingClientRect(); if (b.width && b.right > max + 1) { max = b.right; wide = `${el.tagName.toLowerCase()}.${(el as HTMLElement).className}`.slice(0, 80); } });
      return { at: location.hash, hOverflow: se.scrollWidth - se.clientWidth, wide, left: Math.round(r.left), fullWidth: Math.round(r.width) === se.clientWidth, reachesBottom: Math.round(r.bottom) >= innerHeight };
    });
    expect(m).toEqual({ at: m.at, hOverflow: 0, wide: '', left: 0, fullWidth: true, reachesBottom: true });
  }
  if (errs) expect(errs).toEqual([]);
}
