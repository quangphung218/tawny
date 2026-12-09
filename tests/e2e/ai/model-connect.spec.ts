import { expect, test, type Page } from '@playwright/test';
import { OLLAMA, modal, openApp, settingsOf, toastWith } from './helpers';

/* Màn Model AI, khối Tóm tắt và hỏi đáp: kết nối thật nhà cung cấp đám mây qua tiến trình chính và các trường hợp biên.
   Bản desktop được giả bằng window.tawny (addInitScript): ai.connect trả kết quả theo kịch bản của từng ca,
   secrets chạy trong bộ nhớ (giữ qua tải lại trang bằng sessionStorage), http chuyển sang fetch để page.route bắt được.
   Không gọi mạng thật, không dùng key thật. */

type ConnectResult =
  | { ok: true; models: string[]; hint: string; stored: boolean }
  | { ok: false; kind: string; status?: number; hint: string };
type FakeOpts = { keys?: Record<string, string> };

const GEMINI = ['gemini-2.5-flash', 'gemini-2.5-pro'];
const OLD_MODEL = 'gemini-1.5-pro';
const OLD_KEY = 'AIza-test-old-0000-1111';
const NEW_KEY = 'AIza-test-new-2222-3333';
const BAD_KEY = 'AIza-test-bad-4444-5555';

/** Giả cầu nối preload của bản desktop (electron/preload.ts). Kết quả ai.connect lấy từ window.__cuNext. */
async function fakeDesktop(page: Page, opts: FakeOpts = {}) {
  await page.context().addInitScript((initial: Record<string, string>) => {
    const w = window as any;
    const KEYS = '__cuKeys';
    if (sessionStorage.getItem(KEYS) === null) sessionStorage.setItem(KEYS, JSON.stringify(initial));
    const keys = (): Record<string, string> => JSON.parse(sessionStorage.getItem(KEYS) || '{}');
    const put = (k: Record<string, string>) => sessionStorage.setItem(KEYS, JSON.stringify(k));
    const hint = (k: string) => '••••' + (k.length >= 8 ? k.slice(-4) : '');
    w.__cuCalls = []; w.__cuSecretCalls = []; w.__cuNext = null;
    w.tawny = {
      platform: 'darwin',
      whisper: null,
      askMicrophone: async () => true,
      http: {
        async fetch(_id: number, req: { url: string; method: string; headers: [string, string][]; body?: Uint8Array }, onBody: (ev: any) => void) {
          const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body as unknown as BodyInit | undefined });
          const buf = new Uint8Array(await r.arrayBuffer());
          setTimeout(() => { if (buf.length) onBody({ chunk: buf }); onBody({ done: true }); });
          return { status: r.status, statusText: r.statusText, headers: [...r.headers] };
        },
        abort() {},
      },
      ai: {
        // Như tiến trình chính: dùng key mới hoặc key đã lưu; key mới chỉ được lưu khi kết nối thành công
        async connect(provider: string, key?: string) {
          w.__cuCalls.push({ provider, key: key || '' });
          // Ca "Đang kiểm tra": chờ tới khi test gọi __cuRelease()
          if (w.__cuHold) await w.__cuHold;
          const k = key || keys()[provider];
          if (!k) return { ok: false, kind: 'nokey', hint: '' };
          const r = w.__cuNext || { ok: false, kind: 'net', hint: '' };
          if (r.ok && key) { const all = keys(); all[provider] = key; put(all); }
          return { ...r, hint: r.ok ? hint(k) : '' };
        },
      },
      secrets: {
        available: () => true,
        has: (id: string) => { const k = keys()[id]; return { has: !!k, hint: k ? hint(k) : '' }; },
        set: (id: string, value: string) => { w.__cuSecretCalls.push(['set', id]); const all = keys(); all[id] = value; put(all); return true; },
        delete: (id: string) => { w.__cuSecretCalls.push(['delete', id]); const all = keys(); delete all[id]; put(all); },
      },
    };
  }, opts.keys || {});
}
const nextConnect = (page: Page, r: ConnectResult) => page.evaluate(x => { (window as any).__cuNext = x; }, r);
const connectCalls = (page: Page) => page.evaluate(() => (window as any).__cuCalls as { provider: string; key: string }[]);
const secretCalls = (page: Page) => page.evaluate(() => (window as any).__cuSecretCalls as string[][]);
const storedKeys = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('__cuKeys') || '{}') as Record<string, string>);

