import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, openNote } from '../ai/helpers';
import {
  BASE_SETTINGS, FAKE_MEDIA_ARGS, gate, LLM_READY, OLLAMA_URL, mockOllama, mockWhisper, noteOf, openApp, passPrecheck, recordFromHome, skipToRecording, watchFile,
} from '../recording/helpers';
import { NET_ABORT, expectLayoutSane, watchConsole } from './guard';

// T104 · Ghi âm (docs/spec/ca-kiem-thu.csv GA-02…GA-35) còn thiếu E2E. Micro giả của Chromium, whisper.cpp và Ollama giả bằng page.route.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

/** Đếm ngược chỉ chạy ở GA-16 và GA-19; các ca khác tắt */
const SETTINGS = { ...BASE_SETTINGS, recording: { countdown: false } };
/** Trang chủ › Ghi âm ngay, rồi tua đồng hồ ghi tới `sec` giây (openApp với clock: 'flow') */
async function record(page: Page, sec = 0) { const id = await recordFromHome(page, { started: skipToRecording }); if (sec) await page.clock.runFor(sec * 1000 + 100); return id; }
/** Lời thoại mẫu chạy trong lúc ghi: tua tới câu đầu */
const firstLine = (page: Page) => expect(async () => { await page.clock.runFor(500); await expect(page.locator('.rl.has-said .rl-say')).toBeVisible({ timeout: 50 }); }).toPass({ intervals: [20], timeout: 10_000 });
const modal = (page: Page) => page.locator('#modal-root .modal');
const toastWith = (page: Page, t: string | RegExp) => page.locator('#toast-root .toast', { hasText: t });
const procBar = (page: Page) => page.locator('#recbar-root .recbar.is-proc');
const WHISPER_STT = { stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } };

/** Trả lỗi `name` cho mọi lần getUserMedia (micro không có, bị giữ…) */
async function failMic(page: Page, name: string) {
  await page.evaluate(n => { navigator.mediaDevices.getUserMedia = async () => { (window as any).__gum.calls++; throw new DOMException('fake', n); }; }, name);
}

test('TT-01 đang ghi ghi chú này: không có nút Tóm tắt (#186), ⌘/Ctrl+Enter báo "Stop recording before summarizing.", không mở hộp tóm tắt', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, ...LLM_READY } });
  await record(page);
  // #187: nút Tóm tắt không hiện lúc đang ghi; phím tắt vẫn báo lý do
  await expect(page.locator('.toolbar [data-action="enhance"]')).toHaveCount(0);
  await page.locator('#view').focus();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(toastWith(page, 'Stop recording before summarizing.')).toBeVisible();
  await expect(page.locator('#modal-root')).toBeEmpty();
});

for (const [id, err, title] of [['GA-06', 'NotFoundError', 'No microphone found'], ['GA-07', 'NotReadableError', 'Another app is using the mic']] as const) {
  test(`${id} ${err}: hộp lỗi "${title}" có Thử lại và Use sample transcript`, async ({ page }) => {
    await openApp(page, { settings: BASE_SETTINGS });
    await failMic(page, err);
    await page.locator('[data-action="new-rec"]').first().click();
    await expect(modal(page).locator('#modal-title')).toHaveText(title);
    await expect(modal(page).locator('[data-action="rec-retry"]')).toBeVisible();
    await expect(modal(page).locator('[data-action="rec-sample"]')).toBeVisible();
    await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
  });
}

