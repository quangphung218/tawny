import { skipSetupSteps } from '../onboard-steps';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { assertTempUserData } from '../electron/launch';

/* Hạ tầng bộ QA (docs/qa/test-plan.md): mở app Electron thật với thư mục dữ liệu riêng, mở lại cùng dữ liệu,
   tắt ngang (SIGKILL), ghi file tải về, whisper-server và Ollama giả. dist/ và dist-electron/ do global-setup.ts dựng. */

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const STORE_KEY = 'tawny-v1';
export const FAKE_MEDIA_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

/** Lỗi sản phẩm đã biết: test giữ đỏ (expected fail). Mã QA-NNN ở docs/qa/bugs.md; P28-xx, NAVI-n là mã gốc của lỗi đã ghi trước đợt QA này, giữ làm định danh. */
export function knownBug(id: string) {
  test.info().annotations.push({ type: 'knownBug', description: id });
  test.fail(true, `knownBug ${id}`);
}

export interface Download { name: string; file: string }
export interface LaunchOpts {
  /** 'ui': qua onboarding bằng giao diện với tên `name`; 'skip': đặt onboarded như người đã dùng; 'none': dừng ở onboarding */
  onboard?: 'ui' | 'skip' | 'none';
  name?: string;
  /** Gộp sâu vào state.settings sau onboarding (chỉ với 'skip') */
  settings?: Record<string, any>;
  env?: Record<string, string>;
  args?: string[];
}

function merge(dst: Record<string, any>, src: Record<string, any>) {
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) { if (!dst[k] || typeof dst[k] !== 'object') dst[k] = {}; merge(dst[k], v); } else dst[k] = v;
  }
  return dst;
}

/** Một lần dùng app của người dùng: giữ thư mục dữ liệu qua các lần mở lại */
export class QaApp {
  app!: ElectronApplication;
  page!: Page;
  readonly userData = mkdtempSync(path.join(tmpdir(), 'tawny-qa-'));
  readonly downloadDir = path.join(this.userData, '..', path.basename(this.userData) + '-dl');
  readonly downloads: Download[] = [];
  readonly pageErrors: string[] = [];
  private opts: LaunchOpts = {};

  static async open(opts: LaunchOpts = {}) { const q = new QaApp(); q.opts = opts; await q.start(true); return q; }

  private async start(first: boolean, onboarding: boolean | 'any' = false) {
    const o = this.opts;
    this.app = await electron.launch({
      args: ['--use-mock-keychain', ...FAKE_MEDIA_ARGS, ...(o.args || []), ROOT], cwd: ROOT,
      env: { ...process.env, TAWNY_USER_DATA: this.userData, VITE_DEV_SERVER_URL: '', TAWNY_WHISPER_BIN: 'off', ...o.env } as Record<string, string>,
    });
    await assertTempUserData(this.app);
    this.page = await this.app.firstWindow();
    this.page.on('pageerror', e => this.pageErrors.push(e.message));
    mkdirSync(this.downloadDir, { recursive: true });
    // Thay hộp Lưu của macOS: ghi lại tên file app đề xuất và lưu vào thư mục tạm
    await this.app.evaluate(({ session }, dir) => {
      (globalThis as any).__qaDownloads = [];
      session.defaultSession.on('will-download', (_e, item) => {
        const name = item.getFilename(); const file = dir + '/' + Date.now() + '-' + name;
        item.setSavePath(file);
        item.once('done', () => (globalThis as any).__qaDownloads.push({ name, file }));
      });
    }, this.downloadDir);
    await this.page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
    if (!first) {
      if (onboarding === 'any') await expect(this.page.locator('#view h1, #onboard-root h1').first()).toBeVisible({ timeout: 15_000 });
      else if (onboarding) await expect(this.page.locator('#onboard-root')).toContainText('Bước 1 / 2');
      else await this.ready();
      return;
    }
    if (o.onboard === 'none') return;
    if (o.onboard === 'ui') { await this.onboardUi(o.name ?? 'Nguyễn Thị Hương'); }
    else {
      await this.page.evaluate(({ k, patch, name }) => {
        const s = JSON.parse(localStorage.getItem(k) as string);
        s.settings.onboarded = true; s.settings.name = name; s.settings.policyAccepted = { at: Date.now(), version: 1 };
        const m = (d: any, src: any) => { for (const key of Object.keys(src)) { const v = src[key]; if (v && typeof v === 'object' && !Array.isArray(v)) { if (!d[key] || typeof d[key] !== 'object') d[key] = {}; m(d[key], v); } else d[key] = v; } };
        m(s.settings, patch);
        localStorage.setItem(k, JSON.stringify(s));
      }, { k: STORE_KEY, patch: o.settings || {}, name: o.name ?? 'Nguyễn Thị Hương' });
      await this.page.reload();
    }
    await this.ready();
  }

  async ready() { await expect(this.page.locator('#view h1, #view h2').first()).toBeVisible({ timeout: 15_000 }); }

