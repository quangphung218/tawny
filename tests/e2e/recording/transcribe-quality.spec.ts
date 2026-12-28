import { expect, test, type Page, type Route } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, noteOf, openApp, recordFor, recordFromHome, moreItem } from './helpers';

/* Chất lượng lời thoại (#63): Tự nhận diện nghiêng tiếng Việt + khoá theo cuộc họp, lọc câu bịa. whisper.cpp giả bằng page.route. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const WHISPER = { ai: { stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } };

/** Trường form (không phải file) của một request multipart */
function fields(route: Route) {
  const body = (route.request().postDataBuffer() || Buffer.alloc(0)).toString('latin1');
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)) out[m[1]] = m[2];
  return out;
}
/** whisper.cpp giả: request dò (detect_language) trả xác suất; request chép trả lời thoại kèm một câu bịa kết video */
async function mockWhisperLang(page: Page, probs: Record<string, number>) {
  const calls: Record<string, string>[] = [];
  await page.route('http://127.0.0.1:17821/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const f = fields(route); calls.push(f);
    const body = f.detect_language === 'true'
      ? { language: 'english', detected_language: 'english', language_probabilities: probs, segments: [] }
      : { language: f.language === 'en' ? 'english' : 'vietnamese', segments: [
        { start: 0, end: 2, text: f.language === 'en' ? 'Hello everyone.' : 'Xin chào mọi người.' },
        { start: 2, end: 4, text: 'Hãy đăng ký kênh để ủng hộ mình nhé!' },
        { start: 4, end: 5, text: '[Music]' },
      ] };
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return calls;
}

test('#63 Tự nhận diện: dò một lần rồi chép bằng tiếng Việt, bỏ câu bịa; đầu lời thoại hiện ngôn ngữ, chép lại bằng English', async ({ page }) => {
  // en hơn vi nhưng chưa gấp đôi: phải chọn tiếng Việt
  const calls = await mockWhisperLang(page, { en: 0.5, vi: 0.4 });
  await openApp(page, { settings: { ...BASE_SETTINGS, language: 'auto', autoEnhance: false, ...WHISPER } });
  const id = await recordFromHome(page);
  await recordFor(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  const modal = page.locator('#modal-root .modal');
  await expect(modal.locator('#modal-title')).toHaveText('Review recording');
  // Lưu ở hộp Xem lại: whisper chạy ngay (whisper-pending)
  await modal.locator('[data-action="review-save"][data-then="none"]').click();

  const lines = page.locator('#transcript-list .t-line');
  await expect(lines).toHaveCount(1, { timeout: 15_000 });
  await expect(lines.first()).toContainText('Xin chào mọi người.');
  expect(calls.map(c => [c.language, c.detect_language || ''])).toEqual([['auto', 'true'], ['vi', '']]);
  const lang = page.locator('#side-pane .t-lang');
  // #177: tên ngôn ngữ trong câu theo ngôn ngữ giao diện (không phải tên gọi của ô chọn "Tiếng Việt")
  await expect(lang).toContainText('Language: Vietnamese (detected)');
  expect(await noteOf(page, id).then(n => n.whisper)).toMatchObject({ lang: 'vi', auto: true });

  // Chạy lại bằng nút thường: dùng ngôn ngữ đã khoá, không dò lại
  await (await moreItem(page, '[data-action="whisper-run"]:not([data-lang])')).click();
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect.poll(() => calls.length, { timeout: 15_000 }).toBe(3);
  expect(calls[2]).toMatchObject({ language: 'vi' }); expect(calls[2].detect_language).toBeUndefined();

  // Nhận sai thì chép lại bằng ngôn ngữ kia
  await (await moreItem(page, '[data-action="whisper-run"][data-lang="en"]')).click();
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect(lines.first()).toContainText('Hello everyone.', { timeout: 15_000 });
  expect(calls[3]).toMatchObject({ language: 'en' });
  // Người dùng tự chọn: không còn ghi (detected)
  await expect(lang).toHaveText(/Language: English(?! \(detected\))/);
  await expect(await moreItem(page, '[data-action="whisper-run"][data-lang="vi"]')).toHaveText(/Transcribe again in Vietnamese/);
});
