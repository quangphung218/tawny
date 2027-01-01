import { expect, type Page, type Route } from '@playwright/test';
import { NOW, OLLAMA_MODELS, OLLAMA_URL, STORE_KEY } from '../recording/helpers';

/* Môi trường dùng chung cho E2E tóm tắt, chạy 2 model, hỏi đáp, Model AI, onboarding (docs/spec/ban-giao-dev.md mục 4.3, 10.6–10.10).
   Server chạy trên máy giả lập bằng page.route theo đúng API: Ollama GET /api/tags, POST /api/chat (NDJSON);
   LM Studio GET /v1/models, POST /v1/chat/completions (SSE). Tắt server giả lập bằng route.abort.
   Ca cần model đã chọn sẵn thì gộp LLM_READY vào settings (xem recording/helpers.ts). */
export { LLM_READY, NOW, OLLAMA_MODELS, STORE_KEY, noteOf, openApp, pickFakeModel, settingsOf } from '../recording/helpers';

export const OLLAMA = OLLAMA_URL;
export const LMSTUDIO = 'http://localhost:1234';
export const LMSTUDIO_MODELS = ['qwen2.5-7b-instruct'];
/** Ghi chú mẫu có lời thoại ngắn, chưa tóm tắt */
export const SHORT_ID = 'n-1on1-minh';
export const SHORT_TITLE = '1:1 with Ben';
/** Ghi chú mẫu đã có bản tóm tắt (1 phiên bản) */
export const DONE_ID = 'n-standup-0210';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

export type Kind = 'summary' | 'chunk' | 'chat' | 'ask';
export type Call = { server: 'ollama' | 'lmstudio'; path: string; kind?: Kind; model?: string; stream?: boolean; body?: any };
export type FakeServer = {
  /** Server tắt: mọi request bị huỷ (route.abort) */
  down: boolean;
  /** Huỷ riêng một request (ví dụ tắt Ollama khi đang ở Phần 2) */
  failIf?: (c: Call) => boolean;
  /** Model đã bị `ollama rm`: trả 404 như Ollama thật */
  missing: string[];
  /** Chờ trước khi trả lời mỗi request chat (ms) */
  delay: number;
  /** Thư mục model gợi ý (trường thu_muc); thiếu là chuỗi rỗng */
  folder?: string;
  calls: Call[];
};

/* ---------- Nội dung model trả về ---------- */
/** JSON tóm tắt theo SUM_SCHEMA. Mỗi model có một việc riêng để màn So sánh có mục "Chỉ có ở bản này". */
export function summaryOf(model: string, folder = '') {
  return {
    tong_quan: `Bản tóm tắt của ${model}: nhóm chốt phương án hai.`,
    diem_chinh: ['[00:02] Chốt phương án hai', 'Bàn thêm về ngân sách quý sau'],
    quyet_dinh: ['Dùng phương án hai'],
    viec_can_lam: [{ viec: 'Gửi kế hoạch chi tiết', nguoi: '', han: 'thứ Tư' }, { viec: `Việc riêng của ${model}`, nguoi: '', han: '' }],
    cau_hoi: [],
    thu_muc: folder,
  };
}
export const CHAT_ANSWER = 'Cuộc họp chốt dùng phương án hai cho bản phát hành tới.';
const chunkText = (i: number) => `- [00:0${i}] Ý chính của phần ${i}\n- Việc cần làm của phần ${i}`;

/* Prompt theo ngôn ngữ cuộc họp (src/ai/prompts.ts meetingLang): ghi chú mẫu English nhận prompt English,
   ghi chú tiếng Việt tự seed (longNote) nhận prompt tiếng Việt. Nhận đầu câu của cả hai bộ (src/i18n/{en,vi}/prompts.ts). */
export const CHUNK_SYS = /^(Summarise the meeting transcript part|Tóm tắt phần lời thoại)/;
export const CHAT_SYS = /^(You answer questions about a meeting|Bạn trả lời câu hỏi)/;
/** Hỏi nhiều cuộc họp (#64, src/screens/ask.ts); xét trước CHAT_SYS vì câu tiếng Việt có cùng đầu câu */
export const ASK_SYS = /^(You answer questions across several|Bạn trả lời câu hỏi về nhiều cuộc họp)/;
/** Câu trả lời giả của Hỏi nhiều cuộc họp: trích cuộc họp số 1 */
export const ASK_ANSWER = 'The launch moves to March [1].';
function kindOf(body: any): Kind {
  const sys = String((body.messages || [])[0]?.content || '');
  if (ASK_SYS.test(sys)) return 'ask';
  if (CHUNK_SYS.test(sys)) return 'chunk';
  if (CHAT_SYS.test(sys)) return 'chat';
  return 'summary';
}
/** Cắt câu trả lời thành nhiều mẩu để app nhận dạng stream */
function pieces(s: string) { const out: string[] = []; for (let i = 0; i < s.length; i += 6) out.push(s.slice(i, i + 6)); return out; }