test('GA-16 đếm ngược → Huỷ (nút và Esc): không ghi, micro tắt, thông báo "Đã huỷ ghi âm"', async ({ page }) => {
  const errs = watchConsole(page);
  // 'flow': lần ghi sau (không qua hộp kiểm tra) đo mức micro theo Date.now, đồng hồ đứng yên thì chờ mãi
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('tawny-v1') as string).notes.length);
  const before = await count();
  await page.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(page);
  const cd = page.locator('.countdown');
  await expect(cd).toBeVisible();
  await cd.locator('button', { hasText: 'Cancel' }).click();
  await expect(cd).toHaveCount(0);
  await expect(toastWith(page, 'Recording cancelled.')).toBeVisible();
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
  const live = () => page.evaluate(() => (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).filter((t: MediaStreamTrack) => t.readyState === 'live').length);
  expect(await live()).toBe(0);
  // #232: ghi chú nháp còn rỗng bị xoá khi huỷ, app về Trang chủ
  await expect(page).toHaveURL(/#\/home/);
  await expect.poll(count).toBe(before);

  // Lần sau (không còn hộp kiểm tra) bắt đầu lại từ Trang chủ, huỷ bằng Esc
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(cd).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cd).toHaveCount(0);
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await expect.poll(live).toBe(0);
  await expect.poll(count).toBe(before);
  await expectLayoutSane(page, errs);
});

test('GA-18 tắt đếm ngược: bấm Ghi âm thì bắt đầu ghi ngay, không có màn đếm', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, recording: { countdown: false } } });
  await page.evaluate(() => { const w = window as any; w.__cd = 0; new MutationObserver(() => { if (document.querySelector('.countdown')) w.__cd++; }).observe(document.body, { childList: true }); });
  await page.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(page);
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 3_000 });
  expect(await page.evaluate(() => (window as any).__cd)).toBe(0);
});

test('GA-19 phím R, N, ? trong lúc đếm ngược: không làm gì ngoài đếm ngược', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(page);
  await expect(page.locator('.countdown')).toBeVisible();
  const hash = () => page.evaluate(() => location.hash.split('?')[0]);
  const before = await hash();
  for (const k of ['r', 'n', 'Shift+?']) await page.keyboard.press(k);
  await expect(page.locator('#modal-root')).toBeEmpty();
  expect(await hash()).toBe(before);
  await skipToRecording(page);
  expect(await hash()).toBe(before);
});

test.describe('đồng hồ giả chạy nhanh', () => {
  // Mức âm đọc từ AnalyserNode: ép im lặng để giả lập "không ai nói" (micro giả của Chromium phát tiếng bíp đều)
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const orig = AnalyserNode.prototype.getByteTimeDomainData;
      AnalyserNode.prototype.getByteTimeDomainData = function (this: AnalyserNode, b: Uint8Array<ArrayBuffer>) { if ((window as any).__silent) { b.fill(128); return; } return orig.call(this, b); } as any;
    });
  });

  test('GA-21 im lặng quá 5 phút: không hỏi, tự dừng và lưu kèm thông báo', async ({ page }) => {
    test.setTimeout(120_000);
    await openApp(page, { clock: 'flow', settings: { ...BASE_SETTINGS, autoEnhance: false, recording: { countdown: false, silenceMin: 5 } } });
    const id = await record(page);
    await page.evaluate(() => { (window as any).__silent = true; });
    await page.clock.fastForward('05:00');
    // fastForward chỉ chạy mỗi hẹn giờ một lần; rec.timer đo tiếng mỗi giây nên phải runFor
    await page.clock.runFor(5_000);
    await expect(toastWith(page, 'Stopped automatically after 5 minutes of silence.')).toBeVisible();
    await expect(page.locator('#sil-left')).toHaveCount(0);
    await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
    await expect.poll(async () => !!(await noteOf(page, id)).audio).toBe(true);
  });

});

// Chạy đủ 3.600 nhịp đồng hồ giả (clock.runFor 1 giờ) mất hơn 3 phút vì vòng vẽ mức âm chạy theo requestAnimationFrame giả.
// Giới hạn đặt 0,05 phút (3 giây) qua dữ liệu đã lưu để kiểm cơ chế dừng và lưu; mốc 1 giờ thật còn thủ công.
test('GA-22 đủ giới hạn mỗi lần ghi: tự dừng và lưu đúng ở mốc giới hạn', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: { ...BASE_SETTINGS, autoEnhance: false, recording: { countdown: false, maxMin: 0.05, silenceMin: 0 } } });
  const id = await record(page, 4);
  await expect(toastWith(page, /^Reached the .+-hour limit set in Settings\. Recording stopped\./)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await expect.poll(async () => (await noteOf(page, id)).audio?.duration).toBe(3);
});

