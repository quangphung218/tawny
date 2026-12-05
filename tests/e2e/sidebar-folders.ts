import { expect, type Page } from '@playwright/test';
import { expectInstantSwitch, settleView, stopFrames, watchFrames } from './frames';

/* T115: bấm thư mục ở THANH BÊN TRÁI (không phải cột Thư mục của màn Ghi chú) ở cửa sổ thấp nơi thanh bên phải cuộn.
   Video của T115 (Electron, cửa sổ 1917x864): bấm "Khách hàng" nằm sát mép dưới thanh bên làm cả thanh bên nhảy lên ~75px
   (logo khuất, lòi ra "Thư mục mới"). Chromium cuộn phần tử vừa được focus vào giữa khung cuộn khi nó chỉ hiện một phần;
   bấm chuột vào nút cũng focus nút, nên cú bấm kéo cả thanh bên theo.
   Kịch bản dùng cho cả Chromium web lẫn vỏ Electron: từ Trang chủ bấm từng thư mục (nút được đặt cho hiện một phần ở mép
   dưới như trong video), rồi bấm qua lại giữa các thư mục, rồi bấm nhanh liên tiếp. Mỗi lần: thư mục được chọn đúng cái vừa
   bấm (kể cả Sản phẩm), scrollTop của thanh bên không đổi, không hiện vòng focus bàn phím, danh sách đổi ngay trong một
   khung hình (frames.ts). */

export const FOLDERS = ['san-pham', 'tuyen-dung', 'khach-hang', 'ca-nhan'];
const btnSel = (id: string) => `#sidebar [data-action="go-folder"][data-folder="${id}"]`;

export const sidebarScrollTop = (page: Page) => page.evaluate(() => document.querySelector('#sidebar')!.scrollTop);

/** Cuộn thanh bên sao cho nút thư mục chỉ hiện phần trên, `clip` px dưới bị cắt (như "Khách hàng" trong video).
    Không cuộn tới được thì nút hiện trọn. Trả về scrollTop đã đặt và nút có bị cắt không. */
export async function placeClipped(page: Page, id: string, clip = 20) {
  return page.evaluate(([sel, clip]) => {
    const sb = document.querySelector('#sidebar') as HTMLElement; const b = sb.querySelector(sel) as HTMLElement;
    // #68: phần dưới thanh bên (.side-foot) ghim ở đáy, danh sách cuộn bên dưới nó: mép dưới phần thấy được là mép trên của nó
    const foot = sb.querySelector('.side-foot'); const bottom = () => Math.min(sb.getBoundingClientRect().bottom, foot ? foot.getBoundingClientRect().top : Infinity);
    const r = b.getBoundingClientRect();
    const want = sb.scrollTop + (r.bottom - bottom()) - clip; // đáy nút nằm dưới mép dưới phần thấy được `clip` px
    sb.scrollTop = Math.max(0, Math.min(want, sb.scrollHeight - sb.clientHeight));
    const r2 = b.getBoundingClientRect(); const s = bottom();
    return { top: sb.scrollTop, clipped: r2.bottom > s + 1 && r2.top < s - 8 };
  }, [btnSel(id), clip] as const);
}

/** Bấm chuột vào phần đang thấy của nút. (locator.click() tự cuộn nút vào khung trước khi bấm nên không tái hiện được.) */
export async function clickVisible(page: Page, id: string) {
  const b = (await page.locator(btnSel(id)).boundingBox())!; const s = (await page.locator('#sidebar').boundingBox())!;
  const foot = await page.locator('#sidebar .side-foot').boundingBox();
  const top = Math.max(b.y, s.y); const bottom = Math.min(b.y + b.height, s.y + s.height, foot ? foot.y : Infinity);
  expect(bottom - top, `${id} phải có phần đang thấy để bấm`).toBeGreaterThan(4);
  await page.mouse.click(b.x + 40, (top + bottom) / 2);
}

