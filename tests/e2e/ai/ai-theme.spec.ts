import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

// Màn Model AI ở cả hai chế độ màu: chữ trong thẻ nhà cung cấp đang chọn (nền vàng) phải đọc được,
// kể cả nhãn luồng dữ liệu (.badge) vốn có nền riêng. Lỗi cũ: nhãn bị ép màu --on-sun nên ở giao diện tối
// thành chữ tối trên nền tối.

const MIN_CONTRAST = 4.5;

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme });

    test(`AI-THEME chữ trong thẻ nhà cung cấp đang chọn đủ tương phản (${theme})`, async ({ page }) => {
      await openApp(page);
      await page.goto('/#/settings/ai');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const cards = page.locator('.provider-grid .option-card.is-selected');
      await expect(cards).toHaveCount(2);

      const results = await cards.evaluateAll(els => {
        const rgb = (c: string) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = (c: string) => {
          const [r, g, b] = rgb(c).map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
        // Nền thật của phần tử: nền gần nhất không trong suốt khi đi ngược lên cây DOM
        const bgOf = (el: Element | null): string => {
          for (; el; el = el.parentElement) { const bg = getComputedStyle(el).backgroundColor; if (!/rgba\(.*,\s*0\)$|transparent/.test(bg)) return bg; }
          return 'rgb(255, 255, 255)';
        };
        return els.flatMap(card => [...card.querySelectorAll(':scope > strong, :scope > span')].map(el => ({
          text: (el.textContent || '').trim(),
          contrast: Math.round(ratio(getComputedStyle(el).color, bgOf(el)) * 100) / 100,
        })));
      });

      // #281 bỏ nhãn luồng dữ liệu (On device / Sends data out) trên thẻ nhà cung cấp
      expect(results.some(r => /On device|Sends data out/.test(r.text)), 'không còn nhãn luồng dữ liệu').toBe(false);
      expect(results.length, 'thẻ đang chọn có chữ để đo').toBeGreaterThan(0);
      for (const r of results) expect(r.contrast, `"${r.text}"`).toBeGreaterThanOrEqual(MIN_CONTRAST);
    });
  });
}