  async onboardUi(name: string) {
    const p = this.page;
    await p.locator('#ob-name').fill(name);
    await p.locator('[data-form="ob-name"] button[type="submit"]').click();
    await p.locator('#ob-agree-field label.check').click();
    await expect(p.locator('#ob-agree')).toBeChecked();
    await skipSetupSteps(p);
  }

  /** Thoát êm như ⌘Q (before-quit chạy) rồi mở lại cùng dữ liệu */
  async quitAndReopen({ onboarding = false } = {}) {
    await this.app.evaluate(({ app }) => app.quit()).catch(() => {});
    await this.app.waitForEvent('close', { timeout: 15_000 }).catch(() => {});
    await this.start(false, onboarding);
  }

  /** Tắt ngang như Force Quit, hết pin: SIGKILL tiến trình chính rồi mở lại cùng dữ liệu */
  async killAndReopen() {
    const pid = this.app.process().pid!;
    const closed = this.app.waitForEvent('close').catch(() => {});
    process.kill(pid, 'SIGKILL');
    await closed;
    // Mất dữ liệu nặng thì app mở ra màn chào lần đầu: chấp nhận cả hai để test đỏ ở bước kiểm dữ liệu, không ở đây
    await this.start(false, 'any');
  }

  /** Các file đã tải về từ lúc mở app lần này */
  async downloaded(): Promise<Download[]> { return this.app.evaluate(() => (globalThis as any).__qaDownloads); }