const slot = (page: Page) => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');
const card = (page: Page, id: string) => slot(page).locator(`[data-action="ai-provider"][data-value="${id}"]`);
const badge = (page: Page) => slot(page).locator('.ai-slot-head .badge');
const connectBtn = (page: Page) => slot(page).locator('[data-action="ai-test"]');
const keyInput = (page: Page) => page.locator('#ai-llm-key');
const modelSel = (page: Page) => page.locator('select#ai-llm-model');
const modelBox = (page: Page) => page.locator('#ai-llm-model-cb');
const modelHint = (page: Page) => page.locator('#ai-llm-model-hint');
const formErr = (page: Page) => slot(page).locator('.ai-err[role="alert"]');
const pop = (page: Page) => page.locator('.sel-pop[role="listbox"]');

/** Cho phép model trên mạng để chọn Google không phải qua hộp tắt Chỉ trên máy */
const CLOUD_OK = { privacy: { localOnly: false } };
/** Đang dùng Google với OLD_MODEL, lần kết nối trước thành công */
const GEMINI_IN_USE = {
  ...CLOUD_OK,
  ai: {
    llm: { provider: 'gemini', model: OLD_MODEL, endpoint: '' },
    profiles: { gemini: { model: OLD_MODEL } },
    pstatus: { gemini: { ok: true, models: [OLD_MODEL, ...GEMINI], at: 0 } },
    status: { llm: { ok: true, models: [OLD_MODEL, ...GEMINI], at: 0 } },
  },
};

async function openGemini(page: Page) {
  await page.goto('/#/settings/ai');
  await card(page, 'gemini').click();
  await expect(card(page, 'gemini')).toHaveAttribute('aria-checked', 'true');
}
async function pickModel(page: Page, name: string) {
  await modelBox(page).click();
  await pop(page).getByRole('option', { name, exact: true }).click();
  await expect(modelSel(page)).toHaveValue(name);
}

