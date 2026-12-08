import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openApp, STORE_KEY, toastWith } from './ai/helpers';

/* #91: Cài đặt › Dữ liệu › Sao lưu tải một file JSON; Khôi phục từ chính file đó qua hộp xác nhận đưa dữ liệu về như lúc sao lưu.
   File hỏng thì báo lỗi, không mở hộp xác nhận, dữ liệu giữ nguyên. */
const store = (page: import('@playwright/test').Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);

test('Sao lưu tải file; sửa dữ liệu; Khôi phục từ file đó qua hộp xác nhận đưa dữ liệu về như cũ; file hỏng thì không đổi gì', async ({ page }, info) => {
  await openApp(page);
  // Một key ở bản web (nằm trong localStorage): không được nằm trong file sao lưu
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.ai.profiles.openai = { model: 'gpt-x', key: 'sk-E2E-SECRET-1' }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  const before = await store(page);

  await page.goto('/#/settings');
  const data = page.locator('#s-data');
  await expect(data).toContainText('Recordings and API keys aren’t included');
  const [dl] = await Promise.all([page.waitForEvent('download'), data.locator('[data-action="backup"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/^tawny-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = info.outputPath('backup.json');
  await dl.saveAs(file);
  const text = readFileSync(file, 'utf8');
  expect(text).not.toContain('sk-E2E-SECRET-1');
  expect(JSON.parse(text).state.notes.length).toBe(before.notes.length);

  // Sau khi sao lưu: xoá bớt ghi chú, đổi tiêu đề
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.notes = s.notes.slice(0, 1); s.notes[0].title = 'Đã sửa sau sao lưu'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  await page.goto('/#/settings');

  // File hỏng: báo lỗi, không hộp xác nhận, dữ liệu giữ nguyên
  const broken = info.outputPath('broken.json');
  writeFileSync(broken, text.slice(0, 200));
  const [bad] = await Promise.all([page.waitForEvent('filechooser'), data.locator('[data-action="restore"]').click()]);
  await bad.setFiles(broken);
  await expect(toastWith(page, 'isn’t a Tawny backup')).toBeVisible();
  await expect(page.locator('#modal-root')).toBeEmpty();
  expect((await store(page)).notes.map((n: any) => n.title)).toEqual(['Đã sửa sau sao lưu']);

  // Khôi phục: hộp xác nhận nói số ghi chú trong file và file ghi âm không nằm trong bản sao lưu
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), data.locator('[data-action="restore"]').click()]);
  await fc.setFiles(file);
  await expect(page.locator('#modal-title')).toHaveText('Restore backup?');
  await expect(page.locator('#modal-root')).toContainText(`This backup has ${before.notes.length} notes`);
  await expect(page.locator('#modal-root')).toContainText('Recording files aren’t in the backup');
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect(toastWith(page, `Restored ${before.notes.length} notes.`)).toBeVisible();

  // Như lúc sao lưu (state trong file); key của máy này (bản web) vẫn giữ
  const want = JSON.parse(text).state; want.settings.ai.profiles.openai.key = 'sk-E2E-SECRET-1';
  expect(want.notes).toEqual(before.notes);
  expect(await store(page)).toEqual(want);
  await page.reload();
  expect(await store(page)).toEqual(want);
  await expect(page.locator('#view')).toBeVisible();
});


/* #135: file sao lưu từ người khác không chèn được markup vào app. readBackup từ chối id, màu, dòng lời thoại sai dạng; dữ liệu
   đã nằm trong kho (bản cũ, sửa tay) vẫn hiện dạng chữ vì mọi thuộc tính đều qua esc(). */
