import { expect, test } from '@playwright/test';
import { FakeOllama, QA_SUMMARY, QaApp, WHISPER_TEXT, fakeWhisperEnv, passPrecheck, recordFor, timerSec } from './harness';

/* Ghi âm cuộc họp (test-plan mục 2): whisper-server giả đóng gói, Ollama giả, micro giả của Chromium. */

let q: QaApp;
let ollama: FakeOllama | undefined;
test.afterEach(async () => { await q?.close(); await ollama?.stop(); ollama = undefined; });

const ACTION = `${QA_SUMMARY.viec_can_lam[0].viec}`;
const noteCount = async () => (await q.store()).notes.length;

test('GA-Q01 ghi một cuộc họp từ Trang chủ: có file, lời thoại, tóm tắt, việc cần làm; mở lại app vẫn đủ', async () => {
  test.setTimeout(120_000);
  ollama = await FakeOllama.start('ok');
  q = await QaApp.open({ env: fakeWhisperEnv('ok'), settings: ollama.ready() });
  const p = q.page;
  await p.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(p);
  const id = await q.currentNoteId();
  await recordFor(p, 4);
  await p.locator('[data-action="rec-stop"]').first().click();
  await expect(p.locator('#recbar-root .recbar.is-proc')).toContainText('Đang tạo lời thoại');
  await expect(p.locator('[data-action="note-tab"][data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
  await expect(p.locator('#transcript-list .t-line')).toHaveCount(WHISPER_TEXT.length);
  await expect(p.locator('[data-enh="summary"]')).toHaveText(QA_SUMMARY.tong_quan);
  await expect(p.locator('.action-row [data-enh="actions"]').first()).toContainText(ACTION);

  await q.quitAndReopen();
  const n = await q.note(id);
  expect(n.audio?.size).toBeGreaterThan(0);
  expect(n.transcript.map((l: any) => l[1])).toEqual(WHISPER_TEXT);
  expect(n.enhanced.summary).toBe(QA_SUMMARY.tong_quan);
  await q.go('#/tasks');
  await expect(q.page.locator('.task-row', { hasText: ACTION })).toBeVisible();
});

test('GA-Q02 tạm dừng 3 giây rồi tiếp tục: đồng hồ đứng yên lúc tạm dừng, thời lượng file không tính lúc dừng', async () => {
  q = await QaApp.open();
  const p = q.page;
  await p.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(p);
  const id = await q.currentNoteId();
  await recordFor(p, 2);
  await p.locator('[data-action="rec-toggle-pause"]').first().click();
  const paused = await timerSec(p);
  await p.waitForTimeout(3000);
  expect(await timerSec(p)).toBe(paused);
  await p.locator('[data-action="rec-toggle-pause"]').first().click();
  await recordFor(p, paused + 2);
  const shown = await timerSec(p);
  await p.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await q.note(id))?.audio?.duration ?? -1, { timeout: 10_000 }).toBeGreaterThan(0);
  const dur = (await q.note(id)).audio.duration;
  expect(dur).toBeLessThanOrEqual(shown + 1);
  expect(dur).toBeGreaterThanOrEqual(shown - 1);
});