  store() { return this.page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY); }
  note(id: string) { return this.page.evaluate(({ k, id }) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id), { k: STORE_KEY, id }); }
  noteByTitle(title: string) { return this.page.evaluate(({ k, t }) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.title === t), { k: STORE_KEY, t: title }); }
  currentNoteId() { return this.page.evaluate(() => location.hash.replace(/^#\/note\//, '').split('?')[0]); }
  go(hash: string) { return this.page.evaluate(h => { location.hash = h; }, hash); }

  async close() {
    // Test đỏ (kể cả knownBug): đính kèm ảnh màn hình lúc đó làm bằng chứng
    const info = test.info();
    if (info.status !== 'passed' || info.annotations.some(a => a.type === 'knownBug')) {
      const file = info.outputPath('man-hinh-cuoi.png');
      if (await this.page.screenshot({ path: file }).then(() => true, () => false)) await info.attach('man-hinh-cuoi', { path: file, contentType: 'image/png' });
    }
    // Còn đang ghi thì dừng như người dùng, để ⌘Q không vướng hộp hỏi và beforeunload
    const stop = this.page.locator('[data-action="rec-stop"]').first();
    if (await stop.isVisible().catch(() => false)) {
      await stop.click().catch(() => {});
      await expect(stop).toHaveCount(0, { timeout: 5_000 }).catch(() => {});
    }
    // Vẫn đang ghi thì ⌘Q mở hộp "Ở lại / Vẫn đóng" của macOS (chặn đồng bộ): quá 10 giây thì tắt hẳn
    const pid = this.app.process().pid;
    const closed = await Promise.race([this.app.close().then(() => true, () => true), new Promise<boolean>(r => setTimeout(() => r(false), 10_000))]);
    if (!closed && pid) { try { process.kill(pid, 'SIGKILL'); } catch { /* đã tắt */ } }
    rmSync(this.userData, { recursive: true, force: true });
    rmSync(this.downloadDir, { recursive: true, force: true });
  }
}

/* ---------- Thao tác hay dùng ---------- */

/** Thanh bên › Ghi chú mới, gõ tiêu đề. Trả id. */
export async function newNote(q: QaApp, title: string) {
  const p = q.page;
  await p.locator('#sidebar a[href="#/new"]').click();
  await expect(p).toHaveURL(/#\/note\/n-/);
  const input = p.locator('#note-title-input');
  await expect(input).toBeFocused();
  await input.fill(title);
  await expect.poll(async () => (await q.note(await q.currentNoteId()))?.title).toBe(title);
  return q.currentNoteId();
}

/** Gõ thêm vào cuối ô ghi chú tay như người dùng (từng phím) */
export async function typeNotes(q: QaApp, text: string) {
  const area = q.page.locator('#notes-area');
  await area.click();
  await q.page.keyboard.press('Meta+End');
  await q.page.keyboard.type(text);
}

/** Đang ở hộp Kiểm tra trước khi ghi: tích đã báo, Bắt đầu ghi, chờ hết đếm ngược */
export async function passPrecheck(p: Page) {
  await expect(p.locator('.modal #modal-title')).toHaveText('Kiểm tra trước khi ghi');
  await p.locator('#pc-consent-field label.check').click();
  await expect(p.locator('#pc-consent')).toBeChecked();
  await p.locator('[data-action="pc-start"]').click();
  await expect(p.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(p.locator('.countdown')).toHaveCount(0);
}

export async function recordFor(p: Page, sec: number) {
  await expect.poll(async () => {
    const t = (await p.locator('[data-rec-timer]').first().textContent()) || '00:00';
    const [m, s] = t.split(':').map(Number); return m * 60 + s;
  }, { timeout: (sec + 10) * 1000 }).toBeGreaterThanOrEqual(sec);
}

/** Đọc giây từ đồng hồ ghi */
export async function timerSec(p: Page) {
  const t = (await p.locator('[data-rec-timer]').first().textContent()) || '00:00';
  const [m, s] = t.split(':').map(Number); return m * 60 + s;
}

/* ---------- whisper-server giả ---------- */

/** whisper-server giả: FAKE_WHISPER_MODE ok | fail (500) | slow (20 giây). Trả env cho QaApp. */
export function fakeWhisperEnv(mode: 'ok' | 'fail' | 'slow' = 'ok') {
  const dir = mkdtempSync(path.join(tmpdir(), 'tawny-qa-whisper-'));
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper.mjs')}" "$@"\n`, { mode: 0o755 });
  const model = path.join(dir, 'ggml-test.bin'); writeFileSync(model, 'fake model');
  return { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_MODE: mode };
}
export const WHISPER_TEXT = ['Xin chào mọi người, hôm nay mình chốt ngân sách quý IV.', 'Chị Hương gửi báo cáo trước thứ Sáu nhé.'];

/* ---------- Ollama giả ---------- */

export type OllamaMode = 'ok' | 'no-models' | 'missing-model' | 'bad-json' | 'down';
export const OLLAMA_MODELS = ['qwen2.5:7b', 'llama3.1:8b'];
export const QA_SUMMARY = {
  tong_quan: 'Nhóm chốt ngân sách quý IV là 1,2 tỷ đồng.',
  diem_chinh: ['[00:01] Chốt ngân sách quý IV'],
  quyet_dinh: ['Ngân sách quý IV: 1,2 tỷ đồng'],
  viec_can_lam: [{ viec: 'Gửi báo cáo ngân sách', nguoi: 'Hương', han: 'thứ Sáu' }],
  cau_hoi: [],
  thu_muc: '',
};

/** Ollama giả là server HTTP thật trên 127.0.0.1 (app desktop gọi qua tiến trình chính). Đổi `mode` giữa chừng được. */
export class FakeOllama {
  mode: OllamaMode = 'ok';
  calls: string[] = [];
  private server!: Server;
  base = '';
  static async start(mode: OllamaMode = 'ok') {
    const o = new FakeOllama(); o.mode = mode;
    o.server = createServer(async (req, res) => {
      o.calls.push(`${req.method} ${req.url}`);
      for await (const _ of req) { /* đọc hết body */ }
      if (o.mode === 'down') { req.socket.destroy(); return; }
      if (req.method === 'GET' && req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: o.mode === 'no-models' ? [] : OLLAMA_MODELS.map(name => ({ name })) }));
        return;
      }
      if (req.method === 'POST' && req.url === '/api/chat') {
        if (o.mode === 'missing-model') { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: `model "${OLLAMA_MODELS[0]}" not found, try pulling it first` })); return; }
        const content = o.mode === 'bad-json' ? 'Xin lỗi, tôi không hiểu yêu cầu.' : JSON.stringify(QA_SUMMARY);
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.write(JSON.stringify({ model: OLLAMA_MODELS[0], message: { role: 'assistant', content }, done: false }) + '\n');
        res.end(JSON.stringify({ model: OLLAMA_MODELS[0], message: { role: 'assistant', content: '' }, done: true }) + '\n');
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise<void>(r => o.server.listen(0, '127.0.0.1', () => r()));
    o.base = `http://127.0.0.1:${(o.server.address() as AddressInfo).port}`;
    return o;
  }
  /** Cài đặt như người dùng đã Kết nối Ollama này và Lưu model đầu */
  ready() {
    const st = { ok: true, models: OLLAMA_MODELS, at: Date.now() };
    return { ai: { llm: { provider: 'ollama', model: OLLAMA_MODELS[0], endpoint: this.base }, profiles: { ollama: { model: OLLAMA_MODELS[0], endpoint: this.base } }, pstatus: { ollama: st }, status: { llm: st } } };
  }
  stop() { return new Promise(r => this.server.close(r)); }
}

/** Chặn mạng ra ngoài máy ở tiến trình chính: chỉ 127.0.0.1/localhost và file: đi qua. Trả hàm đọc các host đã bị chặn. */
export async function goOffline(q: QaApp) {
  await q.app.evaluate(({ net }) => {
    const real = net.fetch.bind(net); const hosts: string[] = []; (globalThis as any).__blockedHosts = hosts;
    net.fetch = ((url: string, init?: RequestInit) => {
      const u = new URL(String(url));
      if (!/^https?:$/.test(u.protocol) || u.hostname === '127.0.0.1' || u.hostname === 'localhost') return real(url, init);
      hosts.push(u.hostname);
      return Promise.reject(new TypeError('net::ERR_INTERNET_DISCONNECTED'));
    }) as typeof net.fetch;
  });
  return () => q.app.evaluate(() => (globalThis as any).__blockedHosts as string[]);
}

export { merge };