test('MC-01 chưa kết nối: ô model của Google khoá, lý do đọc được', async ({ page }) => {
  await fakeDesktop(page);
  await openApp(page, { settings: CLOUD_OK });
  await openGemini(page);

  await expect(badge(page)).toHaveText('Not connected');
  await expect(modelSel(page)).toBeDisabled();
  await expect(modelBox(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(modelBox(page)).toHaveAttribute('aria-describedby', 'ai-llm-model-hint');
  await expect(modelHint(page)).toHaveText('Click Connect to load the model list');
  await expect(connectBtn(page)).toBeEnabled();
});

test('MC-02 kết nối thành công: ô mở, không chọn sẵn model; chọn rồi Lưu và dùng Google', async ({ page }) => {
  await fakeDesktop(page);
  await openApp(page, { settings: CLOUD_OK });
  await openGemini(page);
  await nextConnect(page, { ok: true, models: GEMINI, hint: '', stored: true });
  await keyInput(page).fill(NEW_KEY);
  await connectBtn(page).click();

  await expect(toastWith(page, `Connected to Google, found ${GEMINI.length} models. Choose a model to use.`)).toBeVisible();
  await expect(badge(page)).toHaveText(`Connected · ${GEMINI.length} models`);
  await expect(modelSel(page)).toBeEnabled();
  await expect(modelSel(page).locator('option')).toHaveText(['Choose a model…', ...GEMINI]);
  await expect(modelSel(page)).toHaveValue('');
  expect(await connectCalls(page)).toEqual([{ provider: 'gemini', key: NEW_KEY }]);
  expect((await storedKeys(page)).gemini).toBe(NEW_KEY);

  await pickModel(page, GEMINI[1]);
  await slot(page).locator('button[type="submit"]').click();
  await expect(toastWith(page, 'Now using Google.')).toBeVisible();
  const ai = (await settingsOf(page)).ai;
  expect(ai.llm.provider).toBe('gemini');
  expect(ai.llm.model).toBe(GEMINI[1]);
});

test('MC-03 key sai: báo "Key không hợp lệ", ô vẫn khoá, connect nhận key mới nhưng không lưu key', async ({ page }) => {
  await fakeDesktop(page);
  await openApp(page, { settings: CLOUD_OK });
  await openGemini(page);
  await nextConnect(page, { ok: false, kind: 'auth', status: 401, hint: '' });
  await keyInput(page).fill(BAD_KEY);
  await connectBtn(page).click();

  await expect(toastWith(page, 'The key is invalid')).toBeVisible();
  await expect(formErr(page)).toContainText('The key is invalid');
  await expect(badge(page)).toHaveText('Error');
  await expect(modelSel(page)).toBeDisabled();
  await expect(modelHint(page)).toHaveText('Couldn’t connect, see the error above. Fix it, then press Reconnect.');
  expect(await connectCalls(page)).toEqual([{ provider: 'gemini', key: BAD_KEY }]);
  expect(await storedKeys(page)).toEqual({});
  expect((await secretCalls(page)).filter(c => c[0] === 'set')).toEqual([]);
  expect(JSON.stringify(await settingsOf(page))).not.toContain(BAD_KEY);
});

test('MC-04 lỗi 429: báo hết hạn mức', async ({ page }) => {
  await fakeDesktop(page);
  await openApp(page, { settings: CLOUD_OK });
  await openGemini(page);
  await nextConnect(page, { ok: false, kind: 'quota', status: 429, hint: '' });
  await keyInput(page).fill(NEW_KEY);
  await connectBtn(page).click();

  await expect(toastWith(page, 'Quota used up or too many requests. Try again later.')).toBeVisible();
  await expect(formErr(page)).toContainText('Quota used up');
  await expect(modelSel(page)).toBeDisabled();
  expect(await storedKeys(page)).toEqual({});
});

test('MC-05 mất mạng khi đang dùng một model: báo lỗi mạng, model đang dùng vẫn giữ', async ({ page }) => {
  await fakeDesktop(page, { keys: { gemini: OLD_KEY } });
  await openApp(page, { settings: GEMINI_IN_USE });
  await page.goto('/#/settings/ai');
  await expect(card(page, 'gemini')).toContainText('In use');
  await expect(modelSel(page)).toHaveValue(OLD_MODEL);

  await nextConnect(page, { ok: false, kind: 'net', hint: '' });
  await connectBtn(page).click();

  await expect(toastWith(page, "Can't reach Google. Check your connection and try again.")).toBeVisible();
  await expect(formErr(page)).toContainText('Check your connection');
  // Kết nối lại bằng key đã lưu: renderer không gửi key nào
  expect(await connectCalls(page)).toEqual([{ provider: 'gemini', key: '' }]);
  await expect(modelSel(page)).toHaveValue(OLD_MODEL);
  // Cài đặt › Model AI (#189, trước là dải ai-flow trên màn Model AI) ghi model đang dùng
  await page.evaluate(() => { location.hash = '#/settings#ai'; });
  await expect(page.locator('[data-ai-row="llm"]')).toContainText(`Google · ${OLD_MODEL}`);
  const ai = (await settingsOf(page)).ai;
  expect(ai.llm.provider).toBe('gemini');
  expect(ai.llm.model).toBe(OLD_MODEL);
  expect(ai.profiles.gemini.model).toBe(OLD_MODEL);
  expect((await storedKeys(page)).gemini).toBe(OLD_KEY);
});

test('MC-06 đổi key, danh sách mới không còn model cũ: bỏ chọn và cảnh báo', async ({ page }) => {
  await fakeDesktop(page, { keys: { gemini: OLD_KEY } });
  await openApp(page, { settings: GEMINI_IN_USE });
  await page.goto('/#/settings/ai');
  await expect(modelSel(page)).toHaveValue(OLD_MODEL);

  await nextConnect(page, { ok: true, models: GEMINI, hint: '', stored: true });
  await keyInput(page).fill(NEW_KEY);
  await connectBtn(page).click();

  await expect(toastWith(page, `Connected to Google, found ${GEMINI.length} models. Choose a model to use.`)).toBeVisible();
  await expect(modelSel(page)).toBeEnabled();
  await expect(modelSel(page)).toHaveValue('');
  await expect(modelSel(page).locator('option')).toHaveText(['Choose a model…', ...GEMINI]);
  await expect(slot(page).locator('.ai-model-warn')).toHaveText(`Model ${OLD_MODEL} is no longer in the list. Choose another model.`);
  await expect(modelBox(page)).toHaveAttribute('aria-describedby', 'ai-llm-model-hint');
  expect(await connectCalls(page)).toEqual([{ provider: 'gemini', key: NEW_KEY }]);
  expect((await storedKeys(page)).gemini).toBe(NEW_KEY);
  const ai = (await settingsOf(page)).ai;
  expect(ai.llm.model).toBe('');
  expect(ai.profiles.gemini.model).toBe('');
});

test('MC-07 xoá key: hỏi xác nhận, về Chưa kết nối', async ({ page }) => {
  await fakeDesktop(page, { keys: { gemini: OLD_KEY } });
  await openApp(page, { settings: GEMINI_IN_USE });
  await page.goto('/#/settings/ai');
  await expect(keyInput(page)).toHaveAttribute('placeholder', `Saved key ••••${OLD_KEY.slice(-4)}`);

  await slot(page).locator('[data-action="ai-key-remove"]').click();
  await expect(modal(page)).toContainText('Remove the Google key?');
  await modal(page).getByRole('button', { name: 'Remove key' }).click();

  await expect(toastWith(page, 'Removed the Google key.')).toBeVisible();
  await expect(badge(page)).toHaveText('Not connected');
  await expect(connectBtn(page)).toHaveText('Connect');
  await expect(modelSel(page)).toBeDisabled();
  await expect(modelHint(page)).toHaveText('Click Connect to load the model list');
  await expect(slot(page).locator('[data-action="ai-key-remove"]')).toHaveCount(0);
  await expect(keyInput(page)).toHaveAttribute('placeholder', 'Paste your Google API key');
  expect(await secretCalls(page)).toContainEqual(['delete', 'gemini']);
  expect(await storedKeys(page)).toEqual({});
  const ai = (await settingsOf(page)).ai;
  expect(ai.llm.model).toBe('');
  expect(ai.pstatus.gemini).toBeUndefined();
});

test('MC-08 bản web không có tawny: nút Kết nối của nhà cung cấp đám mây khoá, ghi "Cần bản desktop"', async ({ page }) => {
  await openApp(page, { settings: CLOUD_OK });
  expect(await page.evaluate(() => 'tawny' in window)).toBe(false);
  await openGemini(page);

  await expect(connectBtn(page)).toBeDisabled();
  await expect(connectBtn(page)).toHaveAttribute('aria-describedby', 'ai-llm-connect-why');
  await expect(page.locator('#ai-llm-connect-why')).toHaveText('Requires the desktop app');
  await expect(modelSel(page)).toBeDisabled();
  await expect(modelHint(page)).toHaveText('Connecting Google requires the Tawny desktop app.');
});

test('MC-09 Ollama: chưa kết nối thì ô khoá; /api/tags rỗng thì hiện hướng dẫn cài model', async ({ page }) => {
  await fakeDesktop(page);
  const tags: string[] = [];
  await page.route(OLLAMA + '/**', route => {
    tags.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, json: { models: [] } });
  });
  await openApp(page);
  // Màn chào (#190) tự dò Ollama trên bản desktop mỗi lần hiện (openApp tải màn chào hai lần) nhưng không ghi trạng thái kết nối:
  // Model AI vẫn "Not connected"
  expect(tags.length).toBeGreaterThan(0);
  expect(new Set(tags)).toEqual(new Set(['/api/tags'])); tags.length = 0;
  await page.goto('/#/settings/ai');
  await expect(card(page, 'ollama')).toHaveAttribute('aria-checked', 'true');
  await expect(badge(page)).toHaveText('Not connected');
  await expect(modelSel(page)).toBeDisabled();
  await expect(modelHint(page)).toHaveText('Click Connect to load the model list');

  await connectBtn(page).click();
  await expect(toastWith(page, 'Connected to Ollama, found 0 models.')).toBeVisible();
  await expect(badge(page)).toHaveText('Connected · 0 models');
  await expect(modelSel(page)).toBeDisabled();
  await expect(modelHint(page)).toContainText('No models yet. Install one with ollama pull <model name>, then click Try again.');
  await expect(modelHint(page).locator('code')).toHaveText('ollama pull <model name>');
  expect(tags).toEqual(['/api/tags']);
  expect(await connectCalls(page)).toEqual([]);
});