test('GA-24 đóng tab khi đang ghi: trình duyệt hỏi xác nhận trước khi rời trang', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: SETTINGS });
  await record(page);
  const dialog = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const d = await dialog;
  expect(d.type()).toBe('beforeunload');
  await d.dismiss();
});

test('GA-25 cắm micro mới khi đang ghi: ghi tiếp bằng micro cũ, báo micro mới dùng từ lần ghi sau', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: SETTINGS });
  await record(page, 1);
  await page.evaluate(() => (window as any).__plug({ id: 'usb-2', label: 'Tai nghe USB' }));
  await expect(toastWith(page, 'Found “Tai nghe USB”. It will be used from the next recording.')).toBeVisible();
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();
  // Vẫn ghi tiếp: đồng hồ ghi còn chạy
  await page.clock.runFor(2000); await expect(page.locator('[data-rec-timer]').first()).toHaveText(/^00:0[3-9]$/);
  expect(await page.evaluate(() => (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).filter((t: MediaStreamTrack) => t.readyState === 'live').length)).toBeGreaterThan(0);
});

test('GA-28 Huỷ trên thanh xử lý: thanh biến mất, báo đã huỷ, ghi chú giữ trạng thái trước đó', async ({ page }) => {
  const errs = watchConsole(page);
  await mockWhisper(page, gate().shut);
  const ollama = await mockOllama(page);
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, ai: { ...LLM_READY.ai, ...WHISPER_STT } } });
  const id = await record(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(procBar(page)).toContainText('Creating transcript');
  await procBar(page).locator('[data-action="proc-cancel"]').click();
  await expect(procBar(page)).toHaveCount(0);
  await expect(toastWith(page, 'Transcript creation cancelled.')).toBeVisible();
  const n = await noteOf(page, id);
  expect(n.tsource).toBe('whisper-pending');
  expect(n.transcript).toEqual([]);
  expect(n.audio).toBeTruthy();
  expect(n.enhanced).toBeNull();
  expect(ollama).toEqual([]);
  await expectLayoutSane(page, errs);
});

test('GA-29 rời màn khi đang xử lý: thanh vẫn hiện kèm Mở ghi chú; xong chỉ báo, không tự chuyển màn', async ({ page }) => {
  const errs = watchConsole(page);
  const reply = gate();
  await mockWhisper(page, reply.shut);
  await mockOllama(page, 100);
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, ai: { ...LLM_READY.ai, ...WHISPER_STT } } });
  const id = await record(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(procBar(page)).toBeVisible();
  await page.locator('#sidebar :is(.nav-item, .rail-btn)[href="#/home"]').click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(procBar(page)).toBeVisible();
  await expect(procBar(page).locator(`a[href="#/note/${id}"]`)).toContainText('Open note');
  await expectLayoutSane(page);
  reply.open();
  await expect(toastWith(page, 'finished the summary')).toBeVisible({ timeout: 15_000 });
  await expect(procBar(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/home$/);
  expect((await noteOf(page, id)).enhanced).toBeTruthy();
  await expectLayoutSane(page, errs);
});

test('GA-30 whisper.cpp lỗi: thanh xử lý biến mất, hộp lỗi 3 bước kiểm tra kèm Thử lại', async ({ page }) => {
  const errs = watchConsole(page, [NET_ABORT]);
  await page.route('http://127.0.0.1:17821/**', r => r.abort('connectionrefused'));
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, ai: { ...LLM_READY.ai, ...WHISPER_STT } } });
  await record(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn’t connect to whisper.cpp', { timeout: 10_000 });
  await expect(procBar(page)).toHaveCount(0);
  // #191: một câu dễ hiểu; cổng, lệnh và địa chỉ trong Chi tiết thu gọn
  await expect(modal(page).getByText('Couldn’t connect to whisper.cpp. Start the server, then click Try again.')).toBeVisible();
  await expect(modal(page).locator('.w-help')).toBeHidden();
  await modal(page).locator('details.err-details > summary').click();
  await expect(modal(page).locator('.w-help > li')).toHaveCount(3);
  await expect(modal(page).locator('.w-help')).toBeVisible();
  await expect(modal(page).locator('[data-action="whisper-run"]')).toContainText('Try again');
  await expectLayoutSane(page, errs);
});