async function expectPicked(page: Page, id: string, want: number, label: string) {
  await expect(page, label).toHaveURL(/#\/notes$/);
  await expect(page.locator('.folder-nav [aria-pressed="true"]'), label).toHaveAttribute('data-value', id);
  await expect(page.locator('#sidebar .folder-item.is-active'), label).toHaveAttribute('data-folder', id);
  await expect(page.locator('#view .note-row'), label).toHaveCount(want);
}

const noFocusRing = (page: Page) => page.evaluate(() => !!document.activeElement && document.activeElement !== document.body && !document.activeElement.matches(':focus-visible'));

export async function runSidebarFolderScenario(page: Page, label: string) {
  expect(await page.evaluate(() => { const sb = document.querySelector('#sidebar')!; return sb.scrollHeight - sb.clientHeight; }), `${label}: thanh bên phải cuộn được ở cửa sổ này`).toBeGreaterThan(40);
  const counts: Record<string, number> = {};
  for (const id of FOLDERS) counts[id] = Number(await page.locator(`${btnSel(id)} .small`).textContent());

  // 1. Từ Trang chủ, bấm từng thư mục khi nút bị cắt ở mép dưới thanh bên. Danh sách của thư mục phải hiện đủ ngay từ khung
  //    đầu: không khung nào có dòng mờ hay đang chạy chuyển động (nhịp so le .stagger của lúc đổi màn là cái "chớp trắng rồi
  //    giật nhịp" trong video: thẻ danh sách hiện trống rồi từng dòng lần lượt hiện trong 240 + 220 ms).
  let clippedOnce = false;
  for (const id of FOLDERS) {
    await page.evaluate(() => { location.hash = '#/home'; });
    await expect(page.locator('#sidebar .nav-item[aria-current="page"]')).toHaveText(/Home/);
    await settleView(page); // chuyển động vào Trang chủ (stagger tới 460 ms) xong hẳn
    const { top, clipped } = await placeClipped(page, id); clippedOnce ||= clipped;
    await watchFrames(page);
    await clickVisible(page, id);
    await expectPicked(page, id, counts[id], `${label}: Trang chủ → ${id}`);
    await page.waitForTimeout(500);
    const r = await stopFrames(page);
    const bad = r.frames.filter(f => f.lists.some(l => l.faded || l.leaving || l.anim));
    expect(bad.length, `${label}: Trang chủ → ${id}: ${bad.length}/${r.frames.length} khung có dòng mờ/đang chuyển động, ví dụ ${JSON.stringify(bad.slice(0, 2))}`).toBe(0);
    expect(await sidebarScrollTop(page), `${label}: Trang chủ → ${id}: thanh bên không được tự cuộn`).toBe(top);
    expect(await noFocusRing(page), `${label}: Trang chủ → ${id}: nút giữ focus nhưng không hiện vòng focus bàn phím`).toBe(true);
  }
  expect(clippedOnce, `${label}: phải có ít nhất một thư mục bị cắt ở mép dưới như trong video`).toBe(true);

  // 2. Đang ở Ghi chú, bấm qua lại giữa các thư mục (nút bị cắt): danh sách đổi ngay, thanh bên đứng yên
  for (const [i, id] of ['san-pham', 'khach-hang', 'tuyen-dung', 'san-pham', 'ca-nhan', 'khach-hang'].entries()) {
    const { top } = await placeClipped(page, id);
    await settleView(page);
    await watchFrames(page);
    await clickVisible(page, id);
    await expectPicked(page, id, counts[id], `${label}: lần ${i + 1} → ${id}`);
    await page.waitForTimeout(450);
    expectInstantSwitch(await stopFrames(page), `${label}: thanh bên lần ${i + 1} → ${id}`);
    expect(await sidebarScrollTop(page), `${label}: lần ${i + 1} → ${id}: thanh bên không được tự cuộn`).toBe(top);
  }

  // 3. Bấm nhanh liên tiếp hai thư mục (cả hai hiện trọn), từ Trang chủ và từ Ghi chú: thư mục bấm sau được chọn
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#sidebar .nav-item[aria-current="page"]')).toHaveText(/Home/);
  await page.evaluate(() => { const sb = document.querySelector('#sidebar')!; sb.scrollTop = sb.scrollHeight; });
  const top = await sidebarScrollTop(page);
  for (const [a, b] of [['tuyen-dung', 'san-pham'], ['khach-hang', 'san-pham'], ['san-pham', 'ca-nhan']]) {
    await clickVisible(page, a); await clickVisible(page, b);
    await expectPicked(page, b, counts[b], `${label}: bấm nhanh ${a} rồi ${b}`);
    expect(await sidebarScrollTop(page), `${label}: bấm nhanh ${a} rồi ${b}: thanh bên không được tự cuộn`).toBe(top);
  }
}