const INJ = '#fff" data-x="1"><b id="inj135" style="color:red">INJECTED</b><span x="';
test('#135: Khôi phục file có HTML trong màu thư mục, id hay dòng lời thoại sai dạng: từ chối, không thêm phần tử nào, dữ liệu giữ nguyên', async ({ page }, info) => {
  await openApp(page);
  await page.goto('/#/settings');
  const data = page.locator('#s-data');
  const [dl] = await Promise.all([page.waitForEvent('download'), data.locator('[data-action="backup"]').click()]);
  const text = readFileSync(await dl.path() as string, 'utf8');
  const before = await store(page);
  const crafted: [string, (f: any) => void][] = [
    ['màu thư mục', f => { f.state.folders[0].color = INJ; }],
    ['id thư mục', f => { f.state.folders[0].id = INJ; }],
    ['id ghi chú', f => { f.state.notes[0].id = INJ; }],
    ['dòng lời thoại là object', f => { f.state.notes[0].transcript = [{ who: 'me', text: 'hi', t: 1 }]; }],
  ];
  for (const [name, edit] of crafted) {
    const f = JSON.parse(text); edit(f);
    const file = info.outputPath(`crafted-${crafted.findIndex(c => c[0] === name)}.json`);
    writeFileSync(file, JSON.stringify(f));
    await page.evaluate(() => { document.querySelector('#toast-root')!.innerHTML = ''; });
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), data.locator('[data-action="restore"]').click()]);
    await fc.setFiles(file);
    await expect(toastWith(page, 'isn’t a Tawny backup'), name).toBeVisible();
    await expect(page.locator('#modal-root'), name).toBeEmpty();
    expect(await store(page), name).toEqual(before);
  }
  await page.goto('/#/notes');
  await expect(page.locator('.note-row').first()).toBeVisible();
  await expect(page.locator('#inj135, [data-x]')).toHaveCount(0);
});

test('#135: màu và id thư mục có HTML đã nằm sẵn trong kho vẫn không thành phần tử (Ghi chú, thanh bên, dòng ghi chú)', async ({ page }) => {
  await openApp(page);
  await page.evaluate(([k, inj]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.folders[0].color = inj; s.folders[1].id = inj;
    s.notes.filter((n: any) => n.folder === s.folders[0].id).forEach((n: any) => { n.title = 'Trong thư mục bị sửa'; });
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, INJ]);
  await page.reload();
  await page.goto('/#/notes');
  await expect(page.locator('.note-row').first()).toBeVisible();
  await expect(page.locator('.folder-item').first()).toBeVisible();
  await page.goto('/#/home');
  await expect(page.locator('#view')).toBeVisible();
  await page.goto('/#/notes');
  await expect(page.locator('#inj135, [data-x]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('INJECTED');
});

/* #160: Cài đặt › Dữ liệu có đồng hồ bộ nhớ ghi chú (số ký tự localStorage / 5,2 triệu); từ 90% thì thêm câu nhắc sao lưu. */
test('Đồng hồ bộ nhớ ghi chú: hiện số ký tự đang dùng; gần đầy thì nhắc sao lưu', async ({ page }, info) => {
  await openApp(page);
  await page.goto('/#/settings');
  const meter = page.locator('#s-data [data-store-meter]');
  await expect(meter).toContainText(/\d\.\d \/ 5\.2 million characters \(\d+%\)/);
  await expect(page.locator('#s-data [data-store-warn]')).toHaveCount(0);
  await page.locator('#s-data').screenshot({ path: info.outputPath('store-meter.png') });
  // Một khoá lớn chiếm ~4,8 triệu ký tự: lần vẽ lại sau báo gần đầy
  await page.evaluate(() => localStorage.setItem('tawny-e2e-filler', 'x'.repeat(4_800_000)));
  await page.goto('/#/home'); await page.goto('/#/settings');
  await expect(page.locator('#s-data [data-store-warn]')).toHaveText('Almost full: back up, then delete old notes or transcripts');
  await page.locator('#s-data').screenshot({ path: info.outputPath('store-meter-full.png') });
  await page.evaluate(() => localStorage.removeItem('tawny-e2e-filler'));
});