test('MC-10 không còn chữ "Mô phỏng" trên màn Model AI, kể cả sau khi kết nối', async ({ page }) => {
  await fakeDesktop(page);
  await openApp(page, { settings: CLOUD_OK });
  await openGemini(page);
  await expect(page.locator('#view')).not.toContainText(/simulated/i);

  await nextConnect(page, { ok: true, models: GEMINI, hint: '', stored: true });
  await keyInput(page).fill(NEW_KEY);
  await connectBtn(page).click();
  await expect(badge(page)).toHaveText(`Connected · ${GEMINI.length} models`);
  await expect(page.locator('#view')).not.toContainText(/simulated/i);
  await expect(page.locator('#toast-root')).not.toContainText(/simulated/i);
});

test('MC-11 ô API key không bao giờ chứa key đã lưu', async ({ page }) => {
  await fakeDesktop(page, { keys: { gemini: OLD_KEY } });
  await openApp(page, { settings: GEMINI_IN_USE });
  await page.goto('/#/settings/ai');
  const empty = async () => {
    await expect(keyInput(page)).toHaveValue('');
    await expect(keyInput(page)).toHaveAttribute('value', '');
    expect(await page.locator('#view').innerHTML()).not.toContain(OLD_KEY.slice(0, -4));
  };
  await empty();
  await expect(keyInput(page)).toHaveAttribute('placeholder', `Saved key ••••${OLD_KEY.slice(-4)}`);

  // Hiện key: vẫn rỗng, không có gì để lộ
  await slot(page).locator('[data-action="ai-key-toggle"]').click();
  await expect(keyInput(page)).toHaveAttribute('type', 'text');
  await empty();

  // Kết nối bằng key mới: sau khi vẽ lại, ô key rỗng, key mới không nằm trong DOM hay localStorage
  await nextConnect(page, { ok: true, models: [OLD_MODEL, ...GEMINI], hint: '', stored: true });
  await keyInput(page).fill(NEW_KEY);
  await connectBtn(page).click();
  await expect(toastWith(page, 'Connected to Google')).toBeVisible();
  await expect(keyInput(page)).toHaveValue('');
  await expect(keyInput(page)).toHaveAttribute('placeholder', `Saved key ••••${NEW_KEY.slice(-4)}`);
  expect(await page.locator('#view').innerHTML()).not.toContain(NEW_KEY.slice(0, -4));
  expect(JSON.stringify(await settingsOf(page))).not.toContain(NEW_KEY);

  await page.reload();
  await page.goto('/#/settings/ai');
  await empty();
});

