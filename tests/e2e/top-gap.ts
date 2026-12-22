import type { Page } from '@playwright/test';

/* #214: khoảng tối thiểu từ đỉnh vùng nội dung (.main) tới chữ đầu tiên của màn, bằng đệm trên của .screen-head (var(--s6)). */
export const MIN_GAP = 24;

/** Đỉnh của hộp chữ hiện ra đầu tiên trong màn, tính từ đỉnh .main. "Hộp chữ" là hộp của từng text node (Range),
    không phải hộp của phần tử chứa nó: nút cao 36px có chữ nằm thấp hơn đỉnh nút. Bỏ chữ sr-only (hộp 1px) và chữ bị ẩn. */
export const firstTextGap = (page: Page) => page.evaluate(() => {
  const main = document.querySelector('.main')!.getBoundingClientRect();
  const root = document.querySelector('#view .screen')!;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let best: { top: number; text: string } | null = null;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent!.trim()) continue;
    const el = n.parentElement!; const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || el.closest('.sr-only, [hidden]')) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const b of Array.from(r.getClientRects())) {
      if (b.width < 2 || b.height < 2) continue;
      if (!best || b.top < best.top) best = { top: b.top, text: n.textContent!.trim().slice(0, 30) };
    }
  }
  // Ô tiêu đề ghi chú (textarea từ #236): chữ hiện từ value, TreeWalker không đo được
  for (const inp of Array.from(root.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('.title-input'))) {
    const b = inp.getBoundingClientRect();
    if (b.height && (!best || b.top < best.top)) best = { top: b.top, text: inp.value.slice(0, 30) };
  }
  return best && { gap: best.top - main.top, text: best.text };
});

/** Khoảng từ đỉnh .main tới mép trên của khối đầu tiên trong màn (#311): khung .empty có viền và đệm riêng, nên đo chữ không thấy khung sát mép */
export const firstBoxGap = (page: Page) => page.evaluate(() => {
  const main = document.querySelector('.main')!.getBoundingClientRect();
  return document.querySelector('#view .screen')!.firstElementChild!.getBoundingClientRect().top - main.top;
});
