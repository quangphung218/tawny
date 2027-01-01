import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, launchApp, quitLog, removeTempDir } from './launch';

/* #198 Cài đặt › Updates trên macOS: tải nền có %, kiểm, "Restart to update", cài lúc thoát. Feed giả trên 127.0.0.1
   (TAWNY_UPDATE_FEED, provider generic của electron-updater) phát latest-mac.yml và zip của một bundle giả ký ad-hoc.
   TAWNY_UPDATE_TARGET là bundle "đang cài" giả trong thư mục tạm: app không bao giờ thay Electron.app trong node_modules.
   latest-mac.yml ký Ed25519 bằng khoá thử sinh lúc chạy; TAWNY_UPDATE_PUBKEY đưa khoá công khai thử cho app (#198 phần 2).
   Chỉ macOS: cần ditto, codesign, plutil thật. */
test.skip(process.platform !== 'darwin', 'bộ cài riêng chỉ có trên macOS');
test.describe.configure({ mode: 'serial' });

const VERSION = '99.0.0';
const ZIP_NAME = `Tawny-${VERSION}-mac-arm64.zip`;
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-upd-'));
let zip: Buffer;
let server: Server; let feed = '';
/** Kiểu phát của feed cho test đang chạy */
const mode = { sha: '', dropFirst: 0, sig: 'ok' as 'ok' | 'none' | 'other' };
const key = generateKeyPairSync('ed25519');
const otherKey = generateKeyPairSync('ed25519');
const PUBKEY = key.publicKey.export({ type: 'spki', format: 'pem' }) as string;
const env = (target: string) => ({ TAWNY_UPDATE_FEED: feed, TAWNY_UPDATE_TARGET: target, TAWNY_UPDATE_PUBKEY: PUBKEY });
const hits: string[] = [];

