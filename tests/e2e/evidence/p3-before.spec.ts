import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, INTERVIEW_TITLE, recordFor, recordFromHome } from '../recording/helpers';
import { ROOT, STORE_KEY, todayAt } from '../electron/launch';

/* Ảnh hiện trạng P3 (docs/p3-evidence/README.md): chụp bản Electron TRƯỚC khi sửa, mỗi ảnh có khung đỏ quanh phần tử lỗi.
   Nhánh này đã có các bản sửa P3, nên spec lấy mã nguồn ở commit trước P3 (P3_BEFORE_REF, mặc định main lúc khảo sát)
   bằng git archive vào thư mục tạm, build dist/ và dist-electron/ ở đó rồi mở Electron từ thư mục ấy.
   launchApp (electron/launch.ts) cố định ROOT và bỏ qua onboarding, nên ở đây mở app theo cùng cách nhưng với thư mục cũ.
   Chỉ chạy khi gọi đích danh: P3_EVIDENCE=1 npx playwright test tests/e2e/evidence/p3-before.spec.ts */

test.skip(!process.env.P3_EVIDENCE, 'Chỉ chạy khi đặt P3_EVIDENCE=1');
test.describe.configure({ mode: 'serial' });

const REF = process.env.P3_BEFORE_REF || '9f100367be64e1ca0afac030048712a4bf14a8cf';
const OUT = path.join(ROOT, 'docs', 'p3-evidence');
const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-p3-before-'));
const OLD = path.join(tmp, 'app');
let bin: string;
let model: string;
/** Cổng không có gì lắng nghe: giống máy chưa chạy Ollama, kể cả khi máy test có Ollama ở 11434 */
let deadLLM: string;

interface Opened { app: ElectronApplication; page: Page; userData: string }
let run: Opened | undefined;
let noteId: string;

async function freePort() {
  const s = createServer();
  await new Promise<void>(r => s.listen(0, '127.0.0.1', () => r()));
  const port = (s.address() as AddressInfo).port;
  await new Promise(r => s.close(r));
  return port;
}

/** Mở bản cũ với dữ liệu trống, qua onboarding bằng giao diện với tên `name`. `now`: đóng băng giờ từ lần tải lại sau onboarding. */
async function openOld(name: string, now?: Date): Promise<Opened> {
  const userData = mkdtempSync(path.join(tmp, 'user-'));
  const env = { ...process.env, CU_NOT_USER_DATA: userData, VITE_DEV_SERVER_URL: '', CU_NOT_WHISPER_BIN: bin, CU_NOT_WHISPER_MODEL: model } as Record<string, string>;
  const app = await electron.launch({ args: ['--use-mock-keychain', ...FAKE_MEDIA_ARGS, OLD], cwd: OLD, env });
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  const page = await app.firstWindow();
  await page.locator('#ob-name').fill(name);
  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  await page.locator('#ob-agree-field label.check').click();
  await expect(page.locator('#ob-agree')).toBeChecked();
  await page.locator('[data-action="ob-finish"]').click();
  await expect(page.locator('#home-title')).toContainText(name);
  // Model tóm tắt: Ollama ở cổng không ai nghe (không giả /api/chat)
  await page.evaluate(([k, base]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'ollama', model: 'qwen2.5:7b', endpoint: base };
    s.settings.ai.profiles = { ...s.settings.ai.profiles, ollama: { ...(s.settings.ai.profiles || {}).ollama, endpoint: base } };
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, deadLLM]);
  if (now) await app.context().clock.setFixedTime(now);
  await page.reload();
  await expect(page.locator('#home-title')).toBeVisible();
  return { app, page, userData };
}

/** Vẽ khung đỏ đè lên các phần tử lỗi (lớp phủ position:fixed nên không bị overflow của khung cha cắt) rồi chụp ảnh */
async function shoot(page: Page, targets: Locator[], file: string) {
  for (const t of targets) await expect(t).toBeVisible();
  await targets[0].scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelectorAll('.p3-evidence-box').forEach(b => b.remove()));
  for (const t of targets) {
    await t.evaluate(el => {
      const r = el.getBoundingClientRect(); const pad = 4;
      const box = document.createElement('div');
      box.className = 'p3-evidence-box';
      Object.assign(box.style, {
        position: 'fixed', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
        border: '4px solid #e00', borderRadius: '8px', boxSizing: 'border-box', pointerEvents: 'none', zIndex: '2147483647',
      });
      document.body.appendChild(box);
    });
  }
  await page.screenshot({ path: path.join(OUT, file) });
  await page.evaluate(() => document.querySelectorAll('.p3-evidence-box').forEach(b => b.remove()));
}

