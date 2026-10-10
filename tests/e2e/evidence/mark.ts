import type { Locator, Page } from '@playwright/test';

/* Khung nét đứt kèm chú thích cho ảnh bằng chứng, vẽ bằng position: fixed trên cùng cửa sổ (trên cả hộp thoại). */
export const RED = '#d00';
export const GREEN = '#0a7d32';

export type Mark = { x: number; y: number; w: number; h: number; color: string; text: string; below?: boolean };

export async function mark(page: Page, marks: Mark[]) {
  await page.evaluate(ms => {
    for (const m of ms) {
      const box = document.createElement('div'); box.className = 'evidence-mark';
      Object.assign(box.style, {
        position: 'fixed', left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px`, boxSizing: 'border-box',
        border: `3px dashed ${m.color}`, borderRadius: '8px', pointerEvents: 'none', zIndex: '2147483647',
      });
      const cap = document.createElement('div'); cap.textContent = m.text;
      Object.assign(cap.style, {
        position: 'absolute', left: '0', [m.below ? 'top' : 'bottom']: 'calc(100% + 4px)', padding: '3px 7px', borderRadius: '6px', background: m.color, color: '#fff',
        font: '600 13px/1.3 system-ui, sans-serif', whiteSpace: 'nowrap',
      });
      box.appendChild(cap); document.body.appendChild(box);
    }
  }, marks);
}
export async function unmark(page: Page) { await page.evaluate(() => document.querySelectorAll('.evidence-mark').forEach(el => el.remove())); }

/** Khung quanh một phần tử, nới ra `pad` px mỗi phía. */
export async function around(el: Locator, color: string, text: string, pad = 4, below = false): Promise<Mark> {
  const b = (await el.boundingBox())!;
  return { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2, color, text, below };
}