async function preflight(route: Route) { if (route.request().method() !== 'OPTIONS') return false; await route.fulfill({ status: 204, headers: CORS }); return true; }

/** Giả lập Ollama và LM Studio. Trả về đối tượng điều khiển (bật/tắt, model bị xoá, độ trễ) và nhật ký request. */
export async function fakeServers(page: Page, init: Partial<FakeServer> = {}): Promise<FakeServer> {
  const srv: FakeServer = { down: false, missing: [], delay: 300, calls: [], ...init };
  const answer = (c: Call, body: any) => {
    if (c.kind === 'chunk') { const m = /(?:Transcript part|Lời thoại phần) (\d+)\//.exec(String(body.messages[1]?.content || '')); return chunkText(m ? +m[1] : 0); }
    if (c.kind === 'chat') return CHAT_ANSWER;
    if (c.kind === 'ask') return ASK_ANSWER;
    return JSON.stringify(summaryOf(c.model || '', srv.folder));
  };
  const handle = (server: Call['server']) => async (route: Route) => {
    if (await preflight(route)) return;
    const req = route.request(); const path = new URL(req.url()).pathname;
    if (srv.down) { srv.calls.push({ server, path }); return route.abort('connectionrefused'); }
    if (req.method() === 'GET') {
      srv.calls.push({ server, path });
      if (server === 'ollama' && path === '/api/tags') return route.fulfill({ status: 200, headers: CORS, json: { models: OLLAMA_MODELS.filter(m => !srv.missing.includes(m)).map(name => ({ name, model: name })) } });
      if (server === 'lmstudio' && path === '/v1/models') return route.fulfill({ status: 200, headers: CORS, json: { object: 'list', data: LMSTUDIO_MODELS.map(id => ({ id, object: 'model' })) } });
      return route.fulfill({ status: 404, headers: CORS, body: 'not found' });
    }
    const body = req.postDataJSON() || {};
    const c: Call = { server, path, kind: kindOf(body), model: body.model, stream: body.stream, body };
    srv.calls.push(c);
    await pause(srv.delay);
    if (srv.down || (srv.failIf && srv.failIf(c))) return route.abort('connectionrefused');
    if (server === 'ollama' && srv.missing.includes(body.model)) return route.fulfill({ status: 404, headers: CORS, json: { error: `model "${body.model}" not found, try pulling it first` } });
    const ps = pieces(answer(c, body));
    if (server === 'ollama') {
      const lines = ps.map(p => JSON.stringify({ model: body.model, message: { role: 'assistant', content: p }, done: false })).concat(JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true }));
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' });
    }
    const sse = ps.map(p => 'data: ' + JSON.stringify({ object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: { content: p } }] })).concat('data: ' + JSON.stringify({ object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }), 'data: [DONE]');
    return route.fulfill({ status: 200, headers: CORS, contentType: 'text/event-stream', body: sse.join('\n\n') + '\n\n' });
  };
  await page.route(OLLAMA + '/**', handle('ollama'));
  await page.route(LMSTUDIO + '/**', handle('lmstudio'));
  return srv;
}
export const chatCalls = (srv: FakeServer) => srv.calls.filter(c => c.path === '/api/chat' || c.path === '/v1/chat/completions');

/* ---------- Ghi chú có lời thoại dài (trên 9.000 ký tự) ---------- */
export const LONG_ID = 'n-long-q4';
const LONG_LINES = 70;
/** 70 đoạn, mỗi đoạn khoảng 200 ký tự kể cả mốc và tên: tổng trên 13.000 ký tự, chia được 3 phần 6.000 ký tự. */
export function longNote() {
  const who = ['me', 'minh', 'thu'];
  const transcript = Array.from({ length: LONG_LINES }, (_, i) => [who[i % 3], `Đoạn ${i + 1}: mình rà lại kế hoạch quý bốn, gồm tiến độ phát hành, ngân sách marketing, tuyển thêm người cho nhóm backend và lịch kiểm thử trên Windows lẫn macOS trước khi chốt.`, i * 30]);
  return { id: LONG_ID, title: 'Họp kế hoạch quý 4', date: '2026-10-02', start: '09:00', end: '10:30', calendar: false, attendees: ['me', 'minh', 'thu'], folder: 'san-pham', tags: [], template: 'general', duration: 90, raw: '', transcript, enhanced: null };
}
export const LONG_PARTS = 3;