test('GA-Q03 bấm Ghi âm ngay rồi Huỷ ở hộp kiểm tra: không ghi, không để lại ghi chú rác', async () => {
  q = await QaApp.open();
  const p = q.page;
  const before = await noteCount();
  await p.locator('[data-action="new-rec"]').first().click();
  await expect(p.locator('.modal #modal-title')).toHaveText('Kiểm tra trước khi ghi');
  await p.locator('.modal-foot [data-action="close-modal"]').click();
  await expect(p.locator('#modal-root .modal')).toHaveCount(0);
  await expect(p.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await q.go('#/notes');
  expect(await noteCount()).toBe(before);
});

test('GA-Q04 bấm đúp Ghi âm ngay: chỉ một ghi chú, một hộp kiểm tra', async () => {
  q = await QaApp.open();
  const p = q.page;
  const before = await noteCount();
  // Hai lần bấm trong cùng một task: lần hai luôn tới trước hashchange, kết quả không tuỳ tốc độ máy (QA-004)
  await p.locator('[data-action="new-rec"]').first().evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await expect(p.locator('.modal #modal-title')).toHaveText('Kiểm tra trước khi ghi');
  await expect(p.locator('#modal-root .modal')).toHaveCount(1);
  await p.waitForTimeout(500);
  expect(await noteCount()).toBe(before + 1);
});

test('GA-Q05 macOS chặn micro: báo micro bị chặn kèm cách mở lại, không kẹt ở trạng thái đang ghi', async () => {
  q = await QaApp.open();
  const p = q.page;
  await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); }; });
  await p.locator('[data-action="new-rec"]').first().click();
  // Có thể dừng ở hộp kiểm tra (không đo được mức âm) hoặc báo ngay
  const pc = p.locator('.modal #modal-title', { hasText: 'Kiểm tra trước khi ghi' });
  if (await pc.isVisible().catch(() => false)) {
    await p.locator('#pc-consent-field label.check').click();
    await p.locator('[data-action="pc-start"]').click();
  }
  const msg = p.locator('#modal-root .modal, #toast-root .toast').filter({ hasText: /micro/i }).first();
  await expect(msg).toBeVisible({ timeout: 10_000 });
  await expect(msg).toContainText(/Cài đặt hệ thống|Quyền riêng tư/);
  await expect(p.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await expect(p.locator('#sidebar')).not.toContainText('Đang ghi');
});

test('GA-Q06 đóng cửa sổ khi đang ghi: cửa sổ ẩn, vẫn ghi tiếp; mở lại thấy đồng hồ chạy tiếp', async () => {
  q = await QaApp.open();
  const p = q.page;
  await p.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(p);
  await recordFor(p, 2);
  const before = await timerSec(p);
  await q.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.close());
  await expect.poll(() => q.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.isVisible())).toBe(false);
  await p.waitForTimeout(3000);
  await q.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.show());
  await expect(p.locator('[data-action="rec-stop"]').first()).toBeVisible();
  expect(await timerSec(p)).toBeGreaterThanOrEqual(before + 3);
});

test('GA-Q09 xoá ghi chú đang ghi: ghi dừng, thanh Đang ghi biến mất, không còn file mồ côi', async () => {
  q = await QaApp.open();
  const p = q.page;
  await p.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(p);
  const id = await q.currentNoteId();
  await recordFor(p, 2);
  await p.locator('[data-action="open-note-menu"]').click();
  await p.getByRole('menuitem', { name: 'Xoá ghi chú' }).click();
  await p.locator('.modal-foot button', { hasText: 'Xoá ghi chú' }).click();
  await expect(p.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await expect(p.locator('#sidebar')).not.toContainText('Đang ghi');
  expect(await q.note(id)).toBeUndefined();
  // onstop lưu file bất đồng bộ: chờ một nhịp rồi kiểm không có file nào không thuộc ghi chú
  await p.waitForTimeout(1500);
  const keys = await p.evaluate(() => new Promise<string[]>(res => { const r = indexedDB.open('tawny-audio', 1); r.onsuccess = () => { const g = r.result.transaction('clips').objectStore('clips').getAllKeys(); g.onsuccess = () => { r.result.close(); res(g.result.map(String)); }; }; }));
  const owned = (await q.store()).notes.flatMap((n: any) => n.audio ? [n.audio.id] : []);
  expect(keys.filter(k => !owned.includes(k))).toEqual([]);
});

test('GA-Q10 đang ghi rời sang Cài đặt rồi bấm Dừng trên thanh dưới: file thuộc đúng ghi chú đang ghi', async () => {
  q = await QaApp.open();
  const p = q.page;
  await p.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(p);
  const id = await q.currentNoteId();
  await recordFor(p, 2);
  await q.go('#/settings');
  const bar = p.locator('#recbar-root');
  await expect(bar.locator('a', { hasText: 'Quay lại' })).toBeVisible();
  await bar.locator('[data-action="rec-stop"]').click();
  await expect.poll(async () => (await q.note(id))?.audio?.size ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
});