test.beforeAll(async () => {
  test.setTimeout(300_000);
  // Mã nguồn trước P3, dùng chung node_modules của repo
  mkdirSync(OLD);
  execSync(`git archive --format=tar ${REF} | tar -x -C "${OLD}"`, { cwd: ROOT, stdio: 'inherit' });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(OLD, 'node_modules'), 'dir');
  execSync(`"${path.join(ROOT, 'node_modules', '.bin', 'vite')}" build --logLevel warn`, { cwd: OLD, stdio: 'inherit' });
  execSync(`"${path.join(ROOT, 'node_modules', '.bin', 'tsc')}" -p electron`, { cwd: OLD, stdio: 'inherit' });
  mkdirSync(OUT, { recursive: true });

  // whisper-server giả như electron/whisper.spec.ts: tiến trình chính chạy thẳng file thực thi
  bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(ROOT, 'tests', 'e2e', 'electron', 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  model = path.join(tmp, 'ggml-test.bin');
  writeFileSync(model, 'fake model');
  deadLLM = `http://127.0.0.1:${await freePort()}`;

  run = await openOld('Quang');
});

test.afterAll(async () => {
  await run?.app.close().catch(() => {});
  rmSync(tmp, { recursive: true, force: true });
});

test('U1: xoá dữ liệu mẫu, ghi âm xong về Trang chủ thì Hôm nay báo lịch trống và Gần đây báo chưa có ghi chú', async () => {
  test.setTimeout(120_000);
  const { page } = run!;
  await page.locator('[data-action="sample-clear"]').click();
  await page.locator('#modal-root .modal-foot').getByRole('button', { name: 'Delete sample data' }).click();
  await expect(page.locator('[data-action="sample-clear"]')).toHaveCount(0);

  noteId = await recordFromHome(page);
  await recordFor(page, 3);
  await page.locator('[data-action="rec-stop"]').first().click();
  // Sau khi dừng: whisper giả tạo lời thoại, rồi tự tóm tắt bằng Ollama (không có) nên hiện hộp lỗi
  await expect(page.locator('#modal-root #modal-title')).toHaveText('Couldn\'t summarize', { timeout: 30_000 });
  await expect(page.locator('#recbar-root .recbar.is-proc')).toHaveCount(0);
  await page.locator('#modal-root [data-action="close-modal"]').first().click();
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);

  await page.locator('#sidebar .nav-item[href="#/home"]').click();
  const timeline = page.locator('#view .timeline .empty');
  const recent = page.locator('#view .home-grid .empty.empty-sm');
  await expect(timeline).toContainText('Nothing on your calendar today');
  await expect(recent).toContainText('No notes yet');
  await page.evaluate(() => document.querySelector('#view .home-grid')?.scrollIntoView({ block: 'start' }));
  await shoot(page, [timeline, recent], 'u1-home-thieu-ghi-chu-hom-nay.png');
});

test('F1: onboarding tên Quang nhưng lời thoại whisper ghi người nói là Tuấn Anh', async () => {
  const { page } = run!;
  await page.evaluate(id => { location.hash = '#/note/' + id; }, noteId);
  const list = page.locator('#transcript-list');
  if (!(await list.isVisible())) await page.locator('[data-action="editor-pane"][data-value="side"]').click();
  const who = page.locator('#transcript-list .t-who strong');
  await expect(who.first()).toBeVisible();
  await expect(who).toHaveText(['Alex Morgan', 'Alex Morgan']);
  await expect(page.locator('#transcript-list')).toContainText('Xin chào mọi người, mình bắt đầu nhé.');
  await shoot(page, [who.nth(0), who.nth(1)], 'f1-ten-tuan-anh.png');
});

test('U2: không có Ollama, bấm Tóm tắt thì hộp lỗi bảo chạy OLLAMA_ORIGINS dù là bản desktop', async () => {
  const { page } = run!;
  await page.locator('[data-action="enhance"]').first().click();
  await expect(page.locator('#modal-root #modal-title')).toHaveText('Couldn\'t summarize', { timeout: 30_000 });
  const code = page.locator('#modal-root code', { hasText: 'OLLAMA_ORIGINS' });
  await expect(page.locator('#modal-root')).toContainText('để trình duyệt gọi được');
  await shoot(page, [code], 'u2-loi-ollama-sai-huong-dan.png');
  await page.locator('#modal-root [data-action="close-modal"]').first().click();
});

test('U2: màn Ghi âm của bản desktop nói file lưu trong trình duyệt', async () => {
  const { page } = run!;
  await page.locator('#sidebar .nav-item[href="#/recordings"]').click();
  const line = page.locator('#view .screen-head p.muted', { hasText: 'Lưu trong trình duyệt' });
  await shoot(page, [line], 'u2-chu-trinh-duyet.png');
});

test('F3: 13:50 ngay sau onboarding hiện thẻ Sắp họp cho cuộc phỏng vấn mẫu', async () => {
  test.setTimeout(120_000);
  await run!.app.close();
  run = await openOld('Quang', todayAt(13, 50));
  const card = run.page.locator('#detect-root .detect-card');
  await expect(card).toContainText(`Sắp họp: ${INTERVIEW_TITLE}`, { timeout: 20_000 });
  await shoot(run.page, [card], 'f3-the-sap-hop-gia.png');
});