/** Nạp thêm ghi chú vào dữ liệu đã lưu qua addInitScript (chạy trước app ở mỗi lần tải trang), rồi tải lại. */
export async function seedNotes(page: Page, notes: any[]) {
  await page.addInitScript(({ k, notes }) => {
    const raw = localStorage.getItem(k); if (!raw) return;
    const s = JSON.parse(raw); let changed = false;
    for (const n of notes) if (!s.notes.some((x: any) => x.id === n.id)) { s.notes.unshift(n); changed = true; }
    if (changed) localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, notes });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}

/* ---------- Hộp So sánh hai bản tóm tắt với tên model dài ---------- */
/** Tên model dài làm nhãn "Bản 2 · Google · gemini-3.6-flash (đang dùng)" rộng hơn một cột của hộp ở cửa sổ 1280px. */
export const LONG_MODEL = 'gemini-3.6-flash';
/** Ghi chú DONE_ID có hai bản: Bản 1 là bản mẫu có sẵn, Bản 2 do Google · LONG_MODEL tạo trong 5 giây và đang là bản dùng.
    Gọi sau openApp; tải lại trang để app đọc dữ liệu mới. */
export async function seedLongModelVersions(page: Page) {
  await page.evaluate(({ k, id, model }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    const n = s.notes.find((x: any) => x.id === id);
    const data = { summary: 'Ghi chú mới: nhóm đã hoàn thành API xuất file Markdown và sửa lỗi đồng bộ lịch Google. Do nội dung dài nên độ chi tiết cao hơn, buổi chiều chốt flow chia sẻ với 1 người thay mặt nhóm thiết kế.', points: [], decisions: ['Dùng phương án hai'], actions: [{ text: 'Review PR xuất file', owner: 'me', done: false }, { text: 'Chốt flow chia sẻ với Thu lúc 15h', owner: 'me', done: false }], questions: ['Máy test của Hà khi nào có mic?'] };
    // Bản đang dùng (vActive) đọc từ n.enhanced, bản kia giữ trong data (src/ai/versions.ts)
    n.versions = [
      { id: 'v-sample', at: 0, provider: null, model: '', seconds: 0, sample: true, edited: false, data: n.enhanced },
      { id: 'v-gem', at: Date.now(), provider: 'gemini', model, seconds: 5, sample: false, edited: false, data: null },
    ];
    n.vActive = 'v-gem'; n.enhanced = data;
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, id: DONE_ID, model: LONG_MODEL });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}
/** Mở ghi chú DONE_ID, tab Bản tóm tắt, bấm So sánh; chờ hộp hiện. */
/** #186: Tóm tắt là nút trên thanh công cụ khi chưa có bản tóm tắt; đã có thì Tóm tắt lại nằm trong menu ⋯. */
export async function clickSummarize(page: Page) {
  const btn = page.locator('.toolbar [data-action="enhance"]');
  if (await btn.count()) { await btn.click(); return; }
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await page.locator('[role="menu"] [data-action="enhance"]').click();
}
/** #351: phiên bản chọn ở ⋯ › Summary versions; Thử model khác là một mục của ⋯. */
async function openVersions(page: Page) {
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await page.locator('.menu:not(.is-leaving) [role^="menuitem"]', { hasText: /Summary versions|Phiên bản tóm tắt/ }).click();
}
export async function versionMenu(page: Page, action: 'ver-redo' | 'ver-compare' | 'ver-view', id?: string) {
  if (action === 'ver-redo') await page.locator('.toolbar [data-action="open-note-menu"]').click(); else await openVersions(page);
  await page.locator(`.menu:not(.is-leaving) [data-action="${action}"]${id ? `[data-id="${id}"]` : ''}`).first().click();
}
/** Bản đang xem, đọc ở ⋯ › Summary versions: "Version 2/2 · Ollama · qwen2.5:7b" */
export async function expectVersion(page: Page, ...texts: (string | RegExp)[]) {
  await openVersions(page); const now = page.locator('.menu:not(.is-leaving) [data-action="ver-view"][aria-checked="true"]');
  for (const x of texts) await expect(now).toContainText(x);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await expect(page.locator('.menu')).toHaveCount(0);
}
export async function openCompareModal(page: Page) {
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await versionMenu(page, 'ver-compare');
  await expect(modal(page).locator('#modal-title')).toHaveText('Compare two summaries');
  await expect(modal(page).locator('.cmp-col .sel-box')).toHaveCount(2);
  // Hiệu ứng mở hộp (pop-in, scrim mờ dần) xong rồi mới đo hay chụp
  await page.evaluate(() => Promise.all(document.querySelector('#modal-root')!.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))));
}
export type Box = { left: number; right: number; top: number; bottom: number; width: number };
export type CompareFrame = {
  /** Vùng trong lề của thân hộp */
  inner: { left: number; right: number };
  cols: { col: Box; scrollWidth: number; clientWidth: number; box: Box; title: string | null; label: string; truncated: boolean; ellipsis: string; head: Box; secs: Box | null; secsCovered: boolean; p: Box }[];
};
/** Khung của từng phần trong hộp So sánh: cột, ô chọn, hàng nút với "N giây", đoạn Tổng quan. */
export function compareFrame(page: Page): Promise<CompareFrame> {
  return page.evaluate(() => {
    const r = (el: Element): { left: number; right: number; top: number; bottom: number; width: number } => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width }; };
    const body = document.querySelector('#modal-root .modal-body')!; const cs = getComputedStyle(body); const bb = body.getBoundingClientRect();
    const inner = { left: bb.left + parseFloat(cs.paddingLeft), right: bb.right - parseFloat(cs.paddingRight) };
    const cols = Array.from(document.querySelectorAll('.cmp-col')).map(c => {
      const box = c.querySelector('.sel-box')!; const val = box.querySelector('.sel-val')!;
      const secsEl = c.querySelector('.cmp-head > span.small')!; const sb = secsEl.getBoundingClientRect();
      const secs = sb.width ? r(secsEl) : null;
      const hit = secs ? document.elementFromPoint(sb.left + sb.width / 2, sb.top + sb.height / 2) : null;
      return {
        col: r(c), scrollWidth: c.scrollWidth, clientWidth: c.clientWidth,
        box: r(box), title: box.getAttribute('title'), label: val.textContent || '', truncated: val.scrollWidth > val.clientWidth, ellipsis: getComputedStyle(val).textOverflow,
        head: r(c.querySelector('.cmp-head')!), secs, secsCovered: !!secs && hit !== secsEl,
        p: r(c.querySelector('section p')!),
      };
    });
    return { inner, cols };
  });
}

