import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, currentNoteId, noteOf, recordFor, waitRecording } from '../recording/helpers';
import { launchApp, removeTempDir, STORE_KEY, todayAt, type Launched } from './launch';

/* Nhận giọng người đã đặt tên (#154) từ đầu tới cuối trong app: hai cuộc họp liên tiếp ghi "Micro và âm thanh của máy" với micro, tawny-helper và
   whisper-server giả; bộ tách và voice-embed giả (fake-voices.mjs) chạy thành tiến trình con qua TAWNY_DIARIZE_DIR, đi qua IPC thật.
   Giọng thật được đo ở scripts/voices-measure.mjs và voices-native.spec.ts. */
test.skip(process.platform === 'win32', 'Binary giả là script sh');
const HERE = import.meta.dirname; const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-voices-e2e-')); const cfgFile = path.join(tmp, 'voices.json'); let run: Launched | null = null;
/** whisper-server giả trả hai câu 0–2 và 2–4 giây cho kênh máy: người nói 0 rồi người nói 1. Giờ lời nói dài hơn file để đủ VOICE_MIN giây */
const heard = (first: number, second: number) => writeFileSync(cfgFile, JSON.stringify({ segments: [[0, 2, 0], [2, 40, 1], [50, 90, 0]], voices: { 0: first, 1: second } }));
test.beforeAll(() => {
  mkdirSync(path.join(tmp, 'bin')); writeFileSync(path.join(tmp, 'ggml-test.bin'), 'fake model');
  writeFileSync(path.join(tmp, 'whisper-server'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(HERE, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  for (const n of ['sherpa-onnx-offline-speaker-diarization', 'voice-embed']) { copyFileSync(path.join(HERE, 'fake-voices.mjs'), path.join(tmp, 'bin', `${n}.mjs`)); writeFileSync(path.join(tmp, 'bin', n), `#!/bin/sh\nexec "${process.execPath}" "$0.mjs" "$@"\n`); chmodSync(path.join(tmp, 'bin', n), 0o755); }
  for (const m of ['pyannote-segmentation-3-0.onnx', '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx']) writeFileSync(path.join(tmp, m), 'x');
});
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

async function meeting(page: Page, precheck: boolean) {
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.locator('[data-action="new-rec"]').first().click();
  // Lần ghi sau app dùng lại nguồn đã chọn, không hỏi
  if (precheck) { await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording'); await page.locator('label.src-card', { has: page.locator('input[name="pc-source"][value="mic-tab"]') }).click(); await page.locator('#pc-consent-field label.check').click(); await page.locator('[data-action="pc-start"]').click(); }
  await waitRecording(page); const id = await currentNoteId(page); await recordFor(page, 5); await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording', { timeout: 15_000 }); await page.locator('.modal [data-action="review-save"][data-then="none"]').click();
  await expect.poll(async () => (await noteOf(page, id)).diarized || '', { timeout: 30_000 }).not.toBe(''); await expect(page.locator('.t-line')).toHaveCount(2); return id;
}

test('đặt hai tên ở cuộc họp đầu, cuộc họp sau điền đúng hai tên; tắt công tắc và Xoá toàn bộ xoá voices.json', async () => {
  test.setTimeout(180_000); heard(3, 5);
  run = await launchApp({ now: todayAt(9, 15), args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: path.join(HERE, 'fake-helper.mjs'), FAKE_WHISPER_TRACKS: 'them', TAWNY_WHISPER_BIN: path.join(tmp, 'whisper-server'), TAWNY_WHISPER_MODEL: path.join(tmp, 'ggml-test.bin'), TAWNY_DIARIZE_DIR: tmp, FAKE_VOICES: cfgFile } });
  const { app, page, userData } = run; const file = path.join(userData, 'voices.json');
  await app.evaluate(({ dialog, session }) => { session.defaultSession.setPermissionRequestHandler((_wc, p, cb) => cb(p === 'media')); session.defaultSession.setPermissionCheckHandler((_wc, p) => p === 'media'); dialog.showMessageBoxSync = () => 1; });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string); { const nb = (window as any).tawny.notes; const cur = nb.load(); nb.writeSync({ put: [], del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id) : [], order: [] }); }
    s.settings.name = ''; s.settings.calendars = { google: false, outlook: false, macos: false }; s.settings.autoEnhance = false; s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false, diarizeLocal: true }; localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();

  // Bật ở Cài đặt › Quyền riêng tư: mặc định tắt
  const sw = page.locator('[data-action="voices-toggle"]'); await page.evaluate(() => { location.hash = '#/settings'; }); await expect(sw).not.toBeChecked(); expect(existsSync(file)).toBe(false);
  await page.locator('#voices-box label.switch').click(); await expect(page.locator('#voices-box')).toContainText('No voice samples yet.'); expect(statSync(file).mode & 0o777).toBe(0o600);

  const first = await meeting(page, true); expect((await noteOf(page, first)).guessed).toBeUndefined();
  await page.locator('[data-action="open-note-menu"]').first().click(); await page.getByRole('menuitem', { name: 'Name speakers' }).click(); await page.locator('#spk-spk2').fill('Lan'); await page.locator('#spk-spk3').fill('Hùng'); await page.locator('.modal [data-action="speakers-save"]').click();
  await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).profiles.map((p: any) => p.name).sort()).toEqual(['Hùng', 'Lan']); expect(statSync(file).mode & 0o777).toBe(0o600);

  // Cuộc họp sau: cùng hai giọng, nói theo thứ tự ngược lại
  heard(5, 3); const second = await meeting(page, false); const n = await noteOf(page, second);
  expect(n.speakers).toMatchObject({ spk2: 'Hùng', spk3: 'Lan' }); await expect(page.locator('.t-line .t-who strong')).toHaveText(['Hùng', 'Lan']); await expect(page.locator('.t-line .t-guess')).toHaveText(['suggested', 'suggested']);
  // Xác nhận một, bỏ một
  await page.locator('.t-line .t-spk').first().click(); await page.getByRole('menuitem', { name: 'Yes, this is Hùng' }).click(); await expect(page.locator('.t-line .t-guess')).toHaveCount(1);
  await page.locator('.t-line .t-spk').nth(1).click(); await page.getByRole('menuitem', { name: 'Not Lan' }).click(); await expect(page.locator('.t-line .t-guess')).toHaveCount(0);
  await expect.poll(() => Object.fromEntries(JSON.parse(readFileSync(file, 'utf8')).profiles.map((p: any) => [p.name, p.samples.length]))).toEqual({ Lan: 1, 'Hùng': 2 });

  // Ghi đè bằng cuộc họp khác: người thứ nhất là Lan, người thứ hai chưa ai đặt tên. Tên "Hùng" đã xác nhận ở bản ghi cũ không sang bản ghi mới, mẫu còn nguyên
  heard(3, 7); const was = (await noteOf(page, second)).audio.id; await page.locator('#view [data-action="rec-start"]').first().click(); await expect(page.locator('.modal #modal-title')).toHaveText('Replace the old recording?'); await page.locator('[data-action="confirm-ok"]').click();
  await waitRecording(page); await recordFor(page, 5); await page.locator('[data-action="rec-stop"]').first().click(); await expect(page.locator('.modal #modal-title')).toHaveText('Review recording', { timeout: 15_000 }); await page.locator('.modal [data-action="review-save"][data-then="none"]').click();
  await expect.poll(async () => { const x = await noteOf(page, second); return x.audio?.id !== was && x.diarized === x.audio?.id; }, { timeout: 30_000 }).toBe(true); await expect(page.locator('.t-line .t-who strong')).toHaveText(['Lan', 'Other side 2']); await expect(page.locator('.t-line .t-guess')).toHaveText(['suggested']);
  expect(Object.fromEntries(JSON.parse(readFileSync(file, 'utf8')).profiles.map((p: any) => [p.name, p.samples.length]))).toEqual({ Lan: 1, 'Hùng': 2 });

  // Embedding chỉ có trong voices.json: không trong ghi chú, cài đặt (nguồn của file sao lưu) hay log
  const v = String(JSON.parse(readFileSync(file, 'utf8')).profiles[0].samples[0].embedding[3]);
  const texts = [JSON.stringify(await page.evaluate(() => ({ ...localStorage, notes: (window as any).tawny.notes.load() }))), JSON.stringify(await page.evaluate(() => (window as any).tawny.voices.state())), ...['logs', 'notes'].flatMap(d => (existsSync(path.join(userData, d)) ? readdirSync(path.join(userData, d), { recursive: true }) as string[] : []).map(f => path.join(userData, d, f)).filter(f => statSync(f).isFile()).map(f => readFileSync(f, 'utf8')))];
  expect(readFileSync(file, 'utf8')).toContain(v); for (const t of texts) { expect(t).not.toContain(v); expect(t).not.toContain('"embedding"'); }

  // Tắt: hỏi, đồng ý thì file mất
  await page.evaluate(() => { location.hash = '#/settings'; }); await expect(page.locator('.voice-list li')).toHaveCount(2); await page.locator('#voices-box label.switch').click(); await page.locator('[data-action="confirm-ok"]').click(); await expect.poll(() => existsSync(file)).toBe(false);
  // Bật lại rồi Xoá toàn bộ: file mất
  await page.locator('#voices-box label.switch').click(); await expect.poll(() => existsSync(file)).toBe(true); await page.locator('[data-action="wipe-all"]').click(); await page.locator('[data-action="confirm-ok"]').click(); await expect.poll(() => existsSync(file), { timeout: 15_000 }).toBe(false);
});