/** Bundle giả: Info.plist có bundle id của Tawny và phiên bản, ký ad-hoc */
function fakeApp(parent: string, version: string) {
  const app = path.join(parent, 'Tawny.app');
  mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
  writeFileSync(path.join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>app.tawny.desktop</string><key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleExecutable</key><string>Tawny</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`);
  writeFileSync(path.join(app, 'Contents', 'MacOS', 'Tawny'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  // Đủ lớn (không nén được) để thấy % tăng dần
  writeFileSync(path.join(app, 'Contents', 'Resources', 'data.bin'), randomBytes(3_000_000));
  writeFileSync(path.join(app, 'Contents', 'Resources', 'version.txt'), version);
  execFileSync('/usr/bin/codesign', ['-s', '-', '--force', app]);
  return app;
}
const yml = (sha: string) => `version: ${VERSION}\nfiles:\n  - url: ${ZIP_NAME}\n    sha512: ${sha}\n    size: ${zip.length}\npath: ${ZIP_NAME}\nsha512: ${sha}\nreleaseDate: '2026-12-09T00:00:00.000Z'\n`;

test.beforeAll(async () => {
  const src = fakeApp(path.join(tmp, 'build'), VERSION);
  const zipPath = path.join(tmp, ZIP_NAME);
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', src, zipPath]);
  zip = readFileSync(zipPath);
  server = createServer((req, res) => {
    const p = new URL(req.url || '/', 'http://x').pathname;
    hits.push(p);
    const body = Buffer.from(yml(mode.sha || createHash('sha512').update(zip).digest('base64')));
    if (p === '/latest-mac.yml') { res.writeHead(200, { 'Content-Type': 'text/yaml' }); res.end(body); return; }
    // Chữ ký của đúng byte vừa phát (mode.sha đổi nội dung); none: release không có .sig; other: ký bằng khoá khác
    if (p === '/latest-mac.yml.sig' && mode.sig !== 'none') { res.writeHead(200); res.end(sign(null, body, (mode.sig === 'other' ? otherKey : key).privateKey).toString('base64')); return; }
    if (p !== '/' + ZIP_NAME) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Length': zip.length });
    // Mạng đứt giữa chừng ở lượt tải đầu
    const drop = mode.dropFirst > 0 && mode.dropFirst--;
    let i = 0;
    const tick = () => {
      if (res.destroyed) return;
      if (drop && i > zip.length / 2) { res.destroy(); return; }
      if (i >= zip.length) { res.end(); return; }
      res.write(zip.subarray(i, i + 64_000)); i += 64_000; setTimeout(tick, 30);
    };
    tick();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  feed = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
test.afterAll(() => { server?.close(); removeTempDir(tmp); });

/** Bundle "đang cài" giả (bản cũ) trong thư mục riêng của test */
function installed(name: string) {
  const apps = path.join(tmp, name, 'Applications');
  mkdirSync(path.join(apps, 'Tawny.app', 'Contents', 'MacOS'), { recursive: true });
  writeFileSync(path.join(apps, 'Tawny.app', 'Contents', 'version.txt'), 'old');
  return path.join(apps, 'Tawny.app');
}
async function openUpdates(page: Page) {
  await page.evaluate(() => { location.hash = '#/settings'; });
  await expect(page.locator('#s-updates')).toBeVisible();
}
const section = (page: Page) => page.locator('#s-updates');

test('có bản mới: tải có %, kiểm, Restart to update; thoát không bấm Restart thì cài lúc thoát', async () => {
  mode.sha = ''; mode.dropFirst = 0; mode.sig = 'ok';
  const target = installed('ok');
  const run = await launchApp({ env: env(target) });
  const work = path.join(run.userData, 'tawny-updater');
  try {
    const page = run.page;
    await openUpdates(page);
    // Ghi lại mọi câu trạng thái để thấy % giữa chừng
    await page.evaluate(() => {
      const seen: string[] = ((window as any).__updSeen = []);
      new MutationObserver(() => { const t = document.querySelector('#s-updates')?.textContent || ''; if (seen.at(-1) !== t) seen.push(t); })
        .observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await section(page).locator('[data-action="updates-check"]').click();
    await expect(section(page).locator('[data-action="updates-restart"]')).toBeVisible({ timeout: 30_000 });
    await expect(section(page)).toContainText(`Version ${VERSION} is ready to install`);
    await expect(section(page)).toContainText('macOS can ask again');
    const seen: string[] = await page.evaluate(() => (window as any).__updSeen);
    const pct = seen.map(t => /Downloading version 99\.0\.0… (\d+)%/.exec(t)?.[1]).filter(Boolean).map(Number);
    expect(pct.length, seen.join(' | ')).toBeGreaterThan(1);
    expect(pct).toEqual([...pct].sort((a, b) => a - b));
    expect(seen.some(t => t.includes(`Verifying version ${VERSION}`))).toBe(true);
    // Không mở trình duyệt, chỉ gọi feed loopback
    expect(hits).toContain('/' + ZIP_NAME);
    expect(existsSync(path.join(work, 'staged', 'Tawny.app'))).toBe(true);
    expect(readFileSync(path.join(target, 'Contents', 'version.txt'), 'utf8')).toBe('old');
  } finally { await closeApp(run.app, { userData: run.userData }); }
  // Script cài chạy sau khi app thoát: bản mới vào đúng chỗ, bản cũ ở cạnh tới khi bản mới chạy
  await expect.poll(() => existsSync(path.join(work, 'result')) ? readFileSync(path.join(work, 'result'), 'utf8').trim() : '', { timeout: 15_000 }).toBe(`ok:${VERSION}`);
  expect(readFileSync(path.join(target, 'Contents', 'Resources', 'version.txt'), 'utf8')).toBe(VERSION);
  expect(readFileSync(path.join(path.dirname(target), '.Tawny.app.tawny-old', 'Contents', 'version.txt'), 'utf8')).toBe('old');
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', target]);
  removeTempDir(run.userData);
});

/* Chromium đứng ở bước đóng cửa sổ sau khi will-quit đã mở script cài (#137, electron/quit-guard.ts): app bị buộc thoát, script cài phải chạy tiếp.
   Không bấm Restart: script mở bundle giả bằng `open`, và bundle giả có cùng bundle id với Tawny thật trên máy. */
test('GPU process không trả lời lúc thoát: app vẫn thoát trong 15 giây, bản mới vẫn được cài', async () => {
  test.setTimeout(90_000);
  mode.sha = ''; mode.dropFirst = 0; mode.sig = 'ok';
  const target = installed('gpu');
  const run = await launchApp({ env: env(target) });
  const proc = run.app.process(); let gpu = 0;
  try {
    await openUpdates(run.page);
    await section(run.page).locator('[data-action="updates-check"]').click();
    await expect(section(run.page).locator('[data-action="updates-restart"]')).toBeVisible({ timeout: 30_000 });
    gpu = await run.app.evaluate(({ app }) => app.getAppMetrics().find(m => m.type === 'GPU')!.pid);
    process.kill(gpu, 'SIGSTOP');
    void run.app.close().catch(() => {});
    await expect.poll(() => proc.exitCode !== null || !!proc.signalCode, { message: 'app không thoát trong 15 giây', timeout: 15_000 }).toBe(true);
    expect(quitLog(run.userData)).toMatch(/main thread blocked, killing the app/);
  } finally { for (const p of [gpu, proc.exitCode === null && !proc.signalCode ? proc.pid! : 0]) if (p) try { process.kill(p, 'SIGKILL'); } catch { /* đã thoát */ } }
  const result = path.join(run.userData, 'tawny-updater', 'result');
  await expect.poll(() => existsSync(result) ? readFileSync(result, 'utf8').trim() : '', { timeout: 15_000 }).toBe(`ok:${VERSION}`);
  expect(readFileSync(path.join(target, 'Contents', 'Resources', 'version.txt'), 'utf8')).toBe(VERSION);
  removeTempDir(run.userData);
});

test('sha512 sai: không cài, báo lỗi kiểm tra kèm Retry và Release page', async () => {
  mode.sha = createHash('sha512').update('other').digest('base64'); mode.dropFirst = 0; mode.sig = 'ok';
  const target = installed('bad-sha');
  const run = await launchApp({ env: env(target) });
  const work = path.join(run.userData, 'tawny-updater');
  try {
    await openUpdates(run.page);
    await section(run.page).locator('[data-action="updates-check"]').click();
    await expect(section(run.page)).toContainText(`Version ${VERSION} failed verification and was not installed.`, { timeout: 30_000 });
    await expect(section(run.page).locator('[data-action="updates-check"]')).toHaveText(/Retry/);
    await expect(section(run.page).locator('[data-action="updates-download"]')).toHaveText(/Release page/);
    await expect(section(run.page).locator('[data-action="updates-restart"]')).toHaveCount(0);
  } finally { await run.close(); }
  // Thoát cũng không cài gì
  await new Promise(r => setTimeout(r, 1500));
  expect(existsSync(path.join(work, 'result'))).toBe(false);
  expect(readFileSync(path.join(target, 'Contents', 'version.txt'), 'utf8')).toBe('old');
});

/* Đóng app ở afterEach: Playwright cho afterEach hạn riêng, không tính vào 30 giây của thân test. Trên CI (run 53099805991) thân test xong ở giây 18, app
   không thoát (#137) và finally chờ nó tới hết giờ của test. App tự buộc thoát sau 10 giây (electron/main.ts QUIT_LIMIT_MS), nên sau 15 giây không còn gì
   để chờ: closeApp kill app và ghi cảnh báo. Test này không kiểm gì sau khi thoát; lần thoát do quit-deadline.spec.ts kiểm. */
let toClose: Awaited<ReturnType<typeof launchApp>> | null = null;
test.afterEach(async () => { const run = toClose; toClose = null; if (run) { await closeApp(run.app, { ms: 15_000, userData: run.userData }); removeTempDir(run.userData); } });

test('mạng đứt lúc tải: báo lỗi mạng kèm Retry; Retry tải lại từ đầu tới Restart to update', async () => {
  mode.sha = ''; mode.dropFirst = 1; mode.sig = 'ok';
  const target = installed('drop');
  const run = toClose = await launchApp({ env: env(target) });
  await openUpdates(run.page);
  await section(run.page).locator('[data-action="updates-check"]').click();
  await expect(section(run.page)).toContainText(`Couldn’t download version ${VERSION}`, { timeout: 30_000 });
  await section(run.page).locator('[data-action="updates-check"]', { hasText: 'Retry' }).click();
  await expect(section(run.page).locator('[data-action="updates-restart"]')).toBeVisible({ timeout: 30_000 });
});

for (const [sig, what] of [['none', 'release không có latest-mac.yml.sig'], ['other', 'latest-mac.yml ký bằng khoá khác']] as const) {
  test(`${what}: không tải zip, không cài; báo lý do chữ ký, Release page là nút chính, Check now`, async () => {
    mode.sha = ''; mode.dropFirst = 0; mode.sig = sig;
    const target = installed(`sig-${sig}`);
    const zipHits = hits.filter(h => h === '/' + ZIP_NAME).length;
    const run = await launchApp({ env: env(target) });
    const work = path.join(run.userData, 'tawny-updater');
    try {
      await openUpdates(run.page);
      await section(run.page).locator('[data-action="updates-check"]').click();
      await expect(section(run.page)).toContainText(`Version ${VERSION} has no valid Tawny update signature, so it was not installed.`, { timeout: 30_000 });
      await expect(section(run.page).locator('[data-action="updates-download"]')).toHaveText(/Release page/);
      await expect(section(run.page).locator('[data-action="updates-download"]')).toHaveClass(/btn-primary/);
      await expect(section(run.page).locator('[data-action="updates-check"]')).toHaveText(/Check now/);
      await expect(section(run.page).locator('[data-action="updates-restart"]')).toHaveCount(0);
      expect(hits).toContain('/latest-mac.yml.sig');
      expect(hits.filter(h => h === '/' + ZIP_NAME).length).toBe(zipHits);
    } finally { await run.close(); }
    await new Promise(r => setTimeout(r, 1500));
    expect(existsSync(path.join(work, 'result'))).toBe(false);
    expect(existsSync(path.join(work, 'staged'))).toBe(false);
    expect(readFileSync(path.join(target, 'Contents', 'version.txt'), 'utf8')).toBe('old');
  });
}