/* ---------- Onboarding: mở app như lần đầu, chưa qua onboarding ---------- */
export async function freshStart(page: Page) {
  await page.context().clock.setFixedTime(NOW);
  await page.addInitScript(() => {
    // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
}

/* ---------- Quan sát giao diện ---------- */
/** Ghi lại mọi chữ được gắn vào phần tử khớp `sel` (kể cả giá trị trung gian bị thay ngay sau đó) vào window[key]. */
export async function watchTexts(page: Page, sel: string, key: string) {
  await page.evaluate(({ sel, key }) => {
    const w = window as any; w[key] = [];
    new MutationObserver(recs => {
      for (const r of recs) {
        const t = r.target instanceof Element ? r.target : r.target.parentElement;
        if (!t || !t.closest(sel)) continue;
        const txt = Array.from(r.addedNodes).map(n => n.textContent || '').join('').trim();
        if (txt) w[key].push(txt);
      }
    }).observe(document.body, { childList: true, subtree: true });
  }, { sel, key });
}
export const watched = (page: Page, key: string) => page.evaluate(k => (window as any)[k] as string[], key);

export const modal = (page: Page) => page.locator('#modal-root .modal');
export const toastWith = (page: Page, text: string | RegExp) => page.locator('#toast-root .toast', { hasText: text });
/** Hàng tab cạnh tên ẩn khi cửa sổ hẹp; hàng dưới dải thay nó (#394) */
export const enhancedTab = (page: Page) => page.locator('[data-action="note-tab"][data-value="enhanced"]:visible, .pane-switch [data-action="mt-tab"][data-value="enhanced"]:visible').first();

/** Tab Biên bản đang mở. Hàng cạnh tên là tablist (aria-selected), hàng dưới dải ở cửa sổ hẹp là nhóm nút (aria-pressed) */
export const expectMinutesOpen = (page: Page, timeout = 10_000) => expect(page.locator(':is(.mt-tabs [aria-selected="true"], .pane-switch [aria-pressed="true"])[data-value="enhanced"]:visible')).toHaveCount(1, { timeout });

/** Mở ghi chú, chờ trình soạn hiện */
export async function openNote(page: Page, id: string) {
  await page.goto('/#/note/' + id);
  await expect(page.locator('#note-title-input')).toBeVisible();
}
/** Màn Model AI › Tóm tắt › Kết nối, chờ có kết quả */
export async function testLlmConnection(page: Page) {
  await page.goto('/#/settings/ai');
  await page.locator('[data-action="ai-test"][data-slot="llm"]').click();
  await expect(page.locator('#toast-root .toast').last()).toBeVisible();
}
