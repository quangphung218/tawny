import { expect, test, type Page } from '@playwright/test';
import { watchExternal } from './offline';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, LLM_READY, SUMMARY, WHISPER_SEGMENTS, currentNoteId, mockOllama, mockWhisper, noteOf, openApp, passPrecheck, recordFor, waitRecording, watchProcBar } from './recording/helpers';

// Luồng chính: tạo cuộc họp → ghi micro + âm thanh máy → lời thoại whisper → tóm tắt, việc cần làm → lưu, mở lại.
// whisper.cpp và Ollama giả bằng page.route; âm thanh máy là OscillatorNode trả qua getDisplayMedia giả. Không cần mạng.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

// Việc cần làm hiện kèm hạn (toEnhanced ở src/ai/summary.ts): 'Gửi kế hoạch chi tiết (hạn: thứ Tư)'
const ACTION = `${SUMMARY.viec_can_lam[0].viec} (hạn: ${SUMMARY.viec_can_lam[0].han})`;
const enhancedTab = (page: Page) => page.locator('[data-action="note-tab"][data-value="enhanced"]');
const transcriptLines = (page: Page) => page.locator('#transcript-list .t-line');

/* getDisplayMedia trả một track âm thanh từ OscillatorNode (không có hộp chọn tab trong headless) */
async function fakeDisplayAudio(page: Page) {
  await page.addInitScript(() => {
    const w = window as any; const md = navigator.mediaDevices; if (!md) return;
    w.__gdm = 0;
    md.getDisplayMedia = async () => {
      w.__gdm++;
      const ac = new AudioContext(); const osc = ac.createOscillator(); const dst = ac.createMediaStreamDestination();
      osc.frequency.value = 440; osc.connect(dst); osc.start();
      return dst.stream;
    };
  });
}

/** Chạy trong trang: kích thước blob đã lưu trong IndexedDB tawny-audio/clips theo id, -1 nếu không có */
function storedBlobSize(page: Page, id: string) {
  return page.evaluate(id => new Promise<number>((res, rej) => {
    const r = indexedDB.open('tawny-audio', 1);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const get = r.result.transaction('clips', 'readonly').objectStore('clips').get(id);
      get.onsuccess = () => { r.result.close(); res(get.result instanceof Blob ? get.result.size : -1); };
      get.onerror = () => rej(get.error);
    };
  }), id);
}

async function expectNoteContent(page: Page) {
  await expect(transcriptLines(page)).toHaveCount(WHISPER_SEGMENTS.length);
  for (const [i, s] of WHISPER_SEGMENTS.entries()) await expect(transcriptLines(page).nth(i)).toContainText(s.text);
  await expect(page.locator('[data-enh="summary"]')).toHaveText(SUMMARY.tong_quan);
  await expect(page.locator('.action-row [data-enh="actions"]')).toHaveText([ACTION]);
}

test('Luồng chính: ghi micro + âm thanh máy → lời thoại whisper → tóm tắt, việc cần làm → tải lại, mở lại vẫn đủ', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const external = watchExternal(page);
  // Hai track, mỗi track một request (#287): "Người khác" trước, rồi "Bạn". Bạn nói câu đầu, người khác nói câu sau
  const whisper = await mockWhisper(page, 1500, [[WHISPER_SEGMENTS[1]], [WHISPER_SEGMENTS[0]]]);
  const ollama = await mockOllama(page);
  await fakeDisplayAudio(page);

  // (1) Ollama đã kết nối, whisper.cpp trên máy, nguồn thu micro + âm thanh máy
  await openApp(page, { settings: { ...BASE_SETTINGS, recording: { source: 'mic-tab' }, ai: { ...LLM_READY.ai, stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } } });

  // (2) Trang chủ › Ghi âm ngay, qua hộp kiểm tra với nguồn micro + âm thanh tab
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('input[name="pc-source"][value="mic-tab"]')).toBeChecked();
  await passPrecheck(page);
  await waitRecording(page);
  const id = await currentNoteId(page);
  await expect(page.locator('#toast-root .toast', { hasText: 'Recording started: mic and tab audio.' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__gdm)).toBe(1);
  await recordFor(page, 3);

  // (3) Dừng: thanh dưới tạo lời thoại rồi tóm tắt, mở tab Bản tóm tắt
  await watchProcBar(page);
  await page.locator('[data-action="rec-stop"]').first().click();
  const bar = page.locator('#recbar-root .recbar.is-proc');
  await expect(bar).toContainText('Creating transcript');
  await expect(bar).toContainText('Summarizing', { timeout: 15_000 });
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
  await expect(bar).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__stages)).toEqual(['Creating transcript', 'Summarizing']);
  console.log('N', whisper.length, 'RMS', JSON.stringify(await page.evaluate(() => new Promise<any>(res => { const r = indexedDB.open('tawny-audio', 1); r.onsuccess = () => { const g = r.result.transaction('clips').objectStore('clips').getAll(); g.onsuccess = async () => {
    const b = g.result.find((x: any) => x instanceof Blob); const ac = new OfflineAudioContext(1, 16000, 16000); const d = await ac.decodeAudioData(await b.arrayBuffer());
    res([0, 1].map(c => { const x = d.getChannelData(c); const o = []; for (let i = 0; i + 512 <= x.length; i += 512) { let e = 0; for (let k = 0; k < 512; k++) e += x[i + k] ** 2; o.push(+Math.sqrt(e / 512).toFixed(4)); } return o; })); }; }; }))));
  expect(whisper).toEqual(['/inference', '/inference']);
  expect(ollama).toEqual(['/api/chat']);
  await expectNoteContent(page);

  const saved = await noteOf(page, id);
  expect(saved.tsource).toBe('whisper-local');
  expect(saved.transcript.map((l: any) => l[0])).toEqual(['me', 'spk2']);
  expect(saved.enhanced.summary).toBe(SUMMARY.tong_quan);
  expect(saved.audio && saved.audio.size).toBeGreaterThan(0);
  const title = saved.title as string;

  await page.evaluate(() => { location.hash = '#/tasks'; });
  await expect(page.locator('#tasks-title')).toBeVisible();
  await expect(page.locator('.task-group-title', { hasText: title })).toBeVisible();
  await expect(page.locator('.task-row .check-text-main', { hasText: ACTION })).toBeVisible();

  // (4) Tải lại trang, mở lại ghi chú từ #/notes
  await page.reload();
  await page.evaluate(() => { location.hash = '#/notes'; });
  await expect(page.locator('#notes-title')).toBeVisible();
  await page.locator(`.note-row[href="#/note/${id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#/note/${id}`));
  await expect(page.locator('#note-title-input')).toHaveValue(title);
  await enhancedTab(page).click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true');
  await expectNoteContent(page);
  await expect(page.locator('#note-audio')).toHaveAttribute('data-audio-id', saved.audio.id);

  const reopened = await noteOf(page, id);
  expect(reopened.audio).toEqual(saved.audio);
  expect(reopened.transcript).toEqual(saved.transcript);
  expect(reopened.enhanced.actions.map((a: any) => a.text)).toEqual([ACTION]);
  expect(await storedBlobSize(page, saved.audio.id)).toBe(saved.audio.size);

  await page.evaluate(() => { location.hash = '#/tasks'; });
  await expect(page.locator('.task-row .check-text-main', { hasText: ACTION })).toBeVisible();

  // (5) Không gọi ra ngoài máy, không lỗi trang
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