test('MC-12 dán key mới rồi bấm Lưu: bị chặn, báo tại ô key; Kết nối xong thì Lưu được', async ({ page }) => {
  await fakeDesktop(page, { keys: { gemini: OLD_KEY } });
  await openApp(page, { settings: GEMINI_IN_USE });
  await page.goto('/#/settings/ai');
  const keyField = slot(page).locator('[data-field="key"]');
  const save = slot(page).locator('button[type="submit"]');

  await keyInput(page).fill(NEW_KEY);
  await save.click();
  await expect(keyField).toHaveClass(/has-error/);
  await expect(keyField.locator('.error')).toHaveText('Press Connect to check and use the new key.');
  await expect(keyInput(page)).toBeFocused();
  await expect(keyInput(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#toast-root')).not.toContainText('In use');
  expect(await connectCalls(page)).toEqual([]);
  expect((await storedKeys(page)).gemini).toBe(OLD_KEY);

  await nextConnect(page, { ok: true, models: [OLD_MODEL, ...GEMINI], hint: '', stored: true });
  await connectBtn(page).click();
  await expect(toastWith(page, 'Connected to Google')).toBeVisible();
  await expect(keyInput(page)).toHaveValue('');
  expect((await storedKeys(page)).gemini).toBe(NEW_KEY);
  await save.click();
  await expect(toastWith(page, 'Now using Google.')).toBeVisible();
  await expect(keyField).not.toHaveClass(/has-error/);
});

test('MC-13 đang kiểm tra: nút aria-busy ghi "Đang kiểm tra…", ô model khoá, nhãn trong vùng aria-live', async ({ page }) => {
  await fakeDesktop(page, { keys: { gemini: OLD_KEY } });
  await openApp(page, { settings: GEMINI_IN_USE });
  await page.goto('/#/settings/ai');
  await expect(modelSel(page)).toBeEnabled();
  // Key đã lưu ghi thành chữ trong hint của ô key, ô key trỏ tới hint đó
  await expect(page.locator('#ai-llm-key-hint')).toContainText(`Saved key ending in ${OLD_KEY.slice(-4)}`);
  // Đã có key: ô key không bắt buộc, không có dấu *
  await expect(keyInput(page)).not.toHaveAttribute('aria-required');
  await expect(slot(page).locator('label[for="ai-llm-key"] .req')).toHaveCount(0);
  expect((await keyInput(page).getAttribute('aria-describedby'))!.split(' ')).toContain('ai-llm-key-hint');
  await expect(keyInput(page)).toHaveAttribute('placeholder', `Saved key ••••${OLD_KEY.slice(-4)}`);

  await page.evaluate(() => { const w = window as any; w.__cuHold = new Promise(r => { w.__cuRelease = r; }); });
  await nextConnect(page, { ok: true, models: [OLD_MODEL, ...GEMINI], hint: '', stored: true });
  await connectBtn(page).click();

  await expect(connectBtn(page)).toHaveAttribute('aria-busy', 'true');
  await expect(connectBtn(page)).toHaveText('Checking…');
  await expect(badge(page)).toHaveText('Checking');
  await expect(slot(page).locator('.ai-slot-head [aria-live="polite"] .badge')).toHaveText('Checking');
  await expect(modelSel(page)).toBeDisabled();
  await expect(modelBox(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(modelHint(page)).toHaveText('Checking connection…');
  // Bấm lại trong lúc chờ (nút aria-disabled nên phải ép bấm): không gọi thêm lần nào
  await connectBtn(page).click({ force: true });
  expect(await connectCalls(page)).toHaveLength(1);

  await page.evaluate(() => { const w = window as any; w.__cuHold = null; w.__cuRelease(); });
  await expect(badge(page)).toHaveText(`Connected · ${GEMINI.length + 1} models`);
  await expect(connectBtn(page)).not.toHaveAttribute('aria-busy', /.*/);
  await expect(connectBtn(page)).toHaveText('Reconnect');
  await expect(modelSel(page)).toBeEnabled();
  await expect(modelSel(page)).toHaveValue(OLD_MODEL);
});