test('GA-31 model tóm tắt lỗi: hộp lỗi kèm Thử lại, bản tóm tắt cũ giữ nguyên', async ({ page }) => {
  const errs = watchConsole(page, [NET_ABORT]);
  await mockWhisper(page, 0);
  await page.route(OLLAMA_URL + '/**', r => r.abort('connectionrefused'));
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, ai: { ...LLM_READY.ai, ...WHISPER_STT } } });
  await openNote(page, DONE_ID); await watchFile(page);
  const before = (await noteOf(page, DONE_ID)).enhanced;
  await page.locator('.toolbar [data-action="open-note-menu"]').click(); await page.locator('.menu [data-action="rec-start"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Record again?');
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await passPrecheck(page);
  await skipToRecording(page);
  await page.clock.runFor(2100);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn\'t summarize', { timeout: 15_000 });
  await expect(modal(page).locator('[data-action="ver-redo-run"]')).toContainText('Try again');
  const n = await noteOf(page, DONE_ID);
  expect(n.enhanced).toEqual(before);
  expect((n.versions || []).length).toBeLessThanOrEqual(1);
  await expectLayoutSane(page, errs);
});

test('GA-33 tắt tự xử lý → Save and summarize: mở hộp tóm tắt, xong mở tab Bản tóm tắt', async ({ page }) => {
  const reply = gate();
  await mockOllama(page, reply.shut);
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, ...LLM_READY, autoEnhance: false } });
  const id = await record(page);
  await firstLine(page);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Review recording');
  await modal(page).locator('[data-action="review-save"][data-then="enhance"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Summarizing the meeting');
  reply.open();
  await expect(page.locator('[data-action="note-tab"][data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
  expect((await noteOf(page, id)).enhanced).toBeTruthy();
});

test('GA-34 Keep transcript only (whisper.cpp): file chỉ bị xoá sau khi tạo lời thoại xong', async ({ page }) => {
  const reply = gate();
  await mockWhisper(page, reply.shut);
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, autoEnhance: false, ai: { ...LLM_READY.ai, ...WHISPER_STT } } });
  const id = await record(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Review recording');
  await modal(page).locator('.src-card', { hasText: 'Keep transcript only' }).click();
  await modal(page).locator('[data-action="review-save"][data-then="none"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Creating transcript');
  // Creating transcript: file vẫn còn
  expect((await noteOf(page, id)).audio).toBeTruthy();
  reply.open();
  await expect(toastWith(page, /Created the transcript in \d\d:\d\d/)).toBeVisible({ timeout: 15_000 });
  const n = await noteOf(page, id);
  expect(n.transcript.length).toBeGreaterThan(0);
  expect(n.audio).toBeFalsy();
});

test('GA-35 Name speakers sau (menu ⋯): mở hộp Người nói của bản ghi đó, lưu được tên mới', async ({ page }) => {
  await mockOllama(page, 0);
  await openApp(page, { clock: 'flow', settings: { ...SETTINGS, ...LLM_READY } });
  const id = await record(page);
  await firstLine(page);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('[data-action="note-tab"][data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });

  await page.locator(`.toolbar [data-action="open-note-menu"]`).click();
  // #153: mục Đặt tên người nói mở hộp Người nói (chỉ đổi tên, có cả khi đã xoá file ghi âm)
  await page.locator('[role="menu"] [data-action="open-speakers"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Speakers');
  await modal(page).locator('#spk-me').fill('Chị Hoa');
  await modal(page).locator('[data-action="speakers-save"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  expect((await noteOf(page, id)).speakers).toEqual({ me: 'Chị Hoa' });
});
