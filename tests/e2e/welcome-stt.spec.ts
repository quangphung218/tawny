import { expect, test } from '@playwright/test';

/* #215 mục 3, #222: thẻ Lời thoại ở màn chào không nói "trên máy" (onboarding đã có một câu riêng về quyền riêng tư). Khổ 360px: câu vừa thẻ, không tràn ngang. */
const STORE_KEY = 'tawny-v1';
const CASES = [
  { lang: 'vi', text: 'whisper.cpp, sẵn sàng.', never: /trên máy|máy này/ },
  { lang: 'en', text: 'whisper.cpp, ready.', never: /on this (computer|device|Mac)|on device/ },
];

for (const c of CASES) for (const width of [360, 1280]) {
  test(`#215 ${c.lang} ${width}px: thẻ Lời thoại "${c.text}"`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const w = window as any;
      for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    });
    await page.goto('/#/home');
    await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
    await page.evaluate(([k, l]) => {
      const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = false; s.settings.uiLang = l;
      s.settings.ai = s.settings.ai || {}; s.settings.ai.stt = { ...(s.settings.ai.stt || {}), provider: 'local-stt' };
      localStorage.setItem(k, JSON.stringify(s));
    }, [STORE_KEY, c.lang]);
    await page.reload();
    const card = page.locator('#ob-stt');
    await expect(card).toContainText(c.text);
    expect((await card.textContent()) || '').not.toMatch(c.never);
    const over = await card.evaluate(el => {
      const box = el.getBoundingClientRect();
      const out = Array.from(el.querySelectorAll('*')).filter(x => { const r = x.getBoundingClientRect(); return r.width && r.right > box.right + 0.5; });
      return { scroll: el.scrollWidth - el.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth, out: out.length };
    });
    expect(over).toEqual({ scroll: 0, page: 0, out: 0 });
  });
}
